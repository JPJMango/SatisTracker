//! Automatische Updates über GitHub-Releases (tauri-plugin-updater).
//! Die App fragt latest.json im neuesten Release ab; die Installer sind mit dem Schlüssel aus dem Build signiert.

use serde_json::json;
use tauri::{AppHandle, Emitter};
use tauri_plugin_updater::UpdaterExt;

#[tauri::command]
pub async fn update_check(app: AppHandle) -> Result<serde_json::Value, String> {
    let current = app.package_info().version.to_string();
    let up = app.updater().map_err(|e| e.to_string())?;
    match up.check().await {
        Ok(Some(u)) => Ok(json!({"available": true, "version": u.version, "current": current, "notes": u.body, "date": u.date.map(|d| d.to_string())})),
        Ok(None) => Ok(json!({"available": false, "current": current})),
        Err(e) => {
            let t = e.to_string();
            if t.contains("valid release JSON") || t.contains("404") {
                Err("Noch kein Update gefunden: Im neuesten GitHub-Release fehlt latest.json, oder das Repo ist privat und die App darf es nicht lesen.".into())
            } else {
                Err(format!("Update-Prüfung nicht möglich: {t}"))
            }
        }
    }
}

/// Neue Version laden, installieren und die App neu starten
#[tauri::command]
pub async fn update_install(app: AppHandle) -> Result<(), String> {
    let up = app.updater().map_err(|e| e.to_string())?;
    let Some(u) = up.check().await.map_err(|e| e.to_string())? else {
        return Err("Es gibt keine neuere Version".into());
    };
    let mut got: u64 = 0;
    let a2 = app.clone();
    u.download_and_install(
        move |chunk, total| {
            got += chunk as u64;
            let _ = a2.emit("update-progress", json!({"got": got, "total": total}));
        },
        || {},
    )
    .await
    .map_err(|e| format!("Update fehlgeschlagen: {e}"))?;
    app.restart();
}
