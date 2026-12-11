//! Entwicklerwerkzeug: Eigenschaften aller Objekte einer Klasse ausgeben.
fn show(v: &gw_core::props::V, ind: usize, out: &mut String) {
    use gw_core::props::V;
    let pad = " ".repeat(ind);
    match v {
        V::Struct(p) => { out.push_str("{\n"); for (k, x) in &p.0 { out.push_str(&format!("{pad}  {k}: ")); show(x, ind + 2, out); } out.push_str(&format!("{pad}}}\n")); }
        V::Arr(a) => { out.push_str(&format!("[{} Einträge]\n", a.len())); for x in a.iter().take(6) { out.push_str(&format!("{pad}  - ")); show(x, ind + 4, out); } }
        V::Map(m) => { out.push_str(&format!("Map[{}]\n", m.len())); for (k, x) in m.iter().take(6) { out.push_str(&format!("{pad}  {:?} => ", k)); show(x, ind + 4, out); } }
        other => out.push_str(&format!("{:?}\n", other)),
    }
}
fn main() {
    let mut a = std::env::args().skip(1);
    let path = a.next().unwrap();
    let class = a.next().unwrap();
    let bytes = std::fs::read(path).unwrap();
    let save = gw_core::save::parse(&bytes).unwrap();
    for o in save.objects.iter().filter(|o| o.class() == class).take(3) {
        let d = save.data(o);
        let mut s = String::new();
        for (k, v) in &d.props.0 { s.push_str(&format!("{k}: ")); show(v, 0, &mut s); }
        println!("== {} ({})\n{}", o.instance, o.type_path, s);
    }
}
