//! Spiel-Icons von eurem eigenen Rechner. Die App liefert selbst keine Icons mit.
//! Quellen, in dieser Reihenfolge:
//! 1. ein Ordner mit Bildern, die nach dem Klassennamen (Desc_IronPlate_C.png) oder dem englischen Namen (Iron Plate.png)
//!    heißen; welche Datei zu welcher Ware gehört, entscheidet die Oberfläche (icons.js) anhand der Liste `names`,
//!    etwa der Icons-Ordner, den Ficsit Remote Monitoring beim ersten Spielstart anlegt;
//! 2. der Webserver von Ficsit Remote Monitoring (http://localhost:8080/Icons/<Klasse>.png).
//! Die Oberfläche lädt Icons über das eigene Schema gwicon://localhost/<Klasse>.

use crate::frm::{get_bytes, FrmState};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::http::{header, Response, StatusCode};
use tauri::{Manager, Runtime, UriSchemeContext, UriSchemeResponder};

#[derive(Default)]
pub struct IconState {
    dir: Mutex<Option<PathBuf>>,
    files: Mutex<HashMap<String, PathBuf>>,
    /// vom Mod geholte Icons; None = dort nicht vorhanden
    cache: Mutex<HashMap<String, Option<Vec<u8>>>>,
}

const MOD_ICONS: [&str; 5] = ["FactoryGame", "Mods", "FicsitRemoteMonitoring", "Icons", ""];

fn mod_icons(game: &Path) -> PathBuf {
    MOD_ICONS.iter().filter(|s| !s.is_empty()).fold(game.to_path_buf(), |p, s| p.join(s))
}

/// Steam-Bibliotheken aus libraryfolders.vdf
fn steam_libraries(steam: &Path) -> Vec<PathBuf> {
    let mut v = vec![steam.to_path_buf()];
    if let Ok(txt) = std::fs::read_to_string(steam.join("steamapps").join("libraryfolders.vdf")) {
        for line in txt.lines() {
            let t = line.trim();
            if let Some(rest) = t.strip_prefix("\"path\"") {
                let p = rest.trim().trim_matches('"').replace("\\\\", "\\");
                if !p.is_empty() {
                    v.push(PathBuf::from(p));
                }
            }
        }
    }
    v
}

/// Epic-Manifeste: `InstallLocation` des Eintrags „Satisfactory“
fn epic_games() -> Vec<PathBuf> {
    let mut out = vec![];
    let base = std::env::var("ProgramData").map(PathBuf::from).unwrap_or_else(|_| PathBuf::from("C:\\ProgramData"));
    let dir = base.join("Epic").join("EpicGamesLauncher").join("Data").join("Manifests");
    let Ok(rd) = std::fs::read_dir(dir) else { return out };
    for e in rd.flatten() {
        let p = e.path();
        if p.extension().map(|x| x.eq_ignore_ascii_case("item")).unwrap_or(false) {
            let Some(v) = std::fs::read(&p).ok().and_then(|b| serde_json::from_slice::<serde_json::Value>(&b).ok()) else { continue };
            let is_sf = |k: &str| v[k].as_str().map(|s| s.starts_with("Satisfactory")).unwrap_or(false);
            if is_sf("DisplayName") || is_sf("AppName") || is_sf("CatalogNamespace") {
                if let Some(l) = v["InstallLocation"].as_str().filter(|l| !l.is_empty()) {
                    out.push(PathBuf::from(l));
                }
            }
        }
    }
    out
}

/// Übliche Spielordner (Steam-Bibliotheken, Epic-Manifeste und -Standardorte), nur vorhandene
pub fn game_dirs() -> Vec<PathBuf> {
    let mut games: Vec<PathBuf> = epic_games();
    let mut steams: Vec<PathBuf> = vec![];
    for var in ["ProgramFiles(x86)", "ProgramFiles"] {
        if let Ok(pf) = std::env::var(var) {
            steams.push(PathBuf::from(&pf).join("Steam"));
            games.push(PathBuf::from(&pf).join("Epic Games").join("Satisfactory"));
            games.push(PathBuf::from(&pf).join("Epic Games").join("SatisfactoryExperimental"));
        }
    }
    // manche Epic-Installationen liegen im Benutzerordner
    if let Ok(up) = std::env::var("USERPROFILE") {
        games.push(PathBuf::from(&up).join("Epic Games").join("Satisfactory"));
        games.push(PathBuf::from(&up).join("Epic Games").join("SatisfactoryExperimental"));
    }
    for d in ['C', 'D', 'E', 'F', 'G'] {
        steams.push(PathBuf::from(format!("{d}:\\SteamLibrary")));
        steams.push(PathBuf::from(format!("{d}:\\Steam")));
        games.push(PathBuf::from(format!("{d}:\\Epic Games\\Satisfactory")));
        games.push(PathBuf::from(format!("{d}:\\Games\\Satisfactory")));
    }
    if let Ok(home) = std::env::var("HOME") {
        steams.push(PathBuf::from(&home).join(".steam/steam"));
        steams.push(PathBuf::from(&home).join(".local/share/Steam"));
    }
    for s in steams {
        for lib in steam_libraries(&s) {
            games.push(lib.join("steamapps").join("common").join("Satisfactory"));
        }
    }
    let mut seen = std::collections::HashSet::new();
    games.into_iter().filter(|p| p.is_dir() && seen.insert(p.clone())).collect()
}

/// Mögliche Icons-Ordner des Mods in üblichen Installationen
pub fn candidates() -> Vec<PathBuf> {
    let mut seen = std::collections::HashSet::new();
    game_dirs().into_iter().map(|g| mod_icons(&g)).filter(|p| p.is_dir() && seen.insert(p.clone())).collect()
}

/// Dateiname ohne Endung, vereinheitlicht: „Desc_IronPlate_C_256“, „desc-ironplate-c“ und „Iron Plate“ werden zu
/// `desc_ironplate_c` und `iron_plate`. Nur Zeichen, die auch `protocol` durchlässt.
fn stem_key(stem: &str) -> String {
    let mut s = String::with_capacity(stem.len());
    for c in stem.chars() {
        if c.is_ascii_alphanumeric() {
            s.push(c.to_ascii_lowercase());
        } else if !s.is_empty() && !s.ends_with('_') {
            s.push('_');
        }
    }
    let mut t = s.trim_end_matches('_');
    for size in ["_64", "_128", "_256", "_512", "_1024"] {
        t = t.strip_suffix(size).unwrap_or(t);
    }
    t.to_string()
}

fn scan(dir: &Path, depth: u32, out: &mut HashMap<String, PathBuf>) {
    let Ok(rd) = std::fs::read_dir(dir) else { return };
    for e in rd.flatten() {
        let p = e.path();
        if p.is_dir() {
            if depth > 0 {
                scan(&p, depth - 1, out);
            }
            continue;
        }
        let ext = p.extension().map(|x| x.to_string_lossy().to_ascii_lowercase()).unwrap_or_default();
        if !matches!(ext.as_str(), "png" | "webp" | "jpg" | "jpeg") {
            continue;
        }
        if let Some(stem) = p.file_stem() {
            let s = stem_key(&stem.to_string_lossy());
            if !s.is_empty() {
                out.entry(s).or_insert(p);
            }
        }
    }
}

fn mime(p: &Path) -> &'static str {
    match p.extension().map(|x| x.to_string_lossy().to_ascii_lowercase()).as_deref() {
        Some("webp") => "image/webp",
        Some("jpg" | "jpeg") => "image/jpeg",
        _ => "image/png",
    }
}

/// Icon-Ordner festlegen. Ohne Angabe sucht die App den Ordner des Mods selbst.
#[tauri::command]
pub fn icons_set(state: tauri::State<'_, IconState>, dir: Option<String>) -> serde_json::Value {
    let (chosen, auto) = match dir.filter(|d| !d.trim().is_empty()) {
        Some(d) => (Some(PathBuf::from(d)), false),
        None => (candidates().into_iter().next(), true),
    };
    let mut files = HashMap::new();
    if let Some(d) = &chosen {
        scan(d, 2, &mut files);
    }
    let count = files.len();
    let mut names: Vec<String> = files.keys().cloned().collect();
    names.sort();
    *state.files.lock().unwrap() = files;
    *state.dir.lock().unwrap() = chosen.clone();
    state.cache.lock().unwrap().clear();
    serde_json::json!({
        "dir": chosen.map(|d| d.to_string_lossy().into_owned()),
        "auto": auto,
        "count": count,
        "names": names,
        "found": candidates().iter().map(|p| p.to_string_lossy().into_owned()).collect::<Vec<_>>()
    })
}

fn respond(responder: UriSchemeResponder, status: StatusCode, mime: &str, body: Vec<u8>) {
    let r = Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, mime)
        .header(header::CACHE_CONTROL, if status == StatusCode::OK { "max-age=86400" } else { "no-store" })
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
        .body(body)
        .unwrap_or_else(|_| Response::new(vec![]));
    responder.respond(r);
}

/// gwicon://localhost/<Klasse> – sucht lokal, dann beim Mod-Server
pub fn protocol<R: Runtime>(ctx: UriSchemeContext<'_, R>, request: tauri::http::Request<Vec<u8>>, responder: UriSchemeResponder) {
    let app = ctx.app_handle().clone();
    let id: String = request.uri().path().trim_start_matches('/').chars().filter(|c| c.is_ascii_alphanumeric() || *c == '_').take(80).collect();
    std::thread::spawn(move || {
        if id.is_empty() {
            return respond(responder, StatusCode::NOT_FOUND, "text/plain", vec![]);
        }
        let st = app.state::<IconState>();
        let local = st.files.lock().unwrap().get(&id.to_ascii_lowercase()).cloned();
        if let Some(p) = local {
            if let Ok(b) = std::fs::read(&p) {
                return respond(responder, StatusCode::OK, mime(&p), b);
            }
        }
        if let Some(hit) = st.cache.lock().unwrap().get(&id).cloned() {
            return match hit {
                Some(b) => respond(responder, StatusCode::OK, "image/png", b),
                None => respond(responder, StatusCode::NOT_FOUND, "text/plain", vec![]),
            };
        }
        let base = app.state::<FrmState>().base.lock().unwrap().clone();
        let Some((base, token)) = base else {
            return respond(responder, StatusCode::NOT_FOUND, "text/plain", vec![]);
        };
        let got = get_bytes(&base, &format!("/Icons/{id}.png"), token.as_deref(), 4 * 1024 * 1024).ok().filter(|b| b.starts_with(b"\x89PNG"));
        st.cache.lock().unwrap().insert(id, got.clone());
        match got {
            Some(b) => respond(responder, StatusCode::OK, "image/png", b),
            None => respond(responder, StatusCode::NOT_FOUND, "text/plain", vec![]),
        }
    });
}

#[cfg(test)]
mod tests {
    use super::stem_key;

    #[test]
    fn dateinamen() {
        assert_eq!(stem_key("Desc_IronPlate_C"), "desc_ironplate_c");
        assert_eq!(stem_key("desc-ironplate-c_256"), "desc_ironplate_c");
        assert_eq!(stem_key("Iron Plate"), "iron_plate");
        assert_eq!(stem_key("High-Speed Connector_64"), "high_speed_connector");
        assert_eq!(stem_key("Factory Cart™"), "factory_cart");
        assert_eq!(stem_key("__"), "");
    }
}
