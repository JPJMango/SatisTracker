//! Spieldaten aus der eigenen Installation: `CommunityResources\Docs\<Sprache>.json` (UTF-16, von Coffee Stain
//! mitgeliefert). Die Dateien gehören nicht zur App (keine Lizenz): sie werden nur vom eigenen PC gelesen,
//! in das Format von `data1.0.json` gebracht und lokal zwischengespeichert.
//!
//! Klassennamen bleiben die Schlüssel. `name` ist der Anzeigename in der gewählten Sprache (Deutsch, sonst Englisch),
//! `nameEn` der englische Name (für Links zu satisfactory.wiki.gg). Fehlt etwas in den Docs, gilt der eingebaute Stand.

use serde_json::{json, Map, Value};
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};

/// Erhöhen, wenn sich die Umwandlung ändert (entwertet den Zwischenspeicher).
pub const CONVERT_VERSION: u32 = 1;

/// Ordner mit den Docs-Dateien unterhalb des Spielordners
pub fn docs_dir(game_dir: &Path) -> PathBuf {
    game_dir.join("CommunityResources").join("Docs")
}

/// Docs-Datei lesen (UTF-16 LE/BE mit BOM, sonst UTF-8) und als Text liefern.
pub fn read_text(p: &Path) -> Result<String, String> {
    let b = std::fs::read(p).map_err(|e| format!("{}: {e}", p.display()))?;
    Ok(decode(&b))
}

pub fn decode(b: &[u8]) -> String {
    if b.len() >= 2 && b[0] == 0xFF && b[1] == 0xFE {
        let u: Vec<u16> = b[2..].chunks_exact(2).map(|c| u16::from_le_bytes([c[0], c[1]])).collect();
        String::from_utf16_lossy(&u)
    } else if b.len() >= 2 && b[0] == 0xFE && b[1] == 0xFF {
        let u: Vec<u16> = b[2..].chunks_exact(2).map(|c| u16::from_be_bytes([c[0], c[1]])).collect();
        String::from_utf16_lossy(&u)
    } else {
        String::from_utf8_lossy(b.strip_prefix(&[0xEF, 0xBB, 0xBF]).unwrap_or(b)).into_owned()
    }
}

/// Dateigröße und Änderungszeit der beiden Docs-Dateien als Schlüssel des Zwischenspeichers
pub fn cache_key(dir: &Path, lang: &str) -> String {
    let one = |n: &str| -> String {
        match std::fs::metadata(dir.join(n)) {
            Ok(m) => {
                let t = m.modified().ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_millis()).unwrap_or(0);
                format!("{}:{}", m.len(), t)
            }
            Err(_) => "-".into(),
        }
    };
    format!("v{CONVERT_VERSION}|{lang}|{}|{}", one(&format!("{lang}.json")), one("en-US.json"))
}

/// Sprache wählen: Deutsch, wenn vorhanden, sonst Englisch
pub fn pick_lang(dir: &Path) -> Option<&'static str> {
    if dir.join("de.json").is_file() && dir.join("en-US.json").is_file() {
        Some("de")
    } else if dir.join("en-US.json").is_file() {
        Some("en-US")
    } else {
        None
    }
}

fn natives(j: &Value) -> Vec<(String, &Vec<Value>)> {
    j.as_array().into_iter().flatten().filter_map(|e| {
        let n = e["NativeClass"].as_str()?;
        let short = n.rsplit('.').next().unwrap_or(n).trim_end_matches('\'').to_string();
        Some((short, e["Classes"].as_array()?))
    }).collect()
}

fn st<'a>(v: &'a Value, k: &str) -> &'a str {
    v[k].as_str().unwrap_or("")
}
fn nf(v: &Value, k: &str) -> f64 {
    match &v[k] {
        Value::String(s) => s.trim().parse().unwrap_or(0.0),
        Value::Number(n) => n.as_f64().unwrap_or(0.0),
        _ => 0.0,
    }
}
#[allow(dead_code)]
fn flag(v: &Value, k: &str) -> bool {
    v[k].as_str() == Some("True")
}

/// Klassennamen aus Unreal-Pfaden: alle Texte in Anführungszeichen, das Stück hinter dem letzten Punkt
fn classes(s: &str) -> Vec<String> {
    let mut out = vec![];
    let mut it = s.split('"');
    it.next();
    while let Some(q) = it.next() {
        let c = q.trim_end_matches('\'').rsplit('.').next().unwrap_or("");
        if !c.is_empty() && c.ends_with("_C") {
            out.push(c.to_string());
        }
        it.next();
    }
    out
}

/// `((ItemClass="…Desc_X.Desc_X_C'",Amount=3),…)` → [(Desc_X_C, 3)]
fn amounts(s: &str) -> Vec<(String, f64)> {
    let mut out = vec![];
    let mut rest = s;
    while let Some(i) = rest.find("ItemClass=\"") {
        rest = &rest[i + 11..];
        let Some(e) = rest.find('"') else { break };
        let c = rest[..e].trim_end_matches('\'').rsplit('.').next().unwrap_or("").to_string();
        rest = &rest[e..];
        let a = rest.find("Amount=").map(|p| {
            let t: String = rest[p + 7..].chars().take_while(|c| c.is_ascii_digit() || *c == '.' || *c == '-').collect();
            t.parse::<f64>().unwrap_or(0.0)
        });
        out.push((c, a.unwrap_or(0.0)));
    }
    out
}

fn desc_of(build: &str) -> String {
    if let Some(r) = build.strip_prefix("Build_") {
        format!("Desc_{r}")
    } else {
        build.to_string()
    }
}

/// Lokalisierte Vorsilbe „Alternativ: “ auf die feste Form „Alternate: “ bringen, damit sich Namen
/// sprachunabhängig erkennen lassen (die Oberfläche kürzt sie weg).
fn alt_name(name: &str) -> String {
    if let Some((a, b)) = name.split_once(": ") {
        if a.chars().count() <= 14 {
            return format!("Alternate: {b}");
        }
    }
    format!("Alternate: {name}")
}

fn stack(v: &Value) -> f64 {
    let c = nf(v, "mCachedStackSize");
    if c > 0.0 {
        return c;
    }
    match st(v, "mStackSize") {
        "SS_ONE" => 1.0,
        "SS_SMALL" => 50.0,
        "SS_MEDIUM" => 100.0,
        "SS_BIG" => 200.0,
        "SS_HUGE" => 500.0,
        "SS_FLUID" => 50000.0,
        _ => 100.0,
    }
}

fn is_item_native(n: &str) -> bool {
    n.starts_with("FGItemDescriptor") || n.starts_with("FGResourceDescriptor") || n.starts_with("FGEquipmentDescriptor") || n.starts_with("FGConsumableDescriptor")
        || n.starts_with("FGPowerShardDescriptor") || n.starts_with("FGAmmoType")
}

fn slug(s: &str) -> String {
    s.to_lowercase().chars().map(|c| if c.is_alphanumeric() { c } else { '-' }).collect::<String>().split('-').filter(|x| !x.is_empty()).collect::<Vec<_>>().join("-")
}

/// Bringt Docs (Anzeigesprache `loc`, englisch `en`) in das Format von `data1.0.json`.
/// `base` sind die eingebauten Daten: Einträge, die in den Docs fehlen (z. B. der FICSIT-Coupon), werden ergänzt.
pub fn convert(loc: &Value, en: &Value, base: &Value) -> Value {
    let loc_n = natives(loc);
    let en_n = natives(en);
    // englische Namen und Beschreibungen je Klasse
    let mut en_name: HashMap<&str, &str> = HashMap::new();
    let mut en_desc: HashMap<&str, &str> = HashMap::new();
    let mut loc_name: HashMap<&str, &str> = HashMap::new();
    for (_, cl) in &en_n {
        for c in cl.iter() {
            let (k, n) = (st(c, "ClassName"), st(c, "mDisplayName"));
            if !n.is_empty() && !en_name.contains_key(k) {
                en_name.insert(k, n);
            }
            let d = st(c, "mDescription");
            if !d.is_empty() && !en_desc.contains_key(k) {
                en_desc.insert(k, d);
            }
        }
    }
    for (_, cl) in &loc_n {
        for c in cl.iter() {
            let (k, n) = (st(c, "ClassName"), st(c, "mDisplayName"));
            if !n.is_empty() && !loc_name.contains_key(k) {
                loc_name.insert(k, n);
            }
        }
    }
    let name_of = |k: &str| -> String { loc_name.get(k).or_else(|| en_name.get(k)).map(|s| s.to_string()).unwrap_or_default() };
    let name_en = |k: &str| -> String { en_name.get(k).map(|s| s.to_string()).unwrap_or_default() };
    let b_items = base["items"].as_object();

    // ---- Waren ----
    let mut items = Map::new();
    let mut fluid: HashSet<String> = HashSet::new();
    let mut res_forms: Vec<(String, String)> = vec![];
    for (n, cl) in &loc_n {
        if !is_item_native(n) {
            continue;
        }
        for c in cl.iter() {
            let k = st(c, "ClassName");
            if !k.starts_with("Desc_") {
                continue;
            }
            let form = st(c, "mForm");
            let liquid = form == "RF_LIQUID" || form == "RF_GAS";
            if liquid {
                fluid.insert(k.to_string());
            }
            if n.starts_with("FGResourceDescriptor") {
                res_forms.push((k.to_string(), form.to_string()));
            }
            let nm = name_of(k);
            let ne = name_en(k);
            let ev = nf(c, "mEnergyValue");
            let mut o = Map::new();
            o.insert("slug".into(), json!(slug(if ne.is_empty() { &nm } else { &ne })));
            o.insert("icon".into(), json!(k.to_lowercase().replace('_', "-")));
            o.insert("name".into(), json!(nm));
            o.insert("nameEn".into(), json!(ne));
            o.insert("description".into(), json!(en_desc.get(k).copied().unwrap_or("")));
            o.insert("sinkPoints".into(), json!((nf(c, "mResourceSinkPoints") * if liquid { 1000.0 } else { 1.0 }) as i64));
            o.insert("className".into(), json!(k));
            o.insert("stackSize".into(), json!(stack(c) as i64));
            o.insert("energyValue".into(), json!(if liquid { ev * 1000.0 } else { ev }));
            o.insert("radioactiveDecay".into(), json!(nf(c, "mRadioactiveDecay")));
            o.insert("liquid".into(), json!(liquid));
            items.insert(k.to_string(), Value::Object(o));
        }
    }
    if let Some(b) = b_items {
        for (k, v) in b {
            if !items.contains_key(k) {
                let mut v = v.clone();
                v["nameEn"] = v["name"].clone();
                items.insert(k.clone(), v);
            }
        }
    }
    let amt = |s: &str| -> Vec<Value> {
        amounts(s).into_iter().map(|(i, a)| json!({"item": i, "amount": if fluid.contains(&i) { a / 1000.0 } else { a }})).collect()
    };

    // ---- Maschinen mit veränderlicher Leistung ----
    let mut var_power: HashSet<String> = HashSet::new();
    for (n, cl) in &loc_n {
        if n == "FGBuildableManufacturerVariablePower" {
            for c in cl.iter() {
                var_power.insert(desc_of(st(c, "ClassName")));
            }
        }
    }

    // ---- Rezepte ----
    let mut recipes = Map::new();
    for (n, cl) in &loc_n {
        if n != "FGRecipe" {
            continue;
        }
        for c in cl.iter() {
            let k = st(c, "ClassName");
            let pin = st(c, "mProducedIn");
            let pcls = classes(pin);
            let in_hand = pcls.iter().any(|x| x == "BP_WorkBenchComponent_C");
            let for_building = pcls.iter().any(|x| x == "BP_BuildGun_C" || x == "FGBuildGun");
            let in_workshop = pcls.iter().any(|x| x == "BP_WorkshopComponent_C");
            let machines: Vec<String> = pcls.iter().filter(|x| x.starts_with("Build_") && *x != "Build_AutomatedWorkBench_C").map(|x| desc_of(x)).collect();
            let (mut nm, mut ne) = (name_of(k), name_en(k));
            let alt = k.starts_with("Recipe_Alternate_") || ne.starts_with("Alternate:");
            if alt {
                nm = alt_name(&nm);
                ne = alt_name(&ne);
            }
            let cst = nf(c, "mVariablePowerConsumptionConstant");
            let fac = nf(c, "mVariablePowerConsumptionFactor");
            let vp = machines.iter().any(|m| var_power.contains(m)) || cst != 0.0 || (fac != 1.0 && fac != 0.0);
            recipes.insert(k.to_string(), json!({
                "slug": slug(k), "name": nm, "nameEn": ne, "className": k, "alternate": alt,
                "time": nf(c, "mManufactoringDuration"), "inHand": in_hand, "forBuilding": for_building, "inWorkshop": in_workshop,
                "inMachine": !machines.is_empty(), "manualTimeMultiplier": nf(c, "mManualManufacturingMultiplier"),
                "ingredients": amt(st(c, "mIngredients")), "products": amt(st(c, "mProduct")), "producedIn": machines,
                "isVariablePower": vp, "minPower": if vp { cst } else { 0.0 }, "maxPower": if vp { cst + fac } else { 1.0 }
            }));
        }
    }

    // ---- Gebäude (Build_*): Namen, Beschreibung, Leistung ----
    let mut buildings = Map::new();
    let mut generators = Map::new();
    let mut miners = Map::new();
    for (n, cl) in &loc_n {
        for c in cl.iter() {
            let k = st(c, "ClassName");
            if !k.starts_with("Build_") {
                continue;
            }
            let d = desc_of(k);
            let nm = name_of(k);
            if nm.is_empty() {
                continue;
            }
            let ne = name_en(k);
            let desc = en_desc.get(k).copied().unwrap_or("");
            let pe = { let e = nf(c, "mPowerConsumptionExponent"); if e > 0.0 { e } else { 1.0 } };
            let ms = { let e = nf(c, "mManufacturingSpeed"); if e > 0.0 { e } else { 1.0 } };
            buildings.entry(d.clone()).or_insert_with(|| json!({
                "slug": slug(if ne.is_empty() { &nm } else { &ne }), "icon": d.to_lowercase().replace('_', "-"), "name": nm, "nameEn": ne,
                "description": desc, "className": d,
                "metadata": {"powerConsumption": nf(c, "mPowerConsumption"),
                    "powerConsumptionExponent": pe, "manufacturingSpeed": ms}
            }));
            if n == "FGBuildableGeneratorFuel" || n == "FGBuildableGeneratorNuclear" {
                let mut fuel: Vec<String> = c["mFuel"].as_array().into_iter().flatten().filter_map(|f| f["mFuelClass"].as_str()).map(|s| s.to_string()).collect();
                if fuel.is_empty() {
                    fuel = classes(st(c, "mFuelClasses"));
                }
                generators.insert(d.clone(), json!({"className": d, "fuel": fuel, "powerProduction": nf(c, "mPowerProduction"),
                    "powerProductionExponent": nf(c, "mPowerConsumptionExponent"), "waterToPowerRatio": nf(c, "mSupplementalToPowerRatio")}));
            }
            if n == "FGBuildableResourceExtractor" || n == "FGBuildableFrackingExtractor" {
                let forms = st(c, "mAllowedResourceForms");
                let liq = forms.contains("RF_LIQUID") || forms.contains("RF_GAS");
                let sol = forms.contains("RF_SOLID");
                let mut allowed = classes(st(c, "mAllowedResources"));
                if allowed.is_empty() {
                    allowed = res_forms.iter().filter(|(_, f)| (f == "RF_SOLID" && sol) || ((f == "RF_LIQUID" || f == "RF_GAS") && liq)).map(|(k, _)| k.clone()).collect();
                }
                miners.insert(d.clone(), json!({"className": d, "allowedResources": allowed, "allowLiquids": liq, "allowSolids": sol,
                    "itemsPerCycle": nf(c, "mItemsPerCycle"), "extractCycleTime": nf(c, "mExtractCycleTime")}));
            }
        }
    }
    // Fahrzeuge u. ä. tragen den Namen am Descriptor
    for (n, cl) in &loc_n {
        if n != "FGVehicleDescriptor" && n != "FGBuildingDescriptor" {
            continue;
        }
        for c in cl.iter() {
            let k = st(c, "ClassName");
            if buildings.contains_key(k) || !k.starts_with("Desc_") {
                continue;
            }
            let nm = name_of(k);
            if nm.is_empty() {
                continue;
            }
            let ne = name_en(k);
            buildings.insert(k.to_string(), json!({"slug": slug(&ne), "icon": k.to_lowercase().replace('_', "-"), "name": nm, "nameEn": ne,
                "description": en_desc.get(k).copied().unwrap_or(""), "className": k,
                "metadata": {"powerConsumption": 0.0, "powerConsumptionExponent": 1.0, "manufacturingSpeed": 1.0}}));
        }
    }

    // ---- Freischaltungen ----
    let mut schematics = Map::new();
    for (n, cl) in &loc_n {
        if n != "FGSchematic" {
            continue;
        }
        for c in cl.iter() {
            let k = st(c, "ClassName");
            let ty = st(c, "mType");
            let mut recs: Vec<String> = vec![];
            let (mut scan, mut slots, mut give) = (vec![], 0i64, vec![]);
            for u in c["mUnlocks"].as_array().into_iter().flatten() {
                match st(u, "Class") {
                    "BP_UnlockRecipe_C" => recs.extend(classes(st(u, "mRecipes"))),
                    "BP_UnlockScannableResource_C" => scan.extend(classes(st(u, "mResourcesToAddToScanner"))),
                    "BP_UnlockInventorySlot_C" => slots += nf(u, "mNumInventorySlotsToUnlock") as i64,
                    "BP_UnlockGiveItem_C" => {
                        for (i, a) in amounts(st(u, "mItemsToGive")) {
                            give.push(json!({"item": i, "amount": a}));
                        }
                    }
                    _ => {}
                }
            }
            let mut req: Vec<String> = vec![];
            for d in c["mSchematicDependencies"].as_array().into_iter().flatten() {
                req.extend(classes(st(d, "mSchematics")));
            }
            let mut nm = name_of(k);
            let mut ne = name_en(k);
            if ty == "EST_Alternate" {
                nm = alt_name(&nm);
                ne = alt_name(&ne);
            }
            schematics.insert(k.to_string(), json!({
                "className": k, "type": ty, "name": nm, "nameEn": ne, "slug": slug(k), "icon": k.to_lowercase().replace('_', "-"),
                "cost": amt(st(c, "mCost")),
                "unlock": {"recipes": recs, "scannerResources": scan, "inventorySlots": slots, "giveItems": give},
                "requiredSchematics": req, "tier": nf(c, "mTechTier") as i64, "time": nf(c, "mTimeToComplete"),
                "mam": ty == "EST_MAM", "alternate": ty == "EST_Alternate"
            }));
        }
    }

    // ---- Rohstoffe ----
    let mut resources = Map::new();
    for (n, cl) in &loc_n {
        if n != "FGResourceDescriptor" {
            continue;
        }
        for c in cl.iter() {
            let k = st(c, "ClassName");
            let pc = st(c, "mPingColor");
            let ch = |l: &str| -> i64 {
                pc.split(l).nth(1).map(|t| t.chars().take_while(|c| c.is_ascii_digit() || *c == '.').collect::<String>()).and_then(|t| t.parse::<f64>().ok()).map(|f| (f * 255.0).round() as i64).unwrap_or(255)
            };
            resources.insert(k.to_string(), json!({"item": k, "pingColor": {"r": ch("R="), "g": ch("G="), "b": ch("B="), "a": 0}, "speed": nf(c, "mCollectSpeedMultiplier")}));
        }
    }

    let mut out = Map::new();
    out.insert("items".into(), Value::Object(items));
    out.insert("recipes".into(), Value::Object(recipes));
    out.insert("schematics".into(), Value::Object(schematics));
    out.insert("generators".into(), Value::Object(generators));
    out.insert("resources".into(), Value::Object(resources));
    out.insert("miners".into(), Value::Object(miners));
    out.insert("buildings".into(), Value::Object(buildings));
    Value::Object(out)
}

/// Docs aus dem Ordner lesen und umwandeln. `Err`, wenn Dateien fehlen oder nichts Brauchbares darin steht.
pub fn load_dir(dir: &Path, base: &Value) -> Result<(Value, &'static str), String> {
    let lang = pick_lang(dir).ok_or("de.json/en-US.json nicht gefunden")?;
    let en: Value = serde_json::from_str(&read_text(&dir.join("en-US.json"))?).map_err(|e| format!("en-US.json: {e}"))?;
    let loc: Value = if lang == "de" {
        serde_json::from_str(&read_text(&dir.join("de.json"))?).map_err(|e| format!("de.json: {e}"))?
    } else {
        en.clone()
    };
    let v = convert(&loc, &en, base);
    if v["recipes"].as_object().map(|m| m.len()).unwrap_or(0) < 50 || v["items"].as_object().map(|m| m.len()).unwrap_or(0) < 50 {
        return Err("Docs enthalten kaum Rezepte oder Waren".into());
    }
    Ok((v, lang))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fixture(lang_de: bool) -> Value {
        let (plate, ing, cane, alt, coal) = if lang_de {
            ("Eisenplatte", "Eisenbarren", "Zuckerstange", "Alternativ: Verklebte Eisenplatte", "Kohle")
        } else {
            ("Iron Plate", "Iron Ingot", "Candy Cane", "Alternate: Adhered Iron Plate", "Coal")
        };
        let item = |k: &str, n: &str, form: &str| json!({"ClassName": k, "mDisplayName": n, "mDescription": "d", "mStackSize": "SS_MEDIUM", "mForm": form,
            "mEnergyValue": "0.000000", "mRadioactiveDecay": "0.000000", "mResourceSinkPoints": "2"});
        let path = |k: &str| format!("\"/Script/Engine.BlueprintGeneratedClass'/Game/X/{k}.{k}_C'\"");
        json!([
            {"NativeClass": "/Script/CoreUObject.Class'/Script/FactoryGame.FGItemDescriptor'", "Classes": [
                item("Desc_IronPlate_C", plate, "RF_SOLID"), item("Desc_IronIngot_C", ing, "RF_SOLID"), item("Desc_CandyCane_C", cane, "RF_SOLID")]},
            {"NativeClass": "/Script/CoreUObject.Class'/Script/FactoryGame.FGResourceDescriptor'", "Classes": [item("Desc_Coal_C", coal, "RF_SOLID")]},
            {"NativeClass": "/Script/CoreUObject.Class'/Script/FactoryGame.FGBuildableManufacturer'", "Classes": [
                {"ClassName": "Build_ConstructorMk1_C", "mDisplayName": if lang_de {"Konstruktor"} else {"Constructor"}, "mDescription": "Makes parts", "mPowerConsumption": "4.0", "mPowerConsumptionExponent": "1.32"}]},
            {"NativeClass": "/Script/CoreUObject.Class'/Script/FactoryGame.FGRecipe'", "Classes": [
                {"ClassName": "Recipe_IronPlate_C", "mDisplayName": plate,
                 "mIngredients": format!("((ItemClass={},Amount=3))", path("Desc_IronIngot")), "mProduct": format!("((ItemClass={},Amount=2))", path("Desc_IronPlate")),
                 "mManufactoringDuration": "6.0", "mManualManufacturingMultiplier": "1.0",
                 "mProducedIn": "(\"/Game/X/Build_ConstructorMk1.Build_ConstructorMk1_C\",\"/Game/X/BP_WorkBenchComponent.BP_WorkBenchComponent_C\")",
                 "mVariablePowerConsumptionConstant": "0.0", "mVariablePowerConsumptionFactor": "1.0"},
                {"ClassName": "Recipe_Alternate_AdheredIronPlate_C", "mDisplayName": alt,
                 "mIngredients": format!("((ItemClass={},Amount=3))", path("Desc_IronIngot")), "mProduct": format!("((ItemClass={},Amount=1))", path("Desc_IronPlate")),
                 "mManufactoringDuration": "16.0", "mManualManufacturingMultiplier": "1.0",
                 "mProducedIn": "(\"/Game/X/Build_ConstructorMk1.Build_ConstructorMk1_C\")",
                 "mVariablePowerConsumptionConstant": "0.0", "mVariablePowerConsumptionFactor": "1.0"},
                {"ClassName": "Recipe_CandyCane_C", "mDisplayName": cane,
                 "mIngredients": format!("((ItemClass={},Amount=1))", path("Desc_IronIngot")), "mProduct": format!("((ItemClass={},Amount=1))", path("Desc_CandyCane")),
                 "mManufactoringDuration": "4.0", "mManualManufacturingMultiplier": "1.0",
                 "mProducedIn": "(\"/Game/X/Build_ConstructorMk1.Build_ConstructorMk1_C\")",
                 "mVariablePowerConsumptionConstant": "0.0", "mVariablePowerConsumptionFactor": "1.0"}]},
            {"NativeClass": "/Script/CoreUObject.Class'/Script/FactoryGame.FGSchematic'", "Classes": [
                {"ClassName": "Schematic_1-1_C", "mType": "EST_Milestone", "mDisplayName": "Meilenstein", "mTechTier": "1", "mTimeToComplete": "10.0",
                 "mCost": format!("((ItemClass={},Amount=20))", path("Desc_IronPlate")),
                 "mUnlocks": [{"Class": "BP_UnlockRecipe_C", "mRecipes": format!("({})", path("Recipe_CandyCane"))}],
                 "mSchematicDependencies": []}]}
        ])
    }

    #[test]
    fn umwandeln_fixture() {
        let base = json!({"items": {"Desc_ResourceSinkCoupon_C": {"name": "Coupon", "className": "Desc_ResourceSinkCoupon_C"}}});
        let v = convert(&fixture(true), &fixture(false), &base);
        let r = &v["recipes"]["Recipe_CandyCane_C"];
        assert_eq!(r["name"], "Zuckerstange");
        assert_eq!(r["nameEn"], "Candy Cane");
        assert_eq!(r["products"][0]["item"], "Desc_CandyCane_C");
        assert_eq!(r["producedIn"][0], "Desc_ConstructorMk1_C");
        assert_eq!(v["items"]["Desc_IronPlate_C"]["name"], "Eisenplatte");
        assert_eq!(v["items"]["Desc_IronPlate_C"]["nameEn"], "Iron Plate");
        assert_eq!(v["items"]["Desc_IronPlate_C"]["stackSize"], 100);
        assert_eq!(v["items"]["Desc_ResourceSinkCoupon_C"]["name"], "Coupon");
        assert_eq!(v["recipes"]["Recipe_IronPlate_C"]["inHand"], true);
        assert_eq!(v["recipes"]["Recipe_IronPlate_C"]["ingredients"][0]["amount"], 3.0);
        // Vorsilbe „Alternativ: “ wird auf „Alternate: “ vereinheitlicht
        assert_eq!(v["recipes"]["Recipe_Alternate_AdheredIronPlate_C"]["alternate"], true);
        assert_eq!(v["recipes"]["Recipe_Alternate_AdheredIronPlate_C"]["name"], "Alternate: Verklebte Eisenplatte");
        assert_eq!(v["buildings"]["Desc_ConstructorMk1_C"]["name"], "Konstruktor");
        assert_eq!(v["buildings"]["Desc_ConstructorMk1_C"]["metadata"]["powerConsumption"], 4.0);
        assert_eq!(v["schematics"]["Schematic_1-1_C"]["unlock"]["recipes"][0], "Recipe_CandyCane_C");
        assert_eq!(v["schematics"]["Schematic_1-1_C"]["tier"], 1);
        assert!(v["resources"]["Desc_Coal_C"].is_object());
    }

    #[test]
    fn utf16_lesen() {
        let mut b = vec![0xFF, 0xFE];
        for u in "[{\"a\":\"ä\"}]\r\n".encode_utf16() {
            b.extend_from_slice(&u.to_le_bytes());
        }
        assert!(decode(&b).starts_with("[{\"a\":\"ä\"}]"));
        assert_eq!(decode("xä".as_bytes()), "xä");
    }

    /// Gegen die echte Installation (Epic oder Steam); übersprungen, wenn keine da ist.
    /// Eigener Ordner mit `GW_TEST_GAME=<Spielordner>`.
    #[test]
    fn echte_installation() {
        let mut dirs: Vec<PathBuf> = std::env::var("GW_TEST_GAME").ok().map(PathBuf::from).into_iter().collect();
        if let Ok(h) = std::env::var("USERPROFILE") {
            dirs.push(PathBuf::from(h).join("Epic Games").join("Satisfactory"));
        }
        let Some(dir) = dirs.into_iter().find(|d| docs_dir(d).join("de.json").is_file()) else {
            eprintln!("keine Installation gefunden, Test übersprungen");
            return;
        };
        let base: Value = serde_json::from_str(include_str!("data1.0.json")).unwrap();
        let (v, lang) = load_dir(&docs_dir(&dir), &base).expect("Docs lesen");
        assert_eq!(lang, "de");
        let r = &v["recipes"]["Recipe_CandyCane_C"];
        assert!(r.is_object(), "Recipe_CandyCane_C fehlt");
        assert!(!r["name"].as_str().unwrap_or("").is_empty());
        assert_eq!(v["items"]["Desc_IronPlate_C"]["name"], "Eisenplatte");
        assert_eq!(v["items"]["Desc_IronPlate_C"]["nameEn"], "Iron Plate");
        assert!(r["nameEn"].as_str().map(|s| !s.is_empty()).unwrap_or(false));
        // alle eingebauten Rezepte bleiben erhalten
        for k in base["recipes"].as_object().unwrap().keys() {
            assert!(v["recipes"].get(k).is_some(), "Rezept {k} fehlt");
        }
        // Zwischenspeicher: zweites Laden kommt aus der Datei
        let tmp = std::env::temp_dir().join("gw-test-cache");
        let _ = std::fs::remove_dir_all(&tmp);
        let g1 = crate::datasets::Game::load_with(Some(&dir), Some(&tmp));
        assert_eq!(g1.source["kind"], "docs");
        assert_eq!(g1.source["cached"], false);
        let g2 = crate::datasets::Game::load_with(Some(&dir), Some(&tmp));
        assert_eq!(g2.source["cached"], true);
        assert!(g2.recipes().contains_key("Recipe_CandyCane_C"));
        let _ = std::fs::remove_dir_all(&tmp);
    }
}
