//! Datensätze für das Dashboard, aus Spielstand (World) und Spieldaten 1.0 (SatisfactoryTools).
//! Gleiche Felder und Rechenwege wie bisher im Dashboard.

use crate::props::{Props, V};
use crate::save::last;
use crate::world::{refs, Building, Ctr, World};
use serde_json::{json, Map, Value};
use std::collections::{BTreeMap, HashMap, HashSet};

static GAME_DATA: &str = include_str!("data1.0.json");
/// Feste Knotenliste der Standardwelt (Quelle und Lizenz: THIRD-PARTY-NOTICES.md): [Name, Rohstoff, Reinheit 0..2, x, y in cm]
static NODE_LIST: &str = include_str!("nodes1.0.json");

/// Ordnet jedem Knoten des Spielstands einen Eintrag der festen Liste zu: erst über den Objektnamen,
/// sonst über die nächste Position (höchstens 5 m, gleiche Art, jeder Eintrag nur einmal).
pub fn match_nodes(nodes: &[crate::world::NodeObj]) -> Vec<Option<(String, u8, f64, f64)>> {
    static LIST: std::sync::OnceLock<Vec<(String, String, u8, f64, f64)>> = std::sync::OnceLock::new();
    let list = LIST.get_or_init(|| {
        let v: Vec<(String, String, u8, f64, f64)> = serde_json::from_str(NODE_LIST).expect("Knotenliste");
        v
    });
    let by_id: HashMap<&str, usize> = list.iter().enumerate().map(|(i, e)| (e.0.as_str(), i)).collect();
    let kind = |c: &str| if c.starts_with("BP_ResourceNodeGeyser") { 'g' } else if c.starts_with("BP_ResourceNode") { 'n' } else if c.starts_with("BP_FrackingCore") { 'c' } else { 's' };
    let lkind = |id: &str| if id.starts_with("BP_ResourceNodeGeyser") { 'g' } else if id.starts_with("BP_ResourceNode") { 'n' } else if id.starts_with("BP_FrackingCore") { 'c' } else { 's' };
    let mut used = vec![false; list.len()];
    let mut out: Vec<Option<usize>> = vec![None; nodes.len()];
    for (i, n) in nodes.iter().enumerate() {
        let id = n.inst.rsplit('.').next().unwrap_or("");
        if let Some(&j) = by_id.get(id) {
            if !used[j] {
                used[j] = true;
                out[i] = Some(j);
            }
        }
    }
    for (i, n) in nodes.iter().enumerate() {
        if out[i].is_some() {
            continue;
        }
        let k = kind(&n.c);
        let mut best: Option<(usize, f64)> = None;
        for (j, e) in list.iter().enumerate() {
            if used[j] || lkind(&e.0) != k {
                continue;
            }
            let d = (e.3 - n.x).hypot(e.4 - n.y);
            if d < 500.0 && best.map_or(true, |b| d < b.1) {
                best = Some((j, d));
            }
        }
        if let Some((j, _)) = best {
            used[j] = true;
            out[i] = Some(j);
        }
    }
    out.into_iter().map(|o| o.map(|j| { let e = &list[j]; (e.1.clone(), e.2, e.3, e.4) })).collect()
}

/// Förderung je Extraktor auf einem Knoten mit bekannter Reinheit (feste Liste der Standardwelt, `known` aus match_nodes):
/// (Ware, Gebäudename, Menge pro Minute). Grundrate laut Spieldaten (normaler Knoten) × Reinheit (unrein 0,5, normal 1, rein 2) × Takt.
/// Brunnen-Satelliten laufen mit dem Takt des Druckerzeugers am nächsten Kern. Knoten ohne bekannte Reinheit (zufällige Welten ab
/// Spiel 1.2) fehlen; Wasserpumpen zählt die Bilanz eigens. Die Bandkapazität begrenzt hier nichts.
pub fn extraction(w: &World, g: &Game, known: &[Option<(String, u8, f64, f64)>]) -> Vec<(String, String, f64)> {
    let miners = g.tab("miners");
    let base = |c: &str| -> f64 {
        miners.get(&c.replace("Build_", "Desc_")).map(|md| {
            let liq = md["allowLiquids"].as_bool() == Some(true);
            num(&md["itemsPerCycle"]) / if liq { 1000.0 } else { 1.0 } / num(&md["extractCycleTime"]).max(1e-9) * 60.0
        }).unwrap_or(0.0)
    };
    let on: HashMap<&str, &Building> = w.buildings.iter().filter_map(|b| b.res.as_deref().map(|r| (r, b))).collect();
    // Takt des Druckerzeugers je Kern
    let cores: Vec<(f64, f64, f64)> = w.nodes.iter().filter(|n| n.c.starts_with("BP_FrackingCore"))
        .map(|n| (n.x, n.y, on.get(n.inst.as_str()).map(|b| if b.paused { 0.0 } else { b.clock }).unwrap_or(1.0))).collect();
    let mut out = vec![];
    for (i, n) in w.nodes.iter().enumerate() {
        let Some(b) = on.get(n.inst.as_str()) else { continue };
        let Some((res, pur, _, _)) = known.get(i).and_then(|k| k.as_ref()) else { continue };
        if b.paused {
            continue;
        }
        let rate = base(&b.c);
        if rate <= 0.0 {
            continue;   // Druckerzeuger am Kern und Geysire fördern selbst nichts
        }
        let clock = if n.c == "BP_FrackingSatellite_C" {
            cores.iter().min_by(|a, c| (a.0 - n.x).hypot(a.1 - n.y).partial_cmp(&(c.0 - n.x).hypot(c.1 - n.y)).unwrap_or(std::cmp::Ordering::Equal))
                .map(|c| c.2).unwrap_or(b.clock)
        } else {
            b.clock
        };
        let item = if b.c == "Build_OilPump_C" { "Desc_LiquidOil_C".to_string() } else { res.clone() };
        let mult = [0.5, 1.0, 2.0].get(*pur as usize).copied().unwrap_or(1.0);
        out.push((item, g.bname(&b.c), rate * mult * clock));
    }
    out
}

pub struct Game {
    v: Value,
    /// Woher die Spieldaten stammen: {"kind": "builtin" | "docs", "lang", "dir", "cached"}
    pub source: Value,
    wiki_cache: std::sync::OnceLock<Value>,
}

fn builtin() -> &'static Value {
    static B: std::sync::OnceLock<Value> = std::sync::OnceLock::new();
    B.get_or_init(|| serde_json::from_str(GAME_DATA).expect("Spieldaten"))
}

fn empty() -> &'static Map<String, Value> {
    static E: std::sync::OnceLock<Map<String, Value>> = std::sync::OnceLock::new();
    E.get_or_init(Map::new)
}

impl Game {
    pub fn load() -> Game {
        Game { v: builtin().clone(), source: json!({"kind": "builtin", "version": "1.0"}), wiki_cache: Default::default() }
    }
    /// Spieldaten aus der Installation (`<dir>/CommunityResources/Docs`), zwischengespeichert in `cache_dir`.
    /// Ohne brauchbare Docs gelten die eingebauten Daten 1.0; `source["error"]` nennt dann den Grund (falls ein Ordner gesetzt war).
    pub fn load_with(game_dir: Option<&std::path::Path>, cache_dir: Option<&std::path::Path>) -> Game {
        let Some(gd) = game_dir else { return Game::load() };
        let dir = crate::gamedocs::docs_dir(gd);
        let Some(lang) = crate::gamedocs::pick_lang(&dir) else {
            let mut g = Game::load();
            g.source["error"] = json!("Keine Docs-Dateien im Spielordner");
            g.source["dir"] = json!(gd.to_string_lossy());
            return g;
        };
        let key = crate::gamedocs::cache_key(&dir, lang);
        let cache_file = cache_dir.map(|c| c.join("gamedata-cache.json"));
        if let Some(f) = &cache_file {
            if let Ok(b) = std::fs::read(f) {
                if let Ok(mut c) = serde_json::from_slice::<Value>(&b) {
                    if c["key"].as_str() == Some(key.as_str()) && c["data"].is_object() {
                        let data = c["data"].take();
                        return Game { v: data, source: json!({"kind": "docs", "lang": lang, "dir": gd.to_string_lossy(), "cached": true}), wiki_cache: Default::default() };
                    }
                }
            }
        }
        match crate::gamedocs::load_dir(&dir, builtin()) {
            Ok((data, lang)) => {
                if let Some(f) = &cache_file {
                    if let Some(p) = f.parent() {
                        let _ = std::fs::create_dir_all(p);
                    }
                    let tmp = f.with_extension("json.tmp");
                    if let Ok(b) = serde_json::to_vec(&json!({"key": key, "data": data})) {
                        if std::fs::write(&tmp, b).is_ok() {
                            let _ = std::fs::rename(&tmp, f);
                        }
                    }
                }
                Game { v: data, source: json!({"kind": "docs", "lang": lang, "dir": gd.to_string_lossy(), "cached": false}), wiki_cache: Default::default() }
            }
            Err(e) => {
                let mut g = Game::load();
                g.source["error"] = json!(e);
                g.source["dir"] = json!(gd.to_string_lossy());
                g
            }
        }
    }
    pub fn raw(&self) -> &Value {
        &self.v
    }
    fn tab(&self, k: &str) -> &Map<String, Value> {
        self.v.get(k).and_then(|x| x.as_object()).unwrap_or_else(|| empty())
    }
    pub fn items(&self) -> &Map<String, Value> {
        self.tab("items")
    }
    pub fn recipes(&self) -> &Map<String, Value> {
        self.tab("recipes")
    }
    pub fn buildings(&self) -> &Map<String, Value> {
        self.tab("buildings")
    }
    pub fn schematics(&self) -> &Map<String, Value> {
        self.tab("schematics")
    }
    pub fn generators(&self) -> &Map<String, Value> {
        self.tab("generators")
    }
    pub fn iname(&self, c: &str) -> String {
        self.items().get(c).and_then(|i| i["name"].as_str()).filter(|s| !s.is_empty()).map(|s| s.to_string())
            .unwrap_or_else(|| c.replace("Desc_", "").replace("_C", ""))
    }
    pub fn bname(&self, c: &str) -> String {
        let k = c.replace("Build_", "Desc_").replace("BUILD_", "Desc_");
        if let Some(n) = self.buildings().get(&k).and_then(|b| b["name"].as_str()) {
            return n.to_string();
        }
        let bare = c.replace("Build_", "").replace("BUILD_", "").replace("_C", "");
        // Teile ohne eigenen Namen in den Spieldaten (fest im HUB verbaut usw.)
        match bare.as_str() {
            "GeneratorIntegratedBiomass" => "Biomassebrenner im HUB".into(),
            "StorageIntegrated" => "Lager im HUB".into(),
            "HubTerminal" => "HUB-Terminal".into(),
            _ => split_camel(&bare),
        }
    }
    fn liquid(&self, it: &str) -> bool {
        self.items().get(it).and_then(|i| i["liquid"].as_bool()).unwrap_or(false)
    }
}

/// „StorageBlueprint“ → „Storage Blueprint“, für Klassennamen ohne Anzeigenamen
fn split_camel(s: &str) -> String {
    let mut out = String::new();
    let mut prev: Option<char> = None;
    for ch in s.chars() {
        if ch == '_' {
            out.push(' ');
        } else {
            if ch.is_uppercase() && prev.map(|p| p.is_lowercase() || p.is_ascii_digit()).unwrap_or(false) {
                out.push(' ');
            }
            out.push(ch);
        }
        prev = Some(ch);
    }
    out
}

fn num(v: &Value) -> f64 {
    v.as_f64().unwrap_or(0.0)
}
fn s<'a>(v: &'a Value) -> &'a str {
    v.as_str().unwrap_or("")
}
/// Runden wie Python (Hälfte auf gerade)
fn r0(x: f64) -> i64 {
    x.round_ties_even() as i64
}
fn rn(x: f64, d: i32) -> f64 {
    let m = 10f64.powi(d);
    (x * m).round_ties_even() / m
}
fn gwnum(v: f64) -> String {
    let t = format!("{:.2}", rn(v, 2));
    let t = t.trim_end_matches('0').trim_end_matches('.');
    t.replace('.', ",")
}
fn rk_unpackage(k: &str) -> bool {
    k.starts_with("Recipe_Unpackage")
}
/// Englischer Name (für Wiki-Links); ohne `nameEn` gilt der Anzeigename
fn en_of(v: &Value) -> String {
    let e = s(&v["nameEn"]);
    if e.is_empty() { s(&v["name"]).to_string() } else { e.to_string() }
}
fn rec_name(r: &Value) -> String {
    s(&r["name"]).replace("Alternate: ", "Alt: ")
}
fn amounts(v: &Value) -> Vec<(String, f64)> {
    v.as_array().map(|a| a.iter().map(|x| (s(&x["item"]).to_string(), num(&x["amount"]))).collect()).unwrap_or_default()
}

const RAW: [&str; 13] = ["Desc_OreIron_C", "Desc_OreCopper_C", "Desc_Stone_C", "Desc_Coal_C", "Desc_OreGold_C", "Desc_RawQuartz_C", "Desc_Sulfur_C", "Desc_OreBauxite_C", "Desc_OreUranium_C", "Desc_LiquidOil_C", "Desc_NitrogenGas_C", "Desc_SAM_C", "Desc_Water_C"];
// Maximale Fördermengen auf der Karte (1.0), aus SatisfactoryTools; Wasser ohne Grenze
const WORLD_LIMITS: [(&str, f64); 12] = [("Desc_OreIron_C", 92100.0), ("Desc_OreCopper_C", 36900.0), ("Desc_Stone_C", 69900.0), ("Desc_Coal_C", 42300.0), ("Desc_OreGold_C", 15000.0), ("Desc_LiquidOil_C", 12600.0), ("Desc_RawQuartz_C", 13500.0), ("Desc_Sulfur_C", 10800.0), ("Desc_OreBauxite_C", 12300.0), ("Desc_OreUranium_C", 2100.0), ("Desc_NitrogenGas_C", 12000.0), ("Desc_SAM_C", 10200.0)];

// Projekt Assembly (Weltraumlift), Kosten je Phase in Version 1.0 (Satisfactory-Wiki)
const PHASES: [(i64, &str, &[(&str, f64)]); 5] = [
    (1, "Distribution Platform", &[("Desc_SpaceElevatorPart_1_C", 50.0)]),
    (2, "Construction Dock", &[("Desc_SpaceElevatorPart_1_C", 1000.0), ("Desc_SpaceElevatorPart_2_C", 1000.0), ("Desc_SpaceElevatorPart_3_C", 100.0)]),
    (3, "Main Body", &[("Desc_SpaceElevatorPart_2_C", 2500.0), ("Desc_SpaceElevatorPart_4_C", 500.0), ("Desc_SpaceElevatorPart_5_C", 100.0)]),
    (4, "Propulsion", &[("Desc_SpaceElevatorPart_7_C", 500.0), ("Desc_SpaceElevatorPart_6_C", 500.0), ("Desc_SpaceElevatorPart_8_C", 250.0), ("Desc_SpaceElevatorPart_9_C", 100.0)]),
    (5, "Assembly", &[("Desc_SpaceElevatorPart_9_C", 1000.0), ("Desc_SpaceElevatorPart_10_C", 1000.0), ("Desc_SpaceElevatorPart_12_C", 256.0), ("Desc_SpaceElevatorPart_11_C", 200.0)]),
];

pub struct Built {
    pub datasets: Map<String, Value>,
}

fn sorted_ctr_text(c: Option<&Ctr>, with_amount: bool) -> String {
    match c {
        None => String::new(),
        Some(c) => c.most_common().iter().take(3)
            .map(|(n, v)| if with_amount { format!("{} ({})", n, r0(*v)) } else { n.clone() })
            .collect::<Vec<_>>().join(", "),
    }
}

pub fn build(w: &World, g: &Game) -> Built {
    let mut out = Map::new();
    let items = g.items();
    let recipes = g.recipes();
    let bl = &w.buildings;

    // ---------- Produktion ----------
    let mut missid: HashMap<String, String> = HashMap::new();
    let idle_reason = |b: &Building, rec: &Value, missid: &mut HashMap<String, String>| -> String {
        if b.paused {
            return "Pausiert".into();
        }
        if !w.grids.is_empty() && b.grid.is_none() {
            return "Kein Stromanschluss".into();
        }
        for (it, _) in amounts(&rec["products"]) {
            let liq = g.liquid(&it);
            let have = b.output_inv.get(&it);
            let stack = items.get(&it).map(|i| num(&i["stackSize"])).unwrap_or(100.0);
            if (!liq && have >= stack * 0.9) || (liq && have >= 45000.0) {
                return "Ausgang voll".into();
            }
        }
        let mut miss = vec![];
        let mut ids = vec![];
        for (it, a) in amounts(&rec["ingredients"]) {
            if b.input_inv.get(&it) < a * if g.liquid(&it) { 1000.0 } else { 1.0 } {
                miss.push(g.iname(&it));
                ids.push(it);
            }
        }
        if miss.is_empty() {
            return "Unklar".into();
        }
        let txt = format!("Fehlt: {}", miss.join(", "));
        missid.insert(txt.clone(), ids.join(","));
        txt
    };
    let mut item_prod = Ctr::default();
    let mut item_cons = Ctr::default();
    let mut users: HashMap<String, Ctr> = HashMap::new();
    let mut makers: HashMap<String, Ctr> = HashMap::new();
    let mut groups: Vec<((String, String), Vec<&Building>)> = vec![];
    let mut gidx: HashMap<(String, String), usize> = HashMap::new();
    for b in bl {
        let Some(r) = b.recipe.as_deref() else { continue };
        let Some(rec) = recipes.get(r) else { continue };
        // angehaltene Maschinen zählen nicht zur Soll-Bilanz (in der Produktionsliste stehen sie als „Pausiert“)
        if !b.paused {
            let f = 60.0 / num(&rec["time"]) * b.clock;
            let rn_ = rec_name(rec);
            for (it, a) in amounts(&rec["ingredients"]) {
                item_cons.add(&it, a * f);
                users.entry(it.clone()).or_default().add(&rn_, a * f);
            }
            for (it, a) in amounts(&rec["products"]) {
                item_prod.add(&it, a * f * b.boost);
                makers.entry(it.clone()).or_default().add(&rn_, a * f * b.boost);
            }
        }
        let key = (r.to_string(), b.c.clone());
        let i = *gidx.entry(key.clone()).or_insert_with(|| {
            groups.push((key, vec![]));
            groups.len() - 1
        });
        groups[i].1.push(b);
    }
    let mut prod = vec![];
    for ((r, c), bs) in &groups {
        let rec = &recipes[r];
        let o = &amounts(&rec["products"])[0];
        let n = bs.len() as f64;
        let per = o.1 * 60.0 / num(&rec["time"]);
        let nom: f64 = bs.iter().map(|b| per * b.clock * b.boost).sum();
        let act: f64 = bs.iter().map(|b| per * b.clock * b.boost * b.prod).sum();
        let idle: Vec<&&Building> = bs.iter().filter(|b| b.prod < 0.5).collect();
        let mut rc = Ctr::default();
        for b in &idle {
            let why = idle_reason(b, rec, &mut missid);
            rc.add(&why, 1.0);
        }
        let reason = rc.most_common().first().map(|x| x.0.clone()).unwrap_or_default();
        prod.push(json!({
            "id": format!("{r}|{c}"), "recipe": rec_name(rec), "machine": g.bname(c), "machines": bs.len(),
            "clock": r0(100.0 * bs.iter().map(|b| b.clock).sum::<f64>() / n), "sloops": bs.iter().map(|b| b.potential_inv.get("Desc_WAT1_C")).sum::<f64>() as i64,
            "output": g.iname(&o.0), "nominal": rn(nom, 1), "actual": rn(act, 1),
            "efficiency": if nom != 0.0 { r0(100.0 * act / nom) } else { 0 }, "idle": idle.len(),
            "reason": reason, "recipeId": r, "outputId": o.0, "missingIds": missid.get(&reason).cloned().unwrap_or_default()
        }));
    }
    prod.sort_by(|a, b| {
        let k = |x: &Value| (-(x["idle"].as_i64().unwrap_or(0)), -(x["machines"].as_i64().unwrap_or(0)));
        k(a).cmp(&k(b))
    });
    out.insert("production".into(), Value::Array(prod));

    // ---------- Strom ----------
    #[derive(Default)]
    struct Gen {
        n: usize,
        cap: f64,
        act: f64,
        fuel: f64,
        fuel_item: String,
        /// davon ohne Anschluss an ein Stromnetz: Anzahl und Leistung
        off: usize,
        off_cap: f64,
    }
    // Je Stromnetz: Leistung der Kraftwerke, davon gerade verfügbar (Brennstoff da), Verbrauch beim Speichern und bei Volllast
    #[derive(Default)]
    struct Grid {
        gens: usize,
        users: usize,
        cap: f64,
        ready: f64,
        used: f64,
        max: f64,
        bats: usize,
        charge: f64,
    }
    let mut grids: std::collections::BTreeMap<i32, Grid> = w.grids.iter().map(|g| (*g, Grid::default())).collect();
    let mut off_users: Vec<(String, usize, f64)> = vec![];
    let mut gen: Vec<(String, Gen)> = vec![];
    let mut genx: HashMap<String, usize> = HashMap::new();
    // Brennstoffe der Kraftwerke (ohne Biomasse, die von Hand kommt): Bedarf pro Minute
    let mut burn = Ctr::default();
    for b in bl {
        if !b.c.contains("Generator") {
            continue;
        }
        let i = *genx.entry(b.c.clone()).or_insert_with(|| {
            gen.push((b.c.clone(), Gen::default()));
            gen.len() - 1
        });
        let gg = &mut gen[i].1;
        gg.n += 1;
        let gd = g.generators().get(&b.c.replace("Build_", "Desc_"));
        let (cap0, act0) = (gg.cap, gg.act);
        let pw_nonempty = b.pwr.as_ref().map(|p| !p.0.is_empty()).unwrap_or(false);
        if let Some(gd) = gd {
            let cap = num(&gd["powerProduction"]) * b.clock;
            gg.cap += cap;
            gg.act += cap * b.prod;
            if let Some(fuel) = &b.fuel {
                let ev = items.get(fuel).map(|i| num(&i["energyValue"])).unwrap_or(0.0);
                if ev > 0.0 {
                    gg.fuel += cap / ev * 60.0;
                    gg.fuel_item = g.iname(fuel);
                    let rate = cap / ev * 60.0;
                    item_cons.add(fuel, rate);
                    users.entry(fuel.clone()).or_default().add(&g.bname(&b.c), rate);
                    if !b.c.contains("Biomass") {
                        burn.add(fuel, rate);
                    }
                }
            }
            // Kohle- und Atomkraftwerke brauchen zusätzlich Wasser
            let water = cap * num(&gd["waterToPowerRatio"]) * 60.0 / 1000.0;
            if water > 0.0 {
                item_cons.add("Desc_Water_C", water);
                users.entry("Desc_Water_C".to_string()).or_default().add(&g.bname(&b.c), water);
            }
        } else if b.c.contains("GeoThermal") {
            let v = b.pwr.as_ref().and_then(|p| p.f("mBaseProduction")).unwrap_or(0.0);
            gg.cap += v;
            gg.act += v;
        } else {
            gg.cap += if pw_nonempty { 20.0 } else { 0.0 };
        }
        let cap = gg.cap - cap0;
        if let Some(n) = b.grid.and_then(|id| grids.get_mut(&id)) {
            n.gens += 1;
            n.cap += cap;
            // Das Spiel speichert die verfügbare Leistung; Geysire haben das Feld nicht
            n.ready += b.pwr.as_ref().and_then(|p| p.f("mDynamicProductionCapacity")).unwrap_or(gg.act - act0);
        } else if cap > 0.0 {
            gg.off += 1;
            gg.off_cap += cap;
        }
    }
    let mut cons = Ctr::default();
    let mut snap = Ctr::default();
    let mut count_c = Ctr::default();
    for b in bl {
        count_c.add(&b.c, 1.0);
        if let Some(d) = g.buildings().get(&b.c.replace("Build_", "Desc_")) {
            let md = &d["metadata"];
            let pc = num(&md["powerConsumption"]);
            if pc != 0.0 {
                let ex = md["powerConsumptionExponent"].as_f64().unwrap_or(1.321928);
                let full = pc * b.clock.powf(ex) * b.boost * b.boost;
                cons.add(&b.c, full);
                if let Some(n) = b.grid.and_then(|id| grids.get_mut(&id)) {
                    n.users += 1;
                    n.max += full;
                } else if let Some(o) = off_users.iter_mut().find(|o| o.0 == b.c) {
                    o.1 += 1;
                    o.2 += full;
                } else {
                    off_users.push((b.c.clone(), 1, full));
                }
            }
        }
        if b.c.contains("PowerStorage") {
            if let Some(n) = b.grid.and_then(|id| grids.get_mut(&id)) {
                n.bats += 1;
                n.charge += b.charge;
            }
        }
        if let Some(t) = b.pwr.as_ref().and_then(|p| p.f("mTargetConsumption")) {
            if t != 0.0 {
                snap.add(&b.c, t);
                if let Some(n) = b.grid.and_then(|id| grids.get_mut(&id)) {
                    n.used += t;
                }
            }
        }
    }
    let mut power = vec![];
    let mut gs: Vec<&(String, Gen)> = gen.iter().collect();
    gs.sort_by(|a, b| b.1.cap.partial_cmp(&a.1.cap).unwrap_or(std::cmp::Ordering::Equal));
    for (c, gg) in gs {
        if gg.cap == 0.0 {
            continue;
        }
        power.push(json!({"id": format!("gen_{c}"), "kind": "Erzeugung", "name": g.bname(c), "count": gg.n, "capacityMW": r0(gg.cap),
            "runningMW": r0(gg.act), "fuelPerMin": rn(gg.fuel, 1), "fuel": gg.fuel_item,
            "off": gg.off, "offMW": r0(gg.off_cap)}));
    }
    let mc = cons.most_common();
    for (c, v) in mc.iter().take(12) {
        power.push(json!({"id": format!("use_{c}"), "kind": "Verbrauch", "name": g.bname(c), "count": count_c.get(c) as i64, "capacityMW": r0(*v),
            "runningMW": r0(snap.get(c)), "fuelPerMin": 0, "fuel": ""}));
    }
    let rest: Vec<&(String, f64)> = mc.iter().skip(12).collect();
    power.push(json!({"id": "use_rest", "kind": "Verbrauch", "name": "Sonstige",
        "count": rest.iter().map(|(c, _)| count_c.get(c) as i64).sum::<i64>(),
        "capacityMW": r0(rest.iter().map(|x| x.1).sum()), "runningMW": r0(rest.iter().map(|(c, _)| snap.get(c)).sum()), "fuelPerMin": 0, "fuel": ""}));
    out.insert("power".into(), Value::Array(power));
    // Netze ohne Kraftwerk und ohne Verbraucher (nur Masten) zeigen nichts
    let mut nets: Vec<(i32, Grid)> = grids.into_iter().filter(|(_, n)| n.gens + n.users + n.bats > 0).collect();
    nets.sort_by(|a, b| (b.1.cap + b.1.max).partial_cmp(&(a.1.cap + a.1.max)).unwrap_or(std::cmp::Ordering::Equal));
    let (grid_cap, grid_max) = (nets.iter().map(|n| n.1.cap).sum::<f64>() / 1000.0, nets.iter().map(|n| n.1.max).sum::<f64>() / 1000.0);
    off_users.sort_by(|a, b| b.2.partial_cmp(&a.2).unwrap_or(std::cmp::Ordering::Equal));
    out.insert("grids".into(), json!({
        "nets": nets.iter().map(|(id, n)| json!({"id": id, "gens": n.gens, "users": n.users, "capMW": r0(n.cap), "readyMW": r0(n.ready),
            "usedMW": r0(n.used), "maxMW": r0(n.max), "bats": n.bats, "batMWh": rn(n.charge, 1)})).collect::<Vec<_>>(),
        "offUsers": off_users.iter().map(|(c, n, mw)| json!({"name": g.bname(c), "count": n, "maxMW": r0(*mw)})).collect::<Vec<_>>(),
    }));

    // ---------- Förderung: Miner, Ölpumpen und Brunnen auf Knoten mit bekannter Reinheit ----------
    let known = match_nodes(&w.nodes);
    for (it, by, r) in extraction(w, g, &known) {
        item_prod.add(&it, r);
        makers.entry(it).or_default().add(&by, r);
    }

    // ---------- Warenbilanz ----------
    let water: f64 = bl.iter().filter(|b| b.c == "Build_WaterPump_C" && !b.paused).map(|b| 120.0 * b.clock).sum();
    item_prod.add("Desc_Water_C", water);
    if water > 0.0 {
        makers.entry("Desc_Water_C".to_string()).or_default().add(&g.bname("Build_WaterPump_C"), water);
    }
    let mut all_items: Vec<String> = item_prod.keys.clone();
    for k in &item_cons.keys {
        if !item_prod.keys.contains(k) {
            all_items.push(k.clone());
        }
    }
    let mut bal = vec![];
    for it in &all_items {
        let (p, c) = (item_prod.get(it), item_cons.get(it));
        bal.push(json!({"itemId": it, "usedBy": sorted_ctr_text(users.get(it), true), "madeBy": sorted_ctr_text(makers.get(it), false),
            "item": g.iname(it), "produced": rn(p, 1), "consumed": rn(c, 1), "net": rn(p - c, 1),
            "unit": if g.liquid(it) { "m³/min" } else { "/min" }, "raw": RAW.contains(&it.as_str())}));
    }
    bal.sort_by(|a, b| num(&a["net"]).partial_cmp(&num(&b["net"])).unwrap_or(std::cmp::Ordering::Equal));
    out.insert("balance".into(), Value::Array(bal));
    // Je Brennstoff: was die Kraftwerke brauchen, was hergestellt wird und was nach allen anderen Verbrauchern übrig bleibt
    out.insert("fuels".into(), Value::Array(burn.most_common().iter().map(|(it, need)| {
        let made = item_prod.get(it);
        json!({"itemId": it, "item": g.iname(it), "need": rn(*need, 1), "made": rn(made, 1), "net": rn(made - item_cons.get(it), 1),
            "unit": if g.liquid(it) { "m³/min" } else { "/min" }})
    }).collect()));

    // ---------- Fortschritt ----------
    let sm = w.sub("BP_SchematicManager_C");
    let bought: HashSet<String> = refs(sm.arr("mPurchasedSchematics")).into_iter().collect();
    let schem = g.schematics();
    let mut tiers = vec![];
    // höchstes Tier mit gekauftem Meilenstein; sind bis dahin alle gekauft, zeigt die Liste schon das nächste
    let (mut top_tier, mut all_done) = (0, true);
    for t in 1..10 {
        let ms: Vec<&String> = schem.iter().filter(|(_, s_)| s(&s_["type"]) == "EST_Milestone" && s_["tier"].as_i64() == Some(t)).map(|(k, _)| k).collect();
        let done = ms.iter().filter(|k| bought.contains(k.as_str())).count();
        tiers.push(json!({"tier": format!("Tier {t}"), "done": done, "total": ms.len()}));
        if done > 0 {
            top_tier = t;
        }
    }
    for t in &tiers[..top_tier as usize] {
        all_done &= t["done"] == t["total"];
    }
    let show_tier = if all_done { top_tier + 1 } else { top_tier };
    out.insert("tiers".into(), Value::Array(tiers));
    let active = sm.s("mActiveSchematic").map(|x| last(x).to_string()).unwrap_or_default();
    let mut paid: HashMap<String, HashMap<String, f64>> = HashMap::new();
    for p in sm.arr("mPaidOffSchematic") {
        if let Some(pp) = p.props() {
            let k = pp.s("schematic").map(|x| last(x).to_string()).unwrap_or_default();
            let mut m = HashMap::new();
            for c in pp.arr("ItemCost") {
                if let Some(cp) = c.props() {
                    m.insert(cp.s("ItemClass").map(|x| last(x).to_string()).unwrap_or_default(), cp.f("Amount").unwrap_or(0.0));
                }
            }
            paid.insert(k, m);
        }
    }
    let mut ms = vec![];
    for (k, s_) in schem {
        let tier = s_["tier"].as_i64().unwrap_or(0);
        if s(&s_["type"]) == "EST_Milestone" && !bought.contains(k) && (paid.contains_key(k) || *k == active || (tier > 0 && tier <= show_tier)) {
            for (it, a) in amounts(&s_["cost"]) {
                let got = paid.get(k).and_then(|m| m.get(&it)).copied().unwrap_or(0.0);
                ms.push(json!({"key": format!("{k}|{it}"), "milestone": s(&s_["name"]), "active": *k == active, "item": g.iname(&it),
                    "needed": a as i64, "paid": got as i64, "missing": (a - got) as i64}));
            }
        }
    }
    ms.sort_by(|a, b| {
        let k = |x: &Value| (!x["active"].as_bool().unwrap_or(false), s(&x["milestone"]).to_string(), -x["missing"].as_i64().unwrap_or(0));
        k(a).cmp(&k(b))
    });
    out.insert("milestones".into(), Value::Array(ms));

    let rm = w.sub("BP_ResearchManager_C");
    let unclaimed: Vec<(i64, Vec<String>)> = rm.arr("mUnclaimedHardDriveData").iter().filter_map(|h| h.props())
        .map(|h| (h.f("HardDriveID").unwrap_or(0.0) as i64, refs(h.arr("PendingRewards")))).collect();

    // ---------- Sammelobjekte ----------
    let mut rem = Ctr::default();
    for (c, _, _, _) in &w.collectibles {
        rem.add(c, 1.0);
    }
    let tot = [("BP_WAT1_C", "Somersloops", 106.0), ("BP_WAT2_C", "Mercer-Sphären", 298.0), ("BP_Crystal_C", "Blaue Power Slugs", 596.0), ("BP_Crystal_mk2_C", "Gelbe Power Slugs", 389.0), ("BP_Crystal_mk3_C", "Lila Power Slugs", 257.0)];
    let mut col = vec![];
    for (k, n, t) in tot {
        let r = rem.get(k);
        col.push(json!({"name": n, "collected": (t - r) as i64, "total": t as i64, "remaining": r as i64}));
    }
    let looted = w.sub("FGScannableSubsystem").arr("mLootedDropPods").len() as i64;
    col.push(json!({"name": "Absturzstellen (Festplatten)", "collected": looted, "total": 118, "remaining": 118 - looted}));
    out.insert("collectibles".into(), Value::Array(col));

    // ---------- Lager ----------
    let mut store = Ctr::default();
    let mut where_: HashMap<String, BTreeMap<String, ()>> = HashMap::new();
    for b in bl {
        if !b.storage_inv.is_empty() && b.c != "Build_StorageBlueprint_C" {
            for (k, v) in b.storage_inv.iter() {
                store.add(k, v);
                where_.entry(k.to_string()).or_default().insert("Container".into(), ());
            }
        }
    }
    let central = w.sub("FGCentralStorageSubsystem");
    for st in central.arr("mStoredItems") {
        if let Some(sp) = st.props() {
            let k = sp.s("ItemClass").map(|x| last(x).to_string()).unwrap_or_default();
            let a = sp.f("Amount").unwrap_or(0.0);
            if a != 0.0 {
                store.add(&k, a);
                where_.entry(k).or_default().insert("Dimensionslager".into(), ());
            }
        }
    }
    let stor: Vec<Value> = store.most_common().into_iter().filter(|(_, v)| *v > 0.0)
        .map(|(k, v)| json!({"itemId": k, "item": g.iname(&k), "amount": v as i64,
            "where": where_.get(&k).map(|m| m.keys().cloned().collect::<Vec<_>>().join(" + ")).unwrap_or_default()}))
        .collect();
    out.insert("storage".into(), Value::Array(stor));

    // ---------- Weltraumlift ----------
    let gpm = w.sub("BP_GamePhaseManager_C");
    let phase_no = |k: &str| gpm.s(k).and_then(|p| p.rsplit('_').next()).and_then(|x| x.parse::<i64>().ok()).unwrap_or(0);
    let (cur_phase, target_phase) = (phase_no("mCurrentGamePhase"), phase_no("mTargetGamePhase"));
    let elevator = bl.iter().find(|b| b.c == "Build_SpaceElevator_C");
    let mut elev = vec![];
    if let Some((no, pname, costs)) = PHASES.iter().find(|p| p.0 == target_phase.max(cur_phase + 1)) {
        for (it, need) in costs.iter() {
            let delivered = elevator.map(|e| e.input_inv.get(it)).unwrap_or(0.0);
            let (p, c) = (item_prod.get(it), item_cons.get(it));
            elev.push(json!({"key": format!("{no}|{it}"), "phase": no, "phaseName": pname, "itemId": it, "item": g.iname(it), "need": *need as i64,
                "delivered": delivered as i64, "stock": store.get(it) as i64, "produced": rn(p, 2), "consumed": rn(c, 2), "net": rn(p - c, 2),
                "elevatorBuilt": elevator.is_some()}));
        }
    }
    out.insert("elevator".into(), Value::Array(elev));

    // ---------- Gebäude nach Gruppe ----------
    let cats: [(&str, &[&str]); 7] = [
        ("Produktion", &["Smelter", "Constructor", "Assembler", "Foundry", "Manufacturer", "OilRefinery", "Blender", "Packager", "HadronCollider", "Converter", "QuantumEncoder"]),
        ("Förderung", &["Miner", "WaterPump", "OilPump", "Fracking"]),
        ("Strom", &["Generator", "PowerPole", "PowerLine", "PowerTower", "PowerSwitch", "PowerStorage"]),
        ("Förderbänder", &["ConveyorBelt", "ConveyorLift", "ConveyorAttachment", "ConveyorPole", "ConveyorMonitor", "FoundationPassthrough_Lift"]),
        ("Rohre", &["Pipeline", "PipeStorageTank", "IndustrialTank", "Valve", "PipeSupport", "FoundationPassthrough_Pipe"]),
        ("Hypertubes", &["PipeHyper", "Hypertube", "FoundationPassthrough_Hypertube"]),
        ("Lager", &["Storage", "CentralStorage"]),
    ];
    let mut cnt = Ctr::default();
    for b in bl {
        let n = cats.iter().find(|(_, keys)| keys.iter().any(|k| b.c.contains(k))).map(|x| x.0).unwrap_or("Sonstiges");
        cnt.add(n, 1.0);
    }
    let mut lw = Ctr::default();
    for (c, _, _, _, _) in &w.lightweight {
        let n = if c.contains("Foundation") || c.contains("Ramp") || c.contains("QuarterPipe") {
            "Fundamente"
        } else if c.contains("Wall") || c.contains("Fence") || c.contains("Vent") {
            "Wände"
        } else {
            "Träger, Säulen & Laufstege"
        };
        lw.add(n, 1.0);
    }
    let mut blds: Vec<(String, f64)> = cnt.most_common();
    blds.extend(lw.most_common());
    blds.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));
    out.insert("buildings".into(), Value::Array(blds.into_iter().map(|(k, v)| json!({"category": k, "count": v as i64})).collect()));

    // ---------- Längen ----------
    let hermite_len = |sp: &[[f64; 9]]| -> f64 {
        let mut l = 0.0;
        for pair in sp.windows(2) {
            let (a, b) = (&pair[0], &pair[1]);
            let (p0, m0, p1, m1) = ([a[0], a[1], a[2]], [a[6], a[7], a[8]], [b[0], b[1], b[2]], [b[3], b[4], b[5]]);
            let mut prev = p0;
            for i in 1..17 {
                let t = i as f64 / 16.0;
                let (h00, h10, h01, h11) = (2.0 * t.powi(3) - 3.0 * t * t + 1.0, t.powi(3) - 2.0 * t * t + t, -2.0 * t.powi(3) + 3.0 * t * t, t.powi(3) - t * t);
                let pt = [0, 1, 2].map(|k| h00 * p0[k] + h10 * m0[k] + h01 * p1[k] + h11 * m1[k]);
                l += ((pt[0] - prev[0]).powi(2) + (pt[1] - prev[1]).powi(2) + (pt[2] - prev[2]).powi(2)).sqrt();
                prev = pt;
            }
        }
        l
    };
    let belt_m: f64 = bl.iter().filter(|b| b.c.contains("ConveyorBelt")).map(|b| hermite_len(&b.spline)).sum::<f64>() / 100.0;
    let pipe_m: f64 = bl.iter().filter(|b| b.c.starts_with("Build_Pipeline") && !b.spline.is_empty()).map(|b| hermite_len(&b.spline)).sum::<f64>() / 100.0;
    let tube_m: f64 = bl.iter().filter(|b| b.c == "Build_PipeHyper_C").map(|b| hermite_len(&b.spline)).sum::<f64>() / 100.0;
    let wire_m: f64 = bl.iter().filter(|b| b.c == "Build_PowerLine_C").map(|b| b.wire_len).sum::<f64>() / 100.0;

    // ---------- Karte ----------
    let mcat = |c: &str| -> Option<&'static str> {
        let any = |ks: &[&str]| ks.iter().any(|k| c.contains(k));
        if any(&["Smelter", "Constructor", "Assembler", "Foundry", "Manufacturer", "OilRefinery", "Blender", "Packager"]) {
            Some("prod")
        } else if any(&["Miner", "WaterPump", "OilPump", "Fracking"]) {
            Some("extract")
        } else if c.contains("Generator") {
            Some("power")
        } else if any(&["Storage", "IndustrialTank", "PipeStorageTank"]) {
            Some("storage")
        } else if any(&["SpaceElevator", "HubTerminal", "Mam", "ResourceSink", "RadarTower", "TradingPost"]) {
            Some("special")
        } else if c == "Build_TrainStation_C" {
            Some("station")
        } else {
            None
        }
    };
    let m = |v: f64| r0(v / 100.0);
    let mut pts = vec![];
    for b in bl {
        if let Some(mc) = mcat(&b.c) {
            let label = if mc == "station" {
                b.name.as_ref().map_or("Bahnhof".to_string(), |n| format!("Bahnhof: {n}"))
            } else {
                g.bname(&b.c) + &b.recipe.as_ref().and_then(|r| recipes.get(r)).map(|r| format!(" – {}", s(&r["name"]))).unwrap_or_default()
            };
            // z: Höhe in m, u: Handle des Bauenden (BuiltBy), nur wenn der Spielstand eins nennt
            let mut pt = json!({"cat": mc, "x": m(b.x), "y": m(b.y), "z": m(b.z), "n": 1, "label": label});
            if let Some(u) = b.built_by {
                pt["u"] = json!(u);
            }
            pts.push(pt);
        }
    }
    // Fundamente je 16-m-Zelle und 4-m-Höhenband (Stockwerk-Filter): Anzahl, mittlere Höhe, häufigster Bauender
    let mut fb: Vec<((i64, i64, i64), i64, f64, HashMap<i32, i64>)> = vec![];
    let mut fbx: HashMap<(i64, i64, i64), usize> = HashMap::new();
    for (_, x, y, z, u) in &w.lightweight {
        let k = (r0(x.round() / 1600.0), r0(y.round() / 1600.0), (z / 400.0).floor() as i64);
        let i = *fbx.entry(k).or_insert_with(|| {
            fb.push((k, 0, 0.0, HashMap::new()));
            fb.len() - 1
        });
        fb[i].1 += 1;
        fb[i].2 += z;
        if *u >= 0 {
            *fb[i].3.entry(*u).or_insert(0) += 1;
        }
    }
    for ((x, y, _zb), n, zs, us) in fb {
        let mut pt = json!({"cat": "found", "x": x * 16, "y": y * 16, "z": m(zs / n as f64), "n": n, "label": if n == 1 { "1 Bauteil".to_string() } else { format!("{n} Bauteile") }});
        if let Some((u, _)) = us.iter().max_by_key(|(u, c)| (**c, -(**u as i64))) {
            pt["u"] = json!(u);
        }
        pts.push(pt);
    }
    let names: HashMap<&str, (&str, &str)> = [("BP_WAT1_C", ("sloop", "Somersloop")), ("BP_WAT2_C", ("mercer", "Mercer-Sphäre")), ("BP_Crystal_C", ("slug", "Blauer Power Slug")),
        ("BP_Crystal_mk2_C", ("slug", "Gelber Power Slug")), ("BP_Crystal_mk3_C", ("slug", "Lila Power Slug"))].into_iter().collect();
    for (c, x, y, _) in &w.collectibles {
        if let Some((k, l)) = names.get(c.as_str()) {
            let label = if ["sloop", "mercer", "slug"].contains(k) { format!("{l} (nicht eingesammelt)") } else { l.to_string() };
            pts.push(json!({"cat": k, "x": m(*x), "y": m(*y), "n": 1, "label": label}));
        }
    }
    // Absturzstellen: offene (pod) und bereits geleerte (podx). Eingesammelte Slugs, Sloops und Sphären stehen
    // nur als Pfad der entfernten Objekte im Spielstand, ohne Ort; deshalb gibt es sie nur als Zahl.
    for (x, y, z, st) in &w.pods {
        pts.push(json!({"cat": if *st { "podx" } else { "pod" }, "x": m(*x), "y": m(*y), "z": m(*z), "n": 1, "label": if *st { "Absturzstelle (geleert)" } else { "Absturzstelle (offen)" }}));
    }
    for p in &w.players {
        let mut pt = json!({"cat": "player", "x": m(p.x), "y": m(p.y), "z": m(p.z), "n": 1, "label": format!("Spieler: {}", p.name)});
        if let Some(u) = p.handle {
            pt["u"] = json!(u);
        }
        pts.push(pt);
    }
    for (x, y, inv) in &w.crates {
        let items_txt: Vec<String> = inv.iter().flat_map(|c| c.iter().map(|(k, v)| format!("{}× {}", v as i64, g.iname(k))).collect::<Vec<_>>()).collect();
        pts.push(json!({"cat": "crate", "x": m(*x), "y": m(*y), "n": 1, "label": format!("Abbaukiste: {}", items_txt.join(", "))}));
    }
    out.insert("mappoints".into(), Value::Array(pts));
    let mut lines = vec![];
    for b in bl {
        let c = b.c.as_str();
        let k = if c.contains("ConveyorBelt") || c.contains("ConveyorLift") {
            Some("belt")
        } else if c.starts_with("Build_Pipeline") {
            Some("pipe")
        } else if c == "Build_PipeHyper_C" {
            Some("tube")
        } else if c == "Build_RailroadTrack_C" {
            Some("rail")
        } else {
            None
        };
        if let (Some(k), false) = (k, b.spline.is_empty()) {
            let (cs, sn) = (b.yaw.to_radians().cos(), b.yaw.to_radians().sin());
            let p: Vec<(f64, f64, f64)> = b.spline.iter().map(|s_| (b.x + cs * s_[0] - sn * s_[1], b.y + sn * s_[0] + cs * s_[1], b.z + s_[2])).collect();
            for w2 in p.windows(2) {
                let (a, bb) = (w2[0], w2[1]);
                if ((a.0 - bb.0).powi(2) + (a.1 - bb.1).powi(2)).sqrt() > 50.0 {
                    let mut ln = json!({"cat": k, "x1": m(a.0), "y1": m(a.1), "x2": m(bb.0), "y2": m(bb.1), "z1": m(a.2), "z2": m(bb.2), "z": m((a.2 + bb.2) / 2.0)});
                    if let Some(u) = b.built_by {
                        ln["u"] = json!(u);
                    }
                    lines.push(ln);
                }
            }
        }
        if c == "Build_PowerLine_C" {
            for wr in &b.wire {
                lines.push(json!({"cat": "wire", "x1": m(wr[0][0]), "y1": m(wr[0][1]), "x2": m(wr[1][0]), "y2": m(wr[1][1])}));
            }
        }
    }
    out.insert("maplines".into(), Value::Array(lines));

    // ---------- Sammel-Route: übrige Sammelobjekte mit Höhe ----------
    let ck: HashMap<&str, &str> = [("BP_WAT1_C", "sloop"), ("BP_WAT2_C", "mercer"), ("BP_Crystal_C", "slug1"), ("BP_Crystal_mk2_C", "slug2"), ("BP_Crystal_mk3_C", "slug3")].into_iter().collect();
    let collect: Vec<Value> = w.collectibles.iter().filter_map(|(c, x, y, z)| ck.get(c.as_str()).map(|k| json!({"k": k, "x": m(*x), "y": m(*y), "z": m(*z)}))).collect();
    out.insert("collect".into(), Value::Array(collect));

    // ---------- Ressourcenknoten: Position, Art, belegt/frei, Extraktor darauf ----------
    // Rohstoff (r) und Reinheit (p, 0 unrein, 1 normal, 2 rein) stehen nicht im Spielstand. Sie kommen aus der festen Liste der
    // Standardwelt (nodes1.0.json); Welten mit zufälligen Knoten (ab Spiel 1.2) erkennt sie nicht, dort gilt der Mod live (ui/knoten.js).
    // k: n Knoten, c Brunnen-Kern, s Satellit (g = Zeile des Kerns), g Geysir. o: 1 belegt. e: Extraktor (Gebäude, Takt, Klasse).
    let ext_on: HashMap<&str, &Building> = bl.iter().filter_map(|b| b.res.as_deref().map(|r| (r, b))).collect();
    let mut nrows: Vec<Value> = vec![];
    let mut cores: Vec<(usize, f64, f64)> = vec![];
    let put_known = |v: &mut Value, k: &str, kn: &Option<(String, u8, f64, f64)>| {
        if let Some((r, p, _, _)) = kn {
            if k != "g" {
                v["r"] = json!(r);
            }
            if k != "c" {
                v["p"] = json!(p);
            }
        }
    };
    for (ni, n) in w.nodes.iter().enumerate().filter(|(_, n)| n.c != "BP_FrackingSatellite_C") {
        let k = match n.c.as_str() { "BP_ResourceNode_C" => "n", "BP_ResourceNodeGeyser_C" => "g", _ => "c" };
        let mut v = json!({"k": k, "x": m(n.x), "y": m(n.y), "z": m(n.z), "o": 0});
        put_known(&mut v, k, &known[ni]);
        if let Some(b) = ext_on.get(n.inst.as_str()) {
            v["o"] = json!(1);
            v["e"] = json!({"b": g.bname(&b.c), "t": b.c, "c": rn(b.clock, 3)});
            if b.c == "Build_OilPump_C" {
                v["r"] = json!("Desc_LiquidOil_C");
            }
        }
        if k == "c" {
            cores.push((nrows.len(), n.x, n.y));
        }
        nrows.push(v);
    }
    for (ni, n) in w.nodes.iter().enumerate().filter(|(_, n)| n.c == "BP_FrackingSatellite_C") {
        let near = cores.iter().min_by(|a, b| (a.1 - n.x).hypot(a.2 - n.y).partial_cmp(&(b.1 - n.x).hypot(b.2 - n.y)).unwrap_or(std::cmp::Ordering::Equal)).map(|c| c.0);
        let mut v = json!({"k": "s", "x": m(n.x), "y": m(n.y), "z": m(n.z), "o": 0});
        put_known(&mut v, "s", &known[ni]);
        if let Some(c) = near {
            v["g"] = json!(c);
        }
        if let Some(b) = ext_on.get(n.inst.as_str()) {
            v["o"] = json!(1);
            v["e"] = json!({"b": g.bname(&b.c), "t": b.c, "c": rn(b.clock, 3)});
        }
        nrows.push(v);
    }
    // Kern ist belegt, sobald der Brunnenkopf steht (Smasher am Kern)
    out.insert("nodes".into(), Value::Array(nrows));

    // ---------- Fabrik-Inseln: Maschinen, die nah beieinander stehen ----------
    // Zwei Maschinen gehören zur selben Insel, wenn sie höchstens LINK Meter (Draufsicht) auseinander stehen.
    const LINK: f64 = 15000.0;
    let seeds: Vec<&Building> = bl.iter().filter(|b| matches!(mcat(&b.c), Some("prod" | "extract" | "power"))).collect();
    let mut parent: Vec<usize> = (0..seeds.len()).collect();
    fn root(p: &mut [usize], mut i: usize) -> usize {
        while p[i] != i {
            p[i] = p[p[i]];
            i = p[i];
        }
        i
    }
    let mut grid: HashMap<(i64, i64), Vec<usize>> = HashMap::new();
    for (i, b) in seeds.iter().enumerate() {
        grid.entry(((b.x / LINK).floor() as i64, (b.y / LINK).floor() as i64)).or_default().push(i);
    }
    for (i, b) in seeds.iter().enumerate() {
        let (gx, gy) = ((b.x / LINK).floor() as i64, (b.y / LINK).floor() as i64);
        for dx in -1..=1 {
            for dy in -1..=1 {
                if let Some(v) = grid.get(&(gx + dx, gy + dy)) {
                    for &j in v {
                        if j > i && (seeds[j].x - b.x).hypot(seeds[j].y - b.y) <= LINK {
                            let (a, c) = (root(&mut parent, i), root(&mut parent, j));
                            if a != c {
                                parent[a] = c;
                            }
                        }
                    }
                }
            }
        }
    }
    let mut groups_i: BTreeMap<usize, Vec<usize>> = BTreeMap::new();
    for i in 0..seeds.len() {
        let r = root(&mut parent, i);
        groups_i.entry(r).or_default().push(i);
    }
    let raw_res = g.tab("resources");
    let mut isl: Vec<(f64, Value, Vec<usize>)> = vec![];
    for (_, mem) in groups_i {
        let bs: Vec<&Building> = mem.iter().map(|&i| seeds[i]).collect();
        let n = bs.len() as f64;
        let (cx, cy, cz) = (bs.iter().map(|b| b.x).sum::<f64>() / n, bs.iter().map(|b| b.y).sum::<f64>() / n, bs.iter().map(|b| b.z).sum::<f64>() / n);
        let rad = bs.iter().map(|b| (b.x - cx).hypot(b.y - cy)).fold(0.0, f64::max);
        let mut made = Ctr::default();
        let mut used = Ctr::default();
        let mut ext = Ctr::default();
        let (mut np, mut ne, mut ng) = (0, 0, 0);
        for b in &bs {
            match mcat(&b.c) {
                Some("prod") => np += 1,
                Some("extract") => {
                    ne += 1;
                    ext.add(&g.bname(&b.c), 1.0);
                }
                _ => ng += 1,
            }
            let Some(rec) = b.recipe.as_deref().and_then(|r| recipes.get(r)) else { continue };
            let f = 60.0 / num(&rec["time"]) * b.clock;
            for (it, a) in amounts(&rec["ingredients"]) {
                used.add(&it, a * f);
            }
            for (it, a) in amounts(&rec["products"]) {
                made.add(&it, a * f * b.boost);
            }
        }
        let mut net: Vec<(String, f64)> = made.keys.iter().chain(used.keys.iter()).collect::<std::collections::BTreeSet<_>>().into_iter()
            .map(|k| (k.clone(), made.get(k) - used.get(k))).collect();
        net.sort_by(|a, b| b.1.abs().partial_cmp(&a.1.abs()).unwrap_or(std::cmp::Ordering::Equal));
        let row = |k: &str, v: f64| json!({"id": k, "name": g.iname(k), "rate": rn(v.abs(), 1)});
        let gives: Vec<Value> = net.iter().filter(|(_, v)| *v > 0.05).take(6).map(|(k, v)| row(k, *v)).collect();
        let needs: Vec<Value> = net.iter().filter(|(k, v)| *v < -0.05 && !raw_res.contains_key(k)).take(6).map(|(k, v)| row(k, *v)).collect();
        let raw: Vec<Value> = net.iter().filter(|(k, v)| *v < -0.05 && raw_res.contains_key(k)).take(6).map(|(k, v)| row(k, *v)).collect();
        let mined: Vec<String> = ext.most_common().iter().take(4).map(|(k, n)| format!("{}× {k}", *n as i64)).collect();
        let main = gives.first().and_then(|v| v["name"].as_str()).map(|s| s.to_string())
            .unwrap_or_else(|| if ne > ng { "Förderung".into() } else { "Kraftwerke".into() });
        isl.push((n, json!({"x": m(cx), "y": m(cy), "z": m(cz), "r": m(rad), "machines": mem.len(), "prod": np, "extract": ne, "power": ng,
            "main": main, "gives": gives, "needs": needs, "raw": raw, "mined": mined}), mem));
    }
    isl.sort_by(|a, b| b.0.partial_cmp(&a.0).unwrap_or(std::cmp::Ordering::Equal));
    let mut seed_island = vec![0usize; seeds.len()];
    let islands: Vec<Value> = isl.into_iter().enumerate().map(|(i, (_, mut v, mem))| {
        v["id"] = json!(i + 1);
        for j in mem {
            seed_island[j] = i + 1;
        }
        v
    }).collect();
    out.insert("islands".into(), Value::Array(islands));

    // ---------- Maschinen einzeln (für „Bereich messen“ auf der Karte) ----------
    // Position, Rezept, Takt, Somersloop-Faktor, Produktivität, Strom; Kraftwerke mit Leistung und Brennstoff
    let mut machines = vec![];
    // gleiche Reihenfolge wie `seeds`, deshalb passt der Index für die Insel-Nummer
    for (idx, b) in bl.iter().filter(|b| matches!(mcat(&b.c), Some("prod" | "extract" | "power"))).enumerate() {
        let mut v = json!({"x": m(b.x), "y": m(b.y), "k": mcat(&b.c), "b": g.bname(&b.c), "t": b.c, "c": rn(b.clock, 3), "p": rn(b.prod, 2), "i": seed_island[idx]});
        if let Some(r) = &b.recipe {
            v["r"] = json!(r);
        }
        if (b.boost - 1.0).abs() > 1e-6 {
            v["s"] = json!(rn(b.boost, 3));
        }
        if let Some(d) = g.buildings().get(&b.c.replace("Build_", "Desc_")) {
            let md = &d["metadata"];
            let pc = num(&md["powerConsumption"]);
            if pc != 0.0 {
                let ex = md["powerConsumptionExponent"].as_f64().unwrap_or(1.321928);
                v["mw"] = json!(rn(pc * b.clock.powf(ex) * b.boost * b.boost, 2));
            }
        }
        if b.c == "Build_WaterPump_C" {
            v["out"] = json!([["Desc_Water_C", rn(120.0 * b.clock, 2)]]);
        }
        if let Some(gd) = g.generators().get(&b.c.replace("Build_", "Desc_")) {
            let cap = num(&gd["powerProduction"]) * b.clock;
            v["gen"] = json!(rn(cap, 1));
            let mut ins = vec![];
            if let Some(fuel) = &b.fuel {
                let ev = items.get(fuel).map(|i| num(&i["energyValue"])).unwrap_or(0.0);
                if ev > 0.0 {
                    ins.push(json!([fuel, rn(cap / ev * 60.0, 3)]));
                }
            }
            // Kohle- und Atomkraftwerke brauchen zusätzlich Wasser (Kohle: 75 MW → 45 m³/min)
            let wr = num(&gd["waterToPowerRatio"]);
            if wr > 0.0 {
                ins.push(json!(["Desc_Water_C", rn(cap * wr * 60.0 / 1000.0, 2)]));
            }
            if !ins.is_empty() {
                v["in"] = Value::Array(ins);
            }
        } else if b.c.contains("GeoThermal") {
            v["gen"] = json!(rn(b.pwr.as_ref().and_then(|p| p.f("mBaseProduction")).unwrap_or(0.0), 1));
        }
        // Kraftwerk oder Maschine ohne Anschluss an ein Stromnetz
        if !w.grids.is_empty() && b.grid.is_none() && (v.get("gen").is_some() || v.get("mw").is_some()) {
            v["ng"] = json!(1);
        }
        machines.push(v);
    }
    out.insert("machines".into(), Value::Array(machines));

    // ---------- Kennzahlen ----------
    let sink = w.sub("FGResourceSinkSubsystem");
    let tod = w.sub("BP_TimeOfDaySubsystem_C");
    let gp = w.sub("BP_GamePhaseManager_C").s("mCurrentGamePhase").and_then(|p| p.rsplit('_').next()).and_then(|x| x.parse::<i64>().ok()).unwrap_or(0);
    let cap_gw: f64 = gen.iter().map(|x| x.1.cap).sum::<f64>() / 1000.0;
    let run_gw: f64 = gen.iter().map(|x| x.1.act).sum::<f64>() / 1000.0;
    let cons_max = cons.sum() / 1000.0;
    let cons_snap = snap.sum() / 1000.0;
    let fuel_need: f64 = gen.iter().filter(|(c, _)| c.contains("Fuel")).map(|x| x.1.fuel).sum();
    let fuel_made = item_prod.get("Desc_LiquidFuel_C");
    let has_rec = |b: &Building| b.recipe.as_ref().map(|r| recipes.contains_key(r)).unwrap_or(false);
    let prodm = bl.iter().filter(|b| has_rec(b)).count();
    let idle = bl.iter().filter(|b| has_rec(b) && b.prod < 0.5).count();
    let mut scratch = HashMap::new();
    let blocked = bl.iter().filter(|b| has_rec(b) && b.prod < 0.5 && idle_reason(b, &recipes[b.recipe.as_ref().unwrap()], &mut scratch) == "Ausgang voll").count();
    let sloops_used: f64 = bl.iter().map(|b| b.potential_inv.get("Desc_WAT1_C")).sum();
    let shards: f64 = bl.iter().map(|b| b.potential_inv.get("Desc_CrystalShard_C")).sum();
    let stats = w.sub("FGStatisticsSubsystem");
    let map_pairs = |p: &Props, n: &str| -> Vec<(String, V)> {
        match p.get(n) {
            Some(V::Map(m)) => m.iter().map(|(k, v)| (k.as_s().unwrap_or("").to_string(), v.clone())).collect(),
            _ => vec![],
        }
    };
    let killed = map_pairs(&stats, "mCreaturesKilledCount");
    let kills_total: f64 = killed.iter().filter_map(|(_, v)| v.as_f()).sum();
    let built: f64 = map_pairs(&stats, "mActorsBuiltCount").iter().filter_map(|(_, v)| v.props().and_then(|p| p.f("Total"))).sum();
    let total_points = sink.arr("mTotalPoints").first().and_then(|v| v.as_f()).unwrap_or(0.0);
    let sink_rate = sink.arr("mGlobalPointHistoryValues").first().and_then(|v| v.props()).map(|p| p.arr("Values").last().and_then(|v| v.as_f()).unwrap_or(0.0)).unwrap_or(0.0);
    let schem_type = |k: &str| schem.get(k).map(|x| s(&x["type"]).to_string()).unwrap_or_default();
    // wie im Tab Alternativrezepte: freigeschaltete Rezepte zählen, nicht gekaufte Freischaltungen
    // (eine Freischaltung kann mehrere Rezepte bringen, manche kommen aus der MAM)
    let alts_n = {
        let avail: HashSet<String> = refs(w.sub("FGRecipeManager").arr("mAvailableRecipes")).into_iter().collect();
        recipes.iter().filter(|(k, r)| r["alternate"].as_bool() == Some(true) && avail.contains(*k)).count()
    };
    let mam_n = bought.iter().filter(|k| schem_type(k) == "EST_MAM").count();
    let mut hd_stored: f64 = central.arr("mStoredItems").iter().filter_map(|x| x.props())
        .filter(|p| p.s("ItemClass").map(|c| c.ends_with("Desc_HardDrive_C")).unwrap_or(false)).filter_map(|p| p.f("Amount")).sum();
    for b in bl {
        hd_stored += b.storage_inv.get("Desc_HardDrive_C") + b.input_inv.get("Desc_HardDrive_C") + b.output_inv.get("Desc_HardDrive_C");
    }
    for p in &w.players {
        hd_stored += p.inventory.get("Desc_HardDrive_C");
    }
    let ov: Vec<(&str, &str, Value, &str)> = vec![
        ("playHours", "Spielzeit", json!(rn(w.play_seconds as f64 / 3600.0, 1)), "h"),
        ("day", "Ingame-Tag", json!(tod.f("mNumberOfPassedDays").unwrap_or(0.0) as i64), ""),
        ("phase", "Weltraumlift-Phasen geliefert", json!(gp), "von 5"),
        ("targetPhase", "Weltraumlift-Phase in Arbeit", json!(target_phase), ""),
        ("tier", "Höchstes Tier", json!(top_tier), ""),
        ("buildings", "Platzierte Bauteile", json!(bl.len() + w.lightweight.len()), ""),
        ("machines", "Produktionsmaschinen", json!(prodm), ""),
        ("idle", "Maschinen unter 50 %", json!(idle), ""),
        ("blocked", "davon mit vollem Ausgang", json!(blocked), ""),
        ("capGW", "Kraftwerkskapazität", json!(rn(cap_gw, 1)), "GW"),
        ("runGW", "davon laufend", json!(rn(run_gw, 1)), "GW"),
        ("consMax", "Verbrauch maximal", json!(rn(cons_max, 1)), "GW"),
        ("gridGW", "davon am Stromnetz", json!(rn(if w.grids.is_empty() { cap_gw } else { grid_cap }, 1)), "GW"),
        ("gridMax", "Volllast am Stromnetz", json!(rn(if w.grids.is_empty() { cons_max } else { grid_max }, 1)), "GW"),
        ("consSnap", "Verbrauch beim Speichern", json!(rn(cons_snap, 1)), "GW"),
        ("fuelNeed", "Treibstoffbedarf Kraftwerke", json!(r0(fuel_need)), "m³/min"),
        ("fuelMade", "Treibstoffproduktion (Soll)", json!(r0(fuel_made)), "m³/min"),
        ("sinkPoints", "AWESOME-Sink-Punkte", json!(total_points as i64), ""),
        ("coupons", "Ungenutzte Coupons", json!(sink.f("mNumResourceSinkCoupons").unwrap_or(0.0) as i64), ""),
        ("sinkRate", "Sink-Punkte pro Minute (zuletzt)", json!(sink_rate as i64), ""),
        ("sloopsUsed", "Somersloops in Maschinen", json!(sloops_used as i64), ""),
        ("shards", "Power Shards in Maschinen", json!(shards as i64), ""),
        ("unclaimed", "Unausgewählte Festplatten", json!(unclaimed.len()), ""),
        ("beltKm", "Förderbänder", json!(rn(belt_m / 1000.0, 1)), "km"),
        ("pipeKm", "Rohre", json!(rn(pipe_m / 1000.0, 1)), "km"),
        ("tubeKm", "Hypertubes", json!(rn(tube_m / 1000.0, 1)), "km"),
        ("wireKm", "Stromleitungen", json!(rn(wire_m / 1000.0, 1)), "km"),
        ("kills", "Erlegte Kreaturen", json!(kills_total as i64), ""),
        ("built", "Jemals gebaut", json!(built as i64), ""),
        ("alts", "Alternativrezepte freigeschaltet", json!(alts_n), ""),
        ("mam", "MAM-Forschungen", json!(mam_n), ""),
        ("saved", "Gespeichert", json!(fmt_date(w.saved_ms)), ""),
        ("hdStored", "Unerforschte Festplatten im Lager", json!(hd_stored as i64), ""),
        ("fuelMargin", "Treibstoff-Reserve (Soll)", json!(rn(fuel_made - fuel_need, 1)), "m³/min"),
    ];
    out.insert("overview".into(), Value::Array(ov.into_iter().map(|(k, l, v, u)| json!({"key": k, "label": l, "value": v, "unit": u})).collect()));

    // ---------- Spieler und Kreaturen ----------
    out.insert("players".into(), Value::Array(w.players.iter().map(|p| json!({"name": p.name, "x": r0(p.x / 100.0), "y": r0(p.y / 100.0), "z": r0(p.z / 100.0),
        "items": p.inventory.sum() as i64, "slots": p.inventory.keys.len(), "gifts": p.inventory.get("Desc_Gift_C") as i64})).collect()));
    let creature: HashMap<&str, &str> = [("SpitterDesertSmall", "Spitter (Wüste)"), ("SpitterDesertAlpha", "Alpha-Spitter (Wüste)"), ("Hog", "Fluffy-tailed Hog"),
        ("Stinger_Child", "Small Stinger"), ("AlphaHog", "Alpha Hog"), ("SpitterAquaticSmall", "Spitter (Wasser)"), ("SpitterAquaticAlpha", "Alpha-Spitter (Wasser)"),
        ("NonFlyingBird", "Non-flying Bird"), ("Stinger", "Stinger"), ("EliteStinger", "Elite Stinger"), ("NuclearHog", "Nuclear Hog"), ("CliffHog", "Cliff Hog")].into_iter().collect();
    let mut kills: Vec<Value> = killed.iter().map(|(path, n)| {
        let c = last(path);
        let c = c.strip_prefix("Char_").unwrap_or(c);
        let c = c.strip_suffix("_C").unwrap_or(c);
        json!({"creature": creature.get(c).copied().unwrap_or(c), "count": n.as_f().unwrap_or(0.0) as i64})
    }).collect();
    kills.sort_by_key(|k| -k["count"].as_i64().unwrap_or(0));
    out.insert("kills".into(), Value::Array(kills));

    // ---------- Alternativrezepte, Rohstoffbewertung, Festplatten ----------
    let avail: HashSet<String> = refs(w.sub("FGRecipeManager").arr("mAvailableRecipes")).into_iter().collect();
    let mut unlocked_by: HashMap<String, Vec<String>> = HashMap::new();
    for (sk, s_) in schem {
        if let Some(rs) = s_["unlock"]["recipes"].as_array() {
            for r in rs {
                unlocked_by.entry(s(r).to_string()).or_default().push(sk.clone());
            }
        }
    }
    let sname = |x: &str| schem.get(x).map(|v| s(&v["name"]).to_string()).unwrap_or_else(|| x.to_string()).replace("Alternate: ", "");
    let mut pending: HashMap<String, (i64, Vec<String>)> = HashMap::new();
    for (id, opts) in &unclaimed {
        for o in opts {
            pending.insert(o.clone(), (*id, opts.iter().filter(|x| *x != o).map(|x| sname(x)).collect()));
        }
    }
    let reqname = |q: &str| -> String {
        match schem.get(q) {
            None => q.replace("Schematic_", "").replace("_C", ""),
            Some(v) => {
                let t = s(&v["type"]);
                format!("{}{}", s(&v["name"]), if t == "EST_Milestone" { format!(" (Tier {})", v["tier"].as_i64().unwrap_or(0)) } else if t == "EST_MAM" { " (MAM)".into() } else { String::new() })
            }
        }
    };
    let rate = |lst: &Value, rec: &Value| -> String {
        let f = 60.0 / num(&rec["time"]);
        amounts(lst).iter().map(|(it, a)| format!("{} {}", gwnum(a * f), g.iname(it))).collect::<Vec<_>>().join(" + ")
    };
    let mut making = Ctr::default();
    let mut running = Ctr::default();
    for b in bl {
        if let Some(r) = &b.recipe {
            running.add(r, 1.0);
            if let Some(rec) = recipes.get(r) {
                for (it, _) in amounts(&rec["products"]) {
                    making.add(&it, 1.0);
                }
            }
        }
    }
    let world_limit: HashMap<&str, f64> = WORLD_LIMITS.into_iter().collect();
    let weight = |k: &str| -> Option<f64> {
        if k == "Desc_Water_C" {
            Some(0.0)
        } else {
            world_limit.get(k).map(|v| 92100.0 / v)
        }
    };
    let machine_recipes: Vec<(&String, &Value)> = recipes.iter()
        .filter(|(_, r)| r["inMachine"].as_bool() == Some(true) && r["forBuilding"].as_bool() != Some(true) && r["producedIn"].as_array().map(|a| !a.is_empty()).unwrap_or(false))
        .collect();
    let mut std_for: HashMap<String, String> = HashMap::new();
    for (k, r) in &machine_recipes {
        if r["alternate"].as_bool() == Some(true) || rk_unpackage(k) || s(&r["producedIn"][0]) == "Desc_Converter_C" {
            continue;
        }
        let it = s(&r["products"][0]["item"]).to_string();
        if weight(&it).is_some() {
            continue;
        }
        let iname_ = items.get(&it).map(|i| s(&i["name"]).to_string()).unwrap_or_default();
        let take = match std_for.get(&it) {
            None => true,
            Some(cur) => s(&r["name"]) == iname_ && s(&recipes[cur]["name"]) != iname_,
        };
        if take {
            std_for.insert(it, (*k).clone());
        }
    }
    let mut memo: HashMap<String, BTreeMap<String, f64>> = HashMap::new();
    fn raw_of(item: &str, stack: &mut Vec<String>, memo: &mut HashMap<String, BTreeMap<String, f64>>, ctx: &RawCtx) -> BTreeMap<String, f64> {
        if (ctx.weight)(item).is_some() {
            return [(item.to_string(), 1.0)].into_iter().collect();
        }
        if let Some(m) = memo.get(item) {
            return m.clone();
        }
        let Some(rk) = ctx.std_for.get(item) else { return BTreeMap::new() };
        if stack.iter().any(|s_| s_ == item) {
            return BTreeMap::new();
        }
        stack.push(item.to_string());
        let res = recipe_raw(rk, item, stack, memo, ctx);
        stack.pop();
        memo.insert(item.to_string(), res.clone());
        res
    }
    fn recipe_raw(rk: &str, item: &str, stack: &mut Vec<String>, memo: &mut HashMap<String, BTreeMap<String, f64>>, ctx: &RawCtx) -> BTreeMap<String, f64> {
        let rec = &ctx.recipes[rk];
        let out = amounts(&rec["products"]).into_iter().find(|(i, _)| i == item).map(|x| x.1);
        let Some(out) = out.filter(|o| *o != 0.0) else { return BTreeMap::new() };
        let mut tot = BTreeMap::new();
        for (ing, a) in amounts(&rec["ingredients"]) {
            for (k, v) in raw_of(&ing, stack, memo, ctx) {
                *tot.entry(k).or_insert(0.0) += v * a / out;
            }
        }
        tot
    }
    struct RawCtx<'a> {
        recipes: &'a Map<String, Value>,
        std_for: &'a HashMap<String, String>,
        weight: &'a dyn Fn(&str) -> Option<f64>,
    }
    let rctx = RawCtx { recipes, std_for: &std_for, weight: &weight };
    let pts_of = |raw: &BTreeMap<String, f64>| -> f64 { raw.iter().map(|(k, v)| weight(k).unwrap_or(0.0) * v).sum() };
    let rawtext = |raw: &BTreeMap<String, f64>| -> String {
        let mut parts: Vec<(&String, &f64)> = raw.iter().collect();
        parts.sort_by(|a, b| {
            let ka = { let w_ = weight(a.0).unwrap_or(0.0); if w_ != 0.0 { -w_ * a.1 } else { 0.0 } };
            let kb = { let w_ = weight(b.0).unwrap_or(0.0); if w_ != 0.0 { -w_ * b.1 } else { 0.0 } };
            ka.partial_cmp(&kb).unwrap_or(std::cmp::Ordering::Equal)
        });
        let t: Vec<String> = parts.into_iter().filter(|(_, v)| **v > 1e-9).map(|(k, v)| format!("{} {}", gwnum(*v), g.iname(k))).collect();
        if t.is_empty() { "–".into() } else { t.join(" + ") }
    };
    let order = |st: &str| match st {
        "Freigeschaltet" => 0,
        "Jetzt wählbar" => 1,
        "Per Festplatte erreichbar" => 2,
        "Noch gesperrt" => 3,
        "Unbekannt" => 4,
        _ => 2,
    };
    let mut alt: Vec<Map<String, Value>> = vec![];
    let mut eff: HashMap<String, (Option<i64>, Option<f64>, String, String, f64)> = HashMap::new();
    for (rk, rec) in recipes {
        if rec["alternate"].as_bool() != Some(true) {
            continue;
        }
        let sch = unlocked_by.get(rk).cloned().unwrap_or_default();
        let s0 = sch.first().and_then(|x| schem.get(x));
        let mut drive = Value::Null;
        let mut note = String::new();
        let pend: Vec<&String> = sch.iter().filter(|x| pending.contains_key(*x)).collect();
        let status;
        if avail.contains(rk) {
            status = "Freigeschaltet";
            let n = running.get(rk);
            if n > 0.0 {
                note = format!("läuft in {} Maschine(n)", n as i64);
            }
            if let Some(p) = pend.first() {
                let (d, others) = &pending[*p];
                if !note.is_empty() {
                    note.push_str(" · ");
                }
                note.push_str(&format!("wird zusätzlich auf Festplatte {d} angeboten, dort lieber {} nehmen", others.first().cloned().unwrap_or_default()));
            }
        } else if let Some(p) = pend.first() {
            status = "Jetzt wählbar";
            let (d, others) = &pending[*p];
            drive = json!(d);
            note = format!("Alternative auf derselben Festplatte: {}", others.join(", "));
        } else if let Some(s_) = s0 {
            let missing: Vec<String> = s_["requiredSchematics"].as_array().map(|a| a.iter().map(|x| s(x).to_string()).filter(|q| !bought.contains(q)).collect()).unwrap_or_default();
            if s(&s_["type"]) == "EST_MAM" {
                status = if missing.is_empty() { "Per MAM-Forschung" } else { "Noch gesperrt" };
                note = if missing.is_empty() { format!("MAM-Forschung „{}“", s(&s_["name"])) } else { format!("braucht: {}", missing.iter().map(|q| reqname(q)).collect::<Vec<_>>().join(", ")) };
            } else if !missing.is_empty() {
                status = "Noch gesperrt";
                note = format!("braucht: {}", missing.iter().map(|q| reqname(q)).collect::<Vec<_>>().join(", "));
            } else {
                status = "Per Festplatte erreichbar";
                note = "kann bei der nächsten Festplatte angeboten werden".into();
            }
        } else {
            status = "Unbekannt";
            note = "Freischaltweg nicht in den Spieldaten".into();
        }
        let mach = rec["producedIn"].as_array().and_then(|a| a.first()).map(|b| g.buildings().get(s(b)).map(|x| s(&x["name"]).to_string()).unwrap_or_default()).unwrap_or_default();
        let main = s(&rec["products"][0]["item"]).to_string();
        // Rohstoffbewertung
        let mut stack = vec![];
        let a = recipe_raw(rk, &main, &mut stack, &mut memo, &rctx);
        let sraw = if std_for.contains_key(&main) { Some(raw_of(&main, &mut stack, &mut memo, &rctx)) } else { None };
        let pa = pts_of(&a);
        let ps = sraw.as_ref().map(&pts_of);
        let saving = match ps { Some(p) if p != 0.0 => Some(r0(100.0 * (p - pa) / p)), _ => None };
        let per_min = rn(item_prod.get(&main), 1);
        let impact = ps.map(|p| rn((p - pa) * per_min, 1));
        let alt_raw = rawtext(&a);
        let std_raw = sraw.as_ref().map(&rawtext).unwrap_or_else(|| "kein Standardrezept".into());
        eff.insert(rk.clone(), (saving, impact, alt_raw.clone(), std_raw.clone(), per_min));
        let row = json!({"id": rk, "name": s(&rec["name"]).replace("Alternate: ", ""), "status": status, "order": order(status), "drive": drive,
            "makes": rate(&rec["products"], rec), "inputs": rate(&rec["ingredients"], rec), "machine": mach, "product": g.iname(&main),
            "producing": making.get(&main) as i64, "note": note, "saving": saving, "altRaw": alt_raw, "stdRaw": std_raw, "impact": impact});
        alt.push(row.as_object().unwrap().clone());
    }
    alt.sort_by(|a, b| {
        let k = |x: &Map<String, Value>| (x["order"].as_i64().unwrap_or(2), x["drive"].as_i64().unwrap_or(0), s(&x["name"]).to_string());
        k(a).cmp(&k(b))
    });
    let mut alt_by_schem: HashMap<String, Map<String, Value>> = HashMap::new();
    for row in &alt {
        for sk in unlocked_by.get(s(&row["id"])).cloned().unwrap_or_default() {
            alt_by_schem.insert(sk, row.clone());
        }
    }
    let mut hd = vec![];
    for (id, opts) in &unclaimed {
        let rows: Vec<Option<&Map<String, Value>>> = opts.iter().map(|o| alt_by_schem.get(o)).collect();
        let a_ = rows.first().copied().flatten();
        let b_ = rows.get(1).copied().flatten();
        let val = |r: Option<&Map<String, Value>>| r.and_then(|r| eff.get(s(&r["id"])));
        let (ea, eb) = (val(a_), val(b_));
        let label = |r: Option<&Map<String, Value>>, o: &str| r.map(|r| s(&r["name"]).to_string()).unwrap_or_else(|| sname(o));
        let mut rec_name_ = String::new();
        let mut why = String::new();
        let cand: Vec<(&Map<String, Value>, Option<&(Option<i64>, Option<f64>, String, String, f64)>)> = [(a_, ea), (b_, eb)].into_iter().filter_map(|(r, e)| r.map(|r| (r, e))).collect();
        let already: Vec<&&Map<String, Value>> = cand.iter().map(|(r, _)| r).filter(|r| s(&r["status"]) == "Freigeschaltet").collect();
        if !already.is_empty() && cand.len() == 2 {
            if let Some((r, _)) = cand.iter().find(|(r, _)| s(&r["status"]) != "Freigeschaltet") {
                rec_name_ = s(&r["name"]).to_string();
                why = format!("{} ist schon freigeschaltet", s(&already[0]["name"]));
            }
        } else {
            let used: Vec<&(&Map<String, Value>, Option<&(Option<i64>, Option<f64>, String, String, f64)>)> = cand.iter().filter(|(_, e)| e.and_then(|e| e.1).map(|i| i > 0.0).unwrap_or(false)).collect();
            if let Some((r, e)) = used.iter().max_by(|x, y| x.1.unwrap().1.partial_cmp(&y.1.unwrap().1).unwrap()) {
                let e = e.unwrap();
                rec_name_ = s(&r["name"]).to_string();
                why = format!("spart bei eurer aktuellen Produktion ≈ {} Rohstoffpunkte/min ({} % je Stück)", gwnum(r0(e.1.unwrap()) as f64), e.0.map(|x| x.to_string()).unwrap_or_default());
            } else {
                let sv: Vec<&(&Map<String, Value>, Option<&(Option<i64>, Option<f64>, String, String, f64)>)> = cand.iter().filter(|(_, e)| e.and_then(|e| e.0).is_some()).collect();
                if let Some((r, e)) = sv.iter().max_by_key(|x| x.1.unwrap().0.unwrap()) {
                    let e = e.unwrap();
                    let sav = e.0.unwrap();
                    rec_name_ = s(&r["name"]).to_string();
                    why = if sav > 0 {
                        format!("{sav} % weniger Rohstoffe je Stück")
                    } else if sav == 0 {
                        "spart keine Rohstoffe, braucht aber auch nicht mehr als das Standardrezept".into()
                    } else {
                        format!("beide Optionen brauchen mehr Rohstoffe als das Standardrezept; diese am wenigsten ({sav} %)")
                    };
                    if e.4 == 0.0 {
                        why.push_str(", stellt ihr aber derzeit nicht her");
                    }
                } else if let Some((r, _)) = cand.first() {
                    rec_name_ = s(&r["name"]).to_string();
                    why = "kein Standardrezept zum Vergleichen".into();
                }
            }
        }
        let raw_txt = |e: Option<&(Option<i64>, Option<f64>, String, String, f64)>| e.map(|e| format!("{} (Standard: {})", e.2, e.3)).unwrap_or_default();
        hd.push(json!({"drive": id, "optionA": label(a_, opts.first().map(|x| x.as_str()).unwrap_or("")),
            "optionB": if opts.len() > 1 { label(b_, &opts[1]) } else { String::new() },
            "savingA": ea.and_then(|e| e.0), "savingB": eb.and_then(|e| e.0), "impactA": ea.and_then(|e| e.1), "impactB": eb.and_then(|e| e.1),
            "rawA": raw_txt(ea), "rawB": raw_txt(eb), "recommend": rec_name_, "reason": why}));
    }
    out.insert("harddrives".into(), Value::Array(hd));
    out.insert("alternates".into(), Value::Array(alt.into_iter().map(Value::Object).collect()));

    // ---------- Planer: Rezepte und Waren ----------
    let mut prows = vec![];
    let mut producible = HashSet::new();
    for (k, r) in &machine_recipes {
        let pid = s(&r["producedIn"][0]);
        let b = g.buildings().get(pid);
        let md = b.map(|b| &b["metadata"]);
        let mut mw = md.map(|m| num(&m["powerConsumption"])).unwrap_or(0.0);
        if r["isVariablePower"].as_bool() == Some(true) {
            mw = (num(&r["minPower"]) + num(&r["maxPower"])) / 2.0;
        }
        let outs: Vec<Value> = amounts(&r["products"]).into_iter().map(|(i, a)| json!([i, a])).collect();
        if let Some(first) = amounts(&r["products"]).first() {
            producible.insert(first.0.clone());
        }
        prows.push(json!({"id": k, "name": rec_name(r), "machine": b.map(|b| s(&b["name"])).unwrap_or(""), "machineId": pid, "time": num(&r["time"]),
            "ins": amounts(&r["ingredients"]).into_iter().map(|(i, a)| json!([i, a])).collect::<Vec<_>>(), "outs": outs,
            "alt": r["alternate"].as_bool().unwrap_or(false), "unlocked": avail.contains(*k),
            "std": std_for.get(s(&r["products"][0]["item"])).map(|x| x == *k).unwrap_or(false),
            "mw": mw, "exp": md.and_then(|m| m["powerConsumptionExponent"].as_f64()).unwrap_or(1.321929)}));
    }
    out.insert("recipes".into(), Value::Array(prows));
    // Höchste freigeschaltete Band- und Rohrstufe (1-basiert, 0 = keine) für den Planer
    let top_tier = |ids: &[&str]| ids.iter().rposition(|r| avail.contains(*r)).map(|i| i + 1).unwrap_or(0);
    out.insert("transport".into(), json!({
        "belt": top_tier(&["Recipe_ConveyorBeltMk1_C", "Recipe_ConveyorBeltMk2_C", "Recipe_ConveyorBeltMk3_C", "Recipe_ConveyorBeltMk4_C", "Recipe_ConveyorBeltMk5_C", "Recipe_ConveyorBeltMk6_C"]),
        "pipe": top_tier(&["Recipe_Pipeline_C", "Recipe_PipelineMK2_C"])
    }));
    let mut irows = vec![];
    for (k, it) in items {
        let liq = it["liquid"].as_bool().unwrap_or(false);
        irows.push(json!({"id": k, "name": s(&it["name"]), "liquid": liq, "raw": weight(k).is_some(), "weight": rn(weight(k).unwrap_or(0.0), 3),
            "world": world_limit.get(k.as_str()).copied(), "producible": producible.contains(k), "stack": it["stackSize"].clone(),
            "sink": if liq { 0 } else { it["sinkPoints"].as_f64().unwrap_or(0.0) as i64 }}));
    }
    out.insert("items".into(), Value::Array(irows));
    out.insert("wiki".into(), wiki(g));
    Built { datasets: out }
}

/// Datum als "TT.MM.JJJJ HH:MM UTC"
pub fn fmt_date(ms: i64) -> String {
    let secs = ms.div_euclid(1000);
    let days = secs.div_euclid(86400);
    let rem = secs.rem_euclid(86400);
    // Tage seit 1970 in Datum (Howard Hinnant)
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = if m <= 2 { y + 1 } else { y };
    format!("{:02}.{:02}.{} {:02}:{:02} UTC", d, m, y, rem / 3600, (rem % 3600) / 60)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn datum() {
        assert_eq!(fmt_date(0), "01.01.1970 00:00 UTC");
        assert_eq!(fmt_date(1_796_858_162_460), "09.12.2026 23:16 UTC");
    }

    #[test]
    fn zahlen() {
        assert_eq!(gwnum(0.45), "0,45");
        assert_eq!(gwnum(2.0), "2");
        assert_eq!(gwnum(12.5), "12,5");
        assert_eq!(r0(2.5), 2);
        assert_eq!(rn(1.25, 1), 1.2);
    }

    #[test]
    fn foerderung() {
        use crate::world::NodeObj;
        let g = Game::load();
        let node = |inst: &str, c: &str, x: f64| NodeObj { inst: inst.into(), c: c.into(), x, y: 0.0, z: 0.0 };
        let mut w = World::default();
        w.nodes = vec![node("A", "BP_ResourceNode_C", 0.0), node("B", "BP_ResourceNode_C", 1e5), node("K", "BP_FrackingCore_C", 5e5),
            node("S", "BP_FrackingSatellite_C", 5.1e5), node("C", "BP_ResourceNode_C", 9e5), node("D", "BP_ResourceNode_C", 9.5e5)];
        let ext = |c: &str, res: &str, clock: f64| Building { c: c.into(), res: Some(res.into()), clock, ..Default::default() };
        w.buildings = vec![ext("Build_MinerMk2_C", "A", 1.5), ext("Build_MinerMk1_C", "B", 1.0), ext("Build_FrackingSmasher_C", "K", 2.0),
            ext("Build_FrackingExtractor_C", "S", 1.0), ext("Build_OilPump_C", "C", 1.0)];
        let k = |r: &str, p: u8| Some((r.to_string(), p, 0.0, 0.0));
        // D hat keinen Extraktor, B keine bekannte Reinheit
        let known = vec![k("Desc_OreIron_C", 2), None, None, k("Desc_NitrogenGas_C", 0), k("Desc_Coal_C", 1), k("Desc_OreCopper_C", 2)];
        let got = extraction(&w, &g, &known);
        let rate = |it: &str| got.iter().filter(|x| x.0 == it).map(|x| x.2).sum::<f64>();
        assert_eq!(got.len(), 3);
        assert!((rate("Desc_OreIron_C") - 360.0).abs() < 1e-6);     // Mk.2 120 × rein 2 × 150 %
        assert!((rate("Desc_NitrogenGas_C") - 60.0).abs() < 1e-6);  // Extraktor 60 × unrein 0,5 × Druckerzeuger 200 %
        assert!((rate("Desc_LiquidOil_C") - 120.0).abs() < 1e-6);   // Ölpumpe auf normalem Knoten, Ware immer Rohöl
        assert_eq!(got.iter().find(|x| x.0 == "Desc_OreIron_C").unwrap().1, "Miner Mk.2");
        // angehalten: Miner fördert nichts, Brunnen mit angehaltenem Druckerzeuger auch nicht
        w.buildings[0].paused = true;
        w.buildings[2].paused = true;
        let got = extraction(&w, &g, &known);
        assert!(got.iter().all(|x| x.0 != "Desc_OreIron_C"));
        assert!(got.iter().filter(|x| x.0 == "Desc_NitrogenGas_C").all(|x| x.2 == 0.0));
    }

    #[test]
    fn spieldaten() {
        let g = Game::load();
        assert!(g.items().len() > 150);
        assert_eq!(g.iname("Desc_IronPlate_C"), "Iron Plate");
        assert_eq!(g.bname("Build_SmelterMk1_C"), "Smelter");
    }
}

// ---------- Wiki: Spieldaten zum Nachschlagen (fest, ohne Spielstand) ----------

/// Zahl hinter einem Stichwort in einer Beschreibung, z. B. „Capacity: 300 m³“ → 300
fn num_after(text: &str, key: &str) -> Option<f64> {
    let i = text.find(key)? + key.len();
    let digits: String = text[i..].chars().skip_while(|c| c.is_whitespace()).take_while(|c| c.is_ascii_digit() || *c == ',' || *c == '.').collect();
    digits.replace(',', "").parse().ok()
}

/// Waren, Rezepte, Gebäude, Freischaltungen und Kosten für das Wiki. Einmal berechnet, dann zwischengespeichert.
pub fn wiki(g: &Game) -> Value {
    g.wiki_cache.get_or_init(|| wiki_build(g)).clone()
}

fn wiki_build(g: &Game) -> Value {
    let items = g.items();
    let blds = g.buildings();
    let schem = g.schematics();
    // Freischaltung je Rezept: die naheliegendste Quelle zuerst (HUB, Meilenstein, MAM, Festplatte, Shop)
    let rank = |t: &str| match t { "EST_Tutorial" => 0, "EST_Milestone" => 1, "EST_MAM" => 2, "EST_Alternate" | "EST_HardDrive" => 3, "EST_ResourceSink" => 4, _ => 5 };
    let mut unlock: HashMap<String, (i32, Value)> = HashMap::new();
    for s_ in schem.values() {
        let t = s(&s_["type"]);
        let label = match t {
            "EST_Tutorial" => s(&s_["name"]).to_string(),
            "EST_Milestone" => format!("Tier {} · {}", s_["tier"].as_i64().unwrap_or(0), s(&s_["name"])),
            "EST_MAM" => format!("MAM · {}", s(&s_["name"])),
            "EST_Alternate" | "EST_HardDrive" => "Festplatte".to_string(),
            "EST_ResourceSink" => "AWESOME Shop".to_string(),
            _ => s(&s_["name"]).to_string(),
        };
        if let Some(rs) = s_["unlock"]["recipes"].as_array() {
            for r in rs {
                let k = s(r).to_string();
                let rk = rank(t);
                if unlock.get(&k).map(|(o, _)| rk < *o).unwrap_or(true) {
                    unlock.insert(k, (rk, json!(label)));
                }
            }
        }
    }
    let pairs = |v: &Value| -> Vec<Value> { amounts(v).into_iter().map(|(i, a)| json!([i, rn(a, 4)])).collect() };
    // Rezepte für Waren (Maschine oder Werkbank) und Baukosten der Gebäude
    let mut recs = vec![];
    let mut cost: HashMap<String, Vec<Value>> = HashMap::new();
    let mut machines: HashSet<String> = HashSet::new();
    for (k, r) in g.recipes() {
        if r["forBuilding"].as_bool() == Some(true) {
            if let Some(p) = r["products"][0]["item"].as_str() {
                cost.entry(p.to_string()).or_insert_with(|| pairs(&r["ingredients"]));
            }
            continue;
        }
        let outs = amounts(&r["products"]);
        if outs.is_empty() || !outs.iter().all(|(i, _)| items.contains_key(i)) {
            continue;
        }
        let m = r["producedIn"].as_array().and_then(|a| a.iter().filter_map(|x| x.as_str()).find(|x| blds.contains_key(*x))).map(|x| x.to_string());
        if let Some(m) = &m {
            machines.insert(m.clone());
        }
        if m.is_none() && r["inHand"].as_bool() != Some(true) {
            continue;
        }
        let mut v = json!({"id": k, "name": s(&r["name"]), "en": en_of(r), "alt": r["alternate"].as_bool().unwrap_or(false), "time": num(&r["time"]),
            "ins": pairs(&r["ingredients"]), "outs": pairs(&r["products"]), "m": m, "hand": r["inHand"].as_bool().unwrap_or(false)});
        if r["isVariablePower"].as_bool() == Some(true) {
            v["vp"] = json!([num(&r["minPower"]), num(&r["maxPower"])]);
        }
        if let Some((_, u)) = unlock.get(k) {
            v["u"] = u.clone();
        }
        recs.push(v);
    }
    // Gebäude: alles, was man in der Liste sucht; Fundamente, Wände und Deko bleiben draußen
    let gens = g.generators();
    let miners = g.tab("miners");
    let kind = |k: &str, _name: &str| -> &'static str {
        let has = |xs: &[&str]| xs.iter().any(|x| k.contains(x));
        if machines.contains(k) {
            "machine"
        } else if gens.contains_key(k) || k.contains("Generator") || k.contains("PowerStorage") {
            "power"
        } else if miners.contains_key(k) || has(&["WaterPump", "FrackingSmasher", "FrackingExtractor"]) {
            "extract"
        } else if has(&["Storage", "CentralStorage", "PipeStorageTank", "IndustrialTank"]) {
            "storage"
        } else if has(&["ConveyorBelt", "ConveyorLift", "ConveyorAttachment", "Pipeline", "PipeHyper", "Hypertube", "Train", "RailroadTrack", "Freight", "Drone", "Truck", "PowerLine", "PowerPole", "PowerSwitch", "Valve", "PipelinePump"]) {
            "logistic"
        } else if has(&["HubTerminal", "SpaceElevator", "Mam", "ResourceSink", "RadarTower", "Blueprint", "WorkBench", "Workshop", "PortableMiner", "LookoutTower", "JumpPad", "Ladder"]) {
            "special"
        } else {
            "other"
        }
    };
    let mut bl = vec![];
    for (k, b) in blds {
        let name = s(&b["name"]);
        let kd = kind(k, name);
        if kd == "other" || name.is_empty() {
            continue;
        }
        let md = &b["metadata"];
        let desc = s(&b["description"]);
        let mut vals: Vec<Value> = vec![];
        if let Some(n) = num_after(desc, "up to ") {
            if k.contains("Conveyor") { vals.push(json!(["Durchsatz", format!("{} /min", gwnum(n))])); }
        }
        if let Some(n) = num_after(desc, "Capacity:") {
            vals.push(json!(["Durchsatz", format!("{} m³/min", gwnum(n))]));
        }
        if let Some(n) = num_after(desc, "Head Lift:") {
            vals.push(json!(["Förderhöhe", format!("{} m", gwnum(n))]));
        }
        let mut v = json!({"id": k, "name": name, "en": en_of(b), "k": kd, "mw": num(&md["powerConsumption"]), "exp": num(&md["powerConsumptionExponent"]),
            "cost": cost.get(k).cloned().unwrap_or_default()});
        if !vals.is_empty() {
            v["vals"] = Value::Array(vals);
        }
        let bk = k.replace("Desc_", "Recipe_");
        if let Some((_, u)) = unlock.get(&bk) {
            v["u"] = u.clone();
        }
        if let Some(gd) = gens.get(k) {
            v["gen"] = json!({"mw": num(&gd["powerProduction"]), "fuels": gd["fuel"].clone(), "water": num(&gd["waterToPowerRatio"])});
        }
        if let Some(md_) = miners.get(k) {
            let liq = md_["allowLiquids"].as_bool() == Some(true);
            let per = num(&md_["itemsPerCycle"]) / if liq { 1000.0 } else { 1.0 } / num(&md_["extractCycleTime"]).max(1e-9) * 60.0;
            v["ext"] = json!({"rate": rn(per, 2), "res": md_["allowedResources"].clone(), "purity": true});
        } else if k == "Desc_WaterPump_C" {
            v["ext"] = json!({"rate": 120.0, "res": ["Desc_Water_C"], "purity": false});
        }
        bl.push(v);
    }
    // Waren
    let res = g.tab("resources");
    let world: HashMap<&str, f64> = WORLD_LIMITS.iter().copied().collect();
    let it: Vec<Value> = items.iter().map(|(k, i)| {
        let liq = i["liquid"].as_bool().unwrap_or(false);
        let mut v = json!({"id": k, "name": s(&i["name"]), "en": en_of(i), "stack": i["stackSize"].clone(), "sink": if liq { 0 } else { i["sinkPoints"].as_i64().unwrap_or(0) },
            "mj": num(&i["energyValue"]), "rad": num(&i["radioactiveDecay"]) > 0.0, "liquid": liq, "raw": res.contains_key(k)});
        if let Some(w_) = world.get(k.as_str()) {
            v["world"] = json!(w_);
        }
        v
    }).collect();
    // Kosten von HUB, Meilensteinen, MAM und Weltraumlift
    let mut costs = vec![];
    for s_ in schem.values() {
        let t = s(&s_["type"]);
        let label = match t {
            "EST_Tutorial" => s(&s_["name"]).to_string(),
            "EST_Milestone" => format!("Tier {} · {}", s_["tier"].as_i64().unwrap_or(0), s(&s_["name"])),
            "EST_MAM" => format!("MAM · {}", s(&s_["name"])),
            _ => continue,
        };
        let c = pairs(&s_["cost"]);
        if !c.is_empty() {
            costs.push(json!({"n": label, "c": c}));
        }
    }
    for (p, name, need) in PHASES.iter() {
        costs.push(json!({"n": format!("Weltraumlift Phase {p} · {name}"), "c": need.iter().map(|(i, a)| json!([i, a])).collect::<Vec<_>>()}));
    }
    json!([{"items": it, "recipes": recs, "buildings": bl, "costs": costs}])
}
