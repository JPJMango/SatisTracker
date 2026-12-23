//! Unreal-Eigenschaften (FPropertyTag) lesen. Unbekannte Typen werden anhand ihrer Größe übersprungen.

use crate::reader::{err, Reader, R};
use crate::save::{V_64BIT, V_INVENTORY_ITEM_STATE, V_NEW_PLAYER_INFO, V_PACKAGE_VERSION};

pub struct Ctx {
    pub sv: i32,
    pub complete: bool,
}

#[derive(Debug, Clone)]
pub enum V {
    Null,
    Bool(bool),
    I(i64),
    F(f64),
    S(String),
    /// Objektverweis (Pfad)
    Ref(String),
    /// Struktur mit eigenen Eigenschaften
    Struct(Props),
    /// Vektor, Quaternion, Farbe als Zahlenliste
    Num(Vec<f64>),
    Arr(Vec<V>),
    Map(Vec<(V, V)>),
    /// Inventargegenstand: Pfad der Ware
    Item(String),
    Raw,
}

#[derive(Debug, Clone, Default)]
pub struct Props(pub Vec<(String, V)>);

impl Props {
    pub fn get(&self, name: &str) -> Option<&V> {
        self.0.iter().find(|(n, _)| n == name).map(|(_, v)| v)
    }
    pub fn all<'a>(&'a self, name: &'a str) -> impl Iterator<Item = &'a V> + 'a {
        self.0.iter().filter(move |(n, _)| n == name).map(|(_, v)| v)
    }
    pub fn has(&self, name: &str) -> bool {
        self.get(name).is_some()
    }
    pub fn f(&self, name: &str) -> Option<f64> {
        self.get(name).and_then(|v| v.as_f())
    }
    pub fn s(&self, name: &str) -> Option<&str> {
        self.get(name).and_then(|v| v.as_s())
    }
    pub fn arr(&self, name: &str) -> &[V] {
        match self.get(name) {
            Some(V::Arr(a)) => a,
            _ => &[],
        }
    }
}

impl V {
    pub fn as_f(&self) -> Option<f64> {
        match self {
            V::I(i) => Some(*i as f64),
            V::F(f) => Some(*f),
            V::Bool(b) => Some(if *b { 1.0 } else { 0.0 }),
            V::S(s) => s.parse().ok(),
            _ => None,
        }
    }
    /// Text oder Pfad
    pub fn as_s(&self) -> Option<&str> {
        match self {
            V::S(s) | V::Ref(s) | V::Item(s) => Some(s),
            _ => None,
        }
    }
    pub fn props(&self) -> Option<&Props> {
        match self {
            V::Struct(p) => Some(p),
            _ => None,
        }
    }
    pub fn num(&self) -> &[f64] {
        match self {
            V::Num(n) => n,
            _ => &[],
        }
    }
}

struct Node {
    name: String,
    children: Vec<Node>,
}

fn dbg_node(n: &Node) -> String {
    if n.children.is_empty() { n.name.clone() } else { format!("{}<{}>", n.name, n.children.iter().map(dbg_node).collect::<Vec<_>>().join(",")) }
}

fn read_node(r: &mut Reader) -> R<Node> {
    let name = r.string()?;
    let n = r.i32()?;
    let mut children = Vec::with_capacity(n.max(0) as usize);
    for _ in 0..n.max(0) {
        children.push(read_node(r)?);
    }
    Ok(Node { name, children })
}

struct Tag {
    name: String,
    ty: Node,
    size: usize,
    flags: u8,
    bool_val: bool,
    byte_enum: String,
    legacy_struct: String,
}

fn read_tag(r: &mut Reader, ctx: &Ctx) -> R<Option<Tag>> {
    let name = r.string()?;
    if name == "None" {
        return Ok(None);
    }
    let mut t = Tag { name, ty: Node { name: String::new(), children: vec![] }, size: 0, flags: 0, bool_val: false, byte_enum: String::new(), legacy_struct: String::new() };
    if ctx.complete {
        t.ty = read_node(r)?;
        t.size = r.i32()? as usize;
        t.flags = r.u8()?;
        if t.flags & 0x1 != 0 {
            r.i32()?;
        }
        if t.flags & 0x2 != 0 {
            r.skip(16)?;
        }
        if t.flags & 0x4 != 0 {
            return err("Eigenschafts-Erweiterungen werden nicht unterstützt");
        }
    } else {
        let ty = r.string()?;
        t.size = r.i32()? as usize;
        r.i32()?;
        let mut children = vec![];
        match ty.as_str() {
            "ArrayProperty" | "SetProperty" => children.push(Node { name: r.string()?, children: vec![] }),
            "StructProperty" => {
                t.legacy_struct = r.string()?;
                r.skip(16)?;
                children.push(Node { name: t.legacy_struct.clone(), children: vec![] });
            }
            "BoolProperty" => t.bool_val = r.i8()? > 0,
            "ByteProperty" => t.byte_enum = r.string()?,
            "EnumProperty" => {
                r.string()?;
            }
            "MapProperty" => {
                children.push(Node { name: r.string()?, children: vec![] });
                children.push(Node { name: r.string()?, children: vec![] });
            }
            _ => {}
        }
        if r.u8()? == 1 {
            r.skip(16)?;
        }
        t.ty = Node { name: ty, children };
    }
    Ok(Some(t))
}

pub fn parse_list(r: &mut Reader, ctx: &Ctx) -> R<Props> {
    let mut out = Vec::new();
    while let Some(tag) = read_tag(r, ctx)? {
        let start = r.p;
        let end = start + tag.size;
        if end > r.b.len() {
            return err("Eigenschaft reicht über das Objekt hinaus");
        }
        let v = match read_value(r, ctx, &tag) {
            Ok(v) if r.p == end || (tag.ty.name == "StructProperty" && end >= r.p && end - r.p == 4) => v,
            res => {
                if std::env::var("GW_DEBUG").is_ok() {
                    eprintln!("roh {} ({}): {:?} gelesen {} von {}", tag.name, dbg_node(&tag.ty), res.err(), r.p as i64 - start as i64, tag.size);
                }
                V::Raw
            }
        };
        r.p = end;
        out.push((tag.name, v));
    }
    Ok(Props(out))
}

fn read_value(r: &mut Reader, ctx: &Ctx, tag: &Tag) -> R<V> {
    let ty = tag.ty.name.as_str();
    Ok(match ty {
        "BoolProperty" => V::Bool(if ctx.complete { tag.flags & 0x10 != 0 } else { tag.bool_val }),
        "ByteProperty" => {
            let is_enum = if ctx.complete { !tag.ty.children.is_empty() } else { tag.byte_enum != "None" };
            if is_enum { V::S(r.string()?) } else { V::I(r.u8()? as i64) }
        }
        "StructProperty" => {
            let sname = tag.ty.children.first().map(|n| n.name.as_str()).unwrap_or("");
            read_struct(r, ctx, sname, Some(tag.size))?
        }
        "ArrayProperty" => {
            let inner = tag.ty.children.first().ok_or_else(|| crate::reader::ReadError("Array ohne Typ".into()))?;
            let n = r.i32()?.max(0) as usize;
            let mut out = Vec::with_capacity(n.min(1 << 20));
            if inner.name == "StructProperty" {
                let mut sname = inner.children.first().map(|c| c.name.clone()).unwrap_or_default();
                if ctx.sv < V_PACKAGE_VERSION {
                    // altes Format: eigener Tag für die Elemente
                    let legacy = Ctx { sv: ctx.sv, complete: false };
                    if let Some(t) = read_tag(r, &legacy)? {
                        sname = t.legacy_struct;
                    }
                }
                for _ in 0..n {
                    out.push(read_struct(r, ctx, &sname, None)?);
                }
            } else {
                for _ in 0..n {
                    out.push(read_simple(r, &inner.name)?);
                }
            }
            V::Arr(out)
        }
        "SetProperty" => {
            let inner = tag.ty.children.first().map(|n| n.name.as_str()).unwrap_or("");
            if r.i32()? != 0 {
                return err("Set mit Löschliste");
            }
            let n = r.i32()?.max(0) as usize;
            let mut out = Vec::with_capacity(n.min(1 << 20));
            for _ in 0..n {
                out.push(if inner == "StructProperty" {
                    match tag.name.as_str() {
                        "mRemovalLocations" => V::Num(vec![r.f32()? as f64, r.f32()? as f64, r.f32()? as f64]),
                        "mDestroyedPickups" | "mLootedDropPods" => {
                            r.skip(16)?;
                            V::Null
                        }
                        _ => return err("Set von Strukturen"),
                    }
                } else {
                    read_simple(r, inner)?
                });
            }
            V::Arr(out)
        }
        "MapProperty" => {
            if tag.ty.children.len() < 2 {
                return err("Map ohne Typen");
            }
            let (kt, vt) = (tag.ty.children[0].name.as_str(), tag.ty.children[1].name.as_str());
            if r.i32()? != 0 {
                return err("Map mit Löschliste");
            }
            let n = r.i32()?.max(0) as usize;
            let mut out = Vec::with_capacity(n.min(1 << 20));
            for _ in 0..n {
                let k = if kt == "StructProperty" {
                    if tag.name == "mSaveData" || tag.name == "mUnresolvedSaveData" {
                        V::Num(vec![r.i32()? as f64, r.i32()? as f64, r.i32()? as f64])
                    } else {
                        V::Struct(parse_list(r, ctx)?)
                    }
                } else {
                    read_simple(r, kt)?
                };
                let v = if vt == "StructProperty" { V::Struct(parse_list(r, ctx)?) } else { read_simple(r, vt)? };
                out.push((k, v));
            }
            V::Map(out)
        }
        _ => read_simple(r, ty)?,
    })
}

/// Einfache Werte, auch als Elemente von Arrays und Maps.
fn read_simple(r: &mut Reader, ty: &str) -> R<V> {
    Ok(match ty {
        "BoolProperty" => V::Bool(r.u8()? > 0),
        "ByteProperty" | "UInt8Property" => V::I(r.u8()? as i64),
        "Int8Property" => V::I(r.i8()? as i64),
        "IntProperty" => V::I(r.i32()? as i64),
        "UInt32Property" => V::I(r.u32()? as i64),
        "Int64Property" => V::I(r.i64()?),
        "UInt64Property" => V::I(r.u64()? as i64),
        "FloatProperty" | "SingleProperty" => V::F(r.f32()? as f64),
        "DoubleProperty" => V::F(r.f64()?),
        "StrProperty" | "NameProperty" | "EnumProperty" => V::S(r.string()?),
        "ObjectProperty" | "InterfaceProperty" => V::Ref(r.obj_ref()?),
        "SoftObjectProperty" => {
            let p = r.string()?;
            r.string()?;
            r.i32()?;
            V::Ref(p)
        }
        // FText: nur freier Text (Art -1, z. B. Bahnhofsnamen) und einfache Übersetzungstexte (Art 0)
        "TextProperty" => {
            r.u32()?;
            match r.i8()? {
                -1 => V::S(if r.i32()? != 0 { r.string()? } else { String::new() }),
                0 => {
                    r.string()?;
                    r.string()?;
                    V::S(r.string()?)
                }
                t => return err(format!("Textart {t} wird nicht gelesen")),
            }
        }
        _ => return err(format!("Typ {ty} wird nicht gelesen")),
    })
}

fn vec_n(r: &mut Reader, ctx: &Ctx, n: usize) -> R<V> {
    let mut v = Vec::with_capacity(n);
    for _ in 0..n {
        v.push(if ctx.sv >= V_64BIT { r.f64()? } else { r.f32()? as f64 });
    }
    Ok(V::Num(v))
}

fn read_struct(r: &mut Reader, ctx: &Ctx, name: &str, size: Option<usize>) -> R<V> {
    Ok(match name {
        "Color" => V::Num(vec![r.u8()? as f64, r.u8()? as f64, r.u8()? as f64, r.u8()? as f64]),
        "LinearColor" => V::Num(vec![r.f32()? as f64, r.f32()? as f64, r.f32()? as f64, r.f32()? as f64]),
        "IntPoint" | "DateTime" => V::I(r.i64()?),
        "Vector2D" => vec_n(r, ctx, 2)?,
        "Vector" | "Rotator" => vec_n(r, ctx, 3)?,
        "Quat" | "Vector4" | "Vector4D" => vec_n(r, ctx, 4)?,
        "Box" => {
            let mut v = vec_n(r, ctx, 6)?;
            if let V::Num(n) = &mut v {
                n.push(r.u8()? as f64);
            }
            v
        }
        "RailroadTrackPosition" => {
            r.string()?;
            let p = r.string()?;
            r.f32()?;
            r.f32()?;
            V::Ref(p)
        }
        "TimerHandle" | "SlateBrush" => V::S(r.string()?),
        "Guid" => {
            r.skip(16)?;
            V::Null
        }
        "ClientIdentityInfo" => {
            r.string()?;
            let n = r.i32()?;
            for _ in 0..n.max(0) {
                r.u8()?;
                let l = r.i32()?.max(0) as usize;
                r.skip(l)?;
            }
            V::Null
        }
        "InventoryItem" => {
            let item = r.obj_ref()?;
            if ctx.sv >= V_INVENTORY_ITEM_STATE {
                skip_dynamic_struct(r, ctx)?;
            } else {
                r.obj_ref()?;
            }
            V::Item(item)
        }
        "FluidBox" => V::F(r.f32()? as f64),
        "UniqueNetIdRepl" => match size {
            Some(s) => {
                r.skip(s)?;
                V::Null
            }
            None => return err("UniqueNetIdRepl ohne Größe"),
        },
        "PlayerInfoHandle" => V::I(player_info(r, ctx)? as i64),
        "FICFrameRange" | "LBBalancerIndexing" | "FINNetworkTrace" | "FIRTrace" | "FINGPUT1BufferPixel" | "FIRInstancedStruct"
        | "FINLuaProcessorStateStorage" | "FINLuaRuntimePersistenceState" => return err(format!("Mod-Struktur {name}")),
        _ => V::Struct(parse_list(r, ctx)?),
    })
}

/// FGDynamicStruct überspringen
pub fn skip_dynamic_struct(r: &mut Reader, ctx: &Ctx) -> R<()> {
    if r.i32()? >= 1 {
        r.obj_ref()?;
        let _size = r.i32()?;
        parse_list(r, ctx)?;
    }
    Ok(())
}

/// FPlayerInfoHandle: Index in der Spielertabelle
pub fn player_info(r: &mut Reader, ctx: &Ctx) -> R<i32> {
    r.u8()?;
    if ctx.sv < V_NEW_PLAYER_INFO {
        Ok(r.u8()? as i32)
    } else {
        r.i32()
    }
}
