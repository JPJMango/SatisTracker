// Bereich messen: auf der Karte ein Rechteck ziehen, dann zeigt die App, was dort hineingeht, was herauskommt
// und welche Maschinen dort stehen. Bereiche lassen sich mit Namen merken und rechnen bei jedem Autosave neu.
(function () {
  if (!window.dash) return;
  const KEY = 'gw-area-v1';
  const A = {mode: false, box: null, saved: []};
  try { Object.assign(A, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { /* leer */ }
  A.mode = false;
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify({box: A.box, saved: A.saved})); } catch (e) { /* egal */ } };
  const mk = (tag, cls, txt) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (txt != null) e.textContent = txt;
    return e;
  };
  const btn = (cls, txt, fn, title) => {
    const b = mk('button', cls, txt);
    b.type = 'button';
    if (title) b.title = title;
    b.addEventListener('click', fn);
    return b;
  };
  const rows = (id) => { const r = dash.data(id); return r.status === 'ok' && Array.isArray(r.data) ? r.data : []; };
  const f1 = (v) => gwFmt(v, Math.abs(v) < 100 && Math.abs(v - Math.round(v)) > 0.05 ? 1 : 0);
  const mapReq = () => { if (window.gwMainMap) gwMainMap.request(); };

  function setMode(on) {
    A.mode = on;
    const b = document.getElementById('gw-areabtn');
    if (b) { b.setAttribute('aria-pressed', String(on)); b.classList.toggle('on', on); b.textContent = on ? 'Fertig mit Messen' : 'Bereich messen'; }
    const m = document.getElementById('karte-svg');
    if (m) m.classList.toggle('gw-areamode', on);
  }
  window.gwArea = {
    active: () => A.mode,
    box: () => A.box,
    select(box) {
      A.box = box;
      save();
      dash.draw('areastats');
      mapReq();
    }
  };

  // ---------- Rechnen ----------
  function stats(box) {
    const [x0, x1, y0, y1] = box;
    const inside = (x, y) => x >= x0 && x <= x1 && y >= y0 && y <= y1;
    const M = rows('machines').filter((m) => inside(m.x, m.y));
    const R = new Map(rows('recipes').map((r) => [r.id, r]));
    const made = new Map(), used = new Map();
    const add = (map, id, v) => map.set(id, (map.get(id) || 0) + v);
    const groups = new Map();
    let mw = 0, gen = 0, prodN = 0, prodSum = 0, idle = 0, ext = 0;
    M.forEach((m) => {
      mw += m.mw || 0;
      gen += m.gen || 0;
      const rec = m.r ? R.get(m.r) : null;
      if (rec) {
        const f = 60 / rec.time * m.c;
        rec.ins.forEach(([id, a]) => add(used, id, a * f));
        rec.outs.forEach(([id, a]) => add(made, id, a * f * (m.s || 1)));
      }
      (m.in || []).forEach(([id, a]) => add(used, id, a));
      (m.out || []).forEach(([id, a]) => add(made, id, a));
      if (m.k === 'prod') { prodN++; prodSum += m.p; if (m.p < 0.05) idle++; }
      if (m.k === 'extract' && !m.out) ext++;
      const name = m.b === 'GeneratorIntegratedBiomass' ? 'Biomassebrenner im HUB' : m.b;
      const key = name + '|' + (m.r || '');
      if (!groups.has(key)) groups.set(key, {b: name, k: m.k, recipe: rec ? rec.name : '', item: rec && rec.outs[0] ? rec.outs[0][0] : (m.in && m.in[0] ? m.in[0][0] : (m.out && m.out[0] ? m.out[0][0] : null)), n: 0, c: 0, p: 0, mw: 0, gen: 0});
      const g = groups.get(key);
      g.n++; g.c += m.c; g.p += m.p; g.mw += m.mw || 0; g.gen += m.gen || 0;
    });
    const items = new Map(rows('items').map((i) => [i.id, i]));
    const ids = new Set([...made.keys(), ...used.keys()]);
    const row = (id, v) => ({id, name: (items.get(id) || {}).name || id, v, liquid: !!(items.get(id) || {}).liquid, raw: !!(items.get(id) || {}).raw});
    const net = [...ids].map((id) => row(id, (made.get(id) || 0) - (used.get(id) || 0)));
    const out = net.filter((r) => r.v > 0.05).sort((a, b) => b.v - a.v);
    const need = net.filter((r) => r.v < -0.05 && !r.raw).sort((a, b) => a.v - b.v);
    const raw = net.filter((r) => r.v < -0.05 && r.raw).sort((a, b) => a.v - b.v);
    const inner = [...ids].filter((id) => made.get(id) > 0.05 && used.get(id) > 0.05).map((id) => row(id, Math.min(made.get(id), used.get(id)))).sort((a, b) => b.v - a.v);
    // Bänder und Rohre, die über den Rand führen
    const cross = {belt: 0, pipe: 0};
    rows('maplines').forEach((l) => {
      if (l.cat !== 'belt' && l.cat !== 'pipe') return;
      if (inside(l.x1, l.y1) !== inside(l.x2, l.y2)) cross[l.cat]++;
    });
    return {M, groups: [...groups.values()].sort((a, b) => b.n - a.n || b.mw - a.mw), out, need, raw, inner, mw, gen, prodN, prodAvg: prodN ? prodSum / prodN : 0, idle, ext, cross};
  }

  // ---------- Anzeige ----------
  function itemList(title, list, sign, cls, empty) {
    const box = mk('div', 'gw-acol ' + (cls || ''));
    box.append(mk('div', 'lbl', title));
    if (!list.length) { box.append(mk('p', 'gw-cempty', empty)); return box; }
    const ul = mk('ul', 'gw-alist');
    list.slice(0, 14).forEach((r) => {
      const li = mk('li');
      const n = mk('span', 'n', r.name);
      n.dataset.item = r.id;
      li.append(n, mk('span', 'v', sign + f1(Math.abs(r.v)) + (r.liquid ? ' m³' : '') + '/min'));
      ul.append(li);
    });
    box.append(ul);
    if (list.length > 14) box.append(mk('p', 'gw-cempty', 'und ' + (list.length - 14) + ' weitere'));
    return box;
  }

  let naming = false, focusMe = null;
  dash.draw('areastats', (el) => {
    if (!gwReady(el, 'machines', 'recipes', 'items', 'maplines')) return;
    el.replaceChildren();
    // gemerkte Bereiche
    const bar = mk('div', 'gw-lrow gw-areabar');
    if (A.saved.length) {
      bar.append(mk('span', 'lbl', 'Gemerkt:'));
      A.saved.forEach((s, i) => {
        const same = A.box && s.box.join() === A.box.join();
        const chip = btn('gw-btn gw-chip' + (same ? ' on' : ''), s.name, () => {
          A.box = s.box.slice();
          save();
          dash.draw('areastats');
          if (window.gwMainMap) gwMainMap.fit([s.box[0] - 60, s.box[1] + 60, s.box[2] - 60, s.box[3] + 60], 0.9);
          mapReq();
        }, 'Bereich „' + s.name + '“ zeigen');
        const del = btn('gw-mini gw-del', '×', () => { A.saved.splice(i, 1); save(); dash.draw('areastats'); }, s.name + ' vergessen');
        const w = mk('span', 'gw-areachip');
        w.append(chip, del);
        bar.append(w);
      });
    }
    if (!A.box) {
      if (bar.childElementCount) el.append(bar);
      el.append(mk('p', 'note', '„Bereich messen“ anklicken und auf der Karte ein Rechteck ziehen (oder jederzeit mit gedrückter Umschalttaste ziehen). Dann steht hier, was in den Bereich hineingeht, was herauskommt und welche Maschinen dort arbeiten.'));
      return;
    }
    const S = stats(A.box);
    const head = mk('div', 'gw-areahead');
    const w = Math.round(A.box[1] - A.box[0]), h = Math.round(A.box[3] - A.box[2]);
    const t = mk('div', 'gw-lbig');
    t.append(mk('b', null, gwFmt(S.M.length)), document.createTextNode(S.M.length === 1 ? ' Maschine' : ' Maschinen'), document.createTextNode(' im Bereich ' + w + ' × ' + h + ' m'));
    head.append(t);
    const acts = mk('div', 'btns');
    if (naming) {
      const inp = mk('input', 'dash-select');
      inp.placeholder = 'Name, z. B. Stahlwerk';
      inp.setAttribute('aria-label', 'Name für den Bereich');
      const ok = () => {
        const n = inp.value.trim();
        if (n) { A.saved = A.saved.filter((s) => s.name !== n); A.saved.push({name: n, box: A.box.slice()}); save(); }
        naming = false;
        dash.draw('areastats');
      };
      inp.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') ok(); if (ev.key === 'Escape') { naming = false; dash.draw('areastats'); } });
      acts.append(inp, btn('gw-btn', 'Merken', ok));
      focusMe = inp;
    } else {
      acts.append(btn('gw-btn', 'Bereich merken …', () => { naming = true; dash.draw('areastats'); }, 'Mit Namen merken; rechnet bei jedem Autosave neu'));
      acts.append(btn('gw-btn', 'Auswahl aufheben', () => { A.box = null; save(); dash.draw('areastats'); mapReq(); }));
    }
    head.append(acts);
    if (bar.childElementCount) el.append(bar);
    el.append(head);
    if (focusMe) { focusMe.focus(); focusMe = null; }
    const chips = mk('div', 'gw-achips');
    const chip = (b, t2) => { const c = mk('span', 'pill'); c.append(mk('b', null, b), document.createTextNode(' ' + t2)); return c; };
    if (S.mw) chips.append(chip(gwFmt(S.mw, S.mw < 10 ? 1 : 0) + ' MW', 'Strombedarf'));
    if (S.gen) chips.append(chip(gwFmt(S.gen) + ' MW', 'Kraftwerksleistung'));
    if (S.prodN) chips.append(chip(Math.round(100 * S.prodAvg) + ' %', 'Produktivität im Schnitt'));
    if (S.idle) chips.append(chip(String(S.idle), S.idle === 1 ? 'Maschine steht' : 'Maschinen stehen'));
    if (S.cross.belt || S.cross.pipe) chips.append(chip(String(S.cross.belt + S.cross.pipe), (S.cross.belt ? S.cross.belt + ' Bänder' : '') + (S.cross.belt && S.cross.pipe ? ', ' : '') + (S.cross.pipe ? S.cross.pipe + ' Rohre' : '') + ' über den Rand'));
    el.append(chips);
    if (!S.M.length) { el.append(mk('p', 'note', 'In diesem Bereich steht keine Maschine.')); return; }
    const cols = mk('div', 'gw-acols');
    cols.append(itemList('Geht hinaus (Überschuss)', S.out, '+', 'out', 'Nichts bleibt übrig: alles wird im Bereich verbraucht.'));
    const inCol = itemList('Muss hinein (Bedarf)', S.need, '−', 'in', S.raw.length ? 'Nur Rohstoffe, siehe darunter.' : 'Der Bereich braucht nichts von außen.');
    if (S.raw.length) {
      const sub = itemList('davon Rohstoffe', S.raw, '−', 'raw', '');
      inCol.append(sub);
    }
    cols.append(inCol);
    cols.append(itemList('Bleibt drin (Zwischenprodukte)', S.inner, '', 'inner', 'Keine Zwischenprodukte.'));
    el.append(cols);
    if (S.ext) el.append(mk('p', 'note', S.ext + (S.ext === 1 ? ' Miner oder Pumpe fördert' : ' Miner und Pumpen fördern') + ' im Bereich. Ihre Fördermenge steht nicht im Spielstand, deshalb zählen die Rohstoffe oben als Bedarf, auch wenn sie vor Ort gefördert werden.'));
    // Maschinen
    const tw = mk('div', 'tw');
    const tb = mk('table', 'stack-md');
    const th = mk('thead');
    const hr = mk('tr');
    [['Maschine', ''], ['Rezept', ''], ['Anzahl', 'r'], ['Takt Ø', 'r'], ['läuft Ø', 'r'], ['Strom', 'r']].forEach(([x, c]) => hr.append(mk('th', c || null, x)));
    th.append(hr);
    const body = mk('tbody');
    S.groups.forEach((g) => {
      const tr = mk('tr');
      const rc = mk('td', null, g.recipe || (g.k === 'extract' ? 'Förderung' : g.k === 'power' ? 'Kraftwerk' : '–'));
      if (g.item) rc.dataset.item = g.item;
      tr.append(mk('td', null, g.b), rc, mk('td', 'r', gwFmt(g.n)), mk('td', 'r', Math.round(100 * g.c / g.n) + ' %'),
        mk('td', 'r ' + (g.p / g.n < 0.5 && g.k === 'prod' ? 'bad' : ''), Math.round(100 * g.p / g.n) + ' %'),
        mk('td', 'r', g.gen ? '+' + gwFmt(g.gen) + ' MW' : g.mw ? gwFmt(g.mw, g.mw < 10 ? 1 : 0) + ' MW' : '–'));
      body.append(tr);
    });
    tb.append(th, body);
    tw.append(tb);
    el.append(mk('h3', null, 'Maschinen im Bereich'), tw,
      mk('p', 'note', 'Mengen sind Soll-Werte bei eingestellter Taktung und Somersloops, wie im Rest der App. „läuft Ø“ ist die Produktivität beim Speichern.'));
  });

  // Knopf über der Karte
  const b = document.getElementById('gw-areabtn');
  if (b) b.addEventListener('click', () => setMode(!A.mode));
  document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && A.mode) setMode(false); });
})();
