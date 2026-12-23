//! Liest einen echten Spielstand, wenn GW_TEST_SAVE gesetzt ist (Spielstände liegen nicht im Repo).
#[test]
fn echter_spielstand() {
    let Ok(path) = std::env::var("GW_TEST_SAVE") else { return };
    let bytes = std::fs::read(path).unwrap();
    let v = gw_core::analyze(&bytes, &gw_core::datasets::Game::load()).unwrap();
    let ds = v["datasets"].as_object().unwrap();
    for k in ["overview", "players", "tiers", "milestones", "harddrives", "alternates", "production", "power", "balance", "storage", "buildings", "collectibles", "kills", "mappoints", "maplines", "recipes", "items", "elevator", "collect", "nodes", "islands", "machines"] {
        assert!(ds.contains_key(k), "Datensatz {k} fehlt");
    }
    assert!(!ds["production"].as_array().unwrap().is_empty());
    // Ressourcenknoten: Satelliten gehören zu einem Kern, belegte haben einen Extraktor
    let nodes = ds["nodes"].as_array().unwrap();
    assert!(!nodes.is_empty());
    for n in nodes {
        assert!(n["x"].is_number() && n["y"].is_number() && n["z"].is_number());
        assert_eq!(n["o"].as_u64() == Some(1), n.get("e").is_some());
        if n["k"] == "s" {
            if let Some(g) = n.get("g") {
                assert_eq!(nodes[g.as_u64().unwrap() as usize]["k"], "c");
            }
        }
    }
    // Rohstoff und Reinheit aus der festen Liste: fast alle Knoten zugeordnet, kein Eintrag doppelt
    let save = gw_core::save::parse(&bytes).unwrap();
    let world = gw_core::world::extract(&save);
    let hit = gw_core::datasets::match_nodes(&world.nodes);
    let n_hit = hit.iter().flatten().count();
    eprintln!("Knoten zugeordnet: {} von {}", n_hit, hit.len());
    assert!(n_hit * 100 >= hit.len() * 99, "zu wenige Knoten zugeordnet");
    let mut seen = std::collections::HashSet::new();
    assert!(hit.iter().flatten().all(|h| seen.insert((h.2 as i64, h.3 as i64))), "Listeneintrag doppelt vergeben");
    assert!(nodes.iter().filter(|n| n["k"] == "n").all(|n| n["r"].is_string() && n["p"].is_number()));
    assert!(nodes.iter().filter(|n| n["k"] == "s").all(|n| n["r"].is_string() && n["p"].is_number()));
    assert!(nodes.iter().filter(|n| n["k"] == "g").all(|n| n["p"].is_number()));
    // Bahnhöfe: jeder steht auf der Karte, und jeder Name aus dem Spielstand kommt dort an
    let built: Vec<_> = world.buildings.iter().filter(|b| b.c == "Build_TrainStation_C").collect();
    let shown: Vec<_> = ds["mappoints"].as_array().unwrap().iter().filter(|p| p["cat"] == "station").collect();
    let ids = save.objects.iter().filter(|o| o.class() == "FGTrainStationIdentifier").count();
    eprintln!("Bahnhöfe: {}, mit Namen {}", built.len(), built.iter().filter(|b| b.name.is_some()).count());
    assert_eq!(built.len(), shown.len());
    assert!(ids == 0 || built.iter().any(|b| b.name.is_some()), "kein Bahnhofsname gelesen");
    for n in built.iter().filter_map(|b| b.name.as_ref()) {
        assert!(shown.iter().any(|p| p["label"] == format!("Bahnhof: {n}")));
    }
    // angehaltene Maschinen: Grund „Pausiert“, nur bei Maschinen, die auch stillstehen
    let prod = ds["production"].as_array().unwrap();
    assert!(prod.iter().filter(|p| p["reason"] == "Pausiert").all(|p| p["idle"].as_u64().unwrap_or(0) > 0));
    // Förderung: belegte Knoten mit bekannter Reinheit tragen zur Bilanz bei, jede Förderung hat einen Erzeuger
    let bal = ds["balance"].as_array().unwrap();
    if nodes.iter().any(|n| n["k"] == "n" && n["o"] == 1 && n["p"].is_number()) {
        assert!(bal.iter().any(|b| b["raw"] == true && b["itemId"] != "Desc_Water_C" && b["produced"].as_f64().unwrap_or(0.0) > 0.0), "keine Förderung in der Bilanz");
    }
    // Brennstoffe: Bedarf der Kraftwerke steckt im Verbrauch der Bilanz, Rest = Saldo
    for f in ds["fuels"].as_array().unwrap() {
        let b = bal.iter().find(|b| b["itemId"] == f["itemId"]).expect("Brennstoff fehlt in der Bilanz");
        assert!(f["need"].as_f64().unwrap() <= b["consumed"].as_f64().unwrap() + 0.1 && f["net"] == b["net"]);
    }
    let ov = |k: &str| ds["overview"].as_array().unwrap().iter().find(|o| o["key"] == k).unwrap()["value"].as_f64().unwrap();
    let top = ds["tiers"].as_array().unwrap().iter().rposition(|t| t["done"].as_u64() > Some(0)).map_or(0, |i| i + 1);
    assert_eq!(ov("tier") as usize, top);
    // Alle Sloops in den Rezeptzeilen zusammen höchstens so viele wie insgesamt verbaut
    assert!(prod.iter().map(|p| p["sloops"].as_f64().unwrap()).sum::<f64>() <= ov("sloopsUsed"));
    assert!(bal.iter().filter(|b| b["produced"].as_f64().unwrap_or(0.0) > 0.0).all(|b| !b["madeBy"].as_str().unwrap_or("").is_empty()));
    // Stromnetze: am Netz und ohne Anschluss ergeben zusammen alle Kraftwerke, verfügbar ist nie mehr als gebaut
    let nets = ds["grids"]["nets"].as_array().unwrap();
    let sum = |k: &str| nets.iter().map(|n| n[k].as_f64().unwrap()).sum::<f64>();
    let gens: Vec<_> = ds["power"].as_array().unwrap().iter().filter(|p| p["kind"] == "Erzeugung").collect();
    let all: f64 = gens.iter().map(|p| p["capacityMW"].as_f64().unwrap()).sum();
    let off: f64 = gens.iter().map(|p| p["offMW"].as_f64().unwrap()).sum();
    if !world.grids.is_empty() {
        assert!((sum("capMW") + off - all).abs() <= 3.0 + gens.len() as f64, "Kraftwerke: {} + {} != {}", sum("capMW"), off, all);
        assert!(sum("readyMW") <= sum("capMW") + 2.0 && sum("usedMW") <= sum("maxMW") * 1.05);
    }
    // Inseln: nach Größe sortiert, jede mit Mitte und mindestens einer Maschine
    let isl = ds["islands"].as_array().unwrap();
    assert!(!isl.is_empty());
    assert!(isl.windows(2).all(|w| w[0]["machines"].as_u64() >= w[1]["machines"].as_u64()));
    assert!(isl.iter().all(|i| i["machines"].as_u64().unwrap_or(0) >= 1 && i["x"].is_number()));
    // jede Maschine gehört zu genau einer Insel, und die Zahlen passen zusammen
    let mach = ds["machines"].as_array().unwrap();
    for (n, i) in isl.iter().enumerate() {
        let id = i["id"].as_u64().unwrap();
        assert_eq!(id, n as u64 + 1);
        assert_eq!(mach.iter().filter(|m| m["i"].as_u64() == Some(id)).count() as u64, i["machines"].as_u64().unwrap());
    }
    assert!(mach.iter().all(|m| m["i"].as_u64().unwrap_or(0) >= 1));
    // keine rohen Klassennamen als Gebäudenamen
    let camel = |t: &str| !t.contains(' ') && t.chars().zip(t.chars().skip(1)).any(|(a, b)| a.is_lowercase() && b.is_uppercase());
    assert!(mach.iter().all(|m| !camel(m["b"].as_str().unwrap())));
    assert!(ds["mappoints"].as_array().unwrap().iter().all(|p| !camel(p["label"].as_str().unwrap_or(""))));
    // Wiki: alle Waren, Rezepte mit Maschine, Gebäude mit Baukosten
    let wk = &ds["wiki"][0];
    assert_eq!(wk["items"].as_array().unwrap().len(), ds["items"].as_array().unwrap().len());
    let rec = wk["recipes"].as_array().unwrap().iter().find(|r| r["id"] == "Recipe_IronPlate_C").unwrap();
    assert_eq!(rec["m"], "Desc_ConstructorMk1_C");
    let b = wk["buildings"].as_array().unwrap();
    assert!(b.iter().any(|x| x["id"] == "Desc_MinerMk1_C" && x["ext"]["rate"].as_f64() == Some(60.0)));
    assert!(b.iter().any(|x| x["id"] == "Desc_ConveyorBeltMk1_C" && !x["cost"].as_array().unwrap().is_empty()));
    // Sammelobjekte für die Route tragen eine Höhe
    assert!(ds["collect"].as_array().unwrap().iter().all(|c| c["z"].is_number()));
    // Kartenpunkte und Bänder tragen eine Höhe; „u“ (BuiltBy) verweist auf einen Spieler im Spielstand
    let pts = ds["mappoints"].as_array().unwrap();
    assert!(pts.iter().filter(|p| ["prod", "extract", "power", "storage", "special", "found", "pod", "podx"].contains(&p["cat"].as_str().unwrap())).all(|p| p["z"].is_number()));
    assert!(ds["maplines"].as_array().unwrap().iter().filter(|l| l["cat"] != "wire").all(|l| l["z"].is_number()));
    let who: Vec<u64> = pts.iter().filter(|p| p["cat"] == "player").filter_map(|p| p["u"].as_u64()).collect();
    assert!(pts.iter().filter_map(|p| p["u"].as_u64()).all(|u| who.contains(&u)), "BuiltBy ohne passenden Spieler");
}

#[test]
fn kaputte_datei() {
    assert!(gw_core::save::parse(&[1, 2, 3]).is_err());
}
