// Ressourcenknoten auf der Karte: Lage, belegt/frei sowie Rohstoff (r) und Reinheit (p) kommen aus dem Spielstand-Datensatz „nodes“
// (Rohstoff und Reinheit aus der festen Liste der Standardwelt, gw-core/src/nodes1.0.json). Der Mod Ficsit Remote Monitoring
// (/getResourceNode, /getResourceWell, /getResourceGeyser) ist nur eine optionale Ergänzung: weicht er ab, gilt er (Welten mit zufälligen Knoten).
// Dazu: Panel mit Zählung je Rohstoff und Reinheit, Filter, Klick-Details und die Suche nach dem nächsten freien Knoten.
// Farbe = Rohstoff, Form = Reinheit (Dreieck unrein, Raute normal, Stern rein), leer = frei, gefüllt = belegt.
(function () {
  if (!window.dash) return;
  const KEY = 'gw-kn-v1';
  const PUR = ['unrein', 'normal', 'rein'];
  const MULT = [0.5, 1, 2];
  const MINERS = [['Miner Mk.1', 60], ['Miner Mk.2', 120], ['Miner Mk.3', 240]];
  const BASE = {oil: 120, well: 60};
  const GEO = '#e8643c';
  const COL = {
    Desc_OreIron_C: '#6f8fb8', Desc_OreCopper_C: '#d9824a', Desc_Stone_C: '#c8b97a', Desc_Coal_C: '#7a6350', Desc_OreGold_C: '#e0b92e',
    Desc_Sulfur_C: '#c9d43a', Desc_RawQuartz_C: '#d77fc3', Desc_SAM_C: '#8e5bd1', Desc_OreUranium_C: '#4cb04c', Desc_OreBauxite_C: '#b5503c',
    Desc_LiquidOil_C: '#4a4e8a', Desc_NitrogenGas_C: '#7fd6d6', Desc_Water_C: '#4aa3e0', geo: GEO
  };
  const KIND = {n: 'Knoten', c: 'Brunnen-Kern', s: 'Brunnen-Satellit', g: 'Geysir'};
  const TAU = Math.PI * 2;

  const S = {pur: [true, true, true], free: false, hide: [], q: {res: '', min: 0, from: '', kind: 'n'}};
  try {
    const o = JSON.parse(localStorage.getItem(KEY) || '{}');
    if (Array.isArray(o.pur) && o.pur.length === 3) S.pur = o.pur.map(Boolean);
    S.free = !!o.free;
    if (Array.isArray(o.hide)) S.hide = o.hide.filter((x) => typeof x === 'string').slice(0, 60);
  } catch (e) { /* Standard */ }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify({pur: S.pur, free: S.free, hide: S.hide})); } catch (e) { /* egal */ } };

  // Markierte Knoten (für den Ausbau, #30). Schlüssel aus Art und Lage: Knoten liegen fest, die Markierung übersteht neue Spielstände.
  const MKEY = 'gw-knmark-v1';
  const MARK = new Set();
  try {
    const a = JSON.parse(localStorage.getItem(MKEY) || '[]');
    if (Array.isArray(a)) a.filter((k) => typeof k === 'string').slice(0, 5000).forEach((k) => MARK.add(k));   // Standardwelt: knapp 600 markierbare
  } catch (e) { /* Standard: keine */ }
  const saveMarks = () => { try { localStorage.setItem(MKEY, JSON.stringify([...MARK])); } catch (e) { /* voll oder gesperrt */ } };
  const markKey = (r) => r.k + ':' + Math.round(r.x) + ':' + Math.round(r.y);
  const markable = (r) => r.k === 'n' || r.k === 's';   // Knoten und Brunnen-Satelliten; Kerne und Geysire fördern nichts für den Ausbau
  const isMarked = (r) => MARK.has(markKey(r));

  const mk = (tag, cls, txt) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (txt != null) e.textContent = txt;
    return e;
  };
  const NS = 'http://www.w3.org/2000/svg';
  const rowsOf = (id) => { const r = dash.data(id); return r.status === 'ok' && Array.isArray(r.data) ? r.data : []; };
  const fn = (v) => gwFmt(v, Math.abs(v - Math.round(v)) > 0.05 ? 1 : 0);
  const map = () => window.gwMainMap || null;

  // ---------- Live-Daten vom Mod: alles, was die Antwortformate betrifft, steht in diesem Abschnitt ----------
  const LIVE = {v: 0, at: 0, busy: false, ok: false, list: []};
  const num = (v) => (typeof v === 'number' && isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && isFinite(Number(v)) ? Number(v) : null);
  const itemMaps = () => {
    const by = new Map(), names = new Map();
    rowsOf('items').forEach((i) => { by.set(i.id.toLowerCase(), i.id); names.set(String(i.name).toLowerCase(), i.id); });
    return {by, names};
  };
  // Reinheit: „Impure“, „RP_Inpure“ (so heißt es im Spiel), „Normal“, „Pure“ oder 0 bis 2
  function normPur(v) {
    if (v == null) return -1;
    if (typeof v === 'object') return normPur(v.Name || v.Value || v.Purity || v.name || v.value);
    const n = num(v);
    if (n != null && typeof v === 'number') return n >= 0 && n <= 2 ? Math.round(n) : -1;
    const s = String(v).toLowerCase();
    if (/(^|[^a-z])(imp|inp)/.test(s) || s.includes('impure') || s.includes('inpure')) return 0;
    if (s.includes('norm')) return 1;
    if (s.includes('pure') || s.includes('rein')) return 2;
    return n != null && n >= 0 && n <= 2 ? Math.round(n) : -1;
  }
  // Rohstoff: Klassenname (auch mit Pfad), Anzeigename oder ein Unterobjekt davon
  function normRes(v, maps, depth) {
    const hit = (s) => {
      if (typeof s !== 'string' || !s) return null;
      const last = s.split(/[./:]/).pop();
      const l = last.toLowerCase();
      return maps.by.get(l) || maps.by.get(l + '_c') || maps.names.get(s.toLowerCase()) || maps.names.get(l) || null;
    };
    for (const k of ['ClassName', 'ResourceClass', 'Resource', 'ResourceName', 'ItemClass', 'Item', 'Name', 'Type', 'className', 'name', 'resource']) {
      const c = v[k];
      if (c == null) continue;
      if (typeof c === 'object') { if ((depth || 0) < 2) { const r = normRes(c, maps, (depth || 0) + 1); if (r) return r; } continue; }
      const r = hit(String(c));
      if (r) return r;
    }
    return null;
  }
  const flag = (...vals) => { for (const x of vals) if (typeof x === 'boolean') return x; return null; };
  // Antwort eines Endpunkts → [{kind, x, y, z (m), res, pur, occ}]. Verschachtelte Listen (z. B. Satelliten) werden mitgenommen.
  function parseFrm(kind, json) {
    const maps = itemMaps();
    const out = [];
    const walk = (v, depth) => {
      if (depth > 4 || v == null) return;
      if (Array.isArray(v)) { v.forEach((x) => walk(x, depth + 1)); return; }
      if (typeof v !== 'object') return;
      const locKey = ['location', 'Location', 'position', 'Position'].find((k) => v[k] && typeof v[k] === 'object');
      const loc = locKey ? v[locKey] : (num(v.x) != null && num(v.y) != null ? v : null);
      if (loc && num(loc.x) != null && num(loc.y) != null) {
        const pur = normPur(v.Purity != null ? v.Purity : v.purity != null ? v.purity : v.ResourcePurity != null ? v.ResourcePurity : v.NodePurity);
        const res = kind === 'g' ? 'geo' : normRes(v, maps);
        const occ = flag(v.Exploited, v.exploited, v.Occupied, v.occupied, v.IsOccupied, v.InUse, v.Used);
        out.push({kind, x: num(loc.x) / 100, y: num(loc.y) / 100, z: (num(loc.z) || 0) / 100, res, pur, occ});
      }
      Object.keys(v).forEach((k) => { if (k !== locKey && v[k] && typeof v[k] === 'object') walk(v[k], depth + 1); });
    };
    walk(json, 0);
    return out;
  }
  async function pull() {
    if (LIVE.busy || !window.gwLive || !gwLive.ok() || !gwLive.fetch) return;
    LIVE.busy = true;
    try {
      const eps = [['n', '/getResourceNode'], ['w', '/getResourceWell'], ['g', '/getResourceGeyser']];
      const res = await Promise.allSettled(eps.map(([, p]) => gwLive.fetch(p)));
      const list = [];
      res.forEach((r, i) => { if (r.status === 'fulfilled') list.push(...parseFrm(eps[i][0], r.value)); });
      LIVE.at = Date.now();
      if (list.length) {
        LIVE.list = list;
        LIVE.ok = true;
        LIVE.v++;
        refresh();
      }
    } finally { LIVE.busy = false; }
  }
  if (window.gwLive && gwLive.on) gwLive.on((L) => { if (L.status === 'ok' && Date.now() - LIVE.at > 30000) pull(); });

  // ---------- Modell: Knoten aus dem Spielstand, ergänzt um Live-Angaben ----------
  const M = {src: null, v: -1, rows: [], names: new Map(), stats: new Map(), groups: {}};
  function model() {
    const d = dash.data('nodes');
    if (d.status !== 'ok' || !Array.isArray(d.data)) return null;
    if (M.src === d.data && M.v === LIVE.v) return M;
    M.src = d.data;
    M.v = LIVE.v;
    const rows = d.data.map((n, i) => ({i, k: n.k, x: n.x, y: n.y, z: n.z, o: !!n.o, e: n.e || null, g: n.g, res: n.r || (n.k === 'g' ? 'geo' : null), pur: typeof n.p === 'number' ? n.p : -1, live: false, sats: []}));
    rows.forEach((r) => { if (r.k === 's' && r.g != null && rows[r.g]) rows[r.g].sats.push(r); });
    const finish = () => rows.forEach((r) => {
      r.lay = r.k === 'n' ? 'node' : r.k === 'g' ? 'geyser' : 'well';
      r.hk = (r.k === 'n' ? 'n' : r.k === 'g' ? 'g' : 'w') + '|' + (r.res || '?');
      r.bk = r.hk + '|' + r.pur + '|' + (r.o ? 1 : 0) + '|' + r.k;
    });
    if (LIVE.ok) {
      const best = new Map();
      LIVE.list.forEach((q, qi) => {
        let b = null, bd = 4;
        rows.forEach((r) => {
          if (!(q.kind === 'n' ? r.k === 'n' : q.kind === 'g' ? r.k === 'g' : r.k === 'c' || r.k === 's')) return;
          const dd = Math.hypot(r.x - q.x, r.y - q.y);
          if (dd < bd) { bd = dd; b = r; }
        });
        if (b && (!best.has(b.i) || best.get(b.i).d > bd)) best.set(b.i, {q, d: bd});
      });
      best.forEach(({q}, i) => {
        const r = rows[i];
        r.live = true;
        if (q.res) r.res = q.res;
        if (q.pur >= 0 && r.k !== 'c') r.pur = q.pur;
        if (q.occ != null) r.o = q.occ;
      });
    }
    // Ein Brunnen hat einen Rohstoff: von irgendeinem Mitglied auf alle übertragen
    rows.forEach((c) => {
      if (c.k !== 'c') return;
      const res = c.res || (c.sats.find((s) => s.res) || {}).res || null;
      c.res = res;
      c.sats.forEach((s) => { if (res) s.res = res; });
    });
    finish();
    M.rows = rows;
    M.names = new Map(rowsOf('items').map((i) => [i.id, i.name]));
    M.names.set('geo', 'Geothermie');
    // Zählung je Gruppe (n Knoten, w Brunnen-Satelliten, g Geysire) und Rohstoff: [unrein, normal, rein, unbekannt] je {b, t}
    M.stats = new Map();
    M.groups = {n: {b: 0, t: 0}, w: {b: 0, t: 0, cores: 0}, g: {b: 0, t: 0}};
    rows.forEach((r) => {
      const grp = r.k === 'n' ? 'n' : r.k === 'g' ? 'g' : r.k === 's' ? 'w' : null;
      if (r.k === 'c') { M.groups.w.cores++; return; }
      if (!grp) return;
      M.groups[grp].t++;
      if (r.o) M.groups[grp].b++;
      const key = grp + '|' + (r.res || '?');
      let e = M.stats.get(key);
      if (!e) M.stats.set(key, e = {grp, res: r.res, c: [0, 1, 2, 3].map(() => ({b: 0, t: 0}))});
      const c = e.c[r.pur >= 0 ? r.pur : 3];
      c.t++;
      if (r.o) c.b++;
    });
    return M;
  }
  const resName = (r) => (r ? M.names.get(r) || r : 'unbekannt');
  const colorOf = (res, C) => COL[res] || (C ? C.muted : '#8a8f98');
  const keyOf = (r) => r.hk;

  // ---------- Sichtbarkeit auf der Karte ----------
  const layerOf = (r) => r.lay;
  function visible(r, on) {
    if (!on.has(layerOf(r))) return false;
    if (S.free && r.o) return false;
    if (r.pur >= 0 && !S.pur[r.pur]) return false;
    if (S.hide.length && S.hide.includes(keyOf(r))) return false;
    return true;
  }

  // ---------- Zeichnen ----------
  const star = (n, a, b) => Array.from({length: n * 2}, (_, i) => { const r = i % 2 ? b : a, w = -Math.PI / 2 + i * Math.PI / n; return [r * Math.cos(w), r * Math.sin(w)]; });
  const POLY = [
    [[0, -1.15], [1.1, 0.85], [-1.1, 0.85]],
    [[0, -1.3], [1.3, 0], [0, 1.3], [-1.3, 0]],
    star(5, 1.5, 0.65)
  ];
  function shapePath(ctx, pur, x, y, r) {
    if (pur < 0 || r < 2) { ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, TAU); return; }
    const p = POLY[pur];
    ctx.moveTo(x + p[0][0] * r, y + p[0][1] * r);
    for (let i = 1; i < p.length; i++) ctx.lineTo(x + p[i][0] * r, y + p[i][1] * r);
    ctx.closePath();
  }
  const radius = (k) => Math.max(3.2, Math.min(9, 3.3 * Math.sqrt(k)));

  function draw(ctx, C, sx, sy, k, st, v) {
    const on = st.on;
    // Ebenen oder Filter geändert: die Auswahl unter der Karte zählt die sichtbaren Knoten neu („… Knoten markieren“)
    const sig = ['node', 'well', 'geyser'].map((n) => +on.has(n)).join('') + S.free + S.pur.join() + S.hide.join();
    if (sig !== N.sig) {
      if (N.sig != null && window.gwArea && gwArea.ops().length) setTimeout(() => dash.draw('areastats'), 0);
      N.sig = sig;
    }
    if (!on.has('node') && !on.has('well') && !on.has('geyser')) return;
    const m = model();
    if (!m) return;
    const r0 = radius(k);
    const rows = m.rows;
    const view = [];
    for (let n = 0; n < rows.length; n++) {
      const r = rows[n];
      if (r.x < v[0] || r.x > v[1] || r.y < v[2] || r.y > v[3] || !visible(r, on)) continue;
      view.push(r);
    }
    st.knVis = view;
    if (!view.length) return;
    // Brunnen: Satelliten mit dünner Linie zum Kern
    if (on.has('well')) {
      ctx.beginPath();
      view.forEach((r) => { if (r.k === 's' && r.g != null) { const c = rows[r.g]; ctx.moveTo(sx(c.x), sy(c.y)); ctx.lineTo(sx(r.x), sy(r.y)); } });
      ctx.strokeStyle = C.muted;
      ctx.globalAlpha = 0.55;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    // Gleich aussehende Knoten in einem Pfad zeichnen (Farbe, Form, belegt): wenige Zeichenaufrufe statt einem je Knoten
    const buckets = new Map();
    for (const r of view) {
      let b = buckets.get(r.bk);
      if (!b) buckets.set(r.bk, b = []);
      b.push(r);
    }
    ctx.lineJoin = 'bevel';
    buckets.forEach((list) => {
      const f = list[0];
      const col = colorOf(f.res, C);
      const rr = f.k === 'c' ? r0 * 1.45 : f.k === 's' ? r0 * 0.85 : r0;
      ctx.beginPath();
      for (const r of list) {
        const x = sx(r.x), y = sy(r.y);
        if (f.k === 'c') {
          ctx.moveTo(x + rr, y);
          ctx.arc(x, y, rr, 0, TAU);
          ctx.moveTo(x + rr * 0.55, y);
          ctx.arc(x, y, rr * 0.55, 0, TAU);
        } else shapePath(ctx, f.pur, x, y, rr);
      }
      if (f.o) {
        ctx.fillStyle = col;
        ctx.fill();
        if (r0 >= 4.5) { ctx.strokeStyle = C.bg; ctx.lineWidth = 1; ctx.stroke(); }
      } else {
        ctx.strokeStyle = col;
        ctx.lineWidth = 1.7;
        ctx.stroke();
      }
    });
    // markierte Knoten: gestrichelter Ring in der Akzentfarbe
    if (MARK.size) {
      ctx.save();
      ctx.strokeStyle = C.accent || C.fg;
      ctx.lineWidth = 2;
      ctx.setLineDash([3, 2.5]);
      ctx.beginPath();
      for (const r of view) {
        if (!isMarked(r)) continue;
        const x = sx(r.x), y = sy(r.y), rr = r0 * 1.55 + 3;
        ctx.moveTo(x + rr, y);
        ctx.arc(x, y, rr, 0, TAU);
      }
      ctx.stroke();
      ctx.restore();
    }
    const h = N.hover;
    if (h && visible(h, on)) { ctx.strokeStyle = C.fg; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(sx(h.x), sy(h.y), r0 * 1.7 + 2, 0, TAU); ctx.stroke(); }
    if (N.card && N.card.row && visible(N.card.row, on)) { ctx.strokeStyle = C.fg; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(sx(N.card.row.x), sy(N.card.row.y), r0 * 1.8 + 4, 0, TAU); ctx.stroke(); }
  }

  // ---------- Förderwerte ----------
  const isLiquidRes = (res) => res === 'Desc_LiquidOil_C' || res === 'Desc_Water_C' || res === 'Desc_NitrogenGas_C';
  // Bester Wert je Reinheit bei Takt c (1 = 100 %)
  const perPur = (base, c) => MULT.map((q) => base * q * c);
  function minerOf(e) {
    const m = e && /Build_MinerMk(\d)_C/.exec(e.t);
    if (m) return {base: MINERS[+m[1] - 1][1], unit: '/min'};
    if (e && e.t === 'Build_OilPump_C') return {base: BASE.oil, unit: ' m³/min'};
    if (e && e.t === 'Build_FrackingExtractor_C') return {base: BASE.well, unit: ' m³/min'};
    return null;
  }
  const cell = (vals, pur, unit) => (pur >= 0 ? fn(vals[pur]) + (unit || '') : vals.map(fn).join(' · ') + (unit || ''));

  // ---------- Nächste Insel ----------
  function nearestIsle(r) {
    let b = null, bd = Infinity;
    rowsOf('islands').forEach((i) => { const d = Math.max(0, Math.hypot(i.x - r.x, i.y - r.y) - i.r); if (d < bd) { bd = d; b = i; } });
    return b ? {i: b, d: bd} : null;
  }

  // ---------- Karte: Zeiger, Klick, Karte mit Details ----------
  const N = {hover: null, card: null, st: null, cardEl: null, sig: null};
  function pickRow(st, mx, my, px) {
    const vis = st.knVis;
    if (!vis || !vis.length) return null;
    let best = null, bd = px;
    for (const r of vis) {
      const [x, y] = st.toScreen(r.x, r.y);
      const d = Math.hypot(x - mx, y - my);
      if (d < bd) { bd = d; best = r; }
    }
    return best;
  }
  function describe(r) {
    const t = (r.res ? resName(r.res) : 'Rohstoff unbekannt') + (r.pur >= 0 ? ' · ' + PUR[r.pur] : '');
    const sub = KIND[r.k] + ' · ' + (r.o ? 'belegt' : 'frei') + ' · Höhe ' + fn(r.z) + ' m';
    return {title: t, sub};
  }
  function wire(st) {
    if (N.st === st) return;
    N.st = st;
    const cv = st.canvas;
    const at = (ev) => { const b = cv.getBoundingClientRect(); return [ev.clientX - b.left, ev.clientY - b.top]; };
    const toolOk = () => !window.gwArea || gwArea.tool() === 'pan';
    cv.addEventListener('pointermove', (ev) => {
      if (ev.buttons || st.drag) return;
      const [mx, my] = at(ev);
      const r = toolOk() ? pickRow(st, mx, my, 10) : null;
      if (r !== N.hover) { N.hover = r; st.request(); }
      if (r) {
        const d = describe(r);
        st.tip.style.display = '';
        st.tip.style.left = Math.max(0, Math.min(mx + 12, st.W - 270)) + 'px';
        st.tip.style.top = Math.min(my + 12, st.H - 60) + 'px';
        st.tip.replaceChildren(mk('div', null, d.title), mk('div', 't2', d.sub));
        cv.style.cursor = 'pointer';
      }
    });
    cv.addEventListener('pointerleave', () => { if (N.hover) { N.hover = null; st.request(); } });
    let down = null;
    cv.addEventListener('pointerdown', (ev) => { down = [ev.clientX, ev.clientY]; });
    cv.addEventListener('click', (ev) => {
      if (down && Math.hypot(ev.clientX - down[0], ev.clientY - down[1]) > 5) return;
      if (!toolOk() || ev.ctrlKey || ev.metaKey || st.space) return;
      const [mx, my] = at(ev);
      const r = pickRow(st, mx, my, 12);
      if (r) openCard(r); else closeCard();
    });
    document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && N.card) closeCard(); });
  }

  function groupInfo(r) {
    const core = r.k === 'c' ? r : r.k === 's' && r.g != null ? M.rows[r.g] : null;
    if (!core) return null;
    const sats = core.sats;
    return {core, sats, used: sats.filter((s) => s.o).length};
  }
  function openCard(r) {
    const st = N.st;
    if (!st) return;
    const el = st.canvas.parentElement;
    if (!N.cardEl) {
      N.cardEl = mk('div', 'gw-mcard gw-kn-card');
      N.cardEl.setAttribute('role', 'dialog');
      N.cardEl.setAttribute('aria-label', 'Ressourcenknoten');
      el.append(N.cardEl);
    }
    N.card = {row: r};
    const c = N.cardEl;
    c.replaceChildren();
    const d = describe(r);
    const hd = mk('div', 'hd');
    const tt = mk('div', 'tt');
    tt.append(mk('b', null, d.title), mk('div', 't2', KIND[r.k] + ' · ' + (r.o ? 'belegt' : 'frei')));
    const x = mk('button', 'gw-mini x');
    x.type = 'button';
    x.title = 'Schließen (Esc)';
    x.setAttribute('aria-label', 'Schließen');
    x.append(closeIcon());
    x.addEventListener('click', closeCard);
    hd.append(tt, x);
    c.append(hd);
    const facts = mk('div', 'facts');
    const fact = (b, t) => { const p = mk('span', 'pill'); p.append(mk('b', null, b), document.createTextNode(' ' + t)); facts.append(p); };
    fact(fn(r.z) + ' m', 'Höhe');
    const isl = nearestIsle(r);
    if (isl) fact(fn(isl.d) + ' m', 'bis Insel ' + isl.i.id);
    c.append(facts);
    const io = mk('div', 'io');
    const line = (a, b) => io.append(mk('span', 'n', a), mk('span', 'v', b));
    const mi = r.e ? minerOf(r.e) : null;
    if (r.e) {
      const clk = Math.round(100 * r.e.c);
      if (r.k === 'g') line(r.e.b, 'Takt ' + clk + ' %');
      else if (r.k === 'c') line(r.e.b, 'Takt ' + clk + ' %');
      else if (mi) line(r.e.b + ' · ' + clk + ' %', cell(perPur(mi.base, r.e.c), r.pur, mi.unit));
      else line(r.e.b, clk + ' %');
    } else line('Förderer', 'keiner');
    const g = groupInfo(r);
    if (g) {
      const known = g.sats.length && g.sats.every((s) => s.pur >= 0);
      line('Satelliten', g.used + ' / ' + g.sats.length + ' belegt');
      const pump = g.core.e ? g.core.e.c : 1;
      if (known) {
        const sum = (f) => g.sats.reduce((a, s) => a + BASE.well * MULT[s.pur] * f, 0);
        line('Förderung möglich, 100 %', fn(sum(1)) + ' m³/min');
        line('bei ' + Math.round(250) + ' %', fn(sum(2.5)) + ' m³/min');
        if (g.used) line('jetzt (Takt ' + Math.round(100 * pump) + ' %)', fn(g.sats.filter((s) => s.o).reduce((a, s) => a + BASE.well * MULT[s.pur] * pump, 0)) + ' m³/min');
      } else line('Förderung möglich', 'Reinheit unbekannt');
    }
    c.append(io);
    // Was Miner schaffen würden
    const liquid = isLiquidRes(r.res);
    if (r.k === 'n' || r.k === 's') {
      const t = mk('table', 'gw-kn-tab');
      const head = mk('tr');
      ['', '100 %', '250 %'].forEach((h) => head.append(mk('th', h ? 'r' : null, h)));
      t.append(head);
      const kinds = r.k === 's' ? [['Brunnen-Extraktor', BASE.well, ' m³/min']] : r.res === 'Desc_LiquidOil_C' ? [['Ölpumpe', BASE.oil, ' m³/min']]
        : liquid ? [] : MINERS.map(([n, b]) => [n, b, '/min']);
      kinds.forEach(([n, b, u]) => {
        const tr = mk('tr');
        tr.append(mk('td', null, n), mk('td', 'r', cell(perPur(b, 1), r.pur)), mk('td', 'r', cell(perPur(b, 2.5), r.pur)));
        t.append(tr);
      });
      if (kinds.length) {
        c.append(t);
        if (r.pur < 0) c.append(gwNote('Werte für unrein · normal · rein.'));
      }
    }
    if (r.res == null && r.k !== 'c' && r.k !== 'g') {
      c.append(gwNote('Rohstoff und Reinheit unbekannt.', 'Dieser Knoten steht nicht in der festen Liste der Standardwelt (zufällige Knoten ab Spiel 1.2). Mit dem optionalen Mod Ficsit Remote Monitoring und eingeschalteten Live-Daten holt die App sie von dort.'));
    }
    const acts = mk('div', 'acts');
    const b = mk('button', 'gw-btn', 'Hinzoomen');
    b.type = 'button';
    b.addEventListener('click', () => zoomTo(r, false));
    acts.append(b);
    // Brunnen: Kern und Satelliten markieren immer den ganzen Brunnen (alle Satelliten eines Kerns)
    const gi = groupInfo(r);
    const targets = gi ? gi.sats.filter(markable) : markable(r) ? [r] : [];
    if (targets.length) {
      const mb = mk('button', 'gw-btn gw-kn-markbtn');
      mb.type = 'button';
      const all = () => targets.every(isMarked);
      const lab = () => { mb.textContent = all() ? 'Markierung entfernen' : gi ? 'Brunnen markieren' : 'Markieren'; mb.setAttribute('aria-pressed', String(all())); };
      mb.title = 'Für den Ausbau merken';
      mb.addEventListener('click', () => { setMarked(targets, !all()); lab(); });
      lab();
      acts.append(mb);
    }
    c.append(acts);
    c.hidden = false;
    placeCard();
    st.request();
  }
  function closeIcon() {
    const s = document.createElementNS(NS, 'svg');
    s.setAttribute('viewBox', '0 0 16 16');
    s.setAttribute('aria-hidden', 'true');
    const p = document.createElementNS(NS, 'path');
    p.setAttribute('d', 'M4 4l8 8M12 4l-8 8');
    p.setAttribute('fill', 'none');
    p.setAttribute('stroke', 'currentColor');
    p.setAttribute('stroke-width', '1.5');
    s.append(p);
    return s;
  }
  function closeCard() {
    if (!N.card) return;
    N.card = null;
    if (N.cardEl) N.cardEl.hidden = true;
    if (N.st) N.st.request();
  }
  function placeCard() {
    const st = N.st;
    if (!st || !N.card || !N.cardEl || N.cardEl.hidden) return;
    const c = N.cardEl, r = N.card.row;
    const [x, y] = st.toScreen(r.x, r.y);
    const w = c.offsetWidth || 260, h = c.offsetHeight || 160;
    const off = x < -20 || y < -20 || x > st.W + 20 || y > st.H + 20;
    c.style.visibility = off ? 'hidden' : '';
    const R = st.rightEdge ? st.rightEdge(w) : st.W;   // nicht unter die offene Ebenen-Leiste
    let left = x + 18;
    if (left + w > R - 8) left = x - 18 - w;
    left = Math.max(8, Math.min(left, R - w - 8));
    c.style.left = Math.round(left) + 'px';
    c.style.top = Math.round(Math.max(8, Math.min(y - 24, st.H - h - 8))) + 'px';
  }
  function showLayer(r) {
    const sec = document.getElementById('karte');
    const cb = sec && sec.querySelector('.gw-layer[value="' + layerOf(r) + '"]');
    if (cb && !cb.checked) { cb.checked = true; cb.dispatchEvent(new Event('change', {bubbles: true})); }
  }
  function zoomTo(r, open) {
    const st = map();
    if (!st) return;
    showLayer(r);
    if (open !== false) openCard(r);
    st.fit([r.x - 28, r.x + 28, r.y - 28, r.y + 28], 0.9, false, true);
  }

  // ---------- Panel ----------
  const P = {el: null, tab: null, res: null, results: null, form: null};
  function symbol(pur, col, filled) {
    const s = document.createElementNS(NS, 'svg');
    s.setAttribute('viewBox', '-6 -6 12 12');
    s.setAttribute('aria-hidden', 'true');
    s.setAttribute('focusable', 'false');
    let e;
    if (pur < 0) { e = document.createElementNS(NS, 'circle'); e.setAttribute('r', '3.6'); } else {
      e = document.createElementNS(NS, 'polygon');
      e.setAttribute('points', POLY[pur].map(([x, y]) => (x * 3.8).toFixed(2) + ',' + (y * 3.8).toFixed(2)).join(' '));
    }
    e.setAttribute('fill', filled ? col : 'none');
    e.setAttribute('stroke', col);
    e.setAttribute('stroke-width', '1.4');
    s.append(e);
    return s;
  }
  const request = () => { const st = map(); if (st) st.request(); };

  function build(el) {
    el.replaceChildren();
    P.el = el;
    const top = mk('div', 'gw-kn-top');
    const filt = mk('div', 'gw-kn-filt');
    filt.setAttribute('role', 'group');
    filt.setAttribute('aria-label', 'Reinheit');
    PUR.forEach((n, i) => {
      const l = mk('label', 'gw-check');
      const cb = mk('input');
      cb.type = 'checkbox';
      cb.className = 'gw-kn-pur';
      cb.dataset.pur = String(i);
      cb.checked = S.pur[i];
      cb.addEventListener('change', () => { S.pur[i] = cb.checked; save(); request(); runSearch(); });
      const sw = mk('span', 'gw-kn-sw');
      sw.append(symbol(i, 'currentColor', false));
      l.append(cb, sw, document.createTextNode(n));
      filt.append(l);
    });
    const fl = mk('label', 'gw-check');
    const fc = mk('input');
    fc.type = 'checkbox';
    fc.className = 'gw-kn-free';
    fc.checked = S.free;
    fc.addEventListener('change', () => { S.free = fc.checked; save(); request(); });
    fl.append(fc, document.createTextNode('nur freie'));
    top.append(filt, fl);
    P.note = mk('div', 'gw-kn-note');
    P.tab = mk('div', 'tw gw-kn-tw');
    P.sum = mk('p', 'gw-kn-sum');
    P.form = mk('div', 'gw-kn-find');
    P.marks = mk('div', 'gw-knm');
    P.marks.hidden = true;
    // Die Suche sitzt kompakt über der Karte (el = #gw-kfind, immer sichtbar), Filter und Tabelle im Panel (#gw-kn-body)
    const body = document.getElementById('gw-kn-body');
    if (body && el.id === 'gw-kfind') {
      body.replaceChildren(top, P.note, P.tab, P.sum);
      el.append(P.form, P.marks);
      P.form.classList.add('gw-kn-compact');
    } else el.append(top, P.note, P.tab, P.sum, P.form, P.marks);
    buildFind();
    drawMarks();
  }

  function fillTable(m) {
    const t = mk('table', 'gw-kn-tab');
    const unknown = [...m.stats.values()].some((e) => e.c[3].t);
    const known = [...m.stats.values()].some((e) => e.c[0].t || e.c[1].t || e.c[2].t);
    const hr = mk('tr');
    hr.append(mk('th', null, 'Rohstoff'));
    PUR.forEach((n, i) => { if (known) { const th = mk('th', 'r'); th.append(symbol(i, 'currentColor', false), document.createTextNode(' ' + n)); hr.append(th); } });
    if (unknown) hr.append(mk('th', 'r', known ? 'ohne Angabe' : 'belegt / gesamt'));
    const th0 = mk('thead');
    th0.append(hr);
    t.append(th0);
    const body = mk('tbody');
    const order = {n: 0, w: 1, g: 2};
    const list = [...m.stats.values()].sort((a, b) => order[a.grp] - order[b.grp] || (b.c.reduce((s, c) => s + c.t, 0) - a.c.reduce((s, c) => s + c.t, 0)));
    list.forEach((e) => {
      const tr = mk('tr');
      const key = e.grp + '|' + (e.res || '?');
      const td = mk('td', 'gw-kn-name');
      const l = mk('label', 'gw-check');
      const cb = mk('input');
      cb.type = 'checkbox';
      cb.className = 'gw-kn-res';
      cb.dataset.key = key;
      cb.checked = !S.hide.includes(key);
      cb.addEventListener('change', () => {
        S.hide = S.hide.filter((k) => k !== key);
        if (!cb.checked) S.hide.push(key);
        save();
        request();
      });
      const sw = mk('span', 'gw-kn-sw');
      sw.append(symbol(-1, colorOf(e.res), true));
      l.append(cb, sw, document.createTextNode(resName(e.res) + (e.grp === 'w' ? ' (Brunnen)' : e.grp === 'g' ? ' (Geysir)' : '')));
      td.append(l);
      tr.append(td);
      const cellOf = (c) => mk('td', 'r', c.t ? c.b + '/' + c.t : '–');
      if (known) [0, 1, 2].forEach((i) => tr.append(cellOf(e.c[i])));
      if (unknown) tr.append(cellOf(e.c[3]));
      body.append(tr);
    });
    t.append(body);
    P.tab.replaceChildren(t);
    const g = m.groups;
    P.sum.textContent = 'Knoten ' + g.n.b + '/' + g.n.t + ' belegt · Brunnen ' + g.w.cores + ' Kerne, Satelliten ' + g.w.b + '/' + g.w.t + ' · Geysire ' + g.g.b + '/' + g.g.t;
    P.note.replaceChildren();
    const none = !m.rows.some((r) => r.k !== 'c' && r.k !== 'g' && r.res);
    if (LIVE.ok) P.note.append(gwNote('Rohstoff und Reinheit: feste Liste, ergänzt live vom Spiel.', 'Die Daten stammen aus einer festen Liste für die Standardwelt. Der Mod Ficsit Remote Monitoring liefert sie live und ergänzt sie, auch in Welten mit zufälligen Knoten (ab Spiel 1.2). Weicht er ab, gilt er.'));
    else if (none) P.note.append(gwNote('Rohstoff und Reinheit unbekannt.', 'Die feste Liste gilt nur für die Standardwelt. Zufällige Knoten (ab Spiel 1.2) erkennt die App daran nicht. Mit dem optionalen Mod Ficsit Remote Monitoring und eingeschalteten Live-Daten holt sie diese Angaben von dort.'));
    else P.note.append(gwNote('Rohstoff und Reinheit aus fester Liste.', 'Die Daten stammen aus einer festen Liste für die Standardwelt. Zufällige Knoten (ab Spiel 1.2) werden daran nicht erkannt. Mit dem optionalen Mod Ficsit Remote Monitoring und eingeschalteten Live-Daten holt die App sie live von dort; weicht der Mod ab, gilt er.'));
  }

  // ---------- Suche: nächster freier Knoten ----------
  function buildFind() {
    const f = P.form;
    f.replaceChildren();
    const h = mk('div', 'gw-kn-h');
    h.append(document.createTextNode('Nächsten freien Knoten finden'));
    f.append(h);
    const compact = f.classList.contains('gw-kn-compact');
    const row = mk('div', 'gw-kn-frow');
    const sel = (cls, label, onchg) => {
      const l = mk('label', 'gw-kn-fld');
      l.append(mk('span', 'lbl', label === 'Mindest-Reinheit' ? 'Reinheit ab' : label));
      const s = mk('select', 'dash-select ' + cls);
      s.setAttribute('aria-label', label);
      s.addEventListener('change', () => { onchg(s.value); runSearch(); popRes(true); });
      l.append(s);
      row.append(l);
      return s;
    };
    P.kind = sel('gw-kn-kind', 'Art', (v) => { S.q.kind = v; });
    [['n', 'Knoten'], ['s', 'Brunnen'], ['g', 'Geysir']].forEach(([v, t]) => P.kind.append(new Option(t, v)));
    P.sres = sel('gw-kn-sres', 'Rohstoff', (v) => { S.q.res = v; });
    P.smin = sel('gw-kn-smin', 'Mindest-Reinheit', (v) => { S.q.min = +v; });
    [['0', 'egal'], ['1', 'normal'], ['2', 'rein']].forEach(([v, t]) => P.smin.append(new Option(t, v)));
    P.from = sel('gw-kn-from', 'Von', (v) => { S.q.from = v; });
    ['focus', 'mousedown'].forEach((ev) => P.from.addEventListener(ev, fillFrom));
    P.results = mk('div', 'gw-kn-res');
    P.results.setAttribute('aria-live', 'polite');
    if (compact) {
      // Ergebnisliste als Aufklapp-Fenster unter der Leiste
      const go = mk('button', 'gw-btn gw-kn-go', 'Suchen');
      go.type = 'button';
      go.setAttribute('aria-expanded', 'false');
      go.addEventListener('click', () => { runSearch(); popRes(P.results.hidden); });
      P.go = go;
      row.append(go);
      P.results.hidden = true;
      P.results.classList.add('gw-kn-pop');
      if (!P.popWired) {
        P.popWired = true;
        document.addEventListener('pointerdown', (e) => { if (P.form && !P.form.contains(e.target)) popRes(false); });
        document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && P.results && !P.results.hidden && P.form && P.form.contains(document.activeElement)) { popRes(false); P.go.focus(); } });
      }
    }
    f.append(row, P.results);
  }
  function popRes(on) {
    if (!P.results || !P.results.classList.contains('gw-kn-pop')) return;
    P.results.hidden = !on;
    if (P.go) P.go.setAttribute('aria-expanded', String(!!on));
  }
  function setOpts(s, opts, keep) {
    const cur = keep != null ? keep : s.value;
    s.replaceChildren(...opts.map(([v, t]) => new Option(t, v)));
    s.value = opts.some(([v]) => v === cur) ? cur : opts[0][0];
  }
  function fillFrom() {
    const opts = [];
    rowsOf('islands').forEach((i) => opts.push(['i:' + i.id, 'Insel ' + i.id + ' · ' + i.main]));
    if (window.gwArea && gwArea.box && gwArea.box()) opts.unshift(['sel', 'Aktuelle Auswahl']);
    rowsOf('players').forEach((p) => { if (startOf('p:' + p.name)) opts.push(['p:' + p.name, 'Spieler ' + p.name]); });
    if (!opts.length) opts.push(['', '—']);
    setOpts(P.from, opts, S.q.from);
    S.q.from = P.from.value;
  }
  function startOf(v) {
    if (!v) return null;
    if (v.startsWith('i:')) { const i = rowsOf('islands').find((q) => 'i:' + q.id === v); return i ? {x: i.x, y: i.y, z: i.z, r: i.r} : null; }
    if (v === 'sel') { const b = window.gwArea && gwArea.box ? gwArea.box() : null; return b ? {x: (b[0] + b[1]) / 2, y: (b[2] + b[3]) / 2, z: null, r: 0} : null; }
    if (v.startsWith('p:')) {
      const name = v.slice(2);
      const lv = window.gwLive && gwLive.player ? gwLive.player(name) : null;
      const p = lv || rowsOf('players').find((q) => q.name === name);
      return p && p.x != null ? {x: p.x, y: p.y, z: p.z, r: 0} : null;
    }
    return null;
  }
  function fillSearchOptions(m) {
    // Rohstoffe, die es unter den freien Knoten der gewählten Art gibt
    const fits = (r) => (S.q.kind === 'n' ? r.k === 'n' : S.q.kind === 'g' ? r.k === 'g' : r.k === 's');
    const res = new Map();
    m.rows.forEach((r) => { if (fits(r) && !r.o && r.res) res.set(r.res, resName(r.res)); });
    const opts = [['', 'egal']].concat([...res.entries()].sort((a, b) => a[1].localeCompare(b[1])));
    setOpts(P.sres, opts, S.q.res);
    S.q.res = P.sres.value;
    const any = m.rows.some((r) => r.pur >= 0);
    P.sres.disabled = opts.length < 2;
    P.smin.disabled = !any;
    if (!any) { P.smin.value = '0'; S.q.min = 0; }
    P.kind.value = S.q.kind;
    P.smin.value = String(S.q.min);
  }
  function runSearch() {
    const m = model();
    if (!m || !P.results) return;
    P.results.replaceChildren();
    const st = startOf(S.q.from);
    if (!st) { P.results.append(mk('p', 'note', 'Startpunkt wählen.')); return; }
    const fits = (r) => (S.q.kind === 'n' ? r.k === 'n' : S.q.kind === 'g' ? r.k === 'g' : r.k === 's');
    const hits = m.rows.filter((r) => fits(r) && !r.o && (!S.q.res || r.res === S.q.res) && (S.q.min === 0 || r.pur >= S.q.min))
      .map((r) => ({r, d: Math.max(0, Math.hypot(r.x - st.x, r.y - st.y) - st.r), dz: st.z != null ? r.z - st.z : null}))
      .sort((a, b) => a.d - b.d).slice(0, 8);
    if (!hits.length) { P.results.append(mk('p', 'note', 'Kein freier Knoten dazu.')); return; }
    const list = mk('ol', 'gw-kn-list');
    hits.forEach(({r, d, dz}) => {
      const li = mk('li');
      const b = mk('button', 'gw-kn-hit');
      b.type = 'button';
      const sw = mk('span', 'gw-kn-sw');
      sw.append(symbol(r.pur, colorOf(r.res), false));
      b.append(sw, mk('span', 'gw-kn-hn', (r.res ? resName(r.res) : KIND[r.k]) + (r.pur >= 0 ? ' · ' + PUR[r.pur] : '')),
        mk('span', 'gw-kn-hd', fn(d) + ' m'), mk('span', 'gw-kn-hz', dz == null ? '' : (dz >= 0 ? '↑ ' : '↓ ') + fn(Math.abs(dz)) + ' m'));
      b.addEventListener('click', () => { zoomTo(r); popRes(false); });
      li.append(b);
      list.append(li);
    });
    P.results.append(list);
  }
  function refresh() {
    const m = model();
    if (!m || !P.el || !P.el.isConnected) { request(); return; }
    fillTable(m);
    fillSearchOptions(m);
    fillFrom();
    runSearch();
    drawMarks();
    request();
  }

  // ---------- Markieren und in den Ausbau übernehmen ----------
  const markedRows = () => { const m = model(); return m ? m.rows.filter((r) => markable(r) && isMarked(r)) : []; };
  // on: true markiert, false entfernt; gibt die Zahl der geänderten Knoten zurück
  function setMarked(list, on) {
    let n = 0;
    list.forEach((r) => {
      if (!markable(r)) return;
      const k = markKey(r);
      if (on === MARK.has(k)) return;
      if (on) MARK.add(k); else MARK.delete(k);
      n++;
    });
    if (n) {
      saveMarks();
      drawMarks();
      request();
      if (window.dash) dash.draw('areastats');
    }
    return n;
  }
  // Knoten in der aktuellen Auswahl (Rechteck, Lasso, Insel), die gerade auf der Hauptkarte zu sehen sind
  function inArea() {
    const st = map(), m = model();
    if (!st || !m || !window.gwArea || !gwArea.ops().length) return [];
    return m.rows.filter((r) => markable(r) && visible(r, st.on) && gwArea.inside(r.x, r.y));
  }
  // Ausbau-Zeilen: Erze je Rohstoff und Reinheit (Anzahl = Knoten, Miner Mk.2, 100 %), Öl und Stickstoff als Menge bei 100 %
  function toAusbau(list) {
    const A = window.gwAusbau, PK = ['impure', 'normal', 'pure'];
    const rows = new Map();
    const skip = {unknown: 0, other: 0};
    list.forEach((r) => {
      if (!r.res || r.pur < 0) { skip.unknown++; return; }
      if (A && A.FIXED.includes(r.res)) {
        const amt = (r.k === 's' ? BASE.well : BASE.oil) * MULT[r.pur];
        const e = rows.get(r.res);
        if (e) e.amt += amt; else rows.set(r.res, {res: r.res, amt});
      } else if (A && A.ORES.includes(r.res) && r.k === 'n') {
        const key = r.res + '|' + r.pur, e = rows.get(key);
        if (e) e.n++; else rows.set(key, {res: r.res, pur: PK[r.pur], miner: 2, clock: 100, n: 1});
      } else skip.other++;   // z. B. Wasser aus Brunnen: rechnet der Ausbau ohnehin
    });
    return {rows: [...rows.values()], skip};
  }
  function takeToAusbau(replace) {
    const A = window.gwAusbau;
    if (!A || !A.take) return;
    const {rows, skip} = toAusbau(markedRows());
    if (!rows.length) {
      if (window.gwApp && gwApp.toast) gwApp.toast('Unter den markierten Knoten ist nichts für den Ausbau (Wasser rechnet der Ausbau selbst).');
      return;
    }
    const res = A.take(rows, replace);
    const parts = [res.added + (res.added === 1 ? ' Zeile' : ' Zeilen') + (replace ? ' im Ausbau' : ' zum Ausbau hinzugefügt')];
    if (res.dropped) parts.push(res.dropped + ' passten nicht mehr (höchstens 30 Zeilen)');
    if (skip.unknown) parts.push(skip.unknown + ' ohne bekannte Reinheit');
    if (skip.other) parts.push(skip.other + ' nicht übernommen (Wasser rechnet der Ausbau selbst)');
    if (window.gwApp && gwApp.toast) gwApp.toast(parts.join(', ') + '.');
    if (!window.gwNav) return;
    // geteilte Ansicht: den Ausbau in der anderen Hälfte öffnen, damit die Karte stehen bleibt
    const sp = gwNav.split();
    const mapSide = sp.left === 'karte' ? 'l' : sp.right === 'karte' ? 'r' : null;
    if (sp.on && mapSide && sp.left !== 'ausbau' && sp.right !== 'ausbau') gwNav.openSide('ausbau', mapSide === 'l' ? 'r' : 'l');
    else gwNav.show('ausbau');
  }
  function drawMarks() {
    const box = P.marks;
    if (!box) return;
    const list = markedRows();
    box.replaceChildren();
    box.hidden = !list.length;
    if (!list.length) return;
    const head = mk('div', 'gw-knm-head');
    head.append(mk('b', null, gwFmt(list.length) + ' Knoten markiert'));
    const busy = list.filter((r) => r.o).length;
    if (busy) head.append(mk('span', 'gw-knm-warn', busy + ' davon inzwischen belegt'));
    const btn = (cls, t, f, title) => { const b = mk('button', cls, t); b.type = 'button'; if (title) b.title = title; b.addEventListener('click', f); return b; };
    const acts = mk('div', 'gw-knm-acts');
    acts.append(btn('gw-btn gw-knm-go', 'In den Ausbau', () => takeToAusbau(false), 'Als Vorkommen zum Ausbau hinzufügen'),
      btn('gw-btn', 'Ausbau ersetzen', () => takeToAusbau(true), 'Bisherige Vorkommen im Ausbau durch die markierten ersetzen'),
      btn('gw-btn', 'Alle entfernen', () => { MARK.clear(); saveMarks(); drawMarks(); request(); if (window.dash) dash.draw('areastats'); }, 'Alle Markierungen entfernen'));
    head.append(acts);
    // Liste je Rohstoff und Reinheit, einzeln entfernbar
    const det = mk('details', 'gw-knm-list');
    det.append(mk('summary', null, 'Liste'));
    const groups = new Map();
    list.forEach((r) => {
      const key = (r.res || '?') + '|' + r.pur + '|' + r.k;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(r);
    });
    const ul = mk('ul');
    [...groups.values()].sort((a, b) => b.length - a.length).forEach((g) => {
      const f = g[0], li = mk('li');
      const sw = mk('span', 'gw-kn-sw');
      sw.append(symbol(f.pur, colorOf(f.res), true));
      const name = mk('button', 'gw-knm-name', g.length + ' × ' + resName(f.res) + (f.pur >= 0 ? ' ' + PUR[f.pur] : '') + (f.k === 's' ? ' (Brunnen)' : ''));
      name.type = 'button';
      name.title = 'Hinzoomen';
      name.addEventListener('click', () => zoomTo(f, false));
      const x = btn('gw-x', '✕', () => setMarked(g, false));
      x.setAttribute('aria-label', 'Markierung entfernen: ' + name.textContent);
      li.append(sw, name, x);
      ul.append(li);
    });
    det.append(ul);
    box.append(head, det);
  }

  dash.draw('nodepanel', {
    mount: (el) => { build(el); return {}; },
    update: (el) => {
      if (P.el !== el) build(el);
      const m = model();
      if (!m) { P.tab.textContent = '—'; return; }
      // frische Daten (neuer Spielstand): offene Karte schließen, damit sie keinen alten Knoten zeigt
      if (N.card && !m.rows.includes(N.card.row)) closeCard();
      if (window.gwLive && gwLive.ok() && !LIVE.ok) pull();
      refresh();
    }
  });

  window.gwNodes = {
    draw, after: placeCard, wire, visible, model, parseFrm, pull,
    live: () => LIVE.ok,
    rows: () => (model() || {rows: []}).rows,
    open: openCard, close: closeCard, zoomTo,
    state: () => S,
    // Bausteine für den Ausbau (standort.js)
    symbol, shapePath, colorOf, resName, PUR,
    // Markieren für den Ausbau (#30)
    mark: setMarked, marked: markedRows, inArea, isMarked, toAusbau, take: takeToAusbau
  };
})();
