// Zusätzliche Ansichten der Karte, alle aus dem eigenen Spielstand: Färbung nach Höhe oder nach Spieler (BuiltBy)
// und ein Wärmebild der Dichte (Maschinen, Strom, zu langsam). Alles wird je Spielstand einmal vorberechnet
// und gemerkt (st.mm, st.dd); beim Zeichnen bleibt nur ein Durchlauf je Farbstufe beziehungsweise ein drawImage.
(function () {
  const NB = 8;                    // Farbstufen der Höhe
  const CELL = 50;                 // Kantenlänge einer Dichte-Zelle in Metern
  const KEY = 'gw-mapmode-v1';
  const BODY = ['prod', 'extract', 'power', 'storage', 'special'];
  const WAYS = ['belt', 'pipe', 'tube', 'rail'];
  const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  const fmt = (v, d) => (window.gwFmt ? gwFmt(v, d) : String(v));
  const mk = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  const heat = (t) => d3.interpolatePlasma(0.1 + 0.82 * t);
  const DENS = {
    mach: {name: 'Maschinen', unit: 'Maschinen', w: (m) => (m.k === 'prod' || m.k === 'extract' || m.k === 'power' ? 1 : 0)},
    strom: {name: 'Stromverbrauch', unit: 'MW', w: (m) => m.mw || 0},
    langsam: {name: 'Zu langsam', unit: 'zu langsame Maschinen', w: (m) => (m.r && m.p < 0.8 ? 1 : 0)}
  };

  // ---------- Höhe und Spieler vorberechnen ----------
  function info(st) {
    if (st.mi) return st.mi;
    const zs = [];
    const take = (d) => { if (d.z != null) zs.push(d.z); };
    BODY.concat('found').forEach((c) => (st.byCat.get(c) || []).forEach(take));
    st.L.forEach((d) => { if (d.z != null) take(d); });
    zs.sort((a, b) => a - b);
    const q = (p) => (zs.length ? zs[Math.min(zs.length - 1, Math.floor(p * zs.length))] : 0);
    let lo = q(0.02), hi = q(0.98);
    if (hi - lo < 1) hi = lo + 1;
    // Spieler: Handle (BuiltBy) → Name; nur Spieler im Spielstand haben einen Namen
    const names = new Map();
    (st.byCat.get('player') || []).forEach((d) => { if (d.u != null) names.set(d.u, String(d.label || '').replace(/^Spieler: /, '')); });
    const cnt = new Map();
    const seen = (d, n) => { if (d.u != null) cnt.set(d.u, (cnt.get(d.u) || 0) + n); else cnt.set(null, (cnt.get(null) || 0) + n); };
    BODY.forEach((c) => (st.byCat.get(c) || []).forEach((d) => seen(d, 1)));
    (st.byCat.get('found') || []).forEach((d) => seen(d, d.n || 1));
    const ids = [...cnt.keys()].filter((u) => u != null).sort((a, b) => a - b);
    const idx = new Map(ids.map((u, i) => [u, i]));
    const list = ids.map((u) => ({u, name: names.get(u) || 'Anderer Spieler (' + u + ')', n: cnt.get(u), known: names.has(u)}));
    if (cnt.get(null)) list.push({u: null, name: 'ohne Angabe', n: cnt.get(null), known: false});
    st.mi = {lo, hi, idx, list, np: ids.length};
    return st.mi;
  }

  function binner(st, mode) {
    const I = info(st);
    if (mode === 'hoehe') return (d) => (d.z == null ? NB : Math.max(0, Math.min(NB - 1, Math.floor((d.z - I.lo) / (I.hi - I.lo) * NB))));
    return (d) => (d.u == null || !I.idx.has(d.u) ? I.np : I.idx.get(d.u));
  }

  function colors(st, mode) {
    const I = info(st);
    const muted = css('--color-fg-muted') || '#888';
    if (mode === 'hoehe') return Array.from({length: NB + 1}, (_, b) => (b < NB ? heat((b + 0.5) / NB) : muted));
    const pal = window.dash && dash.colors && dash.colors.length ? dash.colors : ['#2a78b5', '#d9822b', '#3a9d5d', '#8d5fd3'];
    return Array.from({length: I.np + 1}, (_, b) => (b < I.np ? pal[b % pal.length] : muted));
  }

  // Vorberechnete Zeichenlisten je Modus: Punkte, Fundamente und Linienzüge nach Farbstufe
  function prep(st, mode) {
    if (!st.mm) st.mm = {};
    let m = st.mm[mode];
    if (m) return m;
    const bin = binner(st, mode);
    const nb = mode === 'hoehe' ? NB + 1 : info(st).np + 1;
    const fresh = () => Array.from({length: nb}, () => []);
    const cats = new Map();
    BODY.forEach((c) => {
      const arr = st.byCat.get(c);
      if (!arr) return;
      const bins = fresh();
      arr.forEach((d) => bins[bin(d)].push(d));
      cats.set(c, bins);
    });
    const fg = new Map();
    (st.byCat.get('found') || []).forEach((d) => {
      const a = Math.round(Math.min(0.9, 0.35 + d.n / 30) * 10) / 10, b = bin(d), k = a + '|' + b;
      let e = fg.get(k);
      if (!e) fg.set(k, e = [a, [], b]);
      e[1].push(d);
    });
    // Linienstücke zu Zügen verbinden wie in map.js, aber je Farbstufe
    const lines = new Map();
    const last = new Map();
    st.L.forEach((d) => {
      if (!WAYS.includes(d.cat)) return;
      const b = bin(d), key = d.cat + '|' + b;
      let bins = lines.get(d.cat);
      if (!bins) lines.set(d.cat, bins = fresh());
      const c = last.get(key);
      if (c && c.p[c.p.length - 2] === d.x1 && c.p[c.p.length - 1] === d.y1) {
        c.p.push(d.x2, d.y2);
        c.z.push(d.z2 == null ? null : d.z2);
        c.b[0] = Math.min(c.b[0], d.x2); c.b[1] = Math.max(c.b[1], d.x2); c.b[2] = Math.min(c.b[2], d.y2); c.b[3] = Math.max(c.b[3], d.y2);
      } else {
        const t = {p: [d.x1, d.y1, d.x2, d.y2], z: [d.z1 == null ? null : d.z1, d.z2 == null ? null : d.z2], b: [Math.min(d.x1, d.x2), Math.max(d.x1, d.x2), Math.min(d.y1, d.y2), Math.max(d.y1, d.y2)]};
        bins[b].push(t);
        last.set(key, t);
      }
    });
    m = st.mm[mode] = {cols: colors(st, mode), cats, found: [...fg.values()], lines};
    return m;
  }

  function who(st, o) {
    if (o.u == null) return '';
    const e = info(st).list.find((x) => x.u === o.u);
    return e ? ' · gebaut von ' + e.name : '';
  }

  // ---------- Dichte: grobes Raster, einmal gerastert ----------
  function dens(st, metric) {
    const M = dash.data('machines');
    if (!M || M.status !== 'ok' || !Array.isArray(M.data)) return null;
    if (!st.dd || st.dd.src !== M.data) st.dd = {src: M.data};
    let r = st.dd[metric];
    if (r) return r;
    const G = window.gwMap, spec = DENS[metric];
    const N = Math.ceil((G.X1 - G.X0) / CELL), NY = Math.ceil((G.Y1 - G.Y0) / CELL);
    const g = new Float32Array(N * NY);
    let total = 0;
    M.data.forEach((m) => {
      const w = spec.w(m);
      if (!w) return;
      const i = Math.floor((m.x - G.X0) / CELL), j = Math.floor((m.y - G.Y0) / CELL);
      if (i < 0 || j < 0 || i >= N || j >= NY) return;
      g[j * N + i] += w;
      total += w;
    });
    let max = 0;
    for (let i = 0; i < g.length; i++) if (g[i] > max) max = g[i];
    const cv = document.createElement('canvas');
    cv.width = N; cv.height = NY;
    const cx = cv.getContext('2d');
    const img = cx.createImageData(N, NY);
    const lut = Array.from({length: 64}, (_, i) => d3.rgb(d3.interpolateYlOrRd(0.18 + 0.82 * i / 63)));
    for (let i = 0; i < g.length; i++) {
      if (g[i] <= 0) continue;
      const v = Math.sqrt(g[i] / max), c = lut[Math.round(v * 63)];
      img.data[i * 4] = c.r; img.data[i * 4 + 1] = c.g; img.data[i * 4 + 2] = c.b;
      img.data[i * 4 + 3] = Math.round(255 * (0.35 + 0.6 * v));
    }
    cx.putImageData(img, 0, 0);
    r = st.dd[metric] = {cv, N, NY, max, total};
    return r;
  }

  function drawDens(ctx, st, sx, sy, ppm, vx0, vx1, vy0, vy1) {
    const r = dens(st, st.dens);
    if (!r) return;
    const G = window.gwMap;
    const a0 = Math.max(0, Math.floor((vx0 - G.X0) / CELL)), a1 = Math.min(r.N, Math.ceil((vx1 - G.X0) / CELL));
    const b0 = Math.max(0, Math.floor((vy0 - G.Y0) / CELL)), b1 = Math.min(r.NY, Math.ceil((vy1 - G.Y0) / CELL));
    if (a1 <= a0 || b1 <= b0) return;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(r.cv, a0, b0, a1 - a0, b1 - b0, sx(G.X0 + a0 * CELL), sy(G.Y0 + b0 * CELL), (a1 - a0) * CELL * ppm, (b1 - b0) * CELL * ppm);
  }

  // ---------- Bedienung und Legende ----------
  const bar = (stops) => {
    const e = mk('span', 'gw-farbbar');
    e.setAttribute('aria-hidden', 'true');
    e.style.background = 'linear-gradient(90deg,' + stops.join(',') + ')';
    return e;
  };

  function wire(st, sec) {
    const box = sec.querySelector('.gw-farbe');
    if (!box) return;
    const modeBtns = [...box.querySelectorAll('[data-cmode]')];
    const dOn = box.querySelector('.gw-dichte-an'), dSel = box.querySelector('.gw-dichte-wahl');
    const legM = box.querySelector('.gw-farbleg-m'), legD = box.querySelector('.gw-farbleg-d');
    let S = {mode: 'art', dens: false, metric: 'mach'};
    try { Object.assign(S, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { /* Standard */ }
    if (!['art', 'hoehe', 'spieler'].includes(S.mode)) S.mode = 'art';
    if (!DENS[S.metric]) S.metric = 'mach';
    const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* egal */ } };

    const legend = () => {
      legM.replaceChildren();
      legD.replaceChildren();
      if (st.P && S.mode === 'hoehe') {
        const I = info(st);
        const m = prep(st, 'hoehe');
        legM.append(mk('span', 'gw-farbt', 'Höhe'), mk('span', 'gw-farbv', fmt(I.lo) + ' m'),
          bar(m.cols.slice(0, NB)), mk('span', 'gw-farbv', fmt(I.hi) + ' m'));
      } else if (st.P && S.mode === 'spieler') {
        const I = info(st);
        const m = prep(st, 'spieler');
        I.list.forEach((e, i) => {
          const it = mk('span', 'gw-farbi');
          const sw = mk('span', 'sw');
          sw.style.background = m.cols[e.u == null ? I.np : i];
          it.append(sw, mk('span', null, e.name), mk('span', 'gw-farbv', fmt(e.n)));
          legM.append(it);
        });
      }
      if (S.dens && st.P) {
        const r = dens(st, S.metric), spec = DENS[S.metric];
        if (!r) legD.append(mk('span', 'gw-farbv', 'Daten fehlen'));
        else {
          const stops = Array.from({length: 6}, (_, i) => d3.interpolateYlOrRd(0.18 + 0.82 * i / 5));
          legD.append(mk('span', 'gw-farbv', '0'), bar(stops),
            mk('span', 'gw-farbv', r.max ? fmt(Math.round(r.max)) + ' ' + spec.unit + ' je ' + CELL + ' × ' + CELL + ' m' : 'nichts gefunden'));
        }
      }
    };
    st.refreshLegend = legend;

    const apply = (redraw) => {
      st.mode = S.mode;
      st.dens = S.dens ? S.metric : null;
      modeBtns.forEach((b) => { const on = b.dataset.cmode === S.mode; b.setAttribute('aria-pressed', String(on)); b.classList.toggle('on', on); });
      dOn.checked = S.dens;
      dSel.value = S.metric;
      dSel.disabled = !S.dens;
      legend();
      if (redraw) st.request();
    };
    modeBtns.forEach((b) => b.addEventListener('click', () => { S.mode = b.dataset.cmode; save(); apply(true); }));
    dOn.addEventListener('change', () => { S.dens = dOn.checked; save(); apply(true); });
    dSel.addEventListener('change', () => { S.metric = dSel.value; save(); apply(true); });
    apply(false);
  }

  window.gwMapModes = {prep, wire, drawDens, who};
})();
