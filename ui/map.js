// Karte der Welt auf Canvas. Alles einer Art wird in einem Rutsch gezeichnet, und nur, was im Ausschnitt liegt.
// Detailstufen: weit draußen Inseln als Blasen und Sammelobjekte gruppiert, mittig Symbole je Gebäudeart,
// nah dran zusätzlich Namen. Namen und Zahlen kommen erst, wenn die Karte ruht, damit Ziehen flüssig bleibt.
(function () {
  const R = {node: 1.7, slug: 1.6, mercer: 2.2, sloop: 2.8, pod: 3.4, podx: 2.8, prod: 2.6, extract: 3, power: 3.1, storage: 2.5, special: 3.9, station: 4.2, crate: 3.4, player: 5};
  const ORDER = ['node', 'storage', 'prod', 'extract', 'power', 'special', 'station', 'podx', 'slug', 'mercer', 'sloop', 'pod', 'crate', 'player'];
  const LINES = [['wire', 0.6], ['rail', 1.6], ['pipe', 1.2], ['belt', 1.4], ['tube', 1.2]];
  const X0 = -3400, X1 = 4400, Y0 = -3900, Y1 = 3900;
  const MACH = new Set(['prod', 'extract', 'power']);
  const GROUP = new Set(['slug', 'mercer', 'sloop']);
  const FLOOR = new Set(['prod', 'extract', 'power', 'storage', 'special']);   // Gebäude mit Höhe für den Stockwerk-Filter
  const GHOST = 0.1;   // Deckkraft für alles außerhalb der gewählten Etage
  const PPM_FAR = 0.5;   // Pixel je Meter: darunter Inseln als Blasen und Sammelobjekte gruppiert
  const PPM_NAMES = 2.2; // darüber Namen an den Maschinen
  const PPM_BAHN = 0.25; // darüber Namen an den Bahnhöfen
  const CELL = 34;       // Kantenlänge einer Gruppe in Pixeln
  const TAU = Math.PI * 2;

  // ---------- Symbole: dieselben Formen auf der Karte und in der Legende ----------
  const star = (n, a, b) => Array.from({length: n * 2}, (_, i) => {
    const r = i % 2 ? b : a, w = -Math.PI / 2 + i * Math.PI / n;
    return [r * Math.cos(w), r * Math.sin(w)];
  });
  const ngon = (n, a, rot) => Array.from({length: n}, (_, i) => [a * Math.cos(rot + i * TAU / n), a * Math.sin(rot + i * TAU / n)]);
  const POLY = {
    square: [[-0.85, -0.85], [0.85, -0.85], [0.85, 0.85], [-0.85, 0.85]],
    tri: [[-1.05, -0.75], [1.05, -0.75], [0, 1.1]],
    diamond: [[0, -1.2], [1.2, 0], [0, 1.2], [-1.2, 0]],
    box: [[-1.15, -0.62], [1.15, -0.62], [1.15, 0.62], [-1.15, 0.62]],
    star: star(5, 1.4, 0.62),
    cross: [[-0.4, -1.2], [0.4, -1.2], [0.4, -0.4], [1.2, -0.4], [1.2, 0.4], [0.4, 0.4], [0.4, 1.2], [-0.4, 1.2], [-0.4, 0.4], [-1.2, 0.4], [-1.2, -0.4], [-0.4, -0.4]],
    hex: ngon(6, 1.12, 0),
    schild: [[-1, -1.05], [1, -1.05], [1, 0.3], [0, 1.25], [-1, 0.3]]
  };
  // Fertigung Quadrat, Förderung Dreieck (bohrt nach unten), Strom Raute, Lager Kiste, Sonderbauten Stern, Bahnhof Schild
  const SHAPE = {prod: 'square', extract: 'tri', power: 'diamond', storage: 'box', special: 'star', station: 'schild', crate: 'hex', pod: 'cross', podx: 'cross', node: 'ring', well: 'ring', geyser: 'diamond'};
  const shapeOf = (cat) => SHAPE[cat] || 'circle';

  // Teilpfad für ein Symbol. closePath nur, wenn der Pfad danach auch einen Rand bekommt (close): Chrome und WebView2
  // brauchen für jedes closePath länger, je mehr Teilpfade schon im Pfad stehen. Bei Tausenden Symbolen wurde das Zeichnen
  // dadurch quadratisch langsam. fill() schließt offene Teilpfade ohnehin, das Bild bleibt gleich.
  function addShape(ctx, sh, x, y, r, close) {
    if (sh === 'circle' || sh === 'ring' || r < 1.4) {
      ctx.moveTo(x + r, y);
      ctx.arc(x, y, r, 0, TAU);
      return;
    }
    const p = POLY[sh];
    ctx.moveTo(x + p[0][0] * r, y + p[0][1] * r);
    for (let i = 1; i < p.length; i++) ctx.lineTo(x + p[i][0] * r, y + p[i][1] * r);
    if (close) ctx.closePath();
  }

  const NS = 'http://www.w3.org/2000/svg';
  function symbolSVG(cat, color) {
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '-6 -6 12 12');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    const sh = shapeOf(cat);
    let e;
    if (sh === 'circle' || sh === 'ring') {
      e = document.createElementNS(NS, 'circle');
      e.setAttribute('r', sh === 'ring' ? '3.6' : '4.4');
      if (sh === 'ring') { e.setAttribute('fill', 'none'); e.setAttribute('stroke', color); e.setAttribute('stroke-width', '1.9'); } else e.setAttribute('fill', color);
    } else {
      e = document.createElementNS(NS, 'polygon');
      e.setAttribute('points', POLY[sh].map(([x, y]) => (x * 4.3).toFixed(2) + ',' + (y * 4.3).toFixed(2)).join(' '));
      e.setAttribute('fill', color);
    }
    svg.append(e);
    return svg;
  }

  // ---------- Farben: einmal je Thema auslesen, nicht in jedem Bild ----------
  const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  const ALL = new Set();
  let PAL = null;
  function lum(c) {
    const m = /^#?([0-9a-f]{6})$/i.exec(c) || null;
    let r, g, b;
    if (m) { const n = parseInt(m[1], 16); r = n >> 16; g = (n >> 8) & 255; b = n & 255; } else {
      const q = /rgba?\(([^)]+)\)/.exec(c);
      if (!q) return 0.5;
      [r, g, b] = q[1].split(',').map(Number);
    }
    const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  }
  function pal() {
    if (PAL) return PAL;
    const o = {on: {}};
    ORDER.concat(['found'], LINES.map((l) => l[0])).forEach((c) => { o[c] = gwColor(c); o.on[c] = lum(o[c]) > 0.4 ? '#111' : '#fff'; });
    o.panel = css('--color-panel'); o.grid = css('--cds-chart-grid'); o.bg = css('--color-bg'); o.fg = css('--color-fg');
    o.muted = css('--color-fg-muted');
    const host = document.querySelector('.gw') || document.body;
    o.accent = getComputedStyle(host).getPropertyValue('--gw-accent').trim() || '#2a78b5';
    o.font = getComputedStyle(document.body).fontFamily;
    PAL = o;
    return o;
  }
  function paintSymbols() {
    document.querySelectorAll('.gw .sw.sym[data-c]').forEach((s) => { s.replaceChildren(symbolSVG(s.dataset.c, gwColor(s.dataset.c))); });
  }
  function themeChanged() {
    PAL = null;
    paintSymbols();
    ALL.forEach((st) => { st.mm = null; st.mi = null; if (st.refreshLegend) st.refreshLegend(); request(st); });
  }
  window.addEventListener('gw-theme', themeChanged);
  window.addEventListener('gw-isles', () => ALL.forEach((st) => request(st)));
  if (window.matchMedia) window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', themeChanged);

  function layersOn(sec) {
    const on = new Set();
    sec.querySelectorAll('.gw-layer').forEach((c) => { if (c.checked) on.add(c.value); });
    return on;
  }

  // Kurzname für die Beschriftung: Produkt statt „Smelter – Iron Ingot“
  function shortName(d) {
    if (d._s != null) return d._s;
    const l = String(d.label || '');
    const i = l.indexOf(' – ');
    d._s = (i >= 0 ? l.slice(i + 3) : l).replace(/^Alternate: /, '');
    return d._s;
  }

  // Aufbereitung je Spielstand. Sie hängt nur an den Daten, alle Karten (Karte, Logistik, …) teilen sie sich.
  const PREP = new WeakMap();
  let prepN = 0;
  function shared(P, L) {
    const old = PREP.get(P);
    if (old && old.L === L) return old;
    const s = {L, byCat: new Map(), lines: new Map()};
    P.forEach((d) => { if (!s.byCat.has(d.cat)) s.byCat.set(d.cat, []); s.byCat.get(d.cat).push(d); });
    // Linienstücke, die aneinander anschließen, zu Zügen verbinden: weniger Teilpfade, weniger Arbeit beim Zeichnen
    L.forEach((d) => {
      let arr = s.lines.get(d.cat);
      if (!arr) s.lines.set(d.cat, arr = []);
      const c = arr[arr.length - 1];
      if (c && c.p[c.p.length - 2] === d.x1 && c.p[c.p.length - 1] === d.y1) {
        c.p.push(d.x2, d.y2);
        c.z.push(d.z2 == null ? null : d.z2);
        c.b[0] = Math.min(c.b[0], d.x2); c.b[1] = Math.max(c.b[1], d.x2); c.b[2] = Math.min(c.b[2], d.y2); c.b[3] = Math.max(c.b[3], d.y2);
      } else {
        arr.push({p: [d.x1, d.y1, d.x2, d.y2], z: [d.z1 == null ? null : d.z1, d.z2 == null ? null : d.z2],
          b: [Math.min(d.x1, d.x2), Math.max(d.x1, d.x2), Math.min(d.y1, d.y2), Math.max(d.y1, d.y2)]});
      }
    });
    // Fundamente nach Deckkraft gruppieren; ohne Stockwerk-Filter je Zelle zusammengelegt (gleich viele Punkte wie früher)
    const F = s.byCat.get('found') || [];
    const flat = new Map();
    F.forEach((d) => { const k = d.x + '|' + d.y, e = flat.get(k); if (e) e.n += d.n; else flat.set(k, {x: d.x, y: d.y, n: d.n}); });
    s.found = d3.groups([...flat.values()], (d) => foundAlpha(d.n));
    s.found3 = F;
    const box = P.filter((d) => ['found', 'prod', 'extract', 'power', 'storage', 'special'].includes(d.cat));
    s.fab = box.length ? [d3.min(box, (d) => d.x), d3.max(box, (d) => d.x), d3.min(box, (d) => d.y), d3.max(box, (d) => d.y)] : null;
    // Suchbaum der zeigbaren Kartenobjekte; Zusatzpunkte einer Ansicht bekommen einen eigenen (retree)
    s.tree = d3.quadtree().x((d) => d.x).y((d) => d.y).addAll(P.filter((d) => d.label != null));
    // so viele Teile zeichnet die Karte als Fundamente und Linien (entscheidet über das Zwischenbild)
    s.statN = flat.size + L.length;
    PREP.set(P, s);
    return s;
  }

  function prepare(st) {
    const P = dash.data('mappoints').data, L = dash.data('maplines').data;
    const s = shared(P, L);
    st.P = P;
    st.L = L;
    st.mi = null;
    st.mm = null; // Färbemodi und Dichte werden neu vorberechnet
    st.byCat = s.byCat;
    st.lines = s.lines;
    st.found = s.found;
    st.found3 = s.found3;
    st.fab = s.fab;
    st.base = s.tree;
    st.statN = s.statN;
    st.prepN = ++prepN;
    st.sc = null;
    retree(st);
    const isl = dash.data('islands');
    st.isles = st.cfg.islands && isl.status === 'ok' && Array.isArray(isl.data) ? isl.data : [];
  }

  const foundAlpha = (n) => Math.round(Math.min(0.9, 0.35 + n / 30) * 10) / 10;

  // Zeigbare Punkte: Kartenobjekte (geteilter Baum) plus die Zusatzpunkte dieser Ansicht (Routenstopps, Inseln) im eigenen Baum
  function retree(st) {
    const extra = st.extra || [];
    st.xtree = extra.length ? d3.quadtree().x((d) => d.x).y((d) => d.y).addAll(extra) : null;
    st.tree = (st.P && st.base) || st.xtree || d3.quadtree();
  }

  function size(el, st) {
    const W = Math.max(280, el.clientWidth);
    const H = st.cfg && st.cfg.height ? st.cfg.height(W) : Math.max(360, Math.min(720, Math.round(W * 0.8)));
    const dpr = window.devicePixelRatio || 1;
    if (st.W !== W || st.H !== H || st.dpr !== dpr) {
      st.W = W; st.H = H; st.dpr = dpr;
      st.canvas.width = Math.round(W * dpr);
      st.canvas.height = Math.round(H * dpr);
      st.canvas.style.width = W + 'px';
      st.canvas.style.height = H + 'px';
      if (st.veil) { st.veil.width = st.canvas.width; st.veil.height = st.canvas.height; }
      // Grundmaßstab: ganze Welt passt hinein
      st.s = Math.min(W / (X1 - X0), H / (Y1 - Y0));
      st.ox = (W - (X1 - X0) * st.s) / 2;
      st.oy = (H - (Y1 - Y0) * st.s) / 2;
      return true;
    }
    return false;
  }

  // Bildschirm-Abbildung des aktuellen Ausschnitts: x_px = ax + ppm * x_m
  function view(st) {
    const t = st.t || d3.zoomIdentity;
    const ppm = st.s * t.k;
    return {k: t.k, ppm, ax: t.x + t.k * (st.ox - X0 * st.s), ay: t.y + t.k * (st.oy - Y0 * st.s)};
  }

  // Beschriftung mit Rand in Hintergrundfarbe; false, wenn kein Platz mehr war
  function label(ctx, C, taken, txt, x, y, font, color, align) {
    ctx.font = font;
    const w = ctx.measureText(txt).width;
    const x0 = align === 'left' ? x : x - w / 2;
    const box = [x0 - 3, y - 7, x0 + w + 3, y + 7];
    for (const b of taken) if (box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1]) return false;
    taken.push(box);
    ctx.textAlign = align || 'center';
    ctx.strokeStyle = C.bg;
    ctx.lineWidth = 3;
    ctx.lineJoin = 'round';
    ctx.strokeText(txt, x, y);
    ctx.fillStyle = color;
    ctx.fillText(txt, x, y);
    return true;
  }

  // Auswahlform als Pfad (Rechteck, Freihand, Insel-Umriss)
  function shapePath(ctx, o, sx, sy) {
    if (o.t === 'rect') {
      const [x0, x1, y0, y1] = o.b;
      ctx.rect(sx(x0), sy(y0), sx(x1) - sx(x0), sy(y1) - sy(y0));
      return;
    }
    const p = o.pts;
    if (!p || p.length < 2) return;
    ctx.moveTo(sx(p[0][0]), sy(p[0][1]));
    for (let i = 1; i < p.length; i++) ctx.lineTo(sx(p[i][0]), sy(p[i][1]));
    ctx.closePath();
  }
  function pip(p, x, y) {
    let c = false;
    for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
      const [xi, yi] = p[i], [xj, yj] = p[j];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c;
    }
    return c;
  }
  function bbox(o) {
    if (o.t === 'rect') return o.b.slice();
    if (!o.bb) {
      let a = Infinity, b = -Infinity, c = Infinity, d = -Infinity;
      o.pts.forEach(([x, y]) => { a = Math.min(a, x); b = Math.max(b, x); c = Math.min(c, y); d = Math.max(d, y); });
      Object.defineProperty(o, 'bb', {value: [a, b, c, d], enumerable: false, writable: true});
    }
    return o.bb.slice();
  }
  function inShape(o, x, y) {
    if (o.t === 'rect') return x >= o.b[0] && x <= o.b[1] && y >= o.b[2] && y <= o.b[3];
    const bb = o.bb || bbox(o);
    if (x < bb[0] || x > bb[1] || y < bb[2] || y > bb[3]) return false;
    return pip(o.pts, x, y);
  }

  function drawSelection(st, ctx, C, sx, sy) {
    const sel = st.cfg.selection;
    const ops = sel.ops();
    const draft = st.draft;
    const {W, H, dpr} = st;
    if (ops.length) {
      // Schleier über allem außerhalb der Auswahl, Schritt für Schritt wie die Auswahl selbst
      if (!st.veil) { st.veil = document.createElement('canvas'); st.veil.width = st.canvas.width; st.veil.height = st.canvas.height; }
      const v = st.veil.getContext('2d');
      v.setTransform(dpr, 0, 0, dpr, 0, 0);
      v.globalCompositeOperation = 'source-over';
      v.clearRect(0, 0, W, H);
      v.globalAlpha = 0.6;
      v.fillStyle = C.bg;
      v.fillRect(0, 0, W, H);
      ops.forEach((o) => {
        v.beginPath();
        shapePath(v, o, sx, sy);
        v.globalCompositeOperation = 'destination-out';
        v.globalAlpha = 1;
        v.fill();
        if (o.op === 'sub') {
          v.globalCompositeOperation = 'source-over';
          v.globalAlpha = 0.6;
          v.fill();
        }
      });
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(st.veil, 0, 0);
      ctx.restore();
      // Umrisse
      ctx.lineJoin = 'round';
      ops.forEach((o) => {
        ctx.beginPath();
        shapePath(ctx, o, sx, sy);
        ctx.strokeStyle = o.op === 'sub' ? C.muted : C.accent;
        ctx.lineWidth = o.op === 'sub' ? 1.5 : 2;
        ctx.setLineDash(o.op === 'sub' ? [5, 4] : []);
        ctx.stroke();
      });
      ctx.setLineDash([]);
      // Kennzahlen an der Auswahl
      const sum = sel.summary && sel.summary();
      const adds = ops.filter((o) => o.op === 'add');
      if (sum && adds.length) {
        const bb = adds.map(bbox).reduce((a, b) => [Math.min(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.max(a[3], b[3])]);
        ctx.font = '600 11px ' + C.font;
        const w = ctx.measureText(sum).width + 12;
        const x = Math.max(4, Math.min(sx(bb[0]), W - w - 4));
        const y = Math.max(st.cfg.tools ? 64 : 22, Math.min(sy(bb[2]) - 6, H - 4));
        ctx.fillStyle = C.accent;
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(x, y - 18, w, 18, 4); else ctx.rect(x, y - 18, w, 18);
        ctx.fill();
        ctx.fillStyle = '#fff';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(sum, x + 6, y - 9);
      }
    }
    if (draft) {
      ctx.beginPath();
      shapePath(ctx, draft, sx, sy);
      ctx.fillStyle = C.accent;
      ctx.globalAlpha = 0.1;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = draft.op === 'sub' ? C.muted : C.accent;
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
      if (draft.t === 'rect') {
        const b = draft.b;
        const txt = (draft.op === 'sub' ? '− ' : draft.op === 'add' ? '+ ' : '') + Math.round(b[1] - b[0]) + ' × ' + Math.round(b[3] - b[2]) + ' m';
        label(ctx, C, [], txt, sx(b[0]), sy(b[2]) - 10, '600 11px ' + C.font, C.fg, 'left');
      }
    }
  }

  const inFloor = (st, d) => d.z == null || (d.z >= st.zf[0] && d.z <= st.zf[1]);

  // Etagen im Ausschnitt: Höhen der Gebäude sortieren, Lücken über 3,9 m trennen Etagen
  function findFloors(st, v, far) {
    const sig = v.map((n) => Math.round(n)).join(',') + '|' + [...st.on].join('');
    if (st.floorSig === sig && !st.floorDirty) return;
    st.floorSig = sig;
    st.floorDirty = false;
    let list = [];
    if (!far) {
      const zs = [];
      FLOOR.forEach((cat) => {
        if (!st.on.has(cat)) return;
        for (const d of st.byCat.get(cat) || []) if (d.z != null && d.x >= v[0] && d.x <= v[1] && d.y >= v[2] && d.y <= v[3]) zs.push(d.z);
      });
      zs.sort((a, b) => a - b);
      let cur = null;
      zs.forEach((z) => {
        if (cur && z - cur.hi <= 3.9) { cur.hi = z; cur.n++; } else { cur = {lo: z, hi: z, n: 1}; list.push(cur); }
      });
      list = list.filter((f) => f.n >= 2);
      if (list.length > 9) list = list.slice().sort((a, b) => b.n - a.n).slice(0, 9).sort((a, b) => a.lo - b.lo);
    }
    st.floors = list;
    st.cfg.floors(list, st);
  }

  function ring(ctx, x, y, r, color, w) {
    ctx.strokeStyle = color;
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.stroke();
  }

  // Fundamente und Linien. Ändern sich beim Verschieben nicht, deshalb auch fürs Zwischenbild (statics).
  function paintStatic(st, ctx, C, mm, on, ppm, sx, sy, vx0, vx1, vy0, vy1) {
    const zf = st.zf;
    // Fundamente
    if (on.has('found')) {
      const sz = Math.max(1, 16 * ppm), h = sz / 2;
      ctx.fillStyle = C.found;
      if (mm) {
        // Farbmodus: je Farbstufe eigene Farbe; mit Etage außerhalb blass
        mm.found.forEach(([a, arr, bin]) => {
          ctx.fillStyle = mm.cols[bin];
          const outP = new Path2D();
          let anyOut = false;
          ctx.globalAlpha = a;
          ctx.beginPath();
          for (const d of arr) {
            if (d.x < vx0 || d.x > vx1 || d.y < vy0 || d.y > vy1) continue;
            if (zf && !(d.z == null || (d.z >= zf[0] - 5 && d.z <= zf[1] + 1))) { outP.rect(sx(d.x) - h, sy(d.y) - h, sz, sz); anyOut = true; } else ctx.rect(sx(d.x) - h, sy(d.y) - h, sz, sz);
          }
          ctx.fill();
          if (anyOut) { ctx.globalAlpha = GHOST * 0.6; ctx.fill(outP); }
        });
      } else if (!zf) {
        st.found.forEach(([a, arr]) => {
          ctx.globalAlpha = a;
          ctx.beginPath();
          for (const d of arr) if (d.x >= vx0 && d.x <= vx1 && d.y >= vy0 && d.y <= vy1) ctx.rect(sx(d.x) - h, sy(d.y) - h, sz, sz);
          ctx.fill();
        });
      } else {
        // Etage gewählt: Fundamente knapp darunter gehören dazu, alles andere nur blass
        const by = new Map(), ghost = [];
        for (const d of st.found3) {
          if (d.x < vx0 || d.x > vx1 || d.y < vy0 || d.y > vy1) continue;
          if (d.z >= zf[0] - 5 && d.z <= zf[1] + 1) { const a = foundAlpha(d.n); if (!by.has(a)) by.set(a, []); by.get(a).push(d); } else ghost.push(d);
        }
        ctx.globalAlpha = GHOST * 0.6;
        ctx.beginPath();
        ghost.forEach((d) => ctx.rect(sx(d.x) - h, sy(d.y) - h, sz, sz));
        ctx.fill();
        by.forEach((arr, a) => { ctx.globalAlpha = a; ctx.beginPath(); arr.forEach((d) => ctx.rect(sx(d.x) - h, sy(d.y) - h, sz, sz)); ctx.fill(); });
      }
      ctx.globalAlpha = 1;
    }
    // Linien, je Ebene ein Pfad; Züge ganz außerhalb fallen weg, Punkte enger als ein Pixel auch
    const roundCaps = ppm >= 1;
    ctx.lineCap = roundCaps ? 'round' : 'butt';
    ctx.lineJoin = roundCaps ? 'round' : 'miter';
    // Etage gewählt: jedes Stück einzeln zuordnen, außerhalb blass (gilt auch für die Farbmodi)
    const strokeTrains = (arr, split) => {
      if (split && zf) {
        const inP = new Path2D(), outP = new Path2D();
        for (const c of arr) {
          const b = c.b;
          if (b[1] < vx0 || b[0] > vx1 || b[3] < vy0 || b[2] > vy1) continue;
          const p = c.p;
          for (let i = 2, j = 1; i < p.length; i += 2, j++) {
            const za = c.z[j - 1], zb = c.z[j];
            const zm = za == null || zb == null ? null : (za + zb) / 2;
            const t = zm == null || (zm >= zf[0] - 2 && zm <= zf[1] + 3) ? inP : outP;
            t.moveTo(sx(p[i - 2]), sy(p[i - 1]));
            t.lineTo(sx(p[i]), sy(p[i + 1]));
          }
        }
        ctx.globalAlpha = GHOST;
        ctx.stroke(outP);
        ctx.globalAlpha = 1;
        ctx.stroke(inP);
        return;
      }
      ctx.beginPath();
      for (const c of arr) {
        const b = c.b;
        if (b[1] < vx0 || b[0] > vx1 || b[3] < vy0 || b[2] > vy1) continue;
        const p = c.p, n = p.length;
        let lx = sx(p[0]), ly = sy(p[1]);
        ctx.moveTo(lx, ly);
        for (let i = 2; i < n; i += 2) {
          const x = sx(p[i]), y = sy(p[i + 1]);
          if (i < n - 2 && Math.abs(x - lx) + Math.abs(y - ly) < 0.9) continue;
          ctx.lineTo(x, y);
          lx = x; ly = y;
        }
      }
      ctx.stroke();
    };
    LINES.forEach(([cat, w]) => {
      if (!on.has(cat)) return;
      ctx.lineWidth = w;
      const bl = mm && mm.lines.get(cat);
      if (bl) {
        bl.forEach((a, b) => { if (a.length) { ctx.strokeStyle = mm.cols[b]; strokeTrains(a, cat !== 'wire'); } });
        return;
      }
      const arr = st.lines.get(cat);
      if (!arr) return;
      ctx.strokeStyle = C[cat];
      strokeTrains(arr, cat !== 'wire');
    });
    ctx.lineJoin = 'miter';
  }

  // Ab vielen Fundamenten und Linienstücken zeichnet die Karte beides einmal in ein Zwischenbild mit Rand.
  // Beim Verschieben im selben Maßstab wird nur noch dieses Bild versetzt. Beim Zoomen (Maßstab ändert sich) wird direkt
  // gezeichnet; danach entsteht das Zwischenbild neu. In Ruhe liegt es auf ganzen Gerätepixeln; bis auf Rundung an Kantenpixeln ist das Bild
  // dasselbe wie direkt gezeichnet (tests/ui/kartecache.py).
  const CACHE_MIN = 10000;   // ab so vielen Teilen lohnt es sich
  const CACHE_PAD = 320;     // Rand in CSS-Pixeln; bei üblichen Skalierungen (100 bis 200 %) ganze Gerätepixel
  function statics(st, ctx, C, mm, on, ppm, sx, sy, vx0, vx1, vy0, vy1, W, H, dpr) {
    const zooming = st.busy && st.lastPpm !== ppm;
    st.lastPpm = ppm;
    if ((st.statN || 0) < CACHE_MIN) {
      st.sc = null;
      paintStatic(st, ctx, C, mm, on, ppm, sx, sy, vx0, vx1, vy0, vy1);
      return;
    }
    const key = [st.prepN, ppm, W, H, dpr, [...on].sort().join(), st.mode || '', st.zf ? st.zf.join() : '', JSON.stringify(C)].join('|');
    const ox = sx(0), oy = sy(0);   // wo der Weltursprung gerade auf dem Schirm liegt
    let sc = st.sc;
    if (sc && sc.key === key) {
      const x = ox - sc.ox - CACHE_PAD, y = oy - sc.oy - CACHE_PAD;
      if (x <= 0 && y <= 0 && x + sc.w >= W && y + sc.h >= H) {
        const rx = Math.round(x * dpr) / dpr, ry = Math.round(y * dpr) / dpr;
        // beim Ziehen auf ganze Gerätepixel gerundet (höchstens ein halbes Pixel daneben), in Ruhe nur, wenn es genau passt
        if (st.busy || (Math.abs(rx - x) < 1e-3 && Math.abs(ry - y) < 1e-3)) {
          ctx.drawImage(sc.canvas, rx, ry, sc.w, sc.h);
          return;
        }
      }
    }
    if (zooming) {
      paintStatic(st, ctx, C, mm, on, ppm, sx, sy, vx0, vx1, vy0, vy1);
      return;
    }
    const w = W + 2 * CACHE_PAD, h = H + 2 * CACHE_PAD;
    const cv = sc ? sc.canvas : document.createElement('canvas');
    const cw = Math.round(w * dpr), ch = Math.round(h * dpr);
    if (cv.width !== cw || cv.height !== ch) { cv.width = cw; cv.height = ch; }
    const c2 = cv.getContext('2d');
    c2.setTransform(dpr, 0, 0, dpr, 0, 0);
    c2.clearRect(0, 0, w, h);
    const pad = CACHE_PAD / ppm;
    paintStatic(st, c2, C, mm, on, ppm, (x) => sx(x) + CACHE_PAD, (y) => sy(y) + CACHE_PAD, vx0 - pad, vx1 + pad, vy0 - pad, vy1 + pad);
    st.sc = sc = {canvas: cv, key, ox, oy, w, h};
    ctx.drawImage(cv, -CACHE_PAD, -CACHE_PAD, w, h);
  }

  function draw(st) {
    const t0 = performance.now();
    const {ctx, W, H, dpr} = st;
    const {k, ppm, ax, ay} = view(st);
    const sx = (x) => ax + ppm * x, sy = (y) => ay + ppm * y;
    const mg = 24 / ppm;
    const vx0 = -ax / ppm - mg, vx1 = (W - ax) / ppm + mg, vy0 = -ay / ppm - mg, vy1 = (H - ay) / ppm + mg;
    const C = pal();
    const on = st.on;
    // Färbemodus (Höhe, Spieler): einmal je Spielstand vorberechnet, im Standard (Art) gar nicht
    const mm = st.mode && st.mode !== 'art' && window.gwMapModes ? gwMapModes.prep(st, st.mode) : null;
    const far = ppm < PPM_FAR;
    const calmNow = !st.busy;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.textBaseline = 'middle';
    // Weltfläche und Raster, nur sichtbare Linien
    ctx.fillStyle = C.panel;
    ctx.fillRect(sx(X0), sy(Y0), (X1 - X0) * ppm, (Y1 - Y0) * ppm);
    // eigenes Kartenbild (nur vom Rechner des Nutzers) als unterste Ebene
    if (window.gwMapBg && gwMapBg.draw(ctx, sx, sy, ppm, W, H) && lum(C.bg) < 0.2) {
      // dunkles Design: Bild abdunkeln, damit Linien und Punkte lesbar bleiben
      ctx.globalAlpha = 0.4;
      ctx.fillStyle = C.bg;
      ctx.fillRect(sx(X0), sy(Y0), (X1 - X0) * ppm, (Y1 - Y0) * ppm);
      ctx.globalAlpha = 1;
    }
    ctx.strokeStyle = C.grid;
    ctx.lineWidth = 0.5;
    ctx.beginPath();
    for (let gx = -3000; gx <= 4000; gx += 500) if (gx >= vx0 && gx <= vx1) { ctx.moveTo(sx(gx), sy(Math.max(Y0, vy0))); ctx.lineTo(sx(gx), sy(Math.min(Y1, vy1))); }
    for (let gy = -3500; gy <= 3500; gy += 500) if (gy >= vy0 && gy <= vy1) { ctx.moveTo(sx(Math.max(X0, vx0)), sy(gy)); ctx.lineTo(sx(Math.min(X1, vx1)), sy(gy)); }
    ctx.stroke();
    // Dichte als Wärmebild (fertig gerastert, hier nur ein drawImage)
    if (st.dens && window.gwMapModes) gwMapModes.drawDens(ctx, st, sx, sy, ppm, vx0, vx1, vy0, vy1);
    // Fundamente und Linien (bei großen Fabriken aus dem Zwischenbild)
    const zf = st.zf;
    statics(st, ctx, C, mm, on, ppm, sx, sy, vx0, vx1, vy0, vy1, W, H, dpr);
    // Inseln als Blasen (weit draußen)
    st.bubbles = [];
    const isleOn = far && st.isles && st.isles.length && (on.has('prod') || on.has('extract') || on.has('power'));
    if (isleOn) {
      ctx.fillStyle = C.accent;
      ctx.strokeStyle = C.accent;
      ctx.lineWidth = 1;
      st.isles.forEach((i) => {
        const r = Math.max(10, (i.r + 30) * ppm), x = sx(i.x), y = sy(i.y);
        if (x + r < 0 || y + r < 0 || x - r > W || y - r > H) return;
        st.bubbles.push({i, x, y, r});
        ctx.beginPath();
        ctx.arc(x, y, r, 0, TAU);
        ctx.globalAlpha = 0.07;
        ctx.fill();
        ctx.globalAlpha = 0.5;
        ctx.stroke();
      });
      ctx.globalAlpha = 1;
    }
    // Punkte und Symbole
    const rk = Math.sqrt(k);
    st.groups = [];
    const grouping = far && st.cfg.group !== false;
    ORDER.forEach((cat) => {
      if (!on.has(cat)) return;
      const arr = st.byCat.get(cat);
      if (!arr) return;
      const r = R[cat] * rk;
      const sh = shapeOf(cat);
      if (grouping && GROUP.has(cat)) { drawGroups(st, ctx, C, cat, arr, sx, sy, r, [vx0, vx1, vy0, vy1], calmNow); return; }
      const bins = mm && mm.cats.get(cat);
      if (bins) {
        const fl = zf && FLOOR.has(cat);
        if (fl) {
          ctx.beginPath();
          for (const d of arr) if (d.x >= vx0 && d.x <= vx1 && d.y >= vy0 && d.y <= vy1 && !inFloor(st, d)) addShape(ctx, sh, sx(d.x), sy(d.y), r);
          ctx.fillStyle = C[cat];
          ctx.globalAlpha = GHOST;
          ctx.fill();
          ctx.globalAlpha = 1;
        }
        bins.forEach((a, b) => {
          if (!a.length) return;
          ctx.beginPath();
          for (const d of a) if (d.x >= vx0 && d.x <= vx1 && d.y >= vy0 && d.y <= vy1 && (!fl || inFloor(st, d))) addShape(ctx, sh, sx(d.x), sy(d.y), r, r >= 4.5);
          ctx.fillStyle = mm.cols[b];
          ctx.fill();
          if (r >= 4.5) { ctx.strokeStyle = C.bg; ctx.lineWidth = 1; ctx.stroke(); }
        });
        return;
      }
      if (zf && FLOOR.has(cat)) {
        ctx.beginPath();
        for (const d of arr) if (d.x >= vx0 && d.x <= vx1 && d.y >= vy0 && d.y <= vy1 && !inFloor(st, d)) addShape(ctx, sh, sx(d.x), sy(d.y), r);
        ctx.fillStyle = C[cat];
        ctx.globalAlpha = GHOST;
        ctx.fill();
        ctx.globalAlpha = 1;
      }
      const edge = r >= 4.5 || cat === 'player' || cat === 'crate' || cat === 'station';   // bekommt unten einen Rand
      ctx.beginPath();
      for (const d of arr) if (d.x >= vx0 && d.x <= vx1 && d.y >= vy0 && d.y <= vy1 && (!zf || !FLOOR.has(cat) || inFloor(st, d))) addShape(ctx, sh, sx(d.x), sy(d.y), r, edge);
      if (sh === 'ring') {
        ctx.strokeStyle = C[cat];
        ctx.lineWidth = Math.max(1, r * 0.5);
        ctx.stroke();
      } else {
        ctx.fillStyle = C[cat];
        ctx.fill();
        if (edge) {
          ctx.strokeStyle = C.bg;
          ctx.lineWidth = 1;
          ctx.stroke();
        }
      }
    });
    if (st.cfg.nodes && window.gwNodes) gwNodes.draw(ctx, C, sx, sy, k, st, [vx0, vx1, vy0, vy1]);
    if (st.cfg.selection) drawSelection(st, ctx, C, sx, sy);
    if (st.cfg.overlay) {
      ctx.save();
      st.cfg.overlay(ctx, sx, sy, k, st);
      ctx.restore();
    }
    // Hervorhebungen: Tabellenzeile oder gleiche Maschinen
    const hl = st.cfg.selection && st.cfg.selection.hl ? st.cfg.selection.hl() : null;
    if (hl && hl.length) {
      ctx.strokeStyle = C.accent;
      ctx.lineWidth = 2;
      ctx.beginPath();
      const rr = Math.max(6, 3.2 * rk + 4);
      hl.forEach((d) => {
        const x = sx(d.x), y = sy(d.y);
        if (x < -10 || y < -10 || x > W + 10 || y > H + 10) return;
        ctx.moveTo(x + rr, y);
        ctx.arc(x, y, rr, 0, TAU);
      });
      ctx.stroke();
    }
    const taken = [];
    // Inselnamen
    if (st.bubbles.length) {
      const rank = (i) => (i.prod ? 1e6 : 0) + i.machines;
      st.bubbles.slice().sort((a, b) => rank(b.i) - rank(a.i)).forEach((b) => {
        const i = b.i;
        const own = window.gwIsles ? gwIsles.name(i) : '';
        if (!own && !i.prod && i.machines < 6) return;
        const big = i.machines >= 5 || !!own;
        const y = b.y - b.r - (big ? 21 : 8);
        if (label(ctx, C, taken, own || i.main, b.x, y, (i.prod || own ? '600 11.5px ' : '10.5px ') + C.font, i.prod || own ? C.fg : C.muted) && big) {
          label(ctx, C, taken, (own ? i.main + ' · ' : '') + i.machines + ' Maschinen', b.x, y + 14, '10.5px ' + C.font, C.muted);
        }
      });
    }
    // Spielernamen immer, Maschinennamen nah dran, sobald die Karte ruht
    if (on.has('player')) (st.byCat.get('player') || []).forEach((d) => {
      label(ctx, C, taken, String(d.label || '').replace(/^Spieler: /, ''), sx(d.x) + 9, sy(d.y) - 10, '600 11px ' + C.font, C.fg, 'left');
    });
    if (on.has('station') && ppm >= PPM_BAHN && calmNow && !(st === window.gwMainMap && window.gwSchienen && gwSchienen.offen())) (st.byCat.get('station') || []).forEach((d) => {
      const x = sx(d.x), y = sy(d.y), name = String(d.label || '').replace(/^Bahnhof:? ?/, '');
      if (name && x > -20 && y > -20 && x < W + 20 && y < H + 20) label(ctx, C, taken, name, x + R.station * rk + 5, y, '600 11px ' + C.font, C.fg, 'left');
    });
    if (st.cfg.names && ppm >= PPM_NAMES && calmNow) {
      const vis = [];
      for (const cat of ['power', 'extract', 'prod', 'storage', 'special']) {
        if (!on.has(cat)) continue;
        for (const d of st.byCat.get(cat) || []) {
          const x = sx(d.x), y = sy(d.y);
          if (x < -20 || y < -20 || x > W + 20 || y > H + 20) continue;
          if (zf && !inFloor(st, d)) continue;
          const r = R[cat] * rk * 1.15;
          taken.push([x - r, y - r, x + r, y + r]);
          if (MACH.has(cat) && vis.length < 260) vis.push([d, x, y + R[cat] * rk * 1.25 + 8]);
        }
      }
      vis.forEach(([d, x, y]) => label(ctx, C, taken, shortName(d), x, y, '10.5px ' + C.font, C.muted));
    }
    if (st.pin) ring(ctx, sx(st.pin.x), sy(st.pin.y), Math.max(8, 3.2 * rk + 6), C.fg, 2.5);
    if (st.hover) {
      const d = st.hover;
      ring(ctx, d.sx != null ? d.sx : sx(d.x), d.sy != null ? d.sy : sy(d.y), d.rr || Math.max(5, (d.r || R[d.cat] || 2) * rk + 3), C.fg, 2);
    }
    if (st.cfg.after) st.cfg.after(st);
    if (st.cfg.floors && calmNow) findFloors(st, [vx0 + mg, vx1 - mg, vy0 + mg, vy1 - mg], far);
    st.ms = performance.now() - t0;
  }

  // Sammelobjekte weit draußen: je Rasterzelle eine Blase mit Anzahl
  function drawGroups(st, ctx, C, cat, arr, sx, sy, r, v, calmNow) {
    const cells = new Map();
    for (const d of arr) {
      if (d.x < v[0] || d.x > v[1] || d.y < v[2] || d.y > v[3]) continue;
      const x = sx(d.x), y = sy(d.y);
      const key = (Math.floor(x / CELL) + 500) * 10000 + Math.floor(y / CELL) + 500;
      let e = cells.get(key);
      if (!e) cells.set(key, e = {cat, n: 0, x: 0, y: 0, b: [Infinity, -Infinity, Infinity, -Infinity]});
      e.n++; e.x += x; e.y += y;
      e.b[0] = Math.min(e.b[0], d.x); e.b[1] = Math.max(e.b[1], d.x); e.b[2] = Math.min(e.b[2], d.y); e.b[3] = Math.max(e.b[3], d.y);
    }
    const sh = shapeOf(cat);
    const big = [];
    ctx.beginPath();
    cells.forEach((e) => {
      e.x /= e.n; e.y /= e.n;
      e.rr = e.n > 2 ? Math.max(r + 2, 5.5 + 1.8 * Math.log2(e.n)) : e.n === 2 ? r + 1.2 : r;
      if (e.n > 1) big.push(e);
      if (sh === 'ring' && e.n === 1) return;
      ctx.moveTo(e.x + e.rr, e.y);
      ctx.arc(e.x, e.y, e.rr, 0, TAU);
    });
    ctx.fillStyle = C[cat];
    ctx.fill();
    if (sh === 'ring') {
      ctx.beginPath();
      cells.forEach((e) => { if (e.n === 1) { ctx.moveTo(e.x + r, e.y); ctx.arc(e.x, e.y, r, 0, TAU); } });
      ctx.strokeStyle = C[cat];
      ctx.lineWidth = Math.max(1, r * 0.5);
      ctx.stroke();
    }
    if (big.length) {
      ctx.beginPath();
      big.forEach((e) => { ctx.moveTo(e.x + e.rr, e.y); ctx.arc(e.x, e.y, e.rr, 0, TAU); });
      ctx.strokeStyle = C.bg;
      ctx.lineWidth = 1;
      ctx.stroke();
      if (calmNow) {
        ctx.font = '600 9.5px ' + C.font;
        ctx.textAlign = 'center';
        ctx.fillStyle = C.on[cat];
        big.forEach((e) => { if (e.n >= 3) ctx.fillText(e.n > 999 ? '999+' : String(e.n), e.x, e.y + 0.5); });
      }
    }
    big.forEach((e) => st.groups.push(e));
  }

  function request(st) {
    if (st.raf) return;
    st.raf = requestAnimationFrame(() => { st.raf = 0; if (st.W) draw(st); });
  }

  function boxT(st, box, pad) {
    const [x0, x1, y0, y1] = box;
    const px = (x) => st.ox + (x - X0) * st.s, py = (y) => st.oy + (y - Y0) * st.s;
    const bx0 = px(x0), bx1 = px(x1), by0 = py(y0), by1 = py(y1);
    const k = Math.max(1, Math.min(80, (pad || 0.88) * Math.min(st.W / Math.max(10, bx1 - bx0), st.H / Math.max(10, by1 - by0))));
    return d3.zoomIdentity.translate(st.W / 2 - k * (bx0 + bx1) / 2, st.H / 2 - k * (by0 + by1) / 2).scale(k);
  }
  function fabT(st) {
    return st.fab ? boxT(st, st.fab, 0.88) : d3.zoomIdentity;
  }

  // Bildschirm ↔ Welt (Meter)
  function toWorld(st, mx, my) {
    const v = view(st);
    return [(mx - v.ax) / v.ppm, (my - v.ay) / v.ppm];
  }

  const calm = () => (window.gwMotion ? gwMotion.calm() : window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  const fmtM = (v) => gwFmt(Math.round(v)) + ' m';
  function floorPanel(st, fl, list) {
    const zf = st.zf;
    if (!zf && list.length < 2) { fl.hidden = true; return; }
    fl.hidden = false;
    fl.replaceChildren();
    const hd = document.createElement('div');
    hd.className = 'hd';
    hd.append(document.createTextNode('Etagen'));
    if (zf) {
      const all = document.createElement('button');
      all.type = 'button';
      all.className = 'all';
      all.textContent = 'Alle';
      all.title = 'Alle Etagen zeigen';
      all.addEventListener('click', () => st.setFloor(null));
      hd.append(all);
    }
    fl.append(hd);
    const rangeOf = (f) => [f.lo - 1.5, f.hi + 1.5];
    const on = (f) => !!zf && zf[0] <= rangeOf(f)[0] + 0.01 && zf[1] >= rangeOf(f)[1] - 0.01;
    list.slice().reverse().forEach((f) => {
      const k = list.indexOf(f) + 1;
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'f';
      b.setAttribute('aria-pressed', String(on(f)));
      b.title = 'Ebene ' + k + ': ' + fmtM(f.lo) + (f.hi - f.lo > 1 ? ' bis ' + fmtM(f.hi) : '') + ', ' + f.n + ' Gebäude · Umschalt wählt mehrere';
      const t = document.createElement('span');
      t.textContent = fmtM(f.lo);
      const n = document.createElement('span');
      n.className = 'n';
      n.textContent = String(f.n);
      b.append(t, n);
      b.addEventListener('click', (ev) => {
        const r = rangeOf(f);
        if (ev.shiftKey && zf) st.setFloor([Math.min(zf[0], r[0]), Math.max(zf[1], r[1])]);
        else if (on(f) && zf[0] >= r[0] - 0.01 && zf[1] <= r[1] + 0.01) st.setFloor(null);
        else st.setFloor(r);
      });
      fl.append(b);
    });
    if (zf && !list.some(on)) {
      const p = document.createElement('div');
      p.className = 'cur';
      p.textContent = fmtM(zf[0] + 1.5) + ' – ' + fmtM(zf[1] - 1.5);
      fl.append(p);
    }
  }
  // Bild auf/ab: eine Etage höher oder tiefer
  document.addEventListener('keydown', (ev) => {
    if (ev.key !== 'PageUp' && ev.key !== 'PageDown') return;
    const st = window.gwMainMap, sec = document.getElementById('karte');
    if (!st || !st.setFloor || !sec || sec.hidden || ev.ctrlKey || ev.altKey || ev.metaKey) return;
    if (ev.target.closest && ev.target.closest('input, textarea, select, [contenteditable="true"]')) return;
    const list = st.floors || [];
    if (list.length < 2) return;
    ev.preventDefault();
    const mid = st.zf ? (st.zf[0] + st.zf[1]) / 2 : null;
    let i = mid == null ? (ev.key === 'PageUp' ? list.length - 1 : 0) : list.findIndex((f) => mid >= f.lo - 1.6 && mid <= f.hi + 1.6);
    if (mid != null) i = Math.max(0, Math.min(list.length - 1, (i < 0 ? 0 : i) + (ev.key === 'PageUp' ? 1 : -1)));
    st.setFloor([list[i].lo - 1.5, list[i].hi + 1.5]);
  });

  // Freihandlinie ausdünnen (Douglas-Peucker), damit gemerkte Bereiche klein bleiben
  function simplify(p, eps) {
    if (p.length < 4) return p;
    const keep = new Uint8Array(p.length);
    keep[0] = keep[p.length - 1] = 1;
    const stack = [[0, p.length - 1]];
    while (stack.length) {
      const [a, b] = stack.pop();
      const [ax, ay] = p[a], [bx, by] = p[b];
      const L = Math.hypot(bx - ax, by - ay) || 1;
      let md = -1, mi = -1;
      for (let i = a + 1; i < b; i++) {
        const d = Math.abs((bx - ax) * (ay - p[i][1]) - (ax - p[i][0]) * (by - ay)) / L;
        if (d > md) { md = d; mi = i; }
      }
      if (md > eps) { keep[mi] = 1; stack.push([a, mi], [mi, b]); }
    }
    return p.filter((_, i) => keep[i]);
  }

  // Eine Kartenansicht. cfg: layers() → Set, overlay(ctx, sx, sy, k), onPick(x, y, nächstes Objekt), height(W), label,
  // islands/names/group (Detailstufen), selection {ops, summary, hl}, tools {tool, how, onShape, onClick, onDbl},
  // describe(obj) → {title, sub}, after(st)
  // Gemeinsam für Karte und Planer: mittlere und rechte Taste gehören dem Verschieben
  window.gwGreif = {
    still(el) {
      el.addEventListener('mousedown', (ev) => { if (ev.button === 1) ev.preventDefault(); }, true);
      el.addEventListener('auxclick', (ev) => ev.preventDefault());
      el.addEventListener('contextmenu', (ev) => ev.preventDefault());
    },
    // für d3.zoom: Mausrad, mittlere und rechte Taste immer, links ohne Strg
    filter: (ev) => ev.type === 'wheel' || ev.button === 1 || ev.button === 2 || (!ev.ctrlKey && !ev.button),
    // Bereiche mit Rollbalken (Kompakt, Bauliste): sel innerhalb von root mit mittlerer oder rechter Taste ziehen, auf freier Fläche auch mit links
    rollen(root, sel) {
      let d = null, menu = false;
      const FEST = 'button, a, input, select, textarea, label, summary, [role=button], [data-item], [tabindex]';
      root.addEventListener('mousedown', (ev) => {
        menu = false;
        const box = ev.button <= 2 && ev.target.closest(sel);
        if (!box || (box.scrollWidth <= box.clientWidth + 1 && box.scrollHeight <= box.clientHeight + 1)) return;
        if (!ev.button) {
          const r = box.getBoundingClientRect();   // Rollbalken selbst nicht abfangen
          if (ev.target.closest(FEST) || ev.clientX > r.left + box.clientLeft + box.clientWidth || ev.clientY > r.top + box.clientTop + box.clientHeight) return;
        }
        ev.preventDefault();
        d = {box, b: ev.button, x: ev.clientX, y: ev.clientY, l: box.scrollLeft, t: box.scrollTop};
      });
      window.addEventListener('mousemove', (ev) => {
        if (!d) return;
        if (!ev.buttons) { d.box.classList.remove('gw-greift'); d = null; return; }
        const dx = ev.clientX - d.x, dy = ev.clientY - d.y;
        if (!d.zieht && Math.hypot(dx, dy) < 4) return;
        d.zieht = true;
        if (d.b === 2) menu = true;
        d.box.classList.add('gw-greift');
        d.box.scrollLeft = d.l - dx;
        d.box.scrollTop = d.t - dy;
      });
      window.addEventListener('mouseup', () => { if (d) { d.box.classList.remove('gw-greift'); d = null; } });
      // Browser-Menü nur nach dem Ziehen unterdrücken; ein einfacher Rechtsklick bleibt
      root.addEventListener('contextmenu', (ev) => { if (menu || (d && d.b === 2)) { ev.preventDefault(); menu = false; } });
    }
  };
  // Greifen: Zeiger „Hand zu“ beim Verschieben, kein Autoscroll beim Mausrad-Klick, kein Browser-Menü bei der rechten Taste
  function grips(st) {
    const box = st.canvas.parentElement;
    gwGreif.still(st.canvas);
    st.zoom.on('start.grip', (ev) => { if (ev.sourceEvent && ev.sourceEvent.type === 'mousedown') box.classList.add('gw-greift'); })
      .on('end.grip', () => box.classList.remove('gw-greift'));
  }
  function mount(el, cfg) {
    el.replaceChildren();
    const st = {cfg: cfg || {}, extra: []};
    st.canvas = document.createElement('canvas');
    st.canvas.setAttribute('role', 'img');
    st.canvas.setAttribute('aria-label', st.cfg.label || 'Karte der Welt');
    st.ctx = st.canvas.getContext('2d');
    st.tip = document.createElement('div');
    st.tip.className = 'tip';
    st.tip.style.display = 'none';
    el.append(st.canvas, st.tip);
    ALL.add(st);
    const settle = () => {
      st.busy = true;
      clearTimeout(st.idle);
      st.idle = setTimeout(() => { st.busy = false; request(st); }, 160);
    };
    st.zoom = d3.zoom().scaleExtent([0.8, 120]).on('zoom', (ev) => { st.t = ev.transform; if (ev.sourceEvent) st.moved = true; st.tip.style.display = 'none'; st.hover = null; settle(); request(st); });
    // Linke Taste zieht wie gehabt; mittlere und rechte Taste verschieben immer, auch mit Rechteck oder Lasso
    st.zoom.filter(gwGreif.filter);
    d3.select(st.canvas).call(st.zoom);
    grips(st);
    st.request = () => request(st);
    st.drawNow = () => draw(st);
    st.toScreen = (x, y) => { const v = view(st); return [v.ax + v.ppm * x, v.ay + v.ppm * y]; };
    st.toWorld = (mx, my) => toWorld(st, mx, my);
    st.ppm = () => view(st).ppm;
    // Rechter Rand für Karten über der Karte (Maschine, Knoten): links der offenen Ebenen-Leiste, sofern daneben Platz ist (w = Breite der Karte)
    st.rightEdge = (w) => {
      const stage = st.canvas.closest('.gw-kstage');
      const panel = stage && (stage.querySelector('.gw-mv-acc') || (stage.classList.contains('gw-kopen') && stage.querySelector('.gw-kpanel')));
      if (!panel) return st.W;
      const free = panel.getBoundingClientRect().left - st.canvas.getBoundingClientRect().left;
      return free >= w + 16 ? Math.min(st.W, free) : st.W;
    };
    st.setExtra = (arr) => { st.extra = arr || []; retree(st); request(st); };
    // user: vom Nutzer gewählt, dann bleibt der Ausschnitt auch beim nächsten Autosave
    st.fit = (box, pad, still, user) => {
      if (!st.W) return;
      st.moved = !!user;
      const target = box ? boxT(st, box, pad) : fabT(st);
      const sel = d3.select(st.canvas);
      (still || calm() ? sel : sel.transition().duration(500)).call(st.zoom.transform, target);
    };
    const near = (wx, wy, px) => {
      if (!st.tree) return null;
      const ppm = view(st).ppm;
      const radius = px / ppm;
      const grouped = (st.groups && st.groups.length) ? new Set(st.groups.map((g) => g.cat)) : null;
      let best = null;
      let bd = radius;
      const look = (node, x0, y0, x1, y1) => {
        if (!node.length) {
          let d = node;
          do {
            const p = d.data;
            if ((p.always || st.on.has(p.cat)) && !(grouped && grouped.has(p.cat)) && !(st.zf && (FLOOR.has(p.cat) || p.cat === 'found') && p.z != null && !(p.z >= st.zf[0] - (p.cat === 'found' ? 5 : 0) && p.z <= st.zf[1] + (p.cat === 'found' ? 1 : 0)))) {
              const dist = Math.hypot(p.x - wx, p.y - wy) - (p.always ? 4 / ppm : 0);
              if (dist < bd) { bd = dist; best = p; }
            }
          } while ((d = d.next));
        }
        return x0 > wx + radius || x1 < wx - radius || y0 > wy + radius || y1 < wy - radius;
      };
      st.tree.visit(look);
      if (st.xtree && st.xtree !== st.tree) st.xtree.visit(look);
      return best;
    };
    st.near = near;
    // Was liegt unter dem Zeiger? Gruppen zuerst, dann Objekte, dann Inselblasen
    const hit = (mx, my, px) => {
      for (const g of st.groups || []) if (Math.hypot(g.x - mx, g.y - my) <= g.rr + 3) return {group: g};
      const [wx, wy] = toWorld(st, mx, my);
      const obj = near(wx, wy, px);
      let bi = null;
      for (const b of st.bubbles || []) { const d = Math.hypot(b.x - mx, b.y - my); if (d <= b.r && (!bi || d < bi.d)) bi = {b, d}; }
      // weit draußen ist ein Gebäude nur ein Pixel: in einer Inselblase zählt dann die Insel
      if (obj && !(bi && (MACH.has(obj.cat) || obj.cat === 'found' || obj.cat === 'storage'))) return {obj, wx, wy};
      if (bi) return {isle: bi.b, wx, wy};
      return {wx, wy};
    };
    st.hit = hit;
    const at = (ev) => { const r = st.canvas.getBoundingClientRect(); return [ev.clientX - r.left, ev.clientY - r.top]; };
    const NAMES = {slug: 'Power Slugs', mercer: 'Mercer-Sphären', sloop: 'Somersloops'};
    const showTip = (mx, my, title, sub) => {
      st.tip.style.display = '';
      st.tip.style.left = Math.max(0, Math.min(mx + 12, st.rightEdge(270) - 270)) + 'px';
      st.tip.style.top = Math.min(my + 12, st.H - 60) + 'px';
      st.tip.replaceChildren();
      const a = document.createElement('div');
      a.textContent = title;
      const b = document.createElement('div');
      b.className = 't2';
      b.textContent = sub;
      st.tip.append(a, b);
    };
    const hideTip = () => { st.tip.style.display = 'none'; };
    st.hideTip = hideTip;
    st.canvas.addEventListener('pointermove', (ev) => {
      if (!st.tree || ev.buttons || st.drag) return;
      const [mx, my] = at(ev);
      const h = hit(mx, my, 10);
      let hov = null;
      if (h.group) {
        const g = h.group;
        hov = {sx: g.x, sy: g.y, rr: g.rr + 3, key: g};
        showTip(mx, my, g.n + ' ' + (NAMES[g.cat] || g.cat), 'Klick zoomt hinein');
      } else if (h.obj) {
        const o = h.obj;
        hov = o;
        const d = st.cfg.describe && st.cfg.describe(o);
        const who = st.mode === 'spieler' && window.gwMapModes ? gwMapModes.who(st, o) : '';
        showTip(mx, my, (d && d.title) || o.label, ((d && d.sub) || o.sub || ('X ' + gwFmt(o.x) + ' m · Y ' + gwFmt(o.y) + ' m' + (o.z != null ? ' · Höhe ' + gwFmt(o.z) + ' m' : ''))) + who);
      } else if (h.isle) {
        const i = h.isle.i;
        hov = {sx: h.isle.x, sy: h.isle.y, rr: h.isle.r + 2, key: i};
        const parts = [i.prod && i.prod + ' Fertigung', i.extract && i.extract + ' Förderung', i.power && i.power + ' Kraftwerke'].filter(Boolean).join(', ');
        showTip(mx, my, window.gwIsles ? gwIsles.label(i) : 'Insel ' + i.id + ' · ' + i.main, parts + (st.cfg.tools ? ' · Doppelklick wählt' : ''));
      } else hideTip();
      const same = hov && st.hover && (hov === st.hover || (hov.key && hov.key === st.hover.key));
      if (!same && (hov || st.hover)) { st.hover = hov; request(st); }
      const tool = st.cfg.tools ? st.cfg.tools.tool() : 'pan';
      st.canvas.style.cursor = st.cfg.onPick ? (hov && hov.always ? 'pointer' : 'crosshair')
        : (tool === 'pan' || tool === 'island') && (h.group || h.isle || (h.obj && MACH.has(h.obj.cat))) ? 'pointer' : '';
    });
    st.canvas.addEventListener('pointerleave', () => { hideTip(); if (st.hover) { st.hover = null; request(st); } });
    // Klick ohne Ziehen: d3-zoom unterdrückt den Klick nach dem Verschieben
    st.canvas.addEventListener('click', (ev) => {
      if (st.justDrew || st.space) { st.justDrew = false; return; }
      const [mx, my] = at(ev);
      if (st.cfg.onPick) {
        const [wx, wy] = toWorld(st, mx, my);
        st.cfg.onPick(Math.round(wx), Math.round(wy), near(wx, wy, 12));
        return;
      }
      const h = hit(mx, my, 12);
      if (h.group && !ev.ctrlKey && !ev.metaKey && (!st.cfg.tools || st.cfg.tools.tool() === 'pan')) {
        const b = h.group.b, pad = 40;
        st.fit([b[0] - pad, b[1] + pad, b[2] - pad, b[3] + pad], 0.8, false, true);
        return;
      }
      if (st.cfg.tools) st.cfg.tools.onClick(h, ev);
    });
    if (st.cfg.tools) {
      const T = st.cfg.tools;
      const how = (ev) => (ev.altKey ? 'sub' : ev.shiftKey ? 'add' : T.how());
      // Ziehen verschiebt mit Hand und Insel-Werkzeug; Rechteck und Lasso zeichnen stattdessen
      // Mausrad gedrückt, rechte Taste oder Leertaste verschieben immer; Strg zieht mit jedem Werkzeug ein Rechteck
      st.zoom.filter((ev) => ev.type === 'wheel' || ev.button === 1 || ev.button === 2 || (!ev.button
        && (st.space || ((T.tool() === 'pan' || T.tool() === 'island') && !ev.shiftKey && !ev.altKey && !ev.ctrlKey && !ev.metaKey))));
      // Doppelklick auf eine Insel wählt sie aus, sonst zoomt d3 wie gewohnt hinein
      el.addEventListener('dblclick', (ev) => {
        if (ev.target !== st.canvas || T.tool() !== 'pan') return;
        const [mx, my] = at(ev);
        if (T.onDbl(hit(mx, my, 40), ev)) { ev.stopPropagation(); ev.preventDefault(); }
      }, true);
      st.canvas.addEventListener('pointerdown', (ev) => {
        if (ev.button !== 0 || !st.P || st.space) return;
        const tool = T.tool();
        const shape = ev.ctrlKey || ev.metaKey ? 'rect' : tool === 'rect' || tool === 'lasso' ? tool : (ev.shiftKey || ev.altKey) ? 'rect' : null;
        if (!shape) return;
        const [mx, my] = at(ev);
        const a = toWorld(st, mx, my);
        st.drag = {shape, how: how(ev), a, sx: mx, sy: my, last: [mx, my], pts: [a]};
        st.canvas.setPointerCapture(ev.pointerId);
        hideTip();
        ev.preventDefault();
      });
      st.canvas.addEventListener('pointermove', (ev) => {
        const d = st.drag;
        if (!d) return;
        const [mx, my] = at(ev);
        const b = toWorld(st, mx, my);
        if (d.shape === 'rect') {
          st.draft = {t: 'rect', op: d.how, b: [Math.min(d.a[0], b[0]), Math.max(d.a[0], b[0]), Math.min(d.a[1], b[1]), Math.max(d.a[1], b[1])]};
        } else if (Math.hypot(mx - d.last[0], my - d.last[1]) >= 4) {
          d.last = [mx, my];
          d.pts.push(b);
          st.draft = {t: 'poly', op: d.how, pts: d.pts};
        }
        request(st);
      });
      const end = (ev) => {
        const d = st.drag;
        if (!d) return;
        st.drag = null;
        const draft = st.draft;
        st.draft = null;
        const [mx, my] = at(ev);
        if (Math.hypot(mx - d.sx, my - d.sy) > 6 && draft) {
          st.justDrew = true;
          setTimeout(() => { st.justDrew = false; }, 0);
          if (draft.t === 'rect') T.onShape({t: 'rect', b: draft.b.map(Math.round)}, d.how);
          else if (draft.pts.length >= 3) T.onShape({t: 'poly', pts: simplify(draft.pts, 2.5 / view(st).ppm).map(([x, y]) => [Math.round(x), Math.round(y)])}, d.how);
        }
        request(st);
      };
      st.canvas.addEventListener('pointerup', end);
      st.canvas.addEventListener('pointercancel', end);
      // Esc bricht eine angefangene Form ab
      st.cancelDraw = () => { if (!st.drag) return false; st.drag = null; st.draft = null; st.justDrew = true; request(st); return true; };
    }
    if (st.cfg.bahn) bahnSchalter(el, st);
    if ('ResizeObserver' in window) {
      // Größe geändert (Fenster, geteilte Ansicht, Trenner): unbewegte Karte neu einpassen, sonst Bildmitte und Maßstab beibehalten
      st.ro = new ResizeObserver(() => {
        if (!el.clientWidth || !st.P) return;
        const had = st.W ? view(st) : null, W0 = st.W, H0 = st.H;
        if (!size(el, st)) return;
        st.t = st.t || d3.zoomIdentity;
        if (had && !st.moved) st.fit(null, null, true);
        else if (had) {
          const cx = (W0 / 2 - had.ax) / had.ppm, cy = (H0 / 2 - had.ay) / had.ppm;
          const k = Math.min(120, Math.max(0.8, had.ppm / st.s)), ppm = st.s * k;
          const t = d3.zoomIdentity.translate(st.W / 2 - ppm * cx - k * (st.ox - X0 * st.s), st.H / 2 - ppm * cy - k * (st.oy - Y0 * st.s)).scale(k);
          d3.select(st.canvas).call(st.zoom.transform, t);
        }
        request(st);
      });
      st.ro.observe(el);
    }
    return st;
  }

  // Neue Daten oder Größe: true, wenn die Kartendaten neu sind
  function update(el, st) {
    if (!gwReady(el, 'mappoints', 'maplines')) { st.P = null; return false; }
    const fresh = st.P !== dash.data('mappoints').data || st.L !== dash.data('maplines').data;
    size(el, st);
    st.on = layersOf(st);
    let kept = false;
    if (fresh) {
      const had = !!st.tree;
      prepare(st);
      // neuer Autosave: selbst gewählten Ausschnitt behalten
      kept = had && !!st.moved && !!st.t;
      if (!kept) st.t = st.cfg.start ? st.cfg.start(st) || fabT(st) : fabT(st);
      d3.select(st.canvas).call(st.zoom.transform, st.t);
    } else if (st.cfg.islands) {
      const isl = dash.data('islands');
      st.isles = isl.status === 'ok' && Array.isArray(isl.data) ? isl.data : [];
    }
    if (st.bahn) st.bahn.hidden = !(st.byCat && st.byCat.has('station'));
    request(st);
    // true heißt für die Ansichten: neu einpassen
    return fresh && !kept;
  }

  // Bahnhöfe auf den kleinen Karten (Logistik, Ausbau): ein gemeinsamer Schalter unten links in jeder Karte.
  // Die große Karte hat ihre eigene Ebene; beides wird getrennt gemerkt.
  const BKEY = 'gw-bahnhof-v1', BAHN = {gross: true, klein: true};
  try { const o = JSON.parse(localStorage.getItem(BKEY) || '{}') || {}; Object.keys(BAHN).forEach((k) => { if (typeof o[k] === 'boolean') BAHN[k] = o[k]; }); } catch (e) { /* Standard: an */ }
  const setBahn = (k, on) => { BAHN[k] = on; try { localStorage.setItem(BKEY, JSON.stringify(BAHN)); } catch (e) { /* egal */ } };
  function layersOf(st) {
    const on = st.cfg.layers();
    return st.bahn && BAHN.klein ? new Set([...on, 'station']) : on;
  }
  function bahnSchalter(el, st) {
    const l = document.createElement('label'), cb = document.createElement('input'), sw = document.createElement('span');
    l.className = 'gw-bhfan';
    l.hidden = true;
    cb.type = 'checkbox';
    cb.checked = BAHN.klein;
    cb.addEventListener('change', () => {
      setBahn('klein', cb.checked);
      ALL.forEach((s) => { if (!s.bahn) return; s.bahn.querySelector('input').checked = BAHN.klein; if (s.on) { s.on = layersOf(s); request(s); } });
    });
    sw.className = 'sw sym';
    sw.dataset.c = 'station';
    sw.append(symbolSVG('station', gwColor('station')));
    l.append(cb, sw, document.createTextNode('Bahnhöfe'));
    el.append(l);
    st.bahn = l;
  }

  window.gwMap = {redraw: () => ALL.forEach((st) => request(st)), mount, update, unmount: (el, st) => { if (st.ro) st.ro.disconnect(); ALL.delete(st); }, fabT, X0, X1, Y0, Y1, symbolSVG, shapePath, inShape, bbox, pip, simplify};

  // Ebenen-Vorlagen über der Legende
  const PRESETS = {
    fabrik: ['prod', 'extract', 'power', 'storage', 'special', 'found', 'belt', 'pipe', 'player'],
    logistik: ['prod', 'extract', 'power', 'storage', 'special', 'belt', 'pipe', 'tube', 'rail', 'station', 'wire', 'player'],
    erkunden: ['special', 'player', 'crate', 'sloop', 'mercer', 'slug', 'pod', 'podx', 'node', 'well', 'geyser', 'found']
  };

  dash.draw('map', {
    mount: (el) => {
      const sec = el.closest('section') || document;
      paintSymbols();
      const A = () => window.gwArea || null;
      const bcb = sec.querySelector('.gw-layer[value=station]');
      if (bcb) { bcb.checked = BAHN.gross; bcb.addEventListener('change', () => setBahn('gross', bcb.checked)); }
      const st = mount(el, {layers: () => layersOn(sec), label: 'Karte der Welt mit Fabrikgebäuden, Förderbändern, Spielern und Sammelobjekten',
        islands: true, names: true, nodes: true,
        overlay: (ctx, sx, sy) => { if (window.gwSchienen) gwSchienen.draw(ctx, sx, sy); },
        // Höhe gibt das Stylesheet vor (#karte-svg), die Zeichenfläche folgt dem Rahmen
        height: () => Math.max(300, el.clientHeight || 0) || 480,
        selection: {ops: () => (A() ? A().ops() : []), summary: () => (A() ? A().summary() : ''), hl: () => (A() ? A().hl() : null)},
        tools: {tool: () => (A() ? A().tool() : 'pan'), how: () => (A() ? A().how() : 'new'),
          onShape: (s, how) => A() && A().commit(s, how),
          onClick: (h, ev) => A() && A().click(h, ev),
          onDbl: (h, ev) => !!(A() && A().dbl(h, ev))},
        describe: (o) => (A() ? A().describe(o) : null),
        after: (s) => { if (A()) A().after(s); if (window.gwNodes) gwNodes.after(s); }});
      window.gwMainMap = st;
      // Leiste „Ebenen“: Zustand merken, Standard zu
      const pbtn = sec.querySelector('#gw-kpbtn'), pan = sec.querySelector('#gw-kpanel'), stage = sec.querySelector('#gw-kstage');
      if (pbtn && pan) {
        const PK = 'gw-kpanel-v1';
        const setPanel = (on, keep) => {
          pbtn.setAttribute('aria-expanded', String(on));
          pbtn.classList.toggle('on', on);
          if (stage) stage.classList.toggle('gw-kopen', on);
          if (!keep) { try { localStorage.setItem(PK, JSON.stringify({open: on})); } catch (e) { /* egal */ } }
        };
        let was = false;
        try { was = !!(JSON.parse(localStorage.getItem(PK) || '{}').open); } catch (e) { /* kaputt: zu */ }
        setPanel(was, true);
        pbtn.addEventListener('click', () => setPanel(!(stage && stage.classList.contains('gw-kopen'))));
        pan.addEventListener('keydown', (e) => { if (e.key === 'Escape') { setPanel(false); pbtn.focus(); } });
      }
      if (window.gwNodes) gwNodes.wire(st);
      if (window.gwMapModes) gwMapModes.wire(st, sec);
      if (A()) A().attach(el, st);
      if (window.gwSchienen) gwSchienen.attach(el, st);
      // Stockwerk-Filter: Etagen im Ausschnitt, oben rechts in der Karte
      const fl = document.createElement('div');
      fl.className = 'gw-floors';
      fl.hidden = true;
      fl.setAttribute('role', 'group');
      fl.setAttribute('aria-label', 'Etagen');
      el.append(fl);
      st.cfg.floors = (list) => floorPanel(st, fl, list);
      st.setFloor = (range) => { st.zf = range; request(st); floorPanel(st, fl, st.floors || []); };
      const markPreset = () => {
        const on = layersOn(sec);
        sec.querySelectorAll('[data-preset]').forEach((b) => {
          const all = b.dataset.preset === 'alles';
          const want = PRESETS[b.dataset.preset];
          const hit = all ? [...sec.querySelectorAll('.gw-layer')].every((c) => c.checked) : !!want && want.length === on.size && want.every((c) => on.has(c));
          b.setAttribute('aria-pressed', String(hit));
          b.classList.toggle('on', hit);
        });
      };
      // Gruppen-Häkchen: an, aus oder teilweise (Strich)
      const groups = [...sec.querySelectorAll('.gw-lgrp')];
      const markGroups = () => groups.forEach((g) => {
        const cs = [...g.querySelectorAll('.gw-layer')], n = cs.filter((c) => c.checked).length, all = g.querySelector('.gw-lgall');
        if (!all) return;
        all.checked = n === cs.length;
        all.indeterminate = n > 0 && n < cs.length;
      });
      const onLayer = () => { st.on = layersOn(sec); request(st); markPreset(); markGroups(); };
      groups.forEach((g) => {
        const all = g.querySelector('.gw-lgall');
        if (all) all.addEventListener('change', () => { g.querySelectorAll('.gw-layer').forEach((c) => { c.checked = all.checked; }); if (bcb && g.contains(bcb)) setBahn('gross', bcb.checked); onLayer(); });
      });
      markGroups();
      sec.querySelectorAll('.gw-layer').forEach((c) => c.addEventListener('change', onLayer));
      sec.querySelectorAll('[data-preset]').forEach((b) => b.addEventListener('click', () => {
        const want = PRESETS[b.dataset.preset];
        sec.querySelectorAll('.gw-layer').forEach((c) => { c.checked = b.dataset.preset === 'alles' || want.includes(c.value); });
        onLayer();
      }));
      markPreset();
      sec.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => {
        if (b.dataset.view === 'welt') {
          st.moved = false;
          const sel = d3.select(st.canvas);
          (calm() ? sel : sel.transition().duration(500)).call(st.zoom.transform, d3.zoomIdentity);
        } else st.fit();
      }));
      return st;
    },
    update: (el, st) => { update(el, st); if (st.refreshLegend) st.refreshLegend(); },
    unmount: gwMap.unmount
  });
})();
