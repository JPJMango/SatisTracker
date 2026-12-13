//! Overlay: kleines, durchsichtiges Fenster über dem Spiel.
//! Strg+Umschalt+O blendet es ein und aus, Strg+Umschalt+M schaltet zwischen „Klicks gehen ans Spiel“ und „Overlay bedienen“ um.
//! Funktioniert, wenn Satisfactory im Fenster- oder randlosen Modus läuft, nicht im exklusiven Vollbild.

use serde_json::json;
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, WebviewWindow};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

pub struct OverlayState {
    pub interactive: Mutex<bool>,
    pub shortcuts: Mutex<Result<(), String>>,
}

impl Default for OverlayState {
    fn default() -> Self {
        Self { interactive: Mutex::new(false), shortcuts: Mutex::new(Ok(())) }
    }
}

fn win(app: &AppHandle) -> Option<WebviewWindow> {
    app.get_webview_window("overlay")
}

fn place_file(app: &AppHandle) -> Option<std::path::PathBuf> {
    app.path().app_data_dir().ok().map(|d| d.join("overlay.json"))
}

/// Lage und Größe vom letzten Mal, sonst oben rechts auf dem Hauptbildschirm
pub fn restore(app: &AppHandle) {
    let Some(w) = win(app) else { return };
    let saved = place_file(app).and_then(|f| std::fs::read(f).ok()).and_then(|b| serde_json::from_slice::<serde_json::Value>(&b).ok());
    if let Some(v) = saved {
        if let (Some(x), Some(y), Some(wd), Some(ht)) = (v["x"].as_i64(), v["y"].as_i64(), v["w"].as_u64(), v["h"].as_u64()) {
            // nur übernehmen, wenn die Stelle noch auf einem Bildschirm liegt
            let on_screen = w.available_monitors().unwrap_or_default().iter().any(|m| {
                let (p, s) = (m.position(), m.size());
                x + 40 >= p.x as i64 && y >= p.y as i64 - 10 && x < p.x as i64 + s.width as i64 - 40 && y < p.y as i64 + s.height as i64 - 40
            });
            if on_screen && wd >= 200 && ht >= 120 {
                let _ = w.set_size(PhysicalSize::new(wd as u32, ht as u32));
                let _ = w.set_position(PhysicalPosition::new(x as i32, y as i32));
                return;
            }
        }
    }
    if let Ok(Some(m)) = w.primary_monitor() {
        // vor dem ersten Anzeigen kennt Linux die Größe noch nicht
        let sf = m.scale_factor();
        let s = w.outer_size().ok().filter(|s| s.width >= 100).unwrap_or(PhysicalSize::new((360.0 * sf) as u32, (560.0 * sf) as u32));
        let x = m.position().x + m.size().width as i32 - s.width as i32 - (24.0 * m.scale_factor()) as i32;
        let y = m.position().y + (80.0 * m.scale_factor()) as i32;
        let _ = w.set_position(PhysicalPosition::new(x, y));
    }
}

pub fn remember(app: &AppHandle) {
    let (Some(w), Some(f)) = (win(app), place_file(app)) else { return };
    let (Ok(p), Ok(s)) = (w.outer_position(), w.outer_size()) else { return };
    if let Some(d) = f.parent() {
        let _ = std::fs::create_dir_all(d);
    }
    let _ = std::fs::write(f, json!({"x": p.x, "y": p.y, "w": s.width, "h": s.height}).to_string());
}

fn status(app: &AppHandle) -> serde_json::Value {
    let st = app.state::<OverlayState>();
    let visible = win(app).and_then(|w| w.is_visible().ok()).unwrap_or(false);
    let sc = st.shortcuts.lock().unwrap().clone();
    json!({"visible": visible, "interactive": *st.interactive.lock().unwrap(), "shortcuts": sc.is_ok(), "shortcutError": sc.err()})
}

fn broadcast(app: &AppHandle) {
    let _ = app.emit("overlay-state", status(app));
}

// Klick-durch erst setzen, wenn das Fenster sichtbar ist (unter Linux braucht das ein fertig angelegtes Fenster)
pub fn set_interactive(app: &AppHandle, on: bool) {
    let Some(w) = win(app) else { return };
    *app.state::<OverlayState>().interactive.lock().unwrap() = on;
    if on {
        let _ = w.show();
    }
    if w.is_visible().unwrap_or(false) {
        let _ = w.set_ignore_cursor_events(!on);
    }
    if on {
        let _ = w.set_focus();
    }
    broadcast(app);
}

pub fn set_visible(app: &AppHandle, on: bool) {
    let Some(w) = win(app) else { return };
    if on {
        let inter = *app.state::<OverlayState>().interactive.lock().unwrap();
        let _ = w.show();
        let _ = w.set_always_on_top(true);
        let _ = w.set_ignore_cursor_events(!inter);
    } else {
        let _ = w.hide();
    }
    broadcast(app);
}

fn toggle_visible(app: &AppHandle) {
    let vis = win(app).and_then(|w| w.is_visible().ok()).unwrap_or(false);
    set_visible(app, !vis);
}

#[tauri::command]
pub fn overlay_show(app: AppHandle, visible: Option<bool>, interactive: Option<bool>) -> serde_json::Value {
    if let Some(i) = interactive {
        set_interactive(&app, i);
    }
    match visible {
        Some(v) => set_visible(&app, v),
        None if interactive.is_none() => toggle_visible(&app),
        None => {}
    }
    status(&app)
}

#[tauri::command]
pub fn overlay_status(app: AppHandle) -> serde_json::Value {
    status(&app)
}

/// Globale Tastenkürzel, auch wenn das Spiel im Vordergrund ist
pub fn register_shortcuts(app: &AppHandle) {
    let toggle = Shortcut::new(Some(Modifiers::CONTROL | Modifiers::SHIFT), Code::KeyO);
    let mode = Shortcut::new(Some(Modifiers::CONTROL | Modifiers::SHIFT), Code::KeyM);
    let res = app
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(move |app, sc, ev| {
                    if ev.state() != ShortcutState::Pressed {
                        return;
                    }
                    if sc == &toggle {
                        toggle_visible(app);
                    } else if sc == &mode {
                        let on = !*app.state::<OverlayState>().interactive.lock().unwrap();
                        set_interactive(app, on);
                    }
                })
                .build(),
        )
        .map_err(|e| e.to_string())
        .and_then(|_| {
            let gs = app.global_shortcut();
            gs.register(toggle).map_err(|e| format!("Strg+Umschalt+O ist schon belegt ({e})"))?;
            gs.register(mode).map_err(|e| format!("Strg+Umschalt+M ist schon belegt ({e})"))
        });
    *app.state::<OverlayState>().shortcuts.lock().unwrap() = res;
}
