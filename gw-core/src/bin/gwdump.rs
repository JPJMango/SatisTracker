//! Testwerkzeug: Spielstand lesen und Datensätze als JSON-Dateien schreiben.
fn main() {
    let mut args = std::env::args().skip(1);
    let first = args.next().expect("Pfad zum Spielstand");
    // --game <Spielordner> <aus.json>: umgewandelte Spieldaten schreiben
    if first == "--game" {
        let dir = args.next().expect("Spielordner");
        let out = args.next().expect("Ausgabedatei");
        let g = gw_core::datasets::Game::load_with(Some(std::path::Path::new(&dir)), None);
        eprintln!("{}", g.source);
        std::fs::write(out, serde_json::to_string(g.raw()).unwrap()).unwrap();
        return;
    }
    // --snapshot <sav>: nur die Kennzahlen für den Verlauf ausgeben
    if first == "--snapshot" {
        let path = args.next().expect("Pfad zum Spielstand");
        let game = game_from_env();
        let v = gw_core::analyze(&std::fs::read(&path).expect("Datei lesen"), &game).expect("Spielstand lesen");
        let mut s = gw_core::snapshot(&v);
        for k in ["savedMs", "playSeconds", "name", "session"] {
            s[k] = v["save"][k].clone();
        }
        println!("{}", serde_json::to_string(&s).unwrap());
        return;
    }
    let path = first;
    let out = args.next();
    let bytes = std::fs::read(&path).expect("Datei lesen");
    let game = game_from_env();
    let t = std::time::Instant::now();
    let v = gw_core::analyze(&bytes, &game).expect("Spielstand lesen");
    eprintln!("fertig in {:?}: {}", t.elapsed(), v["save"]);
    if let Some(f) = out.as_ref().filter(|o| o.ends_with(".json")) {
        std::fs::write(f, serde_json::to_string(&v).unwrap()).unwrap();
        return;
    }
    if let Some(dir) = out {
        std::fs::create_dir_all(&dir).unwrap();
        for (k, rows) in v["datasets"].as_object().unwrap() {
            std::fs::write(format!("{dir}/{k}.json"), serde_json::to_string(&serde_json::json!({"rows": rows})).unwrap()).unwrap();
        }
    }
}

/// `GW_GAME_DIR=<Spielordner>`: Spieldaten aus der Installation statt der eingebauten
fn game_from_env() -> gw_core::datasets::Game {
    match std::env::var("GW_GAME_DIR") {
        Ok(d) if !d.is_empty() => gw_core::datasets::Game::load_with(Some(std::path::Path::new(&d)), None),
        _ => gw_core::datasets::Game::load(),
    }
}
