// GOATEDWORLD – Fabrik-Check: Desktop-Hülle.
// Rust liest die Spielstände, bereitet die Daten auf und überwacht den Speicherordner;
// die Oberfläche (ui/) zeichnet Dashboard, Karte und Planer.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use gw_core::datasets::Game;
use notify::{RecursiveMode, Watcher};
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::sync::mpsc;
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Manager, State};

fn game() -> &'static Game {
    static G: OnceLock<Game> = OnceLock::new();
    G.get_or_init(Game::load)
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct SaveInfo {
    path: String,
    folder: String,
    session: String,
    name: String,
    saved_ms: i64,
    modified_ms: i64,
    play_seconds: i32,
    size: u64,
}

/// Übliche Speicherorte von Satisfactory
fn default_roots() -> Vec<PathBuf> {
    let mut v = vec![];
    if let Ok(la) = std::env::var("LOCALAPPDATA") {
        v.push(PathBuf::from(la).join("FactoryGame").join("Saved").join("SaveGames"));
    }
    if let Ok(home) = std::env::var("HOME") {
        let h = PathBuf::from(home);
        for base in [".steam/steam", ".local/share/Steam"] {
            v.push(h.join(base).join("steamapps/compatdata/526870/pfx/drive_c/users/steamuser/AppData/Local/FactoryGame/Saved/SaveGames"));
        }
    }
    v
}

fn ms(t: SystemTime) -> i64 {
    t.duration_since(UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0)
}

fn save_info(p: &Path) -> Option<SaveInfo> {
    use std::io::Read;
    let meta = std::fs::metadata(p).ok()?;
    let mut f = std::fs::File::open(p).ok()?;
    let mut head = vec![0u8; 64 * 1024];
    let n = f.read(&mut head).ok()?;
    head.truncate(n);
    let h = gw_core::save::peek_header(&head).ok()?;
    Some(SaveInfo {
        path: p.to_string_lossy().into_owned(),
        folder: p.parent().map(|x| x.to_string_lossy().into_owned()).unwrap_or_default(),
        session: h.session_name,
        name: if h.save_name.is_empty() { p.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default() } else { h.save_name },
        saved_ms: h.saved_ms,
        modified_ms: meta.modified().map(ms).unwrap_or(0),
        play_seconds: h.play_seconds,
        size: meta.len(),
    })
}

fn scan(dir: &Path, depth: u32, out: &mut Vec<SaveInfo>) {
    let Ok(rd) = std::fs::read_dir(dir) else { return };
    for e in rd.flatten() {
        let p = e.path();
        if p.is_dir() {
            if depth > 0 {
                scan(&p, depth - 1, out);
            }
        } else if p.extension().map(|x| x.eq_ignore_ascii_case("sav")).unwrap_or(false) {
            if let Some(i) = save_info(&p) {
                out.push(i);
            }
        }
    }
}

#[tauri::command]
fn list_saves(extra: Option<Vec<String>>) -> Vec<SaveInfo> {
    let mut out = vec![];
    let mut roots = default_roots();
    for x in extra.unwrap_or_default() {
        roots.push(PathBuf::from(x));
    }
    let mut seen = std::collections::HashSet::new();
    for r in roots {
        let key = r.canonicalize().unwrap_or(r.clone());
        if seen.insert(key) {
            scan(&r, 2, &mut out);
        }
    }
    let mut uniq = std::collections::HashSet::new();
    out.retain(|s| uniq.insert(s.path.clone()));
    out.sort_by(|a, b| b.modified_ms.cmp(&a.modified_ms));
    out
}

/// Spielstand lesen und alle Datensätze als JSON-Text liefern.
#[tauri::command]
async fn read_save(path: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let bytes = std::fs::read(&path).map_err(|e| format!("Datei konnte nicht gelesen werden: {e}"))?;
        let v = gw_core::analyze(&bytes, game()).map_err(|e| e.to_string())?;
        serde_json::to_string(&v).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

struct WatchState {
    watcher: Mutex<Option<notify::RecommendedWatcher>>,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct SaveChanged {
    path: String,
    session: String,
}

/// Ordner des Spielstands beobachten. Sobald ein neuerer Spielstand derselben Welt fertig geschrieben ist,
/// meldet die App "save-changed".
#[tauri::command]
fn watch_save(app: AppHandle, state: State<WatchState>, path: String) -> Result<(), String> {
    let p = PathBuf::from(&path);
    let folder = p.parent().ok_or("kein Ordner")?.to_path_buf();
    let session = save_info(&p).map(|s| s.session).unwrap_or_default();
    let (tx, rx) = mpsc::channel::<PathBuf>();
    let mut watcher = notify::recommended_watcher(move |res: notify::Result<notify::Event>| {
        if let Ok(ev) = res {
            for p in ev.paths {
                if p.extension().map(|x| x.eq_ignore_ascii_case("sav")).unwrap_or(false) {
                    let _ = tx.send(p);
                }
            }
        }
    })
    .map_err(|e| e.to_string())?;
    watcher.watch(&folder, RecursiveMode::NonRecursive).map_err(|e| e.to_string())?;
    *state.watcher.lock().unwrap() = Some(watcher);

    std::thread::spawn(move || {
        // Ereignisse sammeln, bis 2 Sekunden Ruhe ist (Spiel schreibt die Datei in mehreren Schritten)
        while let Ok(first) = rx.recv() {
            let mut last = first;
            while let Ok(p) = rx.recv_timeout(Duration::from_secs(2)) {
                last = p;
            }
            // neuester fertiger Spielstand derselben Welt im Ordner
            let mut cands = vec![];
            scan(&folder, 0, &mut cands);
            let best = cands.into_iter().filter(|s| session.is_empty() || s.session == session).max_by_key(|s| s.modified_ms);
            let target = best.map(|b| b.path).unwrap_or_else(|| last.to_string_lossy().into_owned());
            let _ = app.emit("save-changed", SaveChanged { path: target, session: session.clone() });
        }
    });
    Ok(())
}

#[tauri::command]
fn app_info() -> serde_json::Value {
    serde_json::json!({ "version": env!("CARGO_PKG_VERSION"), "roots": default_roots().iter().map(|r| r.to_string_lossy().into_owned()).collect::<Vec<_>>() })
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(WatchState { watcher: Mutex::new(None) })
        .setup(|app| {
            // Spieldaten im Hintergrund vorbereiten, damit der erste Spielstand schneller da ist
            std::thread::spawn(|| {
                let _ = game();
            });
            let _ = app.get_webview_window("main");
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![list_saves, read_save, watch_save, app_info])
        .run(tauri::generate_context!())
        .expect("GOATEDWORLD konnte nicht starten");
}
