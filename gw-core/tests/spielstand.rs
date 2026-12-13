//! Liest einen echten Spielstand, wenn GW_TEST_SAVE gesetzt ist (Spielstände liegen nicht im Repo).
#[test]
fn echter_spielstand() {
    let Ok(path) = std::env::var("GW_TEST_SAVE") else { return };
    let bytes = std::fs::read(path).unwrap();
    let v = gw_core::analyze(&bytes, &gw_core::datasets::Game::load()).unwrap();
    let ds = v["datasets"].as_object().unwrap();
    for k in ["overview", "players", "tiers", "milestones", "harddrives", "alternates", "production", "power", "balance", "storage", "buildings", "collectibles", "kills", "mappoints", "maplines", "recipes", "items", "elevator", "collect", "islands", "machines"] {
        assert!(ds.contains_key(k), "Datensatz {k} fehlt");
    }
    assert!(!ds["production"].as_array().unwrap().is_empty());
    // Inseln: nach Größe sortiert, jede mit Mitte und mindestens einer Maschine
    let isl = ds["islands"].as_array().unwrap();
    assert!(!isl.is_empty());
    assert!(isl.windows(2).all(|w| w[0]["machines"].as_u64() >= w[1]["machines"].as_u64()));
    assert!(isl.iter().all(|i| i["machines"].as_u64().unwrap_or(0) >= 1 && i["x"].is_number()));
    // Sammelobjekte für die Route tragen eine Höhe
    assert!(ds["collect"].as_array().unwrap().iter().all(|c| c["z"].is_number()));
}

#[test]
fn kaputte_datei() {
    assert!(gw_core::save::parse(&[1, 2, 3]).is_err());
}
