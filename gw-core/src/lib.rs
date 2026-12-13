//! SatisTracker-Kern: Spielstand lesen und Datensätze für das Dashboard aufbereiten.
pub mod datasets;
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
        "datasets": built.datasets
    }))
}
