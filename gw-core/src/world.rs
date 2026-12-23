//! Aus dem Spielstand die Dinge herausziehen, die das Dashboard braucht:
//! Gebäude, Bauteile, Spieler, Sammelobjekte, Kisten und Subsysteme.

use crate::props::{Props, V};
use crate::save::{last, Save};
use std::collections::HashMap;

/// Zähler mit fester Reihenfolge (wie Pythons Counter)
#[derive(Debug, Clone, Default)]
pub struct Ctr {
    pub keys: Vec<String>,
    pub vals: Vec<f64>,
    idx: HashMap<String, usize>,
}

impl Ctr {
    pub fn add(&mut self, k: &str, v: f64) {
        if let Some(&i) = self.idx.get(k) {
            self.vals[i] += v;
        } else {
            self.idx.insert(k.to_string(), self.keys.len());
            self.keys.push(k.to_string());
            self.vals.push(v);
        }
    }
    pub fn get(&self, k: &str) -> f64 {
        self.idx.get(k).map(|&i| self.vals[i]).unwrap_or(0.0)
    }
    pub fn is_empty(&self) -> bool {
        self.keys.is_empty()
    }
    pub fn iter(&self) -> impl Iterator<Item = (&str, f64)> {
        self.keys.iter().map(|k| k.as_str()).zip(self.vals.iter().copied())
    }
    /// Größte zuerst, bei Gleichstand in Einfügereihenfolge
    pub fn most_common(&self) -> Vec<(String, f64)> {
        let mut v: Vec<(String, f64)> = self.iter().map(|(k, v)| (k.to_string(), v)).collect();
        v.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));
        v
    }
    pub fn sum(&self) -> f64 {
        self.vals.iter().sum()
    }
}

#[derive(Debug, Clone, Default)]
pub struct Building {
    pub c: String,
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub yaw: f64,
    pub recipe: Option<String>,
    pub clock: f64,
    pub boost: f64,
    pub prod: f64,
    pub fuel: Option<String>,
    /// Ressourcenknoten (Objektpfad), auf dem der Extraktor steht
    pub res: Option<String>,
    pub potential_inv: Ctr,
    pub storage_inv: Ctr,
    pub input_inv: Ctr,
    pub output_inv: Ctr,
    pub pwr: Option<Props>,
    /// Spline-Punkte: Position, Ankunfts- und Abgangstangente
    pub spline: Vec<[f64; 9]>,
    pub wire: Vec<[[f64; 2]; 2]>,
    pub wire_len: f64,
    /// Handle des Bauenden (Feld BuiltBy), None wenn der Spielstand keins nennt
    pub built_by: Option<i32>,
    /// im Spiel angehalten (mIsProductionPaused)
    pub paused: bool,
    /// Stromnetz (mCircuitID), None ohne Anschluss
    pub grid: Option<i32>,
    /// Ladung eines Stromspeichers in MWh
    pub charge: f64,
    /// Name im Spiel, nur bei Bahnhöfen
    pub name: Option<String>,
}

#[derive(Debug, Clone, Default)]
pub struct Player {
    pub name: String,
    pub x: f64,
    pub y: f64,
    pub z: f64,
    /// mPlayerInfoHandle: derselbe Index wie BuiltBy an Gebäuden
    pub handle: Option<i32>,
    pub inventory: Ctr,
}

/// Ressourcenknoten, Brunnen-Kern, Satellit oder Geysir mit Objektpfad und Position (cm)
#[derive(Debug, Clone)]
pub struct NodeObj {
    pub inst: String,
    pub c: String,
    pub x: f64,
    pub y: f64,
    pub z: f64,
}

#[derive(Debug, Default)]
pub struct World {
    pub buildings: Vec<Building>,
    /// Klasse und Position der Leichtbauteile (Fundamente, Wände, Träger)
    pub lightweight: Vec<(String, f64, f64, f64, i32)>,
    pub players: Vec<Player>,
    /// Klasse und Position (x, y, z in cm)
    pub collectibles: Vec<(String, f64, f64, f64)>,
    pub nodes: Vec<NodeObj>,
    pub crates: Vec<(f64, f64, Vec<Ctr>)>,
    /// Absturzstellen: x, y, z (cm) und ob schon geleert
    pub pods: Vec<(f64, f64, f64, bool)>,
    pub subsystems: HashMap<String, Props>,
    /// Stromnetze im Spielstand; leer, wenn er keine nennt
    pub grids: Vec<i32>,
    pub play_seconds: i32,
    pub saved_ms: i64,
    pub session: String,
    pub save_name: String,
}

const COLLECTIBLES: [&str; 9] = ["BP_WAT1_C", "BP_WAT2_C", "BP_Crystal_C", "BP_Crystal_mk2_C", "BP_Crystal_mk3_C", "BP_DropPod_C", "BP_ResourceNode_C", "BP_ResourceNodeGeyser_C", "BP_FrackingCore_C"];
const SUBSYSTEMS: [&str; 9] = ["FGStatisticsSubsystem", "FGResourceSinkSubsystem", "BP_TimeOfDaySubsystem_C", "BP_GamePhaseManager_C", "FGCentralStorageSubsystem", "BP_SchematicManager_C", "FGRecipeManager", "BP_ResearchManager_C", "FGScannableSubsystem"];

fn inv_contents(save: &Save, path: &str) -> Option<Ctr> {
    let o = save.get(path)?;
    let p = save.data(o).props;
    let mut c = Ctr::default();
    for st in p.arr("mInventoryStacks") {
        if let Some(sp) = st.props() {
            let item = sp.get("Item").and_then(|v| v.as_s()).unwrap_or("");
            let n = sp.f("NumItems").unwrap_or(0.0);
            if !item.is_empty() && n != 0.0 {
                c.add(last(item), n);
            }
        }
    }
    Some(c)
}

fn f(p: &Props, name: &str) -> Option<f64> {
    p.f(name)
}

pub fn extract(save: &Save) -> World {
    let mut w = World {
        play_seconds: save.header.play_seconds,
        saved_ms: save.header.saved_ms,
        session: save.header.session_name.clone(),
        save_name: save.header.save_name.clone(),
        ..Default::default()
    };
    // Welches Gebäude hängt an welchem Stromnetz? Die Netze nennen ihre Anschlüsse als „<Gebäude>.<Anschluss>“.
    let mut grid_of: HashMap<String, i32> = HashMap::new();
    for o in save.objects.iter().filter(|o| o.class() == "FGPowerCircuit") {
        let p = save.data(o).props;
        let Some(id) = p.f("mCircuitID").map(|v| v as i32) else { continue };
        w.grids.push(id);
        for v in p.arr("mComponents") {
            if let Some((b, _)) = v.as_s().and_then(|s| s.rsplit_once('.')) {
                grid_of.insert(b.to_string(), id);
            }
        }
    }
    // Bahnhofsnamen stehen nicht am Gebäude, sondern in einem eigenen Objekt, das auf den Bahnhof zeigt
    let mut station_name: HashMap<String, String> = HashMap::new();
    for o in save.objects.iter().filter(|o| o.class() == "FGTrainStationIdentifier") {
        let p = save.data(o).props;
        if let (Some(st), Some(V::S(n))) = (p.s("mStation"), p.get("mStationName")) {
            if !n.trim().is_empty() {
                station_name.insert(st.to_string(), n.trim().to_string());
            }
        }
    }
    for o in &save.objects {
        let c = o.class();
        let is_build = c.starts_with("Build_") || c.starts_with("BUILD_");
        if is_build {
            let d = save.data(o);
            let p = &d.props;
            let (x, y, z) = o.pos();
            let mut b = Building { c: c.to_string(), x, y, z, yaw: o.yaw_deg(), clock: 1.0, boost: 1.0, ..Default::default() };
            if let Some(r) = p.s("mCurrentRecipe") {
                b.recipe = Some(last(r).to_string());
            }
            b.name = station_name.remove(&o.instance);
            b.grid = grid_of.get(&o.instance).copied();
            b.charge = f(p, "mPowerStore").unwrap_or(0.0);
            b.paused = matches!(p.get("mIsProductionPaused"), Some(V::Bool(true)));
            if let Some(v) = f(p, "mCurrentPotential") {
                b.clock = v;
            }
            if let Some(v) = f(p, "mCurrentProductionBoost") {
                if v != 0.0 {
                    b.boost = v;
                }
            }
            // Letzte abgeschlossene Messung; frisch gebaute Maschinen haben erst die laufende
            for (all, run) in [("mLastProductivityMeasurementDuration", "mLastProductivityMeasurementProduceDuration"),
                ("mCurrentProductivityMeasurementDuration", "mCurrentProductivityMeasurementProduceDuration")] {
                if let Some(dur) = f(p, all).filter(|d| *d > 0.0) {
                    b.prod = (f(p, run).unwrap_or(0.0) / dur).min(1.0);
                    break;
                }
            }
            if let Some(r) = p.s("mExtractableResource") {
                b.res = Some(r.to_string());
            }
            if let Some(fc) = p.s("mCurrentFuelClass") {
                b.fuel = Some(last(fc).to_string());
            }
            if let Some(ip) = p.s("mInventoryPotential") {
                if let Some(cn) = inv_contents(save, ip) {
                    b.potential_inv = cn;
                }
            }
            for (k, slot) in [("mStorageInventory", 0), ("mOutputInventory", 1), ("mInputInventory", 2)] {
                if let Some(path) = p.s(k) {
                    if let Some(cn) = inv_contents(save, path) {
                        match slot {
                            0 => b.storage_inv = cn,
                            1 => b.output_inv = cn,
                            _ => b.input_inv = cn,
                        }
                    }
                }
            }
            if let Some(pi) = p.s("mPowerInfo") {
                if let Some(po) = save.get(pi) {
                    b.pwr = Some(save.data(po).props);
                }
            }
            for sp in p.arr("mSplineData") {
                if let Some(s) = sp.props() {
                    let g = |n: &str| -> [f64; 3] {
                        let v = s.get(n).map(|v| v.num()).unwrap_or(&[]);
                        [v.first().copied().unwrap_or(0.0), v.get(1).copied().unwrap_or(0.0), v.get(2).copied().unwrap_or(0.0)]
                    };
                    let (l, a, lv) = (g("Location"), g("ArriveTangent"), g("LeaveTangent"));
                    b.spline.push([l[0], l[1], l[2], a[0], a[1], a[2], lv[0], lv[1], lv[2]]);
                }
            }
            for wi in p.arr("mWireInstances") {
                if let Some(s) = wi.props() {
                    let locs: Vec<&[f64]> = s.all("Locations").map(|v| v.num()).collect();
                    if locs.len() >= 2 && locs[0].len() >= 2 && locs[1].len() >= 2 {
                        b.wire.push([[locs[0][0], locs[0][1]], [locs[1][0], locs[1][1]]]);
                    }
                }
            }
            b.built_by = f(p, "BuiltBy").map(|v| v as i32);
            if let Some(l) = f(p, "mCachedLength") {
                b.wire_len = l;
            }
            w.buildings.push(b);
            continue;
        }
        if matches!(c, "BP_ResourceNode_C" | "BP_ResourceNodeGeyser_C" | "BP_FrackingCore_C" | "BP_FrackingSatellite_C") {
            let (x, y, z) = o.pos();
            w.nodes.push(NodeObj { inst: o.instance.clone(), c: c.to_string(), x, y, z });
        }
        match c {
            "FGLightweightBuildableSubsystem" => {
                for (cls, pts) in save.data(o).lightweight {
                    for pt in pts {
                        w.lightweight.push((cls.clone(), pt[0], pt[1], pt[2], pt[3] as i32));
                    }
                }
            }
            "Char_Player_C" => {
                let p = save.data(o).props;
                let (x, y, z) = o.pos();
                let inventory = p.s("mInventory").and_then(|i| inv_contents(save, i)).unwrap_or_default();
                w.players.push(Player { name: p.s("mCachedPlayerName").unwrap_or("").to_string(), x, y, z, handle: p.f("mPlayerInfoHandle").map(|v| v as i32), inventory });
            }
            "BP_Crate_C" => {
                let d = save.data(o);
                let (x, y, _) = o.pos();
                let inv: Vec<Ctr> = d.components.iter().filter_map(|cp| inv_contents(save, cp)).collect();
                w.crates.push((x, y, inv));
            }
            _ if COLLECTIBLES.contains(&c) => {
                let (x, y, z) = o.pos();
                if c == "BP_DropPod_C" {
                    w.pods.push((x, y, z, save.data(o).props.has("mHasBeenLooted")));
                }
                w.collectibles.push((c.to_string(), x, y, z));
            }
            _ if SUBSYSTEMS.contains(&c) => {
                w.subsystems.entry(c.to_string()).or_insert_with(|| save.data(o).props);
            }
            _ => {}
        }
    }
    w
}

impl World {
    pub fn sub(&self, name: &str) -> Props {
        self.subsystems.get(name).cloned().unwrap_or_default()
    }
}

/// Hilfen für Strukturen in Subsystemen
pub fn refs(v: &[V]) -> Vec<String> {
    v.iter().filter_map(|x| x.as_s().map(|s| last(s).to_string())).collect()
}

#[cfg(test)]
mod tests {
    use super::Ctr;

    #[test]
    fn zaehler_reihenfolge() {
        let mut c = Ctr::default();
        c.add("a", 1.0);
        c.add("b", 3.0);
        c.add("c", 1.0);
        c.add("a", 2.0);
        let m = c.most_common();
        assert_eq!(m[0].0, "a");
        assert_eq!(m[1].0, "b");
        assert_eq!(m[2].0, "c");
    }
}
