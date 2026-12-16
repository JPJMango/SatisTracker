//! Satisfactory-Spielstand (.sav, ab Version 1.0): Kopf, zlib-Blöcke, Level und Objektköpfe.
//! Die Eigenschaften der Objekte werden erst gelesen, wenn sie gebraucht werden (siehe props.rs).

use crate::props::{self, Ctx, Props};
use crate::reader::{err, Reader, R};
use std::collections::HashMap;
use std::io::Read;

// Versionsnummern aus FGSaveManagerInterface (SaveCustomVersion)
pub const V_UE5: i32 = 37;
pub const V_WORLD_PARTITION: i32 = 38;
pub const V_64BIT: i32 = 41;
pub const V_INVENTORY_ITEM_STATE: i32 = 43;
pub const V_LW_RUNTIME_VERSION: i32 = 48;
pub const V_OBJECT_FLAGS: i32 = 49;
pub const V_PER_LEVEL_TOC: i32 = 51;
pub const V_PACKAGE_VERSION: i32 = 53;
pub const V_NEW_PLAYER_INFO: i32 = 57;
pub const UE5_COMPLETE_TAG: i32 = 1012;

#[derive(Debug, Clone, Default)]
pub struct Header {
    pub header_type: i32,
    pub save_version: i32,
    pub build_version: i32,
    pub save_name: String,
    pub map_name: String,
    pub session_name: String,
    pub play_seconds: i32,
    /// Unix-Zeit in Millisekunden
    pub saved_ms: i64,
    pub modded: bool,
}

#[derive(Debug, Clone)]
pub struct ObjMeta {
    pub entity: bool,
    pub type_path: String,
    pub instance: String,
    pub parent_entity: String,
    /// Rotation (x, y, z, w), Position (x, y, z), Skalierung (x, y, z)
    pub transform: [f32; 10],
    pub sv: i32,
    pub ue5: i32,
    pub off: usize,
    pub len: usize,
}

impl ObjMeta {
    /// Klassenname ohne Pfad, z. B. "Build_SmelterMk1_C"
    pub fn class(&self) -> &str {
        last(&self.type_path)
    }
    pub fn pos(&self) -> (f64, f64, f64) {
        (self.transform[4] as f64, self.transform[5] as f64, self.transform[6] as f64)
    }
    pub fn yaw_deg(&self) -> f64 {
        let (x, y, z, w) = (self.transform[0] as f64, self.transform[1] as f64, self.transform[2] as f64, self.transform[3] as f64);
        (2.0 * (w * z + x * y)).atan2(1.0 - 2.0 * (y * y + z * z)).to_degrees()
    }
}

pub fn last(s: &str) -> &str {
    s.rsplit('.').next().unwrap_or(s)
}

pub struct ObjData {
    pub components: Vec<String>,
    pub props: Props,
    /// je Klasse: x, y, z (cm) und Handle des Bauenden (-1: unbekannt)
    pub lightweight: Vec<(String, Vec<[f64; 4]>)>,
}

pub struct Save {
    pub header: Header,
    pub body: Vec<u8>,
    pub objects: Vec<ObjMeta>,
    pub index: HashMap<String, usize>,
    /// Eingesammelte Objekte (Pfade) aus allen Leveln
    pub collected: Vec<String>,
}

pub fn read_header(r: &mut Reader) -> R<Header> {
    let mut h = Header::default();
    h.header_type = r.i32()?;
    h.save_version = r.i32()?;
    h.build_version = r.i32()?;
    if h.header_type >= 14 {
        h.save_name = r.string()?;
    }
    h.map_name = r.string()?;
    let _map_options = r.string()?;
    h.session_name = r.string()?;
    h.play_seconds = r.i32()?;
    let ticks = r.i64()?;
    h.saved_ms = (ticks - 621_355_968_000_000_000) / 10_000;
    let _visibility = r.u8()?;
    if h.header_type >= 7 {
        let _editor_version = r.i32()?;
    }
    if h.header_type >= 8 {
        let _mods = r.string()?;
        h.modded = r.i32()? != 0;
    }
    if h.header_type >= 10 {
        let _id = r.string()?;
    }
    if h.header_type >= 11 {
        let _partition = r.i32()?;
    }
    if h.header_type >= 12 {
        if r.i32()? == 1 {
            r.skip(16)?;
        }
    }
    if h.header_type >= 13 {
        let _creative = r.i32()?;
    }
    if h.save_version < V_UE5 {
        return err(format!(
            "Dieser Spielstand stammt aus einer zu alten Spielversion (Speicherversion {}). Bitte einmal in Satisfactory 1.0 oder neuer laden und speichern.",
            h.save_version
        ));
    }
    Ok(h)
}

/// Nur den Kopf lesen (schnell, für die Liste der Spielstände).
pub fn peek_header(bytes: &[u8]) -> R<Header> {
    read_header(&mut Reader::new(bytes))
}

fn inflate_chunks(mut b: &[u8]) -> R<Vec<u8>> {
    let mut out = Vec::new();
    let mut hdr_v2 = true;
    let mut first = true;
    while !b.is_empty() {
        if b.len() < 49 {
            return err("Spielstand endet mitten in einem Datenblock");
        }
        if first {
            let ver = u32::from_le_bytes(b[4..8].try_into().unwrap());
            hdr_v2 = ver == 0x2222_2222;
            first = false;
        }
        let (hsize, ulen_at, clen_at) = if hdr_v2 { (49, 25, 33) } else { (48, 24, 32) };
        let ulen = i32::from_le_bytes(b[ulen_at..ulen_at + 4].try_into().unwrap()) as usize;
        let clen = i32::from_le_bytes(b[clen_at..clen_at + 4].try_into().unwrap()) as usize;
        if b.len() < hsize + clen {
            return err("Spielstand ist abgeschnitten");
        }
        let start = out.len();
        out.reserve(ulen);
        flate2::read::ZlibDecoder::new(&b[hsize..hsize + clen])
            .read_to_end(&mut out)
            .map_err(|e| crate::reader::ReadError(format!("Entpacken fehlgeschlagen: {e}")))?;
        if out.len() - start != ulen {
            return err("Ein Datenblock hat nicht die angegebene Größe");
        }
        b = &b[hsize + clen..];
    }
    Ok(out)
}

/// Liest FSaveObjectVersionData und gibt die UE5-Paketversion zurück.
fn read_version_data(r: &mut Reader) -> R<i32> {
    let _v = r.u32()?;
    let _ue4 = r.i32()?;
    let ue5 = r.i32()?;
    let _licence = r.i32()?;
    r.skip(2 + 2 + 2 + 4)?;
    let _branch = r.string()?;
    let n = r.i32()?;
    r.skip(n.max(0) as usize * 20)?;
    Ok(ue5)
}

fn read_ref_list(r: &mut Reader, into: &mut Vec<String>) -> R<()> {
    let n = r.i32()?;
    for _ in 0..n.max(0) {
        into.push(r.obj_ref()?);
    }
    Ok(())
}

fn skip_destroyed_map(r: &mut Reader) -> R<()> {
    let n = r.i32()?;
    for _ in 0..n.max(0) {
        r.string()?;
        let m = r.i32()?;
        for _ in 0..m.max(0) {
            r.obj_ref()?;
        }
    }
    Ok(())
}

pub fn parse(bytes: &[u8]) -> R<Save> {
    let mut hr = Reader::new(bytes);
    let header = read_header(&mut hr)?;
    let body = inflate_chunks(&bytes[hr.p..])?;
    let sv = header.save_version;
    let mut objects: Vec<ObjMeta> = Vec::with_capacity(200_000);
    let mut collected = Vec::new();
    {
        let mut r = Reader::new(&body);
        let rest = r.i32()? as i64;
        let extra = if sv >= V_UE5 { 8 } else { 4 };
        if rest + extra != body.len() as i64 {
            return err("Spielstand scheint beschädigt (Größenangabe stimmt nicht)");
        }
        if sv >= V_UE5 {
            r.i32()?;
        }
        let mut ue5 = 0;
        if sv >= V_PACKAGE_VERSION {
            ue5 = read_version_data(&mut r)?;
        }
        if sv >= V_WORLD_PARTITION {
            let grids = r.i32()?;
            for _ in 0..grids.max(0) {
                r.string()?;
                r.skip(8)?;
                let n = r.u32()?;
                for _ in 0..n {
                    r.string()?;
                    r.skip(4)?;
                }
            }
        }
        let level_count = r.i32()?;
        for i in 0..=level_count {
            let name = if i == level_count { header.map_name.clone() } else { r.string()? };
            let persistent = name == header.map_name;
            read_level(&mut r, persistent, sv, ue5, &mut objects, &mut collected)?;
        }
    }
    let mut index = HashMap::with_capacity(objects.len());
    for (i, o) in objects.iter().enumerate() {
        index.insert(o.instance.clone(), i);
    }
    Ok(Save { header, body, objects, index, collected })
}

fn read_level(r: &mut Reader, persistent: bool, hsv: i32, hue5: i32, objects: &mut Vec<ObjMeta>, collected: &mut Vec<String>) -> R<()> {
    let toc_len = r.i32()? as usize;
    if hsv >= V_UE5 {
        r.i32()?;
    }
    let toc_pos = r.p;
    r.skip(toc_len)?;
    let data_len = r.i32()? as usize;
    if hsv >= V_UE5 {
        r.i32()?;
    }
    let data_pos = r.p;
    r.skip(data_len)?;
    let mut lsv = hsv;
    let mut lue5 = hue5;
    if !persistent && hsv >= V_PER_LEVEL_TOC {
        lsv = r.i32()?;
    }
    if persistent {
        skip_destroyed_map(r)?;
    } else {
        read_ref_list(r, collected)?;
        if hsv >= V_PACKAGE_VERSION && r.i32()? >= 1 {
            lue5 = read_version_data(r)?;
        }
    }
    let end = r.p;

    // Objektköpfe
    r.p = toc_pos;
    let n = r.i32()?;
    let first = objects.len();
    for _ in 0..n.max(0) {
        let typ = r.i32()?;
        let type_path = r.string()?;
        let _root = r.string()?;
        let instance = r.string()?;
        if lsv >= V_OBJECT_FLAGS {
            r.u32()?;
        }
        let mut o = ObjMeta {
            entity: typ == 1,
            type_path,
            instance,
            parent_entity: String::new(),
            transform: [0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, 1.0, 1.0],
            sv: lsv,
            ue5: lue5,
            off: 0,
            len: 0,
        };
        match typ {
            1 => {
                r.i32()?;
                for t in o.transform.iter_mut() {
                    *t = r.f32()?;
                }
                r.i32()?;
            }
            0 => o.parent_entity = r.string()?,
            _ => return err(format!("Unbekannter Objekttyp {typ}")),
        }
        objects.push(o);
    }
    let used = r.p - toc_pos;
    if toc_len > used {
        if persistent {
            skip_destroyed_map(r)?;
        } else {
            read_ref_list(r, collected)?;
        }
    }

    // Objektdaten: nur Position und Größe merken
    r.p = data_pos;
    let m = r.i32()?;
    if m != n {
        return err("Objektanzahl in einem Level passt nicht");
    }
    for k in 0..n.max(0) as usize {
        let o = &mut objects[first + k];
        if lsv >= V_WORLD_PARTITION {
            o.sv = r.i32()?;
            r.i32()?;
        }
        let size = r.i32()? as usize;
        o.off = r.p;
        o.len = size;
        r.skip(size)?;
        if o.sv >= V_PACKAGE_VERSION && r.i32()? == 1 {
            o.ue5 = read_version_data(r)?;
        }
    }
    r.p = end;
    Ok(())
}

impl Save {
    pub fn get(&self, instance: &str) -> Option<&ObjMeta> {
        self.index.get(instance).map(|&i| &self.objects[i])
    }

    /// Eigenschaften eines Objekts lesen. Fehler in einzelnen Eigenschaften werden übersprungen.
    pub fn data(&self, o: &ObjMeta) -> ObjData {
        let mut d = ObjData { components: Vec::new(), props: Props::default(), lightweight: Vec::new() };
        let slice = &self.body[o.off..o.off + o.len];
        let mut r = Reader::new(slice);
        let ctx = Ctx { sv: o.sv, complete: o.sv >= V_PACKAGE_VERSION && o.ue5 >= UE5_COMPLETE_TAG };
        let res: R<()> = (|| {
            if o.entity {
                r.obj_ref()?;
                let n = r.i32()?;
                for _ in 0..n.max(0) {
                    d.components.push(r.obj_ref()?);
                }
            }
            if ctx.complete {
                r.u8()?;
            }
            d.props = props::parse_list(&mut r, &ctx)?;
            if r.i32()? > 0 {
                r.skip(16)?;
            }
            if o.type_path == "/Script/FactoryGame.FGLightweightBuildableSubsystem" {
                d.lightweight = read_lightweight(&mut r, &ctx)?;
            }
            Ok(())
        })();
        let _ = res;
        d
    }

    pub fn props(&self, instance: &str) -> Option<Props> {
        self.get(instance).map(|o| self.data(o).props)
    }
}

fn read_lightweight(r: &mut Reader, ctx: &Ctx) -> R<Vec<(String, Vec<[f64; 4]>)>> {
    let ver = if ctx.sv >= V_LW_RUNTIME_VERSION { r.i32()? } else { 0 };
    let n = r.i32()?;
    let mut out = Vec::new();
    for _ in 0..n.max(0) {
        let ty = r.obj_ref()?;
        let count = r.i32()?;
        let mut pos = Vec::with_capacity(count.max(0) as usize);
        for _ in 0..count.max(0) {
            r.skip(4 * 8)?; // Rotation
            let p = [r.f64()?, r.f64()?, r.f64()?];
            r.skip(3 * 8)?; // Skalierung
            for _ in 0..4 {
                r.obj_ref()?;
            }
            r.skip(2 * 16)?; // Farben
            r.obj_ref()?;
            r.u8()?;
            r.obj_ref()?;
            r.obj_ref()?;
            if ver >= 2 {
                props::skip_dynamic_struct(r, ctx)?;
            }
            let mut who = -1.0;
            if ver >= 3 {
                who = props::player_info(r, ctx)? as f64;
            }
            pos.push([p[0], p[1], p[2], who]);
        }
        out.push((last(&ty).to_string(), pos));
    }
    Ok(out)
}
