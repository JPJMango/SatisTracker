//! Liest einen echten Spielstand, wenn GW_TEST_SAVE gesetzt ist (Spielstände liegen nicht im Repo).
#[test]
fn echter_spielstand() {
    let Ok(path) = std::env::var("GW_TEST_SAVE") else { return };
    let bytes = std::fs::read(path).unwrap();
    let v = gw_core::analyze(&bytes, &gw_core::datasets::Game::load()).unwrap();
    let ds = v["datasets"].as_object().unwrap();
    for k in ["overview", "players", "tiers", "milestones", "harddrives", "alternates", "production", "power", "balance", "storage", "buildings", "collectibles", "kills", "mappoints", "maplines", "recipes", "items", "elevator"] {
        assert!(ds.contains_key(k), "Datensatz {k} fehlt");
    }
    assert!(!ds["production"].as_array().unwrap().is_empty());
}

#[test]
fn kaputte_datei() {
    assert!(gw_core::save::parse(&[1, 2, 3]).is_err());
}
