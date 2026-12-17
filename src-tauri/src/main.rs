// SatisTracker: Desktop-Hülle.
// Rust liest die Spielstände, bereitet die Daten auf und überwacht den Speicherordner,
// holt Live-Daten und Icons vom Mod Ficsit Remote Monitoring und steuert Overlay und Updates.
// Die Oberfläche (ui/) zeichnet Dashboard, Karte und Planer.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod dedicated;
mod frm;
mod icons;
mod overlay;
mod update;

use gw_core::datasets::Game;
use notify::{RecursiveMode, Watcher};
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::sync::mpsc;
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Manager, State};

static GAME: Mutex<Option<std::sync::Arc<Game>>> = Mutex::new(None);
static DATA_DIR: OnceLock<PathBuf> = OnceLock::new();

/// Aktuelle Spieldaten. Beim ersten Zugriff aus dem gemerkten oder gefundenen Spielordner gelesen, sonst eingebaut (1.0).
fn game() -> std::sync::Arc<Game> {
    let mut g = GAME.lock().unwrap_or_else(|e| e.into_inner());
    if g.is_none() {
        *g = Some(std::sync::Arc::new(load_game()));
    }
    g.clone().unwrap()
}

fn gamedir_file() -> Option<PathBuf> {
    DATA_DIR.get().map(|d| d.join("gamedir.json"))
}

/// Von Hand gewählter Spielordner (leer = automatisch suchen)
fn chosen_game_dir() -> Option<PathBuf> {
    let b = std::fs::read(gamedir_file()?).ok()?;
    let v: serde_json::Value = serde_json::from_slice(&b).ok()?;
    v["dir"].as_str().filter(|s| !s.trim().is_empty()).map(PathBuf::from)
}

/// Spielordner mit Docs-Dateien: der gewählte, sonst der erste gefundene
fn resolve_game_dir() -> Option<PathBuf> {
    if let Some(d) = chosen_game_dir() {
        return Some(d);
    }
    icons::game_dirs().into_iter().find(|d| gw_core::gamedocs::docs_dir(d).is_dir())
}

fn load_game() -> Game {
    Game::load_with(resolve_game_dir().as_deref(), DATA_DIR.get().map(|p| p.as_path()))
}

/// Spieldaten neu einlesen (nach Wechsel des Ordners). Liefert Herkunft und gefundene Ordner.
#[tauri::command]
async fn game_data_set(dir: Option<String>) -> Result<serde_json::Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        if let Some(f) = gamedir_file() {
            if let Some(p) = f.parent() {
                let _ = std::fs::create_dir_all(p);
            }
            let _ = std::fs::write(&f, serde_json::json!({"dir": dir.clone().unwrap_or_default()}).to_string());
        }
        let g = std::sync::Arc::new(load_game());
        let src = g.source.clone();
        *GAME.lock().unwrap_or_else(|e| e.into_inner()) = Some(g);
        Ok(game_data_status(Some(src)))
    })
    .await
    .map_err(|e| e.to_string())?
}

fn game_data_status(src: Option<serde_json::Value>) -> serde_json::Value {
    let src = src.unwrap_or_else(|| game().source.clone());
    serde_json::json!({
        "source": src,
        "manual": chosen_game_dir().map(|d| d.to_string_lossy().into_owned()),
        "found": icons::game_dirs().iter().filter(|d| gw_core::gamedocs::docs_dir(d).is_dir()).map(|d| d.to_string_lossy().into_owned()).collect::<Vec<_>>()
    })
}

#[tauri::command]
async fn game_data_info() -> Result<serde_json::Value, String> {
    tauri::async_runtime::spawn_blocking(|| game_data_status(None)).await.map_err(|e| e.to_string())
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
fn list_saves(app: AppHandle, extra: Option<Vec<String>>) -> Vec<SaveInfo> {
    let mut out = vec![];
    let mut roots = default_roots();
    // vom Dedicated Server geladene Stände
    roots.extend(dedicated::download_root(&app));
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
        let v = gw_core::analyze(&bytes, &game()).map_err(|e| e.to_string())?;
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
    // Stände vom Dedicated Server meldet dessen Abfrage selbst; ein zweiter Wächter würde doppelt laden
    if dedicated::is_download_dir(&app, &folder) {
        *state.watcher.lock().unwrap() = None;
        return Ok(());
    }
    let session = save_info(&p).map(|s| s.session).unwrap_or_default();
    let (tx, rx) = mpsc::channel::<PathBuf>();
    let mut watcher = notify::recommended_watcher(move |res: notify::Result<notify::Event>| {
        if let Ok(ev) = res {
            // Nur echte Schreibvorgänge zählen. Lesen (auch durch diese App) löst sonst unter Linux Ereignisse aus.
            use notify::event::{EventKind, ModifyKind};
            let relevant = match ev.kind {
                EventKind::Create(_) => true,
                EventKind::Modify(ModifyKind::Data(_)) | EventKind::Modify(ModifyKind::Name(_)) | EventKind::Modify(ModifyKind::Any) => true,
                EventKind::Access(notify::event::AccessKind::Close(notify::event::AccessMode::Write)) => true,
                _ => false,
            };
            if !relevant {
                return;
            }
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

    // Stand des gerade geladenen Spielstands; gemeldet wird nur, was neuer ist
    let mut seen = std::fs::metadata(&p).and_then(|m| m.modified()).map(ms).unwrap_or(0);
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
            let Some(best) = best else {
                let _ = last;
                continue;
            };
            if best.modified_ms <= seen {
                continue;
            }
            seen = best.modified_ms;
            let _ = app.emit("save-changed", SaveChanged { path: best.path, session: session.clone() });
        }
    });
    Ok(())
}

/// Kennzahlen je Spielstand: Spielzeit, Speicherzeit, Übersicht, Produktion je Ware, Maschinen je Typ
fn snapshot(info: &SaveInfo, v: &serde_json::Value) -> serde_json::Value {
    let mut s = gw_core::snapshot(v);
    s["savedMs"] = serde_json::json!(info.saved_ms);
    s["playSeconds"] = serde_json::json!(info.play_seconds);
    s["name"] = serde_json::json!(info.name);
    s
}

/// Verlauf einer Welt: Kennzahlen aller bisher gesehenen Spielstände, auch wenn die Autosaves längst überschrieben sind.
/// Liegt als history.json im App-Datenordner.
#[tauri::command]
async fn history(app: AppHandle, path: String) -> Result<Vec<serde_json::Value>, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    static LOCK: Mutex<()> = Mutex::new(());
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = LOCK.lock().unwrap_or_else(|e| e.into_inner());
        std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        let file = dir.join("history.json");
        let mut all: serde_json::Map<String, serde_json::Value> = std::fs::read(&file).ok()
            .and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
        let p = PathBuf::from(&path);
        let me = save_info(&p).ok_or("Spielstand nicht lesbar")?;
        let folder = p.parent().map(|x| x.to_path_buf()).unwrap_or_default();
        let mut cands = vec![];
        scan(&folder, 0, &mut cands);
        let list = all.entry(me.session.clone()).or_insert_with(|| serde_json::json!([]));
        let arr = list.as_array_mut().ok_or("Verlauf beschädigt")?;
        let mut changed = false;
        for c in cands.iter().filter(|c| c.session == me.session) {
            // ältere Einträge ohne Warenzahlen neu lesen, solange die Datei noch da ist
            let old = arr.iter().position(|s| s["savedMs"].as_i64() == Some(c.saved_ms));
            if old.map(|i| arr[i].get("items").is_some()).unwrap_or(false) {
                continue;
            }
            if let Ok(bytes) = std::fs::read(&c.path) {
                if let Ok(v) = gw_core::analyze(&bytes, &game()) {
                    match old {
                        Some(i) => arr[i] = snapshot(c, &v),
                        None => arr.push(snapshot(c, &v)),
                    }
                    changed = true;
                }
            }
        }
        arr.sort_by_key(|s| s["savedMs"].as_i64().unwrap_or(0));
        if arr.len() > 2000 {
            let cut = arr.len() - 2000;
            arr.drain(0..cut);
        }
        let out = arr.clone();
        if changed {
            let tmp = dir.join("history.json.tmp");
            std::fs::write(&tmp, serde_json::to_vec(&all).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
            std::fs::rename(&tmp, &file).map_err(|e| e.to_string())?;
        }
        Ok(out)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
fn app_info() -> serde_json::Value {
    serde_json::json!({ "version": env!("CARGO_PKG_VERSION"), "roots": default_roots().iter().map(|r| r.to_string_lossy().into_owned()).collect::<Vec<_>>() })
}

fn main() {
    tauri::Builder::default()
        // ein zweiter Start holt nur das offene Fenster nach vorn
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.show();
                let _ = w.set_focus();
            }
        }))
        // Größe, Lage und Maximiert-Zustand des Hauptfensters merken (das Overlay merkt sich selbst)
        .plugin(tauri_plugin_window_state::Builder::new().with_denylist(&["overlay"]).build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(WatchState { watcher: Mutex::new(None) })
        .manage(frm::FrmState { base: Mutex::new(None) })
        .manage(dedicated::DedState::default())
        .manage(icons::IconState::default())
        .manage(overlay::OverlayState::default())
        .register_asynchronous_uri_scheme_protocol("gwicon", icons::protocol)
        .setup(|app| {
            if let Ok(d) = app.path().app_data_dir() {
                let _ = DATA_DIR.set(d);
            }
            // Spieldaten im Hintergrund vorbereiten, damit der erste Spielstand schneller da ist
            std::thread::spawn(|| {
                let _ = game();
            });
            let h = app.handle().clone();
            dedicated::start(&h);
            overlay::restore(&h);
            overlay::register_shortcuts(&h);
            Ok(())
        })
        .on_window_event(|w, ev| match (w.label(), ev) {
            // Hauptfenster zu: ganze App beenden, auch das versteckte Overlay
            ("main", tauri::WindowEvent::CloseRequested { .. }) => {
                overlay::remember(w.app_handle());
                w.app_handle().exit(0);
            }
            ("overlay", tauri::WindowEvent::Moved(_) | tauri::WindowEvent::Resized(_)) => {
                // nur das letzte Ereignis zählt; leichtes Schreiben, daher ohne Verzögerung
                overlay::remember(w.app_handle());
            }
            _ => {}
        })
        .invoke_handler(tauri::generate_handler![
            list_saves,
            read_save,
            watch_save,
            history,
            game_data_set,
            game_data_info,
            app_info,
            frm::frm_get,
            dedicated::ded_get,
            dedicated::ded_set,
            dedicated::ded_probe,
            dedicated::ded_trust,
            dedicated::ded_test,
            dedicated::ded_check_now,
            icons::icons_set,
            overlay::overlay_show,
            overlay::overlay_status,
            update::update_check,
            update::update_install
        ])
        .run(tauri::generate_context!())
        .expect("SatisTracker konnte nicht starten");
}
