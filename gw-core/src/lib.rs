//! SatisTracker-Kern: Spielstand lesen und Datensätze für das Dashboard aufbereiten.
pub mod datasets;
pub mod gamedocs;
pub mod props;
pub mod reader;
pub mod save;
pub mod world;

use serde_json::{json, Value};

/// Ergebnis für die Oberfläche: Datensätze plus Angaben zum Spielstand.
pub fn analyze(bytes: &[u8], game: &datasets::Game) -> Result<Value, reader::ReadError> {
    let t0 = std::time::Instant::now();
    let save = save::parse(bytes)?;
    let t1 = t0.elapsed();
    let world = world::extract(&save);
    let built = datasets::build(&world, game);
    let h = &save.header;
    Ok(json!({
        "save": {
            "session": h.session_name, "name": h.save_name, "savedMs": h.saved_ms, "playSeconds": h.play_seconds,
            "saveVersion": h.save_version, "buildVersion": h.build_version, "modded": h.modded,
            "objects": save.objects.len(), "parseMs": t1.as_millis() as u64, "totalMs": t0.elapsed().as_millis() as u64
        },
        "game": game.source,
        "datasets": built.datasets
    }))
}

/// Kennzahlen eines Spielstands für den Verlauf: alle Zahlen der Übersicht, Produktion und Verbrauch je Ware
/// und die Anzahl je Maschinentyp. Speicherzeit, Spielzeit und Name trägt der Aufrufer dazu.
pub fn snapshot(v: &Value) -> Value {
    let mut metrics = serde_json::Map::new();
    for r in v["datasets"]["overview"].as_array().into_iter().flatten() {
        if let (Some(k), Some(x)) = (r["key"].as_str(), r["value"].as_f64()) {
            metrics.insert(k.to_string(), serde_json::json!(x));
        }
    }
    let r1 = |x: f64| (x * 10.0).round() / 10.0;
    let mut items = serde_json::Map::new();
    for b in v["datasets"]["balance"].as_array().into_iter().flatten() {
        let (p, c) = (b["produced"].as_f64().unwrap_or(0.0), b["consumed"].as_f64().unwrap_or(0.0));
        if let Some(id) = b["itemId"].as_str() {
            if p > 0.0 || c > 0.0 {
                items.insert(id.to_string(), serde_json::json!([r1(p), r1(c)]));
            }
        }
    }
    let mut builds = serde_json::Map::new();
    for m in v["datasets"]["machines"].as_array().into_iter().flatten() {
        // Klassenname als Schlüssel (sprachunabhängig); ältere Verläufe haben den Namen
        if let Some(n) = m["t"].as_str().or_else(|| m["b"].as_str()) {
            let e = builds.entry(n.to_string()).or_insert(serde_json::json!(0));
            *e = serde_json::json!(e.as_i64().unwrap_or(0) + 1);
        }
    }
    serde_json::json!({"metrics": metrics, "items": items, "builds": builds})
}
