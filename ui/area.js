// Auswahl auf der Karte: Rechteck, Lasso oder ganze Insel, mit Umschalt hinzufügen und mit Alt abziehen.
// Darunter steht, was in die Auswahl hineingeht, was herauskommt und welche Maschinen dort arbeiten.
// Ein Klick auf eine Maschine zeigt ihre Details. Auswahlen lassen sich mit Namen merken und rechnen bei jedem Autosave neu.
(function () {
  if (!window.dash) return;
  const KEY = 'gw-area-v1';
  const MACH = new Set(['prod', 'extract', 'power']);
  const A = {tool: 'pan', how: 'new', ops: [], saved: [], card: null, same: null, rowHl: null, mark: null};
  const okOp = (o) => o && (o.op === 'add' || o.op === 'sub') && (
    (o.t === 'rect' && Array.isArray(o.b) && o.b.length === 4 && o.b.every(Number.isFinite)) ||
    ((o.t === 'poly' || o.t === 'island') && Array.isArray(o.pts) && o.pts.length >= 3));
  try {
    const o = JSON.parse(localStorage.getItem(KEY) || '{}');
    // ältere Fassung: ein Rechteck als box
    if (Array.isArray(o.ops)) A.ops = o.ops.filter(okOp);
    else if (Array.isArray(o.box)) A.ops = [{op: 'add', t: 'rect', b: o.box}].filter(okOp);
    A.saved = (o.saved || []).map((s) => (s && Array.isArray(s.ops) ? s : s && s.box ? {name: s.name, ops: [{op: 'add', t: 'rect', b: s.box}]} : null))
      .filter((s) => s && s.name && s.ops.length && s.ops.every(okOp));
  } catch (e) { /* leer */ }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify({ops: A.ops, saved: A.saved})); } catch (e) { /* egal */ } };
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
  const mw = (v) => gwFmt(v, Math.abs(v) < 10 ? 1 : 0) + ' MW';
  const map = () => window.gwMainMap || null;
  const mapReq = () => { if (map()) map().request(); };

  // ---------- kleine Symbole für Werkzeuge ----------
  const NS = 'http://www.w3.org/2000/svg';
  const ICON = {
    pan: 'M8 1.2l2.3 2.3H8.8v3.7h3.7V5.7L14.8 8l-2.3 2.3V8.8H8.8v3.7h1.5L8 14.8l-2.3-2.3h1.5V8.8H3.5v1.5L1.2 8l2.3-2.3v1.5h3.7V3.5H5.7z',
    rect: 'M2.5 3.5h11v9h-11z',
    lasso: 'M8 3c3.6 0 6 1.6 6 3.6S11.6 10.4 8 10.4 2 8.6 2 6.6 4.4 3 8 3zM5 10l-1 3.5',
    island: 'M3 9.5c-1-2.5 1-6 4-6.2 2.6-.2 3.2 1.6 5 1.9 2 .4 2.6 2.6 1.4 4.4-1.3 2-3.7 1.7-5.4 2.4-2.2.9-4.2-.2-5-2.5z',
    x: 'M4 4l8 8M12 4l-8 8'
  };
  function icon(name) {
    const s = document.createElementNS(NS, 'svg');
    s.setAttribute('viewBox', '0 0 16 16');
    s.setAttribute('aria-hidden', 'true');
    s.setAttribute('focusable', 'false');
    const p = document.createElementNS(NS, 'path');
    p.setAttribute('d', ICON[name]);
    const filled = name === 'pan';
    p.setAttribute('fill', filled ? 'currentColor' : 'none');
    p.setAttribute('stroke', filled ? 'none' : 'currentColor');
    p.setAttribute('stroke-width', '1.5');
    p.setAttribute('stroke-linejoin', 'round');
    p.setAttribute('stroke-linecap', 'round');
    if (name === 'rect') p.setAttribute('stroke-dasharray', '2.2 1.6');
    s.append(p);
    return s;
  }

  // ---------- Daten: Maschinen nach Position und Insel ----------
  const D = {ver: 0, src: null, mach: [], byKey: new Map(), rec: new Map(), items: new Map(), isles: []};
  let memo = null;
  function data() {
    const src = dash.data('machines').data;
    if (src === D.src && D.rec.size) return D;
    D.src = src;
    D.ver++;
    D.mach = rows('machines');
    D.byKey = new Map(D.mach.map((m) => [m.x + '|' + m.y + '|' + m.k, m]));
    D.rec = new Map(rows('recipes').map((r) => [r.id, r]));
    D.items = new Map(rows('items').map((i) => [i.id, i]));
    D.isles = rows('islands');
    memo = null;
    return D;
  }
  const machineOf = (o) => (o && MACH.has(o.cat) ? data().byKey.get(o.x + '|' + o.y + '|' + o.cat) || null : null);
  const nameOf = (id) => (data().items.get(id) || {}).name || id;
  function nearestMachine(wx, wy, maxM) {
    let best = null, bd = maxM;
    data().mach.forEach((m) => { const d = Math.hypot(m.x - wx, m.y - wy); if (d < bd) { bd = d; best = m; } });
    return best;
  }

  // Insel-Umriss: konvexe Hülle um alle Maschinen der Insel, mit etwas Rand
  function hull(P) {
    P = P.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lo = [], up = [];
    P.forEach((p) => { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); });
    P.slice().reverse().forEach((p) => { while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); });
    return lo.slice(0, -1).concat(up.slice(0, -1));
  }
  function islandOp(id) {
    const ms = data().mach.filter((m) => m.i === id);
    if (!ms.length) return null;
    const pad = 22, P = [];
    ms.forEach((m) => { for (let a = 0; a < 8; a++) P.push([m.x + pad * Math.cos(a * Math.PI / 4), m.y + pad * Math.sin(a * Math.PI / 4)]); });
    const isl = D.isles.find((i) => i.id === id);
    const nm = isl && window.gwIsles ? gwIsles.label(isl) : 'Insel ' + id + (isl ? ' · ' + isl.main : '');
    return {t: 'island', id, name: nm, pts: hull(P).map(([x, y]) => [Math.round(x), Math.round(y)])};
  }
  // Insel-Nummern ändern sich, wenn Inseln wachsen: die gemerkte Insel ist die, deren Maschinen im Umriss liegen
  const curIsle = new WeakMap();
  function isleNow(o) {
    const c = curIsle.get(o);
    if (c && c.ver === data().ver) return c.id;
    const cnt = new Map();
    D.mach.forEach((m) => { if (gwMap.inShape(o, m.x, m.y)) cnt.set(m.i, (cnt.get(m.i) || 0) + 1); });
    let id = o.id, n = -1;
    cnt.forEach((v, k) => { if (v > n || (v === n && k === o.id)) { n = v; id = k; } });
    curIsle.set(o, {ver: D.ver, id});
    return id;
  }
  const islandOf = (o) => (o.t === 'island' ? data().isles.find((i) => i.id === isleNow(o)) || null : null);
  const hitOp = (o, x, y, m) => (o.t === 'island' && m ? m.i === isleNow(o) : gwMap.inShape(o, x, y));
  function inside(x, y, m) {
    let r = false;
    for (const o of A.ops) if (hitOp(o, x, y, m)) r = o.op === 'add';
    return r;
  }
  const extent = (ops) => {
    const adds = ops.filter((o) => o.op === 'add');
    if (!adds.length) return null;
    return adds.map(gwMap.bbox).reduce((a, b) => [Math.min(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.max(a[3], b[3])]);
  };

  // ---------- Rechnen ----------
  function stats() {
    const key = D.ver + '|' + JSON.stringify(A.ops);
    if (memo && memo.key === key) return memo.S;
    const M = data().mach.filter((m) => inside(m.x, m.y, m));
    const R = D.rec;
    const made = new Map(), used = new Map();
    const add = (mp, id, v) => mp.set(id, (mp.get(id) || 0) + v);
    const groups = new Map();
    let mwSum = 0, gen = 0, prodN = 0, prodSum = 0, idle = 0, ext = 0;
    M.forEach((m) => {
      mwSum += m.mw || 0;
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
      const k2 = m.b + '|' + (m.r || '');
      if (!groups.has(k2)) groups.set(k2, {b: m.b, r: m.r || null, k: m.k, recipe: rec ? rec.name : '', item: rec && rec.outs[0] ? rec.outs[0][0] : (m.in && m.in[0] ? m.in[0][0] : (m.out && m.out[0] ? m.out[0][0] : null)), n: 0, c: 0, p: 0, mw: 0, gen: 0, list: []});
      const g = groups.get(k2);
      g.n++; g.c += m.c; g.p += m.p; g.mw += m.mw || 0; g.gen += m.gen || 0; g.list.push(m);
    });
    const ids = new Set([...made.keys(), ...used.keys()]);
    const row = (id, v) => ({id, name: nameOf(id), v, liquid: !!(D.items.get(id) || {}).liquid, raw: !!(D.items.get(id) || {}).raw});
    const net = [...ids].map((id) => row(id, (made.get(id) || 0) - (used.get(id) || 0)));
    const out = net.filter((r) => r.v > 0.05).sort((a, b) => b.v - a.v);
    const need = net.filter((r) => r.v < -0.05 && !r.raw).sort((a, b) => a.v - b.v);
    const raw = net.filter((r) => r.v < -0.05 && r.raw).sort((a, b) => a.v - b.v);
    const inner = [...ids].filter((id) => made.get(id) > 0.05 && used.get(id) > 0.05).map((id) => row(id, Math.min(made.get(id), used.get(id)))).sort((a, b) => b.v - a.v);
    // Bänder und Rohre, die über den Rand führen
    const cross = {belt: 0, pipe: 0};
    const bb = extent(A.ops);
    if (bb) {
      const pad = 1;
      rows('maplines').forEach((l) => {
        if (l.cat !== 'belt' && l.cat !== 'pipe') return;
        // ganz außerhalb des Rahmens: kann nicht über den Rand führen
        if (Math.max(l.x1, l.x2) < bb[0] - pad || Math.min(l.x1, l.x2) > bb[1] + pad || Math.max(l.y1, l.y2) < bb[2] - pad || Math.min(l.y1, l.y2) > bb[3] + pad) return;
        if (inside(l.x1, l.y1) !== inside(l.x2, l.y2)) cross[l.cat]++;
      });
    }
    const S = {M, groups: [...groups.values()].sort((a, b) => b.n - a.n || b.mw - a.mw), out, need, raw, inner, mw: mwSum, gen, prodN, prodAvg: prodN ? prodSum / prodN : 0, idle, ext, cross};
    memo = {key, S};
    return S;
  }

  // ---------- Auswahl ändern ----------
  function changed(keepCard) {
    save();
    memo = null;
    if (!keepCard) A.rowHl = null;
    dash.draw('areastats');
    syncTools();
    mapReq();
  }
  function commit(shape, how) {
    if (!shape) return;
    if (how === 'sub' && !A.ops.length) { hint('Erst etwas auswählen.', true); return; }
    const op = Object.assign({op: how === 'sub' ? 'sub' : 'add'}, shape);
    if (how === 'add' || how === 'sub') A.ops.push(op); else A.ops = [op];
    if (A.ops.length > 16) A.ops.splice(0, A.ops.length - 16);
    changed();
  }
  const clear = () => { if (!A.ops.length) return; A.ops = []; changed(); };
  const undo = () => { if (!A.ops.length) return; A.ops.pop(); changed(); };
  function fitTo(bb, pad) {
    const m = map();
    if (!m || !bb) return;
    const p = pad == null ? 60 : pad;
    m.fit([bb[0] - p, bb[1] + p, bb[2] - p, bb[3] + p], 0.9, false, true);
  }

  // ---------- Werkzeugleiste auf der Karte ----------
  const TOOLS = [['pan', 'Bewegen', 'V', 'Bewegen'], ['rect', 'Rechteck', 'R', 'Rechteck'], ['lasso', 'Lasso', 'L', 'Lasso'], ['island', 'Insel', 'I', 'Insel']];
  const HOW = [['new', 'Neu', 'Neue Auswahl'], ['add', '+', 'Hinzufügen (Umschalt)'], ['sub', '−', 'Abziehen (Alt)']];
  const HINT = {
    rect: 'Ziehen · Umschalt + · Alt − · Esc',
    lasso: 'Umriss ziehen · Umschalt + · Alt − · Esc',
    island: 'Insel anklicken · Umschalt + · Alt − · Esc'
  };
  const STEUERUNG = 'Verschieben: links ziehen. Mit gedrücktem Mausrad, rechter Taste oder Leertaste geht es immer, auch mit Rechteck oder Lasso. '
    + 'Zoomen: Mausrad, + und −. Auswählen: Strg + ziehen macht ein Rechteck, dazu Umschalt nimmt dazu, Alt zieht ab. '
    + 'Strg + Klick nimmt eine Insel dazu oder heraus, Doppelklick wählt nur sie. Pfeiltasten schieben, F zeigt die Auswahl oder die ganze Fabrik, Esc bricht ab.';
  let UI = null;
  function attach(el, st) {
    data();
    const bar = mk('div', 'gw-mtools');
    bar.setAttribute('role', 'toolbar');
    bar.setAttribute('aria-label', 'Werkzeuge der Karte');
    const seg1 = mk('div', 'seg');
    const toolBtns = TOOLS.map(([id, txt, key, tip]) => {
      const b = btn('', null, () => setTool(id), tip + ' (' + key + ')');
      b.dataset.tool = id;
      b.append(icon(id), mk('span', 'tl', txt));
      seg1.append(b);
      return b;
    });
    const seg2 = mk('div', 'seg how');
    seg2.setAttribute('aria-label', 'Wie die nächste Form wirkt');
    const howBtns = HOW.map(([id, txt, tip]) => {
      const b = btn('', txt, () => { A.how = id; syncTools(); }, tip);
      b.dataset.how = id;
      seg2.append(b);
      return b;
    });
    const seg3 = mk('div', 'seg');
    const clr = btn('', null, clear, 'Aufheben (Entf)');
    clr.append(icon('x'), mk('span', 'tl', 'Auswahl'));
    seg3.append(clr);
    const seg4 = mk('div', 'seg');
    seg4.append(gwInfo(STEUERUNG, 'Steuerung'));
    bar.append(seg1, seg2, seg3, seg4);
    const hintEl = mk('div', 'gw-mhint');
    hintEl.setAttribute('aria-live', 'polite');
    const card = mk('div', 'gw-mcard');
    card.hidden = true;
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-label', 'Maschine');
    el.append(bar, hintEl, card);
    UI = {el, st, bar, toolBtns, howBtns, seg2, seg3, hintEl, card};
    syncTools();
  }
  let flashT = 0;
  function hint(txt, flash) {
    if (!UI) return;
    clearTimeout(flashT);
    UI.hintEl.textContent = txt;
    UI.hintEl.hidden = !txt;
    if (flash) flashT = setTimeout(syncTools, 2600);
  }
  function syncTools() {
    if (!UI) return;
    UI.toolBtns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tool === A.tool)));
    UI.howBtns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.how === A.how)));
    UI.seg2.hidden = A.tool === 'pan';
    UI.seg3.hidden = !A.ops.length;
    UI.el.dataset.tool = A.tool;
    hint(HINT[A.tool] || '');
  }
  function setTool(t) {
    A.tool = t;
    if (t === 'pan') A.how = 'new';
    syncTools();
  }

  // ---------- Details einer Maschine ----------
  function machineLines(m) {
    const rec = m.r ? D.rec.get(m.r) : null;
    const ins = [], outs = [];
    if (rec) {
      const f = 60 / rec.time * m.c;
      rec.ins.forEach(([id, a]) => ins.push([id, a * f]));
      rec.outs.forEach(([id, a]) => outs.push([id, a * f * (m.s || 1)]));
    }
    (m.in || []).forEach(([id, a]) => ins.push([id, a]));
    (m.out || []).forEach(([id, a]) => outs.push([id, a]));
    return {rec, ins, outs};
  }
  const sameKey = (m) => m.b + '|' + (m.r || '');
  function openCard(m) {
    if (!UI) return;
    A.card = m;
    if (A.same && A.same !== sameKey(m)) A.same = null;
    UI.st.pin = m;
    const c = UI.card;
    c.replaceChildren();
    const {rec, ins, outs} = machineLines(m);
    const hd = mk('div', 'hd');
    const tt = mk('div', 'tt');
    const title = mk('b', null, m.b);
    const sub = mk('div', 't2', rec ? rec.name : m.k === 'extract' ? 'Förderung' : m.k === 'power' ? 'Kraftwerk' : '');
    if (rec && rec.outs[0]) sub.dataset.item = rec.outs[0][0];
    tt.append(title, sub);
    const x = btn('gw-mini x', null, closeCard, 'Schließen (Esc)');
    x.append(icon('x'));
    x.setAttribute('aria-label', 'Schließen');
    hd.append(tt, x);
    const facts = mk('div', 'facts');
    const fact = (b, t, cls) => { const p = mk('span', 'pill' + (cls ? ' ' + cls : '')); p.append(mk('b', null, b), document.createTextNode(' ' + t)); facts.append(p); };
    fact(Math.round(100 * m.c) + ' %', 'Takt');
    if (m.k === 'prod' || m.k === 'power') fact(Math.round(100 * m.p) + ' %', 'läuft', m.p < 0.5 ? 'bad' : '');
    if (m.s && m.s > 1) fact('×' + gwFmt(m.s, 1), 'Somersloop');
    if (m.gen) fact('+' + mw(m.gen), 'Leistung');
    else if (m.mw) fact(mw(m.mw), 'Strom');
    c.append(hd, facts);
    const io = mk('div', 'io');
    const list = (head, arr, sign) => {
      if (!arr.length) return;
      io.append(mk('div', 'h', head));
      arr.forEach(([id, v]) => {
        const n = mk('span', 'n', nameOf(id));
        n.dataset.item = id;
        const liq = (D.items.get(id) || {}).liquid;
        io.append(n, mk('span', 'v', sign + f1(v) + (liq ? ' m³' : '') + '/min'));
      });
    };
    list('braucht', ins, '−');
    list('liefert', outs, '+');
    if (io.childElementCount) c.append(io);
    if (m.k === 'extract' && !m.out) c.append(mk('p', 'note', 'Die Fördermenge steht nicht im Spielstand.'));
    const isl = D.isles.find((i) => i.id === m.i);
    const acts = mk('div', 'acts');
    if (isl) acts.append(btn('gw-btn', (window.gwIsles ? gwIsles.short(isl) : 'Insel ' + isl.id) + ' auswählen', () => { commit(islandOp(isl.id), A.how === 'new' ? 'new' : A.how); }, isl.main + ', ' + isl.machines + ' Maschinen'));
    const sameN = D.mach.filter((q) => sameKey(q) === sameKey(m)).length;
    if (sameN > 1) {
      const sb = btn('gw-btn', 'Alle ' + sameN + ' zeigen', () => { A.same = A.same ? null : sameKey(m); sb.setAttribute('aria-pressed', String(!!A.same)); sb.classList.toggle('on', !!A.same); mapReq(); },
        'Gleiches Rezept markieren');
      sb.setAttribute('aria-pressed', String(!!A.same));
      sb.classList.toggle('on', !!A.same);
      acts.append(sb);
    }
    if (acts.childElementCount) c.append(acts);
    c.hidden = false;
    if (window.gwDecorate) gwDecorate(c);
    placeCard();
    mapReq();
  }
  function closeCard() {
    if (!UI || !A.card) return;
    A.card = null;
    A.same = null;
    UI.st.pin = null;
    UI.card.hidden = true;
    mapReq();
  }
  function placeCard() {
    if (!UI || !A.card || UI.card.hidden) return;
    const st = UI.st, c = UI.card;
    const [x, y] = st.toScreen(A.card.x, A.card.y);
    const w = c.offsetWidth || 260, h = c.offsetHeight || 160;
    const off = x < -20 || y < -20 || x > st.W + 20 || y > st.H + 20;
    c.style.visibility = off ? 'hidden' : '';
    const R = st.rightEdge ? st.rightEdge(w) : st.W;   // nicht unter die offene Ebenen-Leiste
    let left = x + 18;
    if (left + w > R - 8) left = x - 18 - w;
    left = Math.max(8, Math.min(left, R - w - 8));
    const top = Math.max(8, Math.min(y - 24, st.H - h - 8));
    c.style.left = Math.round(left) + 'px';
    c.style.top = Math.round(top) + 'px';
  }

  // ---------- Klicks auf der Karte ----------
  let isleTimer = 0;
  const islandFrom = (h) => {
    const m = h.obj ? machineOf(h.obj) : null;
    if (m) return m.i;
    if (h.isle) return h.isle.i.id;
    if (h.wx != null && map()) { const n = nearestMachine(h.wx, h.wy, 40 / map().ppm()); if (n) return n.i; }
    return null;
  };
  const howOf = (ev) => (ev && ev.altKey ? 'sub' : ev && ev.shiftKey ? 'add' : A.how);
  function click(h, ev) {
    data();
    // Strg+Klick: Insel dazunehmen oder wieder herausnehmen
    if (ev && (ev.ctrlKey || ev.metaKey)) {
      clearTimeout(isleTimer);
      const id = islandFrom(h);
      if (!id) { hint('Keine Insel hier.', true); return; }
      const at = A.ops.findIndex((o) => o.t === 'island' && o.op !== 'sub' && isleNow(o) === id);
      if (at < 0) commit(islandOp(id), A.ops.length ? 'add' : 'new'); else { A.ops.splice(at, 1); changed(); }
      return;
    }
    if (A.tool === 'island') {
      const id = islandFrom(h);
      if (id) commit(islandOp(id), howOf(ev)); else hint('Keine Insel hier.', true);
      return;
    }
    if (A.tool !== 'pan') return;
    const m = h.obj ? machineOf(h.obj) : null;
    if (m) { openCard(m); return; }
    if (h.isle) {
      // Einzelklick zoomt auf die Insel, außer es folgt ein Doppelklick
      const i = h.isle.i;
      clearTimeout(isleTimer);
      isleTimer = setTimeout(() => fitTo([i.x - i.r, i.x + i.r, i.y - i.r, i.y + i.r], 40), 260);
      return;
    }
    closeCard();
  }
  function dbl(h, ev) {
    if (ev && (ev.ctrlKey || ev.metaKey)) return true;
    data();
    clearTimeout(isleTimer);
    const id = islandFrom(h);
    if (!id) return false;
    commit(islandOp(id), howOf(ev) === 'sub' ? 'sub' : ev && ev.shiftKey ? 'add' : 'new');
    return true;
  }
  function describe(o) {
    const m = machineOf(o);
    if (!m) return null;
    const parts = [Math.round(100 * m.c) + ' % Takt'];
    if (m.k !== 'extract') parts.push('läuft ' + Math.round(100 * m.p) + ' %');
    if (m.gen) parts.push('+' + mw(m.gen)); else if (m.mw) parts.push(mw(m.mw));
    if (m.i) { const isl = data().isles.find((x) => x.id === m.i); parts.push(isl && window.gwIsles ? gwIsles.short(isl) : 'Insel ' + m.i); }
    return {title: o.label, sub: parts.join(' · ')};
  }
  function hl() {
    if (A.rowHl) return A.rowHl;
    if (A.same) return data().mach.filter((m) => sameKey(m) === A.same);
    return A.mark;
  }
  // Von außen markieren (z. B. aus dem Wiki): Ringe um die Maschinen und hinzoomen; Esc hebt auf
  function markList(list, label, tries) {
    A.mark = list && list.length ? list : null;
    const m = map();
    if (A.mark && (!m || !m.W || !UI)) { if ((tries || 0) < 20) setTimeout(() => markList(list, label, (tries || 0) + 1), 100); return; }
    if (A.mark) {
      let a = Infinity, b = -Infinity, c = Infinity, d = -Infinity;
      A.mark.forEach((q) => { a = Math.min(a, q.x); b = Math.max(b, q.x); c = Math.min(c, q.y); d = Math.max(d, q.y); });
      fitTo([a, b, c, d], 80);
      hint((label ? label + ': ' : '') + A.mark.length + ' markiert · Esc hebt auf', true);
    }
    mapReq();
  }
  function summary() {
    if (!A.ops.length || !rows('machines').length) return '';
    const S = stats();
    const parts = [gwFmt(S.M.length) + (S.M.length === 1 ? ' Maschine' : ' Maschinen')];
    if (S.mw) parts.push('braucht ' + mw(S.mw));
    if (S.gen) parts.push('liefert ' + mw(S.gen));
    return parts.join(' · ');
  }

  window.gwArea = {
    tool: () => A.tool, how: () => A.how, ops: () => A.ops, hl, summary, describe, click, dbl, attach, mark: markList,
    commit, clear, undo, setTool,
    // gemerkte Bereiche (für die Suche)
    saved: () => A.saved.map((s) => s.name),
    showSaved: (name) => {
      const s = A.saved.find((x) => x.name === name);
      if (!s) return false;
      A.ops = JSON.parse(JSON.stringify(s.ops));
      changed();
      fitTo(extent(A.ops));
      return true;
    },
    after: placeCard,
    inside: (x, y, m) => inside(x, y, m),
    active: () => A.tool !== 'pan',
    box: () => extent(A.ops),
    isle: (id) => commit(islandOp(id), 'new'),
    // ältere Aufrufer: Rechteck setzen
    select: (box) => commit({t: 'rect', b: box}, 'new')
  };

  // ---------- Anzeige unter der Karte ----------
  // ---------- Überschuss als Eingänge in den Planer (gleiche Ware: Menge wird ersetzt, damit nichts doppelt zählt) ----------
  const planRate = (r) => Math.round(r.v * 100) / 100;
  const planIn = () => new Map((dash.params().planInputs || []).map((s) => { const [id, v] = String(s).split('='); return [id, Number(v)]; }));
  const planGoals = () => new Set([dash.params().planItem || 'Desc_ComputerSuper_C'].concat((dash.params().planMore || []).map((s) => String(s).split('=')[0])));
  const planSet = (m) => { dash.setParams({planInputs: [...m].map(([id, v]) => id + '=' + v)}); syncPlan(); };
  const toast = (t) => { if (window.gwApp && gwApp.toast) gwApp.toast(t); };
  const planState = (r) => { const v = planIn().get(r.id); return planGoals().has(r.id) ? 'ziel' : v == null ? 'neu' : Math.abs(v - planRate(r)) < 0.011 ? 'drin' : 'anders'; };
  function planToggle(r) {
    const m = planIn(), drin = planState(r) === 'drin';
    if (drin) m.delete(r.id); else m.set(r.id, planRate(r));
    planSet(m);
    toast(r.name + (drin ? ' ist kein Eingang im Planer mehr.' : ' ist jetzt Eingang im Planer.'));
  }
  function planAll(list) {
    const m = planIn(), G = planGoals(), take = list.filter((r) => !G.has(r.id)), left = list.filter((r) => G.has(r.id));
    take.forEach((r) => m.set(r.id, planRate(r)));
    if (take.length) planSet(m);
    toast((take.length ? take.length + (take.length === 1 ? ' Eingang' : ' Eingänge') + ' im Planer eingetragen.' : 'Nichts eingetragen.')
      + (left.length ? ' ' + left.map((r) => r.name).join(', ') + (left.length === 1 ? ' ist' : ' sind') + ' schon Ziel des Plans.' : ''));
    const sec = document.getElementById('planer');
    if (take.length && sec && sec.hidden && window.gwPU) gwPU.gotoPlanner();
  }
  let planBtns = [];
  function syncPlan() {
    planBtns = planBtns.filter(([b]) => b.isConnected);
    planBtns.forEach(([b, r]) => {
      const s = planState(r);
      b.textContent = s === 'drin' ? '✓' : s === 'anders' ? '↻' : '+';
      b.disabled = s === 'ziel';
      b.classList.toggle('on', s === 'drin');
      b.setAttribute('aria-pressed', String(s === 'drin'));
      b.title = s === 'drin' ? 'Eingang im Planer, Klick entfernt ihn' : s === 'anders' ? 'Im Planer stehen ' + f1(planIn().get(r.id)) + '/min, Klick übernimmt den Wert von hier'
        : s === 'ziel' ? 'Ist schon Ziel des Plans' : 'Als Eingang in den Planer';
      b.setAttribute('aria-label', r.name + ': ' + b.title);
    });
  }
  dash.draw('bereichplan', syncPlan);
  function outList(list) {
    const box = itemList('Geht hinaus (Überschuss)', list, '+', 'out', 'Nichts übrig.', (r, li) => {
      // Ein Teil davon kann schon an anderer Stelle der Fabrik oder in einem Projekt verplant sein
      const free = window.gwPU && !r.raw ? Math.max(0, gwPU.freeOf(r.id)) : r.v;
      if (free < r.v - 0.5) { const s = mk('span', 'gw-afrei', free < 0.05 ? 'schon verplant' : f1(free) + ' frei'); s.title = 'So viel davon hat eure ganze Fabrik laut Soll noch übrig'; li.lastChild.before(s); }
      const b = btn('gw-btn gw-mini gw-aplan', '+', () => planToggle(r));
      li.append(b);
      planBtns.push([b, r]);
    });
    if (list.length) {
      const h = mk('div', 'gw-acolh');
      const all = btn('gw-btn', 'In den Planer', () => planAll(list), 'Alles, was hinausgeht, als Eingänge in den Produktionsplaner');
      h.append(box.firstChild, gwInfo('„In den Planer“ trägt alles als Eingänge ein, + nur eine Ware. Steht die Ware dort schon, wird die Menge ersetzt. Mehrere Bereiche zusammen: mit Umschalt dazu auswählen. „frei“ zeigt, wie viel eure ganze Fabrik davon noch übrig hat.'), all);
      box.prepend(h);
    }
    return box;
  }
  function itemList(title, list, sign, cls, empty, more) {
    const box = mk('div', 'gw-acol ' + (cls || ''));
    box.append(mk('div', 'lbl', title));
    if (!list.length) { box.append(mk('p', 'gw-cempty', empty)); return box; }
    const ul = mk('ul', 'gw-alist');
    const max = more ? list.length : 14;   // mit Knopf je Ware: alle zeigen
    list.slice(0, max).forEach((r) => {
      const li = mk('li');
      const n = mk('span', 'n', r.name);
      n.dataset.item = r.id;
      li.append(n, mk('span', 'v', sign + f1(Math.abs(r.v)) + (r.liquid ? ' m³' : '') + '/min'));
      if (more) more(r, li);
      ul.append(li);
    });
    box.append(ul);
    if (list.length > max) box.append(mk('p', 'gw-cempty', 'und ' + (list.length - max) + ' weitere'));
    return box;
  }
  function opText(o) {
    const bb = gwMap.bbox(o);
    const size = Math.round(bb[1] - bb[0]) + ' × ' + Math.round(bb[3] - bb[2]) + ' m';
    if (o.t === 'rect') return 'Rechteck ' + size;
    if (o.t === 'poly') return 'Lasso ' + size;
    const isl = islandOf(o);
    return isl && window.gwIsles ? gwIsles.label(isl) : o.name || 'Insel';
  }

  let naming = false, focusMe = null;
  dash.draw('areastats', (el) => {
    if (!gwReady(el, 'machines', 'recipes', 'items', 'maplines')) return;
    data();
    el.replaceChildren();
    // gemerkte Auswahlen
    const bar = mk('div', 'gw-lrow gw-areabar');
    if (A.saved.length) {
      bar.append(mk('span', 'lbl', 'Gemerkt:'));
      const cur = JSON.stringify(A.ops);
      A.saved.forEach((s, i) => {
        const same = JSON.stringify(s.ops) === cur;
        const chip = btn('gw-btn gw-chip' + (same ? ' on' : ''), s.name, () => {
          A.ops = JSON.parse(JSON.stringify(s.ops));
          changed();
          fitTo(extent(A.ops));
        }, 'Auswahl „' + s.name + '“ zeigen');
        chip.setAttribute('aria-pressed', String(same));
        const del = btn('gw-mini gw-del', '×', () => { A.saved.splice(i, 1); save(); dash.draw('areastats'); }, s.name + ' vergessen');
        const w = mk('span', 'gw-areachip');
        w.append(chip, del);
        bar.append(w);
      });
    }
    if (!A.ops.length) {
      if (bar.childElementCount) el.append(bar);
      const p = mk('p', 'note gw-aempty');
      p.append('Auswählen mit ');
      [['rect', 'Rechteck'], ['lasso', 'Lasso'], ['island', 'Insel']].forEach(([ic, t], i) => {
        const k = mk('span', 'gw-aico');
        k.append(icon(ic), document.createTextNode(t));
        p.append(i ? (i === 2 ? ' oder ' : ', ') : '', k);
      });
      p.append(gwInfo('Werkzeuge oben links in der Karte. Doppelklick wählt eine Insel. Umschalt fügt hinzu, Alt zieht ab, Strg+Z nimmt zurück, Entf hebt auf. Hier steht dann, was hineingeht, was herauskommt und welche Maschinen dort arbeiten.'));
      el.append(p);
      return;
    }
    const S = stats();
    const head = mk('div', 'gw-areahead');
    const t = mk('div', 'gw-lbig');
    t.append(mk('b', null, gwFmt(S.M.length)), document.createTextNode(S.M.length === 1 ? ' Maschine in der Auswahl' : ' Maschinen in der Auswahl'));
    head.append(t);
    const acts = mk('div', 'btns');
    if (naming) {
      const inp = mk('input', 'dash-select');
      inp.placeholder = 'Name, z. B. Stahlwerk';
      inp.setAttribute('aria-label', 'Name für die Auswahl');
      const ok = () => {
        const n = inp.value.trim();
        if (n) { A.saved = A.saved.filter((s) => s.name !== n); A.saved.push({name: n, ops: JSON.parse(JSON.stringify(A.ops))}); save(); }
        naming = false;
        dash.draw('areastats');
      };
      inp.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') ok(); if (ev.key === 'Escape') { naming = false; dash.draw('areastats'); } });
      acts.append(inp, btn('gw-btn', 'Merken', ok));
      focusMe = inp;
    } else {
      acts.append(btn('gw-btn', 'Hinzoomen', () => fitTo(extent(A.ops))));
      // Ressourcenknoten in der Auswahl für den Ausbau markieren (knoten.js)
      const kn = window.gwNodes && gwNodes.inArea ? gwNodes.inArea() : [];
      const fresh = kn.filter((r) => !gwNodes.isMarked(r));
      if (fresh.length) acts.append(btn('gw-btn', fresh.length + ' Knoten markieren', () => gwNodes.mark(fresh, true), 'Ressourcenknoten in der Auswahl für den Ausbau markieren'));
      else if (kn.length) acts.append(btn('gw-btn', kn.length + ' Markierungen entfernen', () => gwNodes.mark(kn, false), 'Markierung der Knoten in der Auswahl entfernen'));
      acts.append(btn('gw-btn', 'Merken …', () => { naming = true; dash.draw('areastats'); }, 'Mit Namen merken'));
      acts.append(btn('gw-btn', 'Aufheben', clear, 'Auswahl aufheben (Entf)'));
    }
    head.append(acts);
    if (bar.childElementCount) el.append(bar);
    el.append(head);
    if (focusMe) { focusMe.focus(); focusMe = null; }
    // Bausteine der Auswahl, einzeln entfernbar
    const opsRow = mk('div', 'gw-oprow');
    A.ops.forEach((o, i) => {
      const c = mk('span', 'gw-opchip' + (o.op === 'sub' ? ' sub' : ''));
      c.append(icon(o.t === 'rect' ? 'rect' : o.t === 'poly' ? 'lasso' : 'island'), mk('span', null, (o.op === 'sub' ? '− ' : i ? '+ ' : '') + opText(o)));
      const isl = islandOf(o);
      if (isl && window.gwIsles) {
        const ed = btn('gw-mini', '✎', () => {
          const inp = mk('input', 'dash-select gw-isle-in');
          inp.value = gwIsles.name(isl);
          inp.placeholder = isl.main;
          inp.setAttribute('aria-label', 'Name für Insel ' + isl.id);
          let done = false;
          const fin = (ok) => { if (done) return; done = true; if (ok) gwIsles.set(isl, inp.value); dash.draw('areastats'); mapReq(); };
          inp.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') fin(true); if (ev.key === 'Escape') fin(false); });
          inp.addEventListener('blur', () => fin(true));
          c.replaceChildren(icon('island'), inp);
          inp.focus();
          inp.select();
        }, 'Insel umbenennen');
        ed.setAttribute('aria-label', 'Insel ' + isl.id + ' umbenennen');
        c.append(ed);
      }
      const x = btn('gw-mini', '×', () => { A.ops.splice(i, 1); changed(); }, 'Diesen Teil entfernen');
      x.setAttribute('aria-label', opText(o) + ' entfernen');
      c.append(x);
      opsRow.append(c);
    });
    const bb = extent(A.ops);
    if (bb && A.ops.length > 1) opsRow.append(mk('span', 'gw-cempty', 'zusammen ' + Math.round(bb[1] - bb[0]) + ' × ' + Math.round(bb[3] - bb[2]) + ' m'));
    el.append(opsRow);
    const chips = mk('div', 'gw-achips');
    const chip = (b, t2) => { const c = mk('span', 'pill'); c.append(mk('b', null, b), document.createTextNode(' ' + t2)); return c; };
    if (S.mw) chips.append(chip(mw(S.mw), 'Strombedarf'));
    if (S.gen) chips.append(chip(gwFmt(S.gen) + ' MW', 'Kraftwerksleistung'));
    if (S.prodN) chips.append(chip(Math.round(100 * S.prodAvg) + ' %', 'Produktivität im Schnitt'));
    if (S.idle) chips.append(chip(String(S.idle), S.idle === 1 ? 'Maschine steht' : 'Maschinen stehen'));
    const cb = S.cross.belt, cp = S.cross.pipe;
    if (cb || cp) chips.append(chip(String(cb + cp), cb && cp ? 'über den Rand (' + cb + (cb === 1 ? ' Band, ' : ' Bänder, ') + cp + (cp === 1 ? ' Rohr)' : ' Rohre)')
      : cb ? (cb === 1 ? 'Band' : 'Bänder') + ' über den Rand' : (cp === 1 ? 'Rohr' : 'Rohre') + ' über den Rand'));
    el.append(chips);
    if (!S.M.length) { el.append(mk('p', 'note', 'In dieser Auswahl steht keine Maschine.')); return; }
    const cols = mk('div', 'gw-acols');
    cols.append(outList(S.out));
    const inCol = itemList('Muss hinein (Bedarf)', S.need, '−', 'in', S.raw.length ? 'Nur Rohstoffe.' : 'Nichts.');
    if (S.raw.length) inCol.append(itemList('davon Rohstoffe', S.raw, '−', 'raw', ''));
    cols.append(inCol);
    cols.append(itemList('Bleibt drin (Zwischenprodukte)', S.inner, '', 'inner', 'Keine Zwischenprodukte.'));
    el.append(cols);
    syncPlan();
    if (S.ext) el.append(gwNote(S.ext + (S.ext === 1 ? ' Miner/Pumpe: Fördermenge unbekannt.' : ' Miner/Pumpen: Fördermenge unbekannt.'), 'Die Fördermenge steht nicht im Spielstand. Deshalb zählen Rohstoffe als Bedarf, auch wenn sie vor Ort gefördert werden.'));
    // Maschinen: Zeigen markiert sie auf der Karte, Klick zoomt hin
    const tw = mk('div', 'tw');
    const tb = mk('table', 'stack-md gw-amach');
    const th = mk('thead');
    const hr = mk('tr');
    [['Maschine', ''], ['Rezept', ''], ['Anzahl', 'r'], ['Takt Ø', 'r'], ['läuft Ø', 'r'], ['Strom', 'r']].forEach(([x, c]) => hr.append(mk('th', c || null, x)));
    th.append(hr);
    const body = mk('tbody');
    S.groups.forEach((g) => {
      const tr = mk('tr');
      tr.tabIndex = 0;
      tr.title = 'Klick zoomt hin';
      const rc = mk('td', null, g.recipe || (g.k === 'extract' ? 'Förderung' : g.k === 'power' ? 'Kraftwerk' : '–'));
      if (g.item) rc.dataset.item = g.item;
      tr.append(mk('td', null, g.b), rc, mk('td', 'r', gwFmt(g.n)), mk('td', 'r', Math.round(100 * g.c / g.n) + ' %'),
        mk('td', 'r ' + (g.p / g.n < 0.5 && g.k === 'prod' ? 'bad' : ''), Math.round(100 * g.p / g.n) + ' %'),
        mk('td', 'r', g.gen ? '+' + gwFmt(g.gen) + ' MW' : g.mw ? mw(g.mw) : '–'));
      const on = () => { A.rowHl = g.list; mapReq(); };
      const off = () => { if (A.rowHl === g.list) { A.rowHl = null; mapReq(); } };
      tr.addEventListener('mouseenter', on);
      tr.addEventListener('mouseleave', off);
      tr.addEventListener('focus', on);
      tr.addEventListener('blur', off);
      const go = () => {
        let a = Infinity, b = -Infinity, c = Infinity, d = -Infinity;
        g.list.forEach((m) => { a = Math.min(a, m.x); b = Math.max(b, m.x); c = Math.min(c, m.y); d = Math.max(d, m.y); });
        fitTo([a, b, c, d], 50);
        const k = document.getElementById('karte-svg');
        if (k) k.scrollIntoView({block: 'nearest', behavior: (window.gwMotion ? gwMotion.calm() : window.matchMedia('(prefers-reduced-motion: reduce)').matches) ? 'auto' : 'smooth'});
      };
      tr.addEventListener('click', go);
      tr.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') go(); });
      body.append(tr);
    });
    tb.append(th, body);
    tw.append(tb);
    const h3 = mk('h3', null, 'Maschinen in der Auswahl ');
    h3.append(gwInfo('Soll-Werte bei eingestelltem Takt und Somersloops. „läuft Ø“ = Produktivität beim Speichern. Zeigen auf eine Zeile markiert die Maschinen auf der Karte.'));
    el.append(h3, tw);
  });

  window.addEventListener('gw-isles', () => { if (A.ops.length) dash.draw('areastats'); if (A.card) openCard(A.card); mapReq(); });

  // ---------- Tastatur, nur wenn die Karte zu sehen ist ----------
  document.addEventListener('keydown', (ev) => {
    const sec = document.getElementById('karte');
    if (!sec || sec.hidden || !UI) return;
    // Häkchen halten nach einem Klick den Fokus, sollen die Tasten der Karte aber nicht sperren
    if (ev.target.closest && ev.target.closest('input:not([type=checkbox]), textarea, select, [contenteditable="true"]')) return;
    if (ev.key === 'Escape' && UI.st.cancelDraw && UI.st.cancelDraw()) { ev.preventDefault(); ev.stopImmediatePropagation(); return; }
    if ((ev.ctrlKey || ev.metaKey) && !ev.altKey && !ev.shiftKey && ev.key.toLowerCase() === 'z') {
      if (A.ops.length) { ev.preventDefault(); undo(); }
      return;
    }
    if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
    const k = ev.key.toLowerCase();
    if (k === 'escape') {
      if (A.card) closeCard(); else if (A.mark) { A.mark = null; mapReq(); syncTools(); } else if (A.tool !== 'pan') setTool('pan'); else return;
      ev.preventDefault();
    } else if (k === 'delete') {
      if (A.ops.length) { ev.preventDefault(); clear(); }
    } else if (k === 'v' || k === 'h') setTool('pan');
    else if (k === 'r') setTool('rect');
    else if (k === 'l') setTool('lasso');
    else if (k === 'i') setTool('island');
    else if (k === 'f') { if (A.ops.length) fitTo(extent(A.ops)); else UI.st.fit(null, null, false, true); }
    else if (overMap()) {
      const st = UI.st, sel = d3.select(st.canvas), go = PFEIL[ev.key], z = k === '+' || k === '=' ? 1.35 : k === '-' ? 1 / 1.35 : 0;
      if (k === ' ') { if (st.canvas.matches(':hover') || !ev.target.closest('button, input, summary, a')) { ev.preventDefault(); space(true); } }
      else if (go) { ev.preventDefault(); const n = (ev.shiftKey ? 240 : 90) / d3.zoomTransform(st.canvas).k; st.moved = true; st.zoom.translateBy(sel, go[0] * n, go[1] * n); }
      else if (z) { ev.preventDefault(); st.moved = true; st.zoom.scaleBy(sel, z); }
    }
  });
  // Leertaste halten = Hand, solange der Zeiger über der Karte ist
  const PFEIL = {ArrowLeft: [1, 0], ArrowRight: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1]};
  const overMap = () => UI.st.canvas.matches(':hover') || (document.activeElement === document.body && document.documentElement.scrollHeight <= innerHeight + 2) || UI.el.contains(document.activeElement);
  function space(on) { UI.st.space = on; UI.el.classList.toggle('gw-hand', on); }
  document.addEventListener('keyup', (ev) => {
    if (!UI) return;
    if (ev.key === ' ' && UI.st.space) { ev.preventDefault(); space(false); }
    if (ev.key === 'Control' || ev.key === 'Meta') UI.el.classList.remove('gw-strg');
  });
  document.addEventListener('keydown', (ev) => { if (UI && (ev.key === 'Control' || ev.key === 'Meta')) UI.el.classList.add('gw-strg'); });
  window.addEventListener('blur', () => { if (UI) { space(false); UI.el.classList.remove('gw-strg'); } });
})();
