//! Live-Daten vom Mod „Ficsit Remote Monitoring“ (FRM).
//! Der Mod stellt im Spiel einen kleinen Webserver bereit (Standard http://localhost:8080) mit JSON-Endpunkten wie /getPower.
//! Die Abfrage läuft hier in Rust, damit die Oberfläche keine fremden Adressen aufrufen muss.

use std::io::Read;
use std::sync::Mutex;
use std::time::Duration;

/// Zuletzt erreichbarer Mod-Server; die Icons fallen darauf zurück, wenn kein Icon-Ordner gefunden wird.
pub struct FrmState {
    pub base: Mutex<Option<(String, Option<String>)>>,
}

/// Nur http://host[:port], ohne Pfad
pub fn clean_base(base: &str) -> Result<String, String> {
    let b = base.trim().trim_end_matches('/');
    let b = if b.contains("://") { b.to_string() } else { format!("http://{b}") };
    if !b.starts_with("http://") {
        return Err("Nur http:// wird unterstützt (der Mod-Webserver kennt kein https)".into());
    }
    let rest = &b["http://".len()..];
    if rest.is_empty() || rest.contains('/') || rest.contains('?') || rest.contains('#') || rest.contains('@') {
        return Err("Adresse bitte als Host und Port angeben, z. B. localhost:8080".into());
    }
    Ok(b)
}

fn agent() -> ureq::Agent {
    ureq::AgentBuilder::new().timeout_connect(Duration::from_millis(1500)).timeout(Duration::from_secs(6)).build()
}

pub fn get_bytes(base: &str, path: &str, token: Option<&str>, limit: u64) -> Result<Vec<u8>, String> {
    let url = format!("{base}{path}");
    let mut req = agent().get(&url);
    if let Some(t) = token.filter(|t| !t.is_empty()) {
        req = req.set("X-FRM-Authorization", t);
    }
    match req.call() {
        Ok(resp) => {
            let mut buf = vec![];
            resp.into_reader().take(limit).read_to_end(&mut buf).map_err(|e| e.to_string())?;
            Ok(buf)
        }
        Err(ureq::Error::Status(code, _)) => Err(format!("Der Mod-Server antwortet mit Fehler {code}")),
        Err(ureq::Error::Transport(_)) => Err(format!("Keine Verbindung zu {base}. Läuft das Spiel mit dem Mod, und ist der Webserver an (/frm http start)?")),
    }
}

/// Einen Lese-Endpunkt abfragen, z. B. /getPower. Liefert den JSON-Text.
#[tauri::command]
pub async fn frm_get(state: tauri::State<'_, FrmState>, base: String, path: String, token: Option<String>) -> Result<String, String> {
    let base = clean_base(&base)?;
    let ok_path = path.starts_with("/get") && path.len() < 40 && path[1..].chars().all(|c| c.is_ascii_alphanumeric());
    if !ok_path {
        return Err("Unbekannter Endpunkt".into());
    }
    let (b2, t2) = (base.clone(), token.clone());
    let bytes = tauri::async_runtime::spawn_blocking(move || get_bytes(&b2, &path, t2.as_deref(), 64 * 1024 * 1024))
        .await
        .map_err(|e| e.to_string())??;
    *state.base.lock().unwrap() = Some((base, token));
    String::from_utf8(bytes).map_err(|_| "Antwort ist kein Text".to_string())
}
