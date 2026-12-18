//! Spielstand vom Satisfactory Dedicated Server holen (offizielle HTTPS-API, Port 7777, `POST /api/v1`).
//!
//! - Die Abfrage läuft im Hintergrund in einem eigenen Thread im eingestellten Abstand.
//! - Der Server nutzt meist ein selbst signiertes Zertifikat. Trust-on-first-use: Beim ersten Verbinden zeigt die Oberfläche den
//!   SHA-256-Fingerprint, nach Bestätigung wird er gespeichert und künftig nur noch genau dieses Zertifikat akzeptiert.
//!   Ändert er sich, wird die Verbindung verweigert (und das Token gar nicht erst gesendet).
//! - Das API-Token hat Admin-Rechte. Es liegt nie in der Oberfläche, nie in `dedicated.json`, nie in Logs:
//!   unter Windows in der Anmeldeinformationsverwaltung, sonst als Datei mit Rechten 0600 im App-Ordner.
//! - Ein neuer Stand wird in den App-Ordner (`server-saves/<Welt>/`) geladen und danach wie ein neuer Autosave gemeldet
//!   (Ereignis `save-changed`), die Oberfläche lädt ihn auf demselben Weg wie sonst.

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Condvar, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Manager, State};

// ---------------------------------------------------------------- Einstellungen

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase", default)]
pub struct Config {
    pub on: bool,
    pub host: String,
    pub port: u16,
    pub every_min: u32,
    /// vom Nutzer bestätigter SHA-256-Fingerprint (Hex, ohne Doppelpunkte)
    pub fingerprint: String,
    /// zuletzt geladener Stand (Welt, Name, Zeit); nur Neueres wird geladen
    pub last_key: String,
}

impl Default for Config {
    fn default() -> Self {
        Config { on: false, host: String::new(), port: 7777, every_min: 5, fingerprint: String::new(), last_key: String::new() }
    }
}

fn config_path(dir: &Path) -> PathBuf {
    dir.join("dedicated.json")
}

fn load_config(dir: &Path) -> Config {
    std::fs::read(config_path(dir)).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
}

fn save_config(dir: &Path, c: &Config) -> Result<(), String> {
    std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let tmp = dir.join("dedicated.json.tmp");
    std::fs::write(&tmp, serde_json::to_vec_pretty(c).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, config_path(dir)).map_err(|e| e.to_string())
}

// ---------------------------------------------------------------- Token (geschützt)

pub struct Secret {
    user: String,
    #[allow(dead_code)]
    dir: PathBuf,
}

impl Secret {
    pub fn new(dir: &Path) -> Self {
        Secret { user: "dedicated-api-token".into(), dir: dir.to_path_buf() }
    }

    #[cfg(windows)]
    fn entry(&self) -> Result<keyring::Entry, String> {
        keyring::Entry::new("SatisTracker", &self.user).map_err(|e| format!("Anmeldeinformationsverwaltung: {e}"))
    }

    #[cfg(windows)]
    pub fn get(&self) -> Option<String> {
        self.entry().ok()?.get_password().ok().filter(|t| !t.is_empty())
    }

    #[cfg(windows)]
    pub fn set(&self, token: &str) -> Result<(), String> {
        self.entry()?.set_password(token).map_err(|e| format!("Token konnte nicht gespeichert werden: {e}"))
    }

    #[cfg(windows)]
    pub fn clear(&self) {
        if let Ok(e) = self.entry() {
            let _ = e.delete_credential();
        }
    }

    #[cfg(not(windows))]
    fn file(&self) -> PathBuf {
        self.dir.join(format!("{}.secret", self.user))
    }

    #[cfg(not(windows))]
    pub fn get(&self) -> Option<String> {
        std::fs::read_to_string(self.file()).ok().map(|t| t.trim().to_string()).filter(|t| !t.is_empty())
    }

    #[cfg(not(windows))]
    pub fn set(&self, token: &str) -> Result<(), String> {
        use std::os::unix::fs::OpenOptionsExt;
        std::fs::create_dir_all(&self.dir).map_err(|e| e.to_string())?;
        let mut f = std::fs::OpenOptions::new().write(true).create(true).truncate(true).mode(0o600).open(self.file()).map_err(|e| e.to_string())?;
        f.write_all(token.as_bytes()).map_err(|e| e.to_string())
    }

    #[cfg(not(windows))]
    pub fn clear(&self) {
        let _ = std::fs::remove_file(self.file());
    }
}

// ---------------------------------------------------------------- Fehler

#[derive(Debug, Clone, Serialize)]
pub struct DedError {
    /// net, cert, notrust, auth, api, config, other
    pub kind: String,
    pub message: String,
}

impl DedError {
    fn new(kind: &str, message: impl Into<String>) -> Self {
        DedError { kind: kind.into(), message: message.into() }
    }
}

impl std::fmt::Display for DedError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.message)
    }
}

// ---------------------------------------------------------------- Zertifikat-Prüfung (TOFU)

pub fn fingerprint_of(der: &[u8]) -> String {
    use sha2::{Digest, Sha256};
    Sha256::digest(der).iter().map(|b| format!("{b:02X}")).collect::<Vec<_>>().join(":")
}

/// Fingerprint vergleichbar machen: ohne Doppelpunkte und Leerzeichen, kleingeschrieben
pub fn norm_fp(s: &str) -> String {
    s.chars().filter(|c| c.is_ascii_hexdigit()).collect::<String>().to_ascii_lowercase()
}

/// SubjectPublicKeyInfo (ganzes DER-Element) aus einem X.509-Zertifikat. Geht auch bei Version 1 (ohne [0]-Versionsfeld),
/// wie sie der Dedicated Server ausliefert; webpki lehnt solche Zertifikate ab.
pub fn spki_of(cert: &[u8]) -> Option<&[u8]> {
    // (Tag, Kopflänge, Gesamtlänge) des ersten DER-Elements
    fn tlv(b: &[u8]) -> Option<(u8, usize, usize)> {
        let tag = *b.first()?;
        let l0 = *b.get(1)? as usize;
        let (hl, len) = if l0 < 0x80 {
            (2, l0)
        } else {
            let n = l0 & 0x7f;
            if n == 0 || n > 4 {
                return None;
            }
            let mut len = 0usize;
            for i in 0..n {
                len = (len << 8) | *b.get(2 + i)? as usize;
            }
            (2 + n, len)
        };
        let total = hl.checked_add(len)?;
        (total <= b.len()).then_some((tag, hl, total))
    }
    let (t, h, n) = tlv(cert)?;
    if t != 0x30 {
        return None;
    }
    let (t, h2, n2) = tlv(&cert[h..n])?;
    if t != 0x30 {
        return None;
    }
    let mut rest = &cert[h..n][h2..n2];
    let mut parts: Vec<(u8, &[u8])> = vec![];
    while !rest.is_empty() && parts.len() < 8 {
        let (t, _, n) = tlv(rest)?;
        parts.push((t, &rest[..n]));
        rest = &rest[n..];
    }
    // [0] Version (fehlt bei v1), Seriennummer, Signaturverfahren, Aussteller, Gültigkeit, Inhaber, SubjectPublicKeyInfo
    let i = if parts.first()?.0 == 0xa0 { 6 } else { 5 };
    let (t, spki) = *parts.get(i)?;
    (t == 0x30).then_some(spki)
}

/// Nimmt genau ein Zertifikat an (Fingerprint des Endzertifikats). Ohne festgelegten Fingerprint (`expected` leer)
/// nimmt er alles an, aber nur im Probe-Modus, um den Fingerprint anzuzeigen; dabei wird nichts Geheimes gesendet.
#[derive(Debug)]
struct PinVerifier {
    expected: String,
    probe: bool,
    seen: Arc<Mutex<Option<String>>>,
    mismatch: Arc<AtomicBool>,
    algs: rustls::crypto::WebPkiSupportedAlgorithms,
}

impl rustls::client::danger::ServerCertVerifier for PinVerifier {
    fn verify_server_cert(
        &self,
        end_entity: &rustls::pki_types::CertificateDer<'_>,
        _intermediates: &[rustls::pki_types::CertificateDer<'_>],
        _server_name: &rustls::pki_types::ServerName<'_>,
        _ocsp: &[u8],
        _now: rustls::pki_types::UnixTime,
    ) -> Result<rustls::client::danger::ServerCertVerified, rustls::Error> {
        let fp = fingerprint_of(end_entity.as_ref());
        *self.seen.lock().unwrap() = Some(fp.clone());
        if self.probe || (!self.expected.is_empty() && norm_fp(&fp) == norm_fp(&self.expected)) {
            return Ok(rustls::client::danger::ServerCertVerified::assertion());
        }
        self.mismatch.store(true, Ordering::SeqCst);
        Err(rustls::Error::General("Zertifikat stimmt nicht mit dem bestätigten Fingerprint überein".into()))
    }

    fn verify_tls12_signature(
        &self,
        message: &[u8],
        cert: &rustls::pki_types::CertificateDer<'_>,
        dss: &rustls::DigitallySignedStruct,
    ) -> Result<rustls::client::danger::HandshakeSignatureValid, rustls::Error> {
        rustls::crypto::verify_tls12_signature(message, cert, dss, &self.algs)
    }

    fn verify_tls13_signature(
        &self,
        message: &[u8],
        cert: &rustls::pki_types::CertificateDer<'_>,
        dss: &rustls::DigitallySignedStruct,
    ) -> Result<rustls::client::danger::HandshakeSignatureValid, rustls::Error> {
        // Signatur mit dem Schlüssel aus genau diesem (per Fingerprint bestätigten) Zertifikat prüfen. Über den Schlüssel statt über
        // webpki, weil der Dedicated Server ein X.509-v1-Zertifikat schickt, das webpki nicht annimmt.
        match spki_of(cert.as_ref()) {
            Some(spki) => rustls::crypto::verify_tls13_signature_with_raw_key(message, &rustls::pki_types::SubjectPublicKeyInfoDer::from(spki), dss, &self.algs),
            None => rustls::crypto::verify_tls13_signature(message, cert, dss, &self.algs),
        }
    }

    fn supported_verify_schemes(&self) -> Vec<rustls::SignatureScheme> {
        self.algs.supported_schemes()
    }
}

// ---------------------------------------------------------------- API-Client

pub struct Api {
    url: String,
    port: u16,
    agent: ureq::Agent,
    token: Option<String>,
    pub seen: Arc<Mutex<Option<String>>>,
    mismatch: Arc<AtomicBool>,
    expected: String,
}

/// `host` ohne Schema und Port (IPv6 in eckigen Klammern)
pub fn clean_host(host: &str) -> Result<String, String> {
    let h = host.trim().trim_start_matches("https://").trim_start_matches("http://").trim_end_matches('/');
    if h.is_empty() {
        return Err("Bitte die Adresse des Servers angeben.".into());
    }
    let ok = h.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_' | '[' | ']' | ':'));
    if !ok || h.len() > 253 {
        return Err("Die Adresse darf nur den Rechnernamen oder die IP enthalten, z. B. 192.168.0.10.".into());
    }
    Ok(h.to_string())
}

/// „host:port“ in beide Teile zerlegen (nur wenn genau ein Doppelpunkt und eine Zahl dahinter steht)
pub fn split_host_port(host: &str, port: u16) -> Result<(String, u16), String> {
    let h = clean_host(host)?;
    if !h.starts_with('[') && h.matches(':').count() == 1 {
        let (a, b) = h.split_once(':').unwrap();
        if let Ok(p) = b.parse::<u16>() {
            if a.is_empty() {
                return Err("Bitte die Adresse des Servers angeben.".into());
            }
            return Ok((a.to_string(), p));
        }
        return Err("Der Port muss eine Zahl sein.".into());
    }
    if h.matches(':').count() > 1 && !h.starts_with('[') {
        return Ok((format!("[{h}]"), port));
    }
    Ok((h, port))
}

impl Api {
    /// `fingerprint` leer + `probe`: jedes Zertifikat annehmen und nur merken. Sonst nur das bestätigte.
    pub fn new(host: &str, port: u16, fingerprint: &str, probe: bool, token: Option<String>) -> Result<Api, DedError> {
        let provider = Arc::new(rustls::crypto::ring::default_provider());
        let seen = Arc::new(Mutex::new(None));
        let mismatch = Arc::new(AtomicBool::new(false));
        let verifier = PinVerifier { expected: fingerprint.to_string(), probe, seen: seen.clone(), mismatch: mismatch.clone(), algs: provider.signature_verification_algorithms };
        let cfg = rustls::ClientConfig::builder_with_provider(provider)
            .with_safe_default_protocol_versions()
            .map_err(|e| DedError::new("other", e.to_string()))?
            .dangerous()
            .with_custom_certificate_verifier(Arc::new(verifier))
            .with_no_client_auth();
        let agent = ureq::AgentBuilder::new()
            .tls_config(Arc::new(cfg))
            .timeout_connect(Duration::from_secs(5))
            .timeout_read(Duration::from_secs(30))
            .timeout_write(Duration::from_secs(30))
            .redirects(0)
            .build();
        Ok(Api { url: format!("https://{host}:{port}/api/v1"), port, agent, token: token.filter(|t| !t.is_empty()), seen, mismatch, expected: fingerprint.to_string() })
    }

    fn transport_err(&self, e: ureq::Transport) -> DedError {
        if self.mismatch.load(Ordering::SeqCst) {
            let seen = self.seen.lock().unwrap().clone().unwrap_or_default();
            return DedError::new("cert", format!("Das Zertifikat des Servers hat sich geändert (jetzt {seen}, bestätigt war {}). Verbindung verweigert.", self.expected));
        }
        DedError::new("net", format!("Keine Verbindung zum Server ({e}). Läuft er, und ist der Port {} erreichbar?", self.port))
    }

    fn status_err(code: u16, resp: ureq::Response) -> DedError {
        let mut txt = String::new();
        let _ = resp.into_reader().take(1024 * 1024).read_to_string(&mut txt);
        let body: Value = serde_json::from_str(&txt).unwrap_or(Value::Null);
        let ecode = body.get("errorCode").and_then(|v| v.as_str()).unwrap_or("").to_string();
        let emsg = body.get("errorMessage").and_then(|v| v.as_str()).unwrap_or("").to_string();
        if code == 401 || code == 403 {
            return DedError::new("auth", "Der Server lehnt das Token ab. Es ist ungültig oder hat keine Admin-Rechte.");
        }
        let text = if !emsg.is_empty() { emsg } else if !ecode.is_empty() { ecode.clone() } else { format!("HTTP {code}") };
        DedError::new("api", format!("Der Server meldet: {text}"))
    }

    fn post(&self, function: &str, data: Value) -> Result<ureq::Response, DedError> {
        let mut req = self.agent.post(&self.url).set("Content-Type", "application/json");
        if let Some(t) = &self.token {
            req = req.set("Authorization", &format!("Bearer {t}"));
        }
        match req.send_string(&json!({"function": function, "data": data}).to_string()) {
            Ok(r) => Ok(r),
            Err(ureq::Error::Status(code, r)) => Err(Self::status_err(code, r)),
            Err(ureq::Error::Transport(t)) => Err(self.transport_err(t)),
        }
    }

    /// Eine Funktion aufrufen; liefert das Feld `data` der Antwort (Null bei „kein Inhalt“).
    pub fn call(&self, function: &str, data: Value) -> Result<Value, DedError> {
        let resp = self.post(function, data)?;
        if resp.status() == 204 {
            return Ok(Value::Null);
        }
        let mut body = String::new();
        resp.into_reader().take(32 * 1024 * 1024).read_to_string(&mut body).map_err(|e| DedError::new("net", format!("Antwort nicht lesbar: {e}")))?;
        let v: Value = serde_json::from_str(&body).map_err(|_| DedError::new("api", "Die Antwort des Servers ist kein JSON."))?;
        // Fehler können auch mit Status 200 kommen
        if let Some(code) = v.get("errorCode").and_then(|c| c.as_str()) {
            let msg = v.get("errorMessage").and_then(|c| c.as_str()).unwrap_or(code);
            return Err(DedError::new("api", format!("Der Server meldet: {msg}")));
        }
        Ok(v.get("data").cloned().unwrap_or(v))
    }

    /// Spielstand in eine Datei laden (erst `.part`, nach Prüfung des Kopfs umbenannt).
    pub fn download(&self, save_name: &str, dest: &Path) -> Result<u64, DedError> {
        let resp = self.post("DownloadSaveGame", json!({"SaveName": save_name}))?;
        if resp.header("Content-Disposition").is_none() {
            // keine Datei: normale Fehlerantwort
            let mut body = String::new();
            let _ = resp.into_reader().take(1024 * 1024).read_to_string(&mut body);
            let v: Value = serde_json::from_str(&body).unwrap_or(Value::Null);
            let msg = v.get("errorMessage").or_else(|| v.get("errorCode")).and_then(|c| c.as_str()).unwrap_or("keine Datei erhalten");
            return Err(DedError::new("api", format!("Der Server meldet: {msg}")));
        }
        let want: Option<u64> = resp.header("Content-Length").and_then(|s| s.parse().ok());
        if let Some(d) = dest.parent() {
            std::fs::create_dir_all(d).map_err(|e| DedError::new("other", format!("Ordner nicht anlegbar: {e}")))?;
        }
        let part = dest.with_extension("sav.part");
        let res = (|| -> Result<u64, DedError> {
            let mut f = std::fs::File::create(&part).map_err(|e| DedError::new("other", format!("Datei nicht schreibbar: {e}")))?;
            let n = std::io::copy(&mut resp.into_reader().take(4 * 1024 * 1024 * 1024), &mut f).map_err(|e| DedError::new("net", format!("Download abgebrochen: {e}")))?;
            f.flush().ok();
            if want.map(|w| w != n).unwrap_or(false) {
                return Err(DedError::new("net", "Download unvollständig."));
            }
            let mut head = vec![0u8; 64 * 1024];
            let got = std::fs::File::open(&part).and_then(|mut h| h.read(&mut head)).unwrap_or(0);
            head.truncate(got);
            gw_core::save::peek_header(&head).map_err(|_| DedError::new("api", "Die Datei vom Server ist kein lesbarer Spielstand."))?;
            Ok(n)
        })();
        match res {
            Ok(n) => {
                std::fs::rename(&part, dest).map_err(|e| DedError::new("other", format!("Datei nicht ersetzbar: {e}")))?;
                Ok(n)
            }
            Err(e) => {
                let _ = std::fs::remove_file(&part);
                Err(e)
            }
        }
    }
}

// ---------------------------------------------------------------- Antworten auswerten

/// Feld unabhängig von Groß-/Kleinschreibung (Doku: PascalCase, der Server liefert je nach Version camelCase)
pub fn field<'a>(v: &'a Value, key: &str) -> Option<&'a Value> {
    v.as_object()?.iter().find(|(k, _)| k.eq_ignore_ascii_case(key)).map(|(_, v)| v)
}

#[derive(Debug, Clone, PartialEq)]
pub struct SaveRef {
    pub session: String,
    pub save_name: String,
    /// Speicherzeit in Sekunden seit 1970 (UTC), 0 wenn unbekannt
    pub when: i64,
    pub play: i64,
}

impl SaveRef {
    pub fn key(&self) -> String {
        format!("{}|{}|{}|{}", self.session, self.save_name, self.when, self.play)
    }
}

fn days_from_civil(y: i64, m: i64, d: i64) -> i64 {
    let y = if m <= 2 { y - 1 } else { y };
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = y - era * 400;
    let doy = (153 * (if m > 2 { m - 3 } else { m + 9 }) + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146097 + doe - 719468
}

/// „2024.07.31-21.38.35“, „2024-07-31T21:38:35Z“ u. ä.: die ersten sechs Zahlen sind Jahr bis Sekunde
pub fn parse_save_time(s: &str) -> i64 {
    let mut nums = vec![];
    let mut cur = String::new();
    for c in s.chars().chain(std::iter::once(' ')) {
        if c.is_ascii_digit() {
            cur.push(c);
        } else if !cur.is_empty() {
            nums.push(cur.parse::<i64>().unwrap_or(0));
            cur.clear();
            if nums.len() == 6 {
                break;
            }
        }
    }
    if nums.len() < 6 || nums[0] < 1970 || !(1..=12).contains(&nums[1]) || !(1..=31).contains(&nums[2]) {
        return 0;
    }
    days_from_civil(nums[0], nums[1], nums[2]) * 86400 + nums[3] * 3600 + nums[4] * 60 + nums[5]
}

pub fn parse_sessions(data: &Value) -> Vec<SaveRef> {
    let mut out = vec![];
    let Some(sessions) = field(data, "Sessions").and_then(|v| v.as_array()) else { return out };
    for s in sessions {
        let sname = field(s, "SessionName").and_then(|v| v.as_str()).unwrap_or("").to_string();
        let Some(headers) = field(s, "SaveHeaders").and_then(|v| v.as_array()) else { continue };
        for h in headers {
            let Some(name) = field(h, "SaveName").and_then(|v| v.as_str()).filter(|n| !n.is_empty()) else { continue };
            out.push(SaveRef {
                session: field(h, "SessionName").and_then(|v| v.as_str()).filter(|n| !n.is_empty()).map(String::from).unwrap_or_else(|| sname.clone()),
                save_name: name.to_string(),
                when: field(h, "SaveDateTime").and_then(|v| v.as_str()).map(parse_save_time).unwrap_or(0),
                play: field(h, "PlayDurationSeconds").and_then(|v| v.as_i64()).unwrap_or(0),
            });
        }
    }
    out
}

/// Der neueste Stand: nach Speicherzeit, bei Gleichstand (oder fehlender Zeit) nach Spielzeit
pub fn newest(list: &[SaveRef]) -> Option<&SaveRef> {
    list.iter().max_by_key(|s| (s.when, s.play))
}

fn safe_name(s: &str) -> String {
    let t: String = s.chars().map(|c| if c.is_alphanumeric() || matches!(c, '-' | '_' | ' ' | '.') { c } else { '_' }).collect();
    let t = t.trim().trim_matches('.').to_string();
    if t.is_empty() { "unbenannt".into() } else { t }
}

/// Ordner für geladene Stände
pub fn saves_dir(app_dir: &Path) -> PathBuf {
    app_dir.join("server-saves")
}

pub fn dest_path(app_dir: &Path, r: &SaveRef) -> PathBuf {
    let base = r.save_name.strip_suffix(".sav").unwrap_or(&r.save_name);
    saves_dir(app_dir).join(safe_name(&r.session)).join(format!("{}.sav", safe_name(base)))
}

fn server_summary(data: &Value) -> Value {
    let g = field(data, "ServerGameState").unwrap_or(data);
    let s = |k: &str| field(g, k).and_then(|v| v.as_str()).unwrap_or("").to_string();
    let n = |k: &str| field(g, k).and_then(|v| v.as_i64()).unwrap_or(0);
    let b = |k: &str| field(g, k).and_then(|v| v.as_bool()).unwrap_or(false);
    json!({
        "session": s("ActiveSessionName"), "players": n("NumConnectedPlayers"), "limit": n("PlayerLimit"), "tier": n("TechTier"),
        "phase": s("GamePhase"), "running": b("IsGameRunning"), "paused": b("IsGamePaused"), "seconds": n("TotalGameDuration"),
        "tick": field(g, "AverageTickRate").and_then(|v| v.as_f64()).unwrap_or(0.0)
    })
}

// ---------------------------------------------------------------- Abfrage

pub struct Outcome {
    pub server: Option<Value>,
    pub newest: Option<SaveRef>,
    pub sessions: usize,
    pub downloaded: Option<PathBuf>,
    pub health: Option<String>,
}

/// Einmal nachsehen. `download`: einen neueren Stand auch laden. Gibt den neuen `last_key` zurück, wenn geladen wurde.
pub fn poll_once(api: &Api, app_dir: &Path, last_key: &str, download: bool) -> Result<(Outcome, Option<String>), DedError> {
    let health = api.call("HealthCheck", json!({"ClientCustomData": ""})).ok().and_then(|v| field(&v, "Health").and_then(|h| h.as_str().map(String::from)));
    let server = api.call("QueryServerState", json!({})).ok().map(|v| server_summary(&v));
    let sessions = api.call("EnumerateSessions", json!({}))?;
    let list = parse_sessions(&sessions);
    let best = newest(&list).cloned();
    let mut out = Outcome { server, newest: best.clone(), sessions: list.len(), downloaded: None, health };
    let mut new_key = None;
    if let (true, Some(b)) = (download, best) {
        let dest = dest_path(app_dir, &b);
        if b.key() != last_key || !dest.exists() {
            api.download(&b.save_name, &dest)?;
            new_key = Some(b.key());
            out.downloaded = Some(dest);
        }
    }
    Ok((out, new_key))
}

// ---------------------------------------------------------------- Zustand und Hintergrund-Thread

#[derive(Serialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    /// off, wait, ok, error
    pub state: String,
    pub kind: String,
    pub message: String,
    pub at_ms: i64,
    pub server: Option<Value>,
    pub newest_name: String,
    pub newest_session: String,
    pub loaded_ms: i64,
}

pub struct DedState {
    cfg: Mutex<Config>,
    status: Mutex<Status>,
    wake: (Mutex<bool>, Condvar),
}

impl Default for DedState {
    fn default() -> Self {
        DedState { cfg: Mutex::new(Config::default()), status: Mutex::new(Status { state: "off".into(), ..Default::default() }), wake: (Mutex::new(false), Condvar::new()) }
    }
}

fn now_ms() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0)
}

fn app_dir(app: &AppHandle) -> Result<PathBuf, DedError> {
    app.path().app_data_dir().map_err(|e| DedError::new("other", e.to_string()))
}

fn wake(st: &DedState) {
    *st.wake.0.lock().unwrap() = true;
    st.wake.1.notify_all();
}

fn set_status(app: &AppHandle, st: &DedState, s: Status) {
    *st.status.lock().unwrap() = s.clone();
    let _ = app.emit("ded-status", s);
}

/// Thread für die regelmäßige Abfrage (einmal beim Start)
pub fn start(app: &AppHandle) {
    let app = app.clone();
    if let Ok(dir) = app_dir(&app) {
        let st = app.state::<DedState>();
        *st.cfg.lock().unwrap() = load_config(&dir);
        if st.cfg.lock().unwrap().on {
            st.status.lock().unwrap().state = "wait".into();
        }
    }
    std::thread::spawn(move || {
        let mut next = Instant::now() + Duration::from_secs(4);
        loop {
            let st = app.state::<DedState>();
            let forced = {
                let g = st.wake.0.lock().unwrap();
                let mut g = if *g { g } else { st.wake.1.wait_timeout(g, Duration::from_secs(2)).unwrap().0 };
                std::mem::take(&mut *g)
            };
            let cfg = st.cfg.lock().unwrap().clone();
            if !cfg.on {
                if st.status.lock().unwrap().state != "off" {
                    set_status(&app, &st, Status { state: "off".into(), ..Default::default() });
                }
                continue;
            }
            if !forced && Instant::now() < next {
                continue;
            }
            let every = Duration::from_secs(cfg.every_min.clamp(1, 24 * 60) as u64 * 60);
            let r = run_poll(&app, &st, &cfg);
            next = Instant::now() + if r { every } else { every.min(Duration::from_secs(60)) };
        }
    });
}

/// Eine Abfrage mit gespeicherten Einstellungen. Gibt zurück, ob sie klappte.
fn run_poll(app: &AppHandle, st: &DedState, cfg: &Config) -> bool {
    let fail = |kind: &str, msg: String| {
        let prev = st.status.lock().unwrap().clone();
        set_status(app, st, Status { state: "error".into(), kind: kind.into(), message: msg, at_ms: now_ms(), server: None, loaded_ms: prev.loaded_ms, newest_name: prev.newest_name, newest_session: prev.newest_session });
        false
    };
    let Ok(dir) = app_dir(app) else { return fail("other", "App-Ordner nicht gefunden".into()) };
    if cfg.host.is_empty() {
        return fail("config", "Adresse fehlt.".into());
    }
    if cfg.fingerprint.is_empty() {
        return fail("notrust", "Zertifikat noch nicht bestätigt. Unter Einstellungen „Verbindung testen“.".into());
    }
    let Some(token) = Secret::new(&dir).get() else { return fail("config", "Token fehlt.".into()) };
    let api = match Api::new(&cfg.host, cfg.port, &cfg.fingerprint, false, Some(token)) {
        Ok(a) => a,
        Err(e) => return fail(&e.kind, e.message),
    };
    match poll_once(&api, &dir, &cfg.last_key, true) {
        Ok((o, new_key)) => {
            let prev = st.status.lock().unwrap().clone();
            let mut loaded_ms = prev.loaded_ms;
            if let (Some(k), Some(path)) = (new_key, o.downloaded.clone()) {
                st.cfg.lock().unwrap().last_key = k.clone();
                let mut c = st.cfg.lock().unwrap().clone();
                c.last_key = k;
                let _ = save_config(&dir, &c);
                loaded_ms = now_ms();
                let session = o.newest.as_ref().map(|n| n.session.clone()).unwrap_or_default();
                // gleicher Weg wie ein neuer Autosave: die Oberfläche lädt den Pfad
                let _ = app.emit("save-changed", json!({"path": path.to_string_lossy(), "session": session}));
            }
            let n = o.newest.as_ref();
            set_status(app, st, Status {
                state: "ok".into(),
                at_ms: now_ms(),
                server: o.server,
                newest_name: n.map(|n| n.save_name.clone()).unwrap_or_default(),
                newest_session: n.map(|n| n.session.clone()).unwrap_or_default(),
                loaded_ms,
                ..Default::default()
            });
            true
        }
        Err(e) => fail(&e.kind, e.message),
    }
}

// ---------------------------------------------------------------- Tauri-Befehle

fn view(app: &AppHandle, st: &DedState) -> Result<Value, DedError> {
    let dir = app_dir(app)?;
    let c = st.cfg.lock().unwrap().clone();
    Ok(json!({
        "on": c.on, "host": c.host, "port": c.port, "everyMin": c.every_min, "fingerprint": c.fingerprint,
        "tokenSet": Secret::new(&dir).get().is_some(),
        "status": st.status.lock().unwrap().clone(),
    }))
}

/// Einstellungen lesen. Das Token wird nie zurückgegeben, nur ob eines gesetzt ist.
#[tauri::command]
pub fn ded_get(app: AppHandle, st: State<DedState>) -> Result<Value, DedError> {
    view(&app, &st)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SetArgs {
    pub on: bool,
    pub host: String,
    pub port: u16,
    pub every_min: u32,
    /// None: Token unverändert; Some(""): Token löschen
    pub token: Option<String>,
}

#[tauri::command]
pub fn ded_set(app: AppHandle, st: State<DedState>, args: SetArgs) -> Result<Value, DedError> {
    let dir = app_dir(&app)?;
    let host_in = args.host.trim();
    let (host, port) = if host_in.is_empty() && !args.on { (String::new(), args.port) } else { split_host_port(host_in, args.port).map_err(|m| DedError::new("config", m))? };
    if port == 0 {
        return Err(DedError::new("config", "Der Port muss zwischen 1 und 65535 liegen."));
    }
    if let Some(t) = &args.token {
        let sec = Secret::new(&dir);
        if t.trim().is_empty() {
            sec.clear();
        } else {
            sec.set(t.trim()).map_err(|m| DedError::new("other", m))?;
        }
    }
    {
        let mut c = st.cfg.lock().unwrap();
        // anderer Server: bestätigtes Zertifikat und gemerkten Stand verwerfen
        if c.host != host || c.port != port {
            c.fingerprint.clear();
            c.last_key.clear();
        }
        c.on = args.on;
        c.host = host;
        c.port = port;
        c.every_min = args.every_min.clamp(1, 24 * 60);
        save_config(&dir, &c).map_err(|m| DedError::new("other", m))?;
    }
    wake(&st);
    view(&app, &st)
}

/// Zum ersten Mal verbinden und den Fingerprint des Zertifikats holen. Es wird nichts Geheimes gesendet (HealthCheck, kein Token).
#[tauri::command]
pub async fn ded_probe(app: AppHandle, st: State<'_, DedState>) -> Result<Value, DedError> {
    let c = st.cfg.lock().unwrap().clone();
    let _ = app_dir(&app)?;
    if c.host.is_empty() {
        return Err(DedError::new("config", "Bitte zuerst die Adresse eintragen."));
    }
    tauri::async_runtime::spawn_blocking(move || {
        let api = Api::new(&c.host, c.port, "", true, None)?;
        let r = api.call("HealthCheck", json!({"ClientCustomData": ""}));
        let seen = api.seen.lock().unwrap().clone();
        match seen {
            Some(fp) => Ok(json!({"fingerprint": fp, "same": !c.fingerprint.is_empty() && norm_fp(&c.fingerprint) == norm_fp(&fp), "health": r.ok().and_then(|v| field(&v, "Health").and_then(|h| h.as_str().map(String::from)))})),
            None => Err(r.err().unwrap_or_else(|| DedError::new("net", "Keine Verbindung zum Server."))),
        }
    })
    .await
    .map_err(|e| DedError::new("other", e.to_string()))?
}

/// Den angezeigten Fingerprint bestätigen (leer: vergessen)
#[tauri::command]
pub fn ded_trust(app: AppHandle, st: State<DedState>, fingerprint: String) -> Result<Value, DedError> {
    let dir = app_dir(&app)?;
    let fp = norm_fp(&fingerprint);
    if !fingerprint.is_empty() && fp.len() != 64 {
        return Err(DedError::new("config", "Ungültiger Fingerprint."));
    }
    {
        let mut c = st.cfg.lock().unwrap();
        c.fingerprint = if fp.is_empty() { String::new() } else { fingerprint_pretty(&fp) };
        save_config(&dir, &c).map_err(|m| DedError::new("other", m))?;
    }
    wake(&st);
    view(&app, &st)
}

fn fingerprint_pretty(hex: &str) -> String {
    hex.as_bytes().chunks(2).map(|c| String::from_utf8_lossy(c).to_uppercase()).collect::<Vec<_>>().join(":")
}

/// Verbindung prüfen: Zertifikat, Token und Admin-Rechte (EnumerateSessions), Serverzustand. Lädt nichts.
#[tauri::command]
pub async fn ded_test(app: AppHandle, st: State<'_, DedState>) -> Result<Value, DedError> {
    let dir = app_dir(&app)?;
    let c = st.cfg.lock().unwrap().clone();
    if c.host.is_empty() {
        return Err(DedError::new("config", "Bitte zuerst die Adresse eintragen."));
    }
    if c.fingerprint.is_empty() {
        return Err(DedError::new("notrust", "Das Zertifikat ist noch nicht bestätigt."));
    }
    let token = Secret::new(&dir).get().ok_or_else(|| DedError::new("config", "Bitte zuerst das Token eintragen."))?;
    tauri::async_runtime::spawn_blocking(move || {
        let api = Api::new(&c.host, c.port, &c.fingerprint, false, Some(token))?;
        let (o, _) = poll_once(&api, &dir, &c.last_key, false)?;
        Ok(json!({
            "health": o.health, "server": o.server, "sessions": o.sessions,
            "newest": o.newest.map(|n| json!({"session": n.session, "name": n.save_name, "savedSec": n.when, "playSeconds": n.play})),
        }))
    })
    .await
    .map_err(|e| DedError::new("other", e.to_string()))?
}

/// Sofort nachsehen, ohne den Abstand abzuwarten
#[tauri::command]
pub fn ded_check_now(st: State<DedState>) {
    wake(&st);
}

/// Liegt der Ordner im Download-Ordner? Dann meldet die Abfrage neue Stände selbst, der Ordner-Wächter bleibt aus (kein doppeltes Laden).
pub fn is_download_dir(app: &AppHandle, folder: &Path) -> bool {
    let Ok(dir) = app_dir(app) else { return false };
    let root = saves_dir(&dir);
    let root = root.canonicalize().unwrap_or(root);
    let f = folder.canonicalize().unwrap_or(folder.to_path_buf());
    f.starts_with(root)
}

/// Ordner der geladenen Stände, damit sie in der Liste der Spielstände auftauchen
pub fn download_root(app: &AppHandle) -> Option<PathBuf> {
    app_dir(app).ok().map(|d| saves_dir(&d))
}

// ---------------------------------------------------------------- Tests

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{BufRead, BufReader};
    use std::net::TcpListener;

    const TOKEN: &str = "test-token-123";

    fn sample_save() -> Option<Vec<u8>> {
        let p = std::env::var("GW_TEST_SAVE").ok().map(PathBuf::from).or_else(|| {
            let root = PathBuf::from(std::env::var("LOCALAPPDATA").ok()?).join("FactoryGame/Saved/SaveGames");
            let mut best: Option<(u64, PathBuf)> = None;
            for d in std::fs::read_dir(root).ok()?.flatten() {
                for f in std::fs::read_dir(d.path()).ok()?.flatten() {
                    let p = f.path();
                    if p.extension().map(|e| e == "sav").unwrap_or(false) {
                        let n = f.metadata().ok()?.len();
                        if best.as_ref().map(|b| n < b.0).unwrap_or(true) {
                            best = Some((n, p));
                        }
                    }
                }
            }
            best.map(|b| b.1)
        })?;
        std::fs::read(p).ok()
    }

    /// Selbst signiertes Zertifikat; liefert (DER, Fingerprint, ServerConfig)
    fn make_cert(name: &str) -> (Vec<u8>, String, Arc<rustls::ServerConfig>) {
        let ck = rcgen::generate_simple_self_signed(vec![name.to_string()]).unwrap();
        let der = ck.cert.der().to_vec();
        let key = rustls::pki_types::PrivateKeyDer::try_from(ck.key_pair.serialize_der()).unwrap();
        let provider = Arc::new(rustls::crypto::ring::default_provider());
        let cfg = rustls::ServerConfig::builder_with_provider(provider)
            .with_safe_default_protocol_versions()
            .unwrap()
            .with_no_client_auth()
            .with_single_cert(vec![rustls::pki_types::CertificateDer::from(der.clone())], key)
            .unwrap();
        let fp = fingerprint_of(&der);
        (der, fp, Arc::new(cfg))
    }

    /// Kleiner HTTPS-Server wie der Dedicated Server. Gibt den Port zurück.
    fn serve(cfg: Arc<rustls::ServerConfig>, save: Option<Vec<u8>>, sessions: Value) -> u16 {
        let l = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = l.local_addr().unwrap().port();
        std::thread::spawn(move || {
            for s in l.incoming() {
                let Ok(tcp) = s else { continue };
                let (cfg, save, sessions) = (cfg.clone(), save.clone(), sessions.clone());
                std::thread::spawn(move || {
                    let Ok(conn) = rustls::ServerConnection::new(cfg) else { return };
                    let mut tls = rustls::StreamOwned::new(conn, tcp);
                    let mut rd = BufReader::new(&mut tls);
                    let mut line = String::new();
                    let (mut len, mut auth) = (0usize, String::new());
                    loop {
                        line.clear();
                        if rd.read_line(&mut line).unwrap_or(0) == 0 {
                            return;
                        }
                        let l = line.trim_end().to_string();
                        if l.is_empty() {
                            break;
                        }
                        let low = l.to_ascii_lowercase();
                        if let Some(v) = low.strip_prefix("content-length:") {
                            len = v.trim().parse().unwrap_or(0);
                        }
                        if low.starts_with("authorization:") {
                            auth = l[14..].trim().to_string();
                        }
                    }
                    let mut body = vec![0u8; len];
                    if rd.read_exact(&mut body).is_err() {
                        return;
                    }
                    drop(rd);
                    let req: Value = serde_json::from_slice(&body).unwrap_or(Value::Null);
                    let f = req["function"].as_str().unwrap_or("");
                    let authed = auth == format!("Bearer {TOKEN}");
                    let json_resp = |code: u16, v: Value| {
                        let b = v.to_string();
                        format!("HTTP/1.1 {code} X\r\nContent-Type: application/json; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{b}", b.len()).into_bytes()
                    };
                    let out: Vec<u8> = match f {
                        "HealthCheck" => json_resp(200, json!({"data": {"health": "healthy", "serverCustomData": ""}})),
                        _ if !authed => json_resp(401, json!({"errorCode": "insufficient_scope", "errorMessage": "Token fehlt"})),
                        "QueryServerState" => json_resp(200, json!({"data": {"serverGameState": {"activeSessionName": "Welt", "numConnectedPlayers": 2, "playerLimit": 4, "techTier": 5,
                            "activeSchematic": "x", "gamePhase": "p", "isGameRunning": true, "totalGameDuration": 3600, "isGamePaused": false, "averageTickRate": 29.5, "autoLoadSessionName": "Welt"}}})),
                        "EnumerateSessions" => json_resp(200, json!({"data": sessions})),
                        "DownloadSaveGame" => match &save {
                            Some(b) if req["data"]["SaveName"] == "Welt_autosave_1" => {
                                let mut o = format!("HTTP/1.1 200 OK\r\nContent-Type: application/octet-stream\r\nContent-Disposition: attachment; filename=\"x.sav\"\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", b.len()).into_bytes();
                                o.extend_from_slice(b);
                                o
                            }
                            _ => json_resp(404, json!({"errorCode": "file_not_found", "errorMessage": "nicht da"})),
                        },
                        _ => json_resp(404, json!({"errorCode": "function_not_found"})),
                    };
                    let _ = tls.write_all(&out);
                    let _ = tls.flush();
                    tls.conn.send_close_notify();
                    let _ = tls.flush();
                });
            }
        });
        port
    }

    fn sessions_json() -> Value {
        json!({"sessions": [
            {"sessionName": "Welt", "saveHeaders": [
                {"saveName": "Welt_autosave_0", "sessionName": "Welt", "saveDateTime": "2026.12.10-18.00.00", "playDurationSeconds": 1000},
                {"saveName": "Welt_autosave_1", "sessionName": "Welt", "saveDateTime": "2026.12.10-19.30.00", "playDurationSeconds": 1500},
                {"saveName": "Welt_autosave_2", "sessionName": "Welt", "saveDateTime": "2026.12.09-09.00.00", "playDurationSeconds": 500}]},
            {"sessionName": "Alt", "saveHeaders": [
                {"saveName": "Alt_autosave_0", "sessionName": "Alt", "saveDateTime": "2026.11.01-10.00.00", "playDurationSeconds": 9000}]}],
            "currentSessionIndex": 0})
    }

    fn tmp(tag: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("gw-ded-test-{tag}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn newest_save_is_chosen_by_time_not_order_or_playtime() {
        let list = parse_sessions(&sessions_json());
        assert_eq!(list.len(), 4);
        let n = newest(&list).unwrap();
        assert_eq!(n.save_name, "Welt_autosave_1");
        assert_eq!(n.session, "Welt");
        // PascalCase wie in der Doku
        let pascal = json!({"Sessions": [{"SessionName": "A", "SaveHeaders": [{"SaveName": "a1", "SaveDateTime": "2026-12-10T10:00:00Z", "PlayDurationSeconds": 5}, {"SaveName": "a2", "SaveDateTime": "2026-12-10T11:00:00Z", "PlayDurationSeconds": 4}]}]});
        assert_eq!(newest(&parse_sessions(&pascal)).unwrap().save_name, "a2");
        // ohne Zeit entscheidet die Spielzeit
        let nt = json!({"Sessions": [{"SessionName": "A", "SaveHeaders": [{"SaveName": "a1", "PlayDurationSeconds": 5}, {"SaveName": "a2", "PlayDurationSeconds": 9}]}]});
        assert_eq!(newest(&parse_sessions(&nt)).unwrap().save_name, "a2");
        assert!(newest(&parse_sessions(&json!({}))).is_none());
    }

    #[test]
    fn save_time_parsing() {
        assert_eq!(parse_save_time("1970.01.02-00.00.01"), 86401);
        assert_eq!(parse_save_time("2026-12-10T19:30:00Z"), parse_save_time("2026.12.10-19.30.00"));
        assert!(parse_save_time("2026.12.10-19.30.00") > parse_save_time("2026.12.10-18.00.00"));
        assert_eq!(parse_save_time("kaputt"), 0);
    }

    #[test]
    fn fingerprint_and_host_helpers() {
        assert_eq!(norm_fp("AB:cd: 01"), "abcd01");
        let fp = fingerprint_of(b"abc");
        assert_eq!(fp, "BA:78:16:BF:8F:01:CF:EA:41:41:40:DE:5D:AE:22:23:B0:03:61:A3:96:17:7A:9C:B4:10:FF:61:F2:00:15:AD");
        assert_eq!(split_host_port("192.168.0.10:7778", 7777).unwrap(), ("192.168.0.10".into(), 7778));
        assert_eq!(split_host_port("https://srv.example/", 7777).unwrap(), ("srv.example".into(), 7777));
        assert!(split_host_port("a/b", 7777).is_err());
        assert!(split_host_port("a@b", 7777).is_err());
        assert!(split_host_port("", 7777).is_err());
        let r = SaveRef { session: "../x".into(), save_name: "..".into(), when: 0, play: 0 };
        let p = dest_path(Path::new("/app"), &r);
        assert!(p.starts_with("/app/server-saves"), "{p:?}");
        assert!(!p.to_string_lossy().contains(".."), "{p:?}");
    }

    #[test]
    fn pinned_fingerprint_connects_and_token_works() {
        let (_, fp, cfg) = make_cert("localhost");
        let port = serve(cfg, None, sessions_json());
        let api = Api::new("127.0.0.1", port, &fp, false, Some(TOKEN.into())).unwrap();
        let h = api.call("HealthCheck", json!({})).unwrap();
        assert_eq!(field(&h, "Health").unwrap(), "healthy");
        let (o, key) = poll_once(&api, &tmp("pin"), "", false).unwrap();
        assert!(key.is_none());
        assert_eq!(o.sessions, 4);
        assert_eq!(o.newest.unwrap().save_name, "Welt_autosave_1");
        let s = o.server.unwrap();
        assert_eq!(s["players"], 2);
        assert_eq!(s["tier"], 5);
        // Schreibweise des Fingerprints egal
        let api2 = Api::new("127.0.0.1", port, &norm_fp(&fp), false, Some(TOKEN.into())).unwrap();
        assert!(api2.call("HealthCheck", json!({})).is_ok());
    }

    fn der(tag: u8, content: &[u8]) -> Vec<u8> {
        let n = content.len();
        let mut o = vec![tag];
        if n < 0x80 {
            o.push(n as u8);
        } else if n < 0x100 {
            o.extend([0x81, n as u8]);
        } else {
            o.extend([0x82, (n >> 8) as u8, n as u8]);
        }
        o.extend_from_slice(content);
        o
    }

    /// Selbst signiertes X.509-Zertifikat der Version 1 (ohne Versionsfeld und Erweiterungen), wie es der Dedicated Server nutzt.
    fn make_v1_cert() -> (Vec<u8>, Vec<u8>, String, Arc<rustls::ServerConfig>) {
        let kp = rcgen::KeyPair::generate().unwrap();
        let spki = kp.public_key_der();
        let key = rustls::pki_types::PrivateKeyDer::try_from(kp.serialize_der()).unwrap();
        let skey = rustls::crypto::ring::sign::any_supported_type(&key).unwrap();
        let alg = der(0x30, &der(0x06, &[0x2a, 0x86, 0x48, 0xce, 0x3d, 0x04, 0x03, 0x02])); // ecdsa-with-SHA256
        let name = der(0x30, &der(0x31, &der(0x30, &[der(0x06, &[0x55, 0x04, 0x03]), der(0x0c, b"FactoryGame")].concat())));
        let validity = der(0x30, &[der(0x17, b"250101000000Z"), der(0x17, b"491231235959Z")].concat());
        let tbs = der(0x30, &[der(0x02, &[0x01]), alg.clone(), name.clone(), validity, name, spki.clone()].concat());
        let sig = skey.choose_scheme(&[rustls::SignatureScheme::ECDSA_NISTP256_SHA256]).unwrap().sign(&tbs).unwrap();
        let cert = der(0x30, &[tbs, alg, der(0x03, &[&[0u8][..], &sig[..]].concat())].concat());
        let ck = rustls::sign::CertifiedKey::new(vec![rustls::pki_types::CertificateDer::from(cert.clone())], skey);
        let provider = Arc::new(rustls::crypto::ring::default_provider());
        let cfg = rustls::ServerConfig::builder_with_provider(provider)
            .with_safe_default_protocol_versions()
            .unwrap()
            .with_no_client_auth()
            .with_cert_resolver(Arc::new(rustls::sign::SingleCertAndKey::from(ck)));
        let fp = fingerprint_of(&cert);
        (cert, spki, fp, Arc::new(cfg))
    }

    #[test]
    fn spki_of_reads_v1_and_v3_certificates() {
        let (cert, spki, _, _) = make_v1_cert();
        assert_eq!(spki_of(&cert), Some(&spki[..]));
        let ck = rcgen::generate_simple_self_signed(vec!["localhost".into()]).unwrap();
        assert_eq!(spki_of(ck.cert.der()), Some(&ck.key_pair.public_key_der()[..]));
        assert_eq!(spki_of(b"\x30\x03\x02\x01"), None);
        assert_eq!(spki_of(&[]), None);
    }

    #[test]
    fn v1_certificate_of_dedicated_server_connects() {
        let (_, _, fp, cfg) = make_v1_cert();
        let port = serve(cfg, None, sessions_json());
        // erstes Verbinden: Fingerprint holen
        let probe = Api::new("127.0.0.1", port, "", true, None).unwrap();
        let h = probe.call("HealthCheck", json!({})).unwrap();
        assert_eq!(field(&h, "Health").unwrap(), "healthy");
        assert_eq!(probe.seen.lock().unwrap().clone().unwrap(), fp);
        // danach mit bestätigtem Fingerprint und Token
        let api = Api::new("127.0.0.1", port, &fp, false, Some(TOKEN.into())).unwrap();
        let (o, _) = poll_once(&api, &tmp("v1"), "", false).unwrap();
        assert_eq!(o.sessions, 4);
        assert_eq!(o.server.unwrap()["tier"], 5);
    }

    #[test]
    fn wrong_token_is_rejected_as_auth_error() {
        let (_, fp, cfg) = make_cert("localhost");
        let port = serve(cfg, None, sessions_json());
        let api = Api::new("127.0.0.1", port, &fp, false, Some("falsch".into())).unwrap();
        let e = poll_once(&api, &tmp("auth"), "", false).err().unwrap();
        assert_eq!(e.kind, "auth", "{e}");
        let none = Api::new("127.0.0.1", port, &fp, false, None).unwrap();
        assert_eq!(none.call("EnumerateSessions", json!({})).err().unwrap().kind, "auth");
    }

    #[test]
    fn changed_certificate_is_refused_before_any_request() {
        let (_, fp_old, _) = make_cert("localhost");
        let (_, fp_new, cfg_new) = make_cert("localhost");
        assert_ne!(fp_old, fp_new);
        let port = serve(cfg_new, None, sessions_json());
        let api = Api::new("127.0.0.1", port, &fp_old, false, Some(TOKEN.into())).unwrap();
        let e = api.call("EnumerateSessions", json!({})).err().unwrap();
        assert_eq!(e.kind, "cert", "{e}");
        assert_eq!(api.seen.lock().unwrap().clone().unwrap(), fp_new);
        // ohne bestätigten Fingerprint und ohne Probe wird auch nichts angenommen
        let blank = Api::new("127.0.0.1", port, "", false, Some(TOKEN.into())).unwrap();
        assert_eq!(blank.call("HealthCheck", json!({})).err().unwrap().kind, "cert");
    }

    #[test]
    fn probe_reports_fingerprint_without_token() {
        let (der, fp, cfg) = make_cert("localhost");
        let port = serve(cfg, None, sessions_json());
        let api = Api::new("127.0.0.1", port, "", true, None).unwrap();
        api.call("HealthCheck", json!({})).unwrap();
        let seen = api.seen.lock().unwrap().clone().unwrap();
        assert_eq!(seen, fp);
        assert_eq!(seen, fingerprint_of(&der));
        assert_eq!(seen.len(), 95); // 32 Bytes mit Doppelpunkten
    }

    #[test]
    fn unreachable_server_is_a_net_error() {
        let l = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = l.local_addr().unwrap().port();
        drop(l);
        let api = Api::new("127.0.0.1", port, "AA", false, Some(TOKEN.into())).unwrap();
        assert_eq!(api.call("HealthCheck", json!({})).err().unwrap().kind, "net");
    }

    #[test]
    fn download_only_when_newer() {
        let Some(save) = sample_save() else {
            eprintln!("übersprungen: kein Spielstand gefunden (GW_TEST_SAVE setzen)");
            return;
        };
        let (_, fp, cfg) = make_cert("localhost");
        let port = serve(cfg, Some(save.clone()), sessions_json());
        let dir = tmp("dl");
        let api = Api::new("127.0.0.1", port, &fp, false, Some(TOKEN.into())).unwrap();
        let (o, key) = poll_once(&api, &dir, "", true).unwrap();
        let dest = o.downloaded.expect("geladen");
        assert_eq!(std::fs::read(&dest).unwrap(), save);
        assert!(dest.starts_with(saves_dir(&dir)));
        assert!(!dest.with_extension("sav.part").exists());
        let key = key.unwrap();
        // gleicher Stand: nichts laden
        let (o2, k2) = poll_once(&api, &dir, &key, true).unwrap();
        assert!(o2.downloaded.is_none() && k2.is_none());
        // Datei weg: erneut laden
        std::fs::remove_file(&dest).unwrap();
        assert!(poll_once(&api, &dir, &key, true).unwrap().0.downloaded.is_some());
    }

    #[test]
    fn download_error_response_and_garbage_are_not_kept() {
        let (_, fp, cfg) = make_cert("localhost");
        // Server ohne Datei: 404 file_not_found
        let port = serve(cfg, None, sessions_json());
        let dir = tmp("dl404");
        let api = Api::new("127.0.0.1", port, &fp, false, Some(TOKEN.into())).unwrap();
        let e = poll_once(&api, &dir, "", true).err().unwrap();
        assert_eq!(e.kind, "api", "{e}");
        assert!(e.message.contains("nicht da"));
        // Datei, die kein Spielstand ist
        let (_, fp2, cfg2) = make_cert("localhost");
        let port2 = serve(cfg2, Some(b"das ist kein Spielstand".to_vec()), sessions_json());
        let api2 = Api::new("127.0.0.1", port2, &fp2, false, Some(TOKEN.into())).unwrap();
        let e2 = poll_once(&api2, &dir, "", true).err().unwrap();
        assert_eq!(e2.kind, "api", "{e2}");
        let left: Vec<_> = walk(&saves_dir(&dir));
        assert!(left.is_empty(), "Reste: {left:?}");
    }

    fn walk(d: &Path) -> Vec<PathBuf> {
        let mut v = vec![];
        if let Ok(rd) = std::fs::read_dir(d) {
            for e in rd.flatten() {
                if e.path().is_dir() { v.extend(walk(&e.path())); } else { v.push(e.path()); }
            }
        }
        v
    }

    #[cfg(windows)]
    #[test]
    fn token_roundtrip_in_credential_manager() {
        let s = Secret { user: format!("test-{}", std::process::id()), dir: tmp("sec") };
        assert!(s.get().is_none());
        s.set("geheim-123").unwrap();
        assert_eq!(s.get().as_deref(), Some("geheim-123"));
        s.clear();
        assert!(s.get().is_none());
    }

    #[test]
    fn config_roundtrip_has_no_token() {
        let d = tmp("cfg");
        let c = Config { on: true, host: "h".into(), port: 7778, every_min: 3, fingerprint: "AA".into(), last_key: "k".into() };
        save_config(&d, &c).unwrap();
        let txt = std::fs::read_to_string(config_path(&d)).unwrap();
        assert!(!txt.to_lowercase().contains("token"));
        let l = load_config(&d);
        assert_eq!((l.on, l.port, l.every_min, l.host.as_str()), (true, 7778, 3, "h"));
        assert_eq!(load_config(&tmp("none")).port, 7777);
    }
}
