// Karte der Welt auf Canvas: alle Ebenen gebündelt je Farbe gezeichnet, flüssig auch mit tausenden Objekten.
(function () {
  const R = {node: 1.4, slug: 1.6, mercer: 2.2, sloop: 2.8, prod: 2.4, extract: 2.6, power: 3, storage: 2.4, special: 3.6, crate: 3.4, player: 5};
  const ORDER = ['node', 'prod', 'extract', 'power', 'storage', 'special', 'slug', 'mercer', 'sloop', 'crate', 'player'];
  const LINES = [['wire', 0.6], ['rail', 1.6], ['pipe', 1.2], ['belt', 1.4], ['tube', 1.2]];
  const X0 = -3400, X1 = 4400, Y0 = -3900, Y1 = 3900;
  const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();

  function layersOn(sec) {
    const on = new Set();
    sec.querySelectorAll('.gw-layer').forEach((c) => { if (c.checked) on.add(c.value); });
    return on;
  }

  function prepare(st) {
    const P = dash.data('mappoints').data, L = dash.data('maplines').data;
    st.P = P;
    st.L = L;
    st.byCat = new Map();
    P.forEach((d) => { if (!st.byCat.has(d.cat)) st.byCat.set(d.cat, []); st.byCat.get(d.cat).push(d); });
    st.lines = new Map();
    L.forEach((d) => { if (!st.lines.has(d.cat)) st.lines.set(d.cat, []); st.lines.get(d.cat).push(d); });
    // Fundamente nach Deckkraft gruppieren
    st.found = d3.groups(st.byCat.get('found') || [], (d) => Math.round(Math.min(0.9, 0.35 + d.n / 30) * 10) / 10);
    retree(st);
    const box = P.filter((d) => ['found', 'prod', 'extract', 'power', 'storage', 'special'].includes(d.cat));
    st.fab = box.length ? [d3.min(box, (d) => d.x), d3.max(box, (d) => d.x), d3.min(box, (d) => d.y), d3.max(box, (d) => d.y)] : null;
  }

  // Zeigbare Punkte: Kartenobjekte plus die Zusatzpunkte einer Ansicht (Routenstopps, Inseln)
  function retree(st) {
    const extra = st.extra || [];
    st.tree = d3.quadtree().x((d) => d.x).y((d) => d.y)
      .addAll(st.P ? st.P.filter((d) => d.label != null).concat(extra) : extra);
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
      // Grundmaßstab: ganze Welt passt hinein
      st.s = Math.min(W / (X1 - X0), H / (Y1 - Y0));
      st.ox = (W - (X1 - X0) * st.s) / 2;
      st.oy = (H - (Y1 - Y0) * st.s) / 2;
      return true;
    }
    return false;
  }

  function draw(st) {
    const {ctx, W, H, dpr, s, ox, oy} = st;
    const t = st.t || d3.zoomIdentity;
    const k = t.k;
    const sx = (x) => t.x + k * (ox + (x - X0) * s);
    const sy = (y) => t.y + k * (oy + (y - Y0) * s);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const on = st.on;
    // Weltfläche und Raster
    ctx.fillStyle = css('--color-panel');
    ctx.fillRect(sx(X0), sy(Y0), (X1 - X0) * s * k, (Y1 - Y0) * s * k);
    ctx.strokeStyle = css('--cds-chart-grid');
    ctx.lineWidth = 0.5;
    ctx.beginPath();
    for (let gx = -3000; gx <= 4000; gx += 500) { ctx.moveTo(sx(gx), sy(Y0)); ctx.lineTo(sx(gx), sy(Y1)); }
    for (let gy = -3500; gy <= 3500; gy += 500) { ctx.moveTo(sx(X0), sy(gy)); ctx.lineTo(sx(X1), sy(gy)); }
    ctx.stroke();
    // Fundamente
    if (on.has('found')) {
      const sz = Math.max(1, 16 * s * k);
      ctx.fillStyle = gwColor('found');
      st.found.forEach(([a, arr]) => {
        ctx.globalAlpha = a;
        ctx.beginPath();
        arr.forEach((d) => ctx.rect(sx(d.x) - sz / 2, sy(d.y) - sz / 2, sz, sz));
        ctx.fill();
      });
      ctx.globalAlpha = 1;
    }
    // Linien, je Ebene ein Pfad
    ctx.lineCap = 'round';
    LINES.forEach(([cat, w]) => {
      if (!on.has(cat)) return;
      const arr = st.lines.get(cat);
      if (!arr) return;
      ctx.strokeStyle = gwColor(cat);
      ctx.lineWidth = w;
      ctx.beginPath();
      arr.forEach((d) => { ctx.moveTo(sx(d.x1), sy(d.y1)); ctx.lineTo(sx(d.x2), sy(d.y2)); });
      ctx.stroke();
    });
    // Punkte
    const rk = Math.sqrt(k);
    ORDER.forEach((cat) => {
      if (!on.has(cat)) return;
      const arr = st.byCat.get(cat);
      if (!arr) return;
      const r = R[cat] * rk;
      ctx.fillStyle = gwColor(cat);
      ctx.beginPath();
      arr.forEach((d) => {
        const x = sx(d.x), y = sy(d.y);
        if (x < -10 || y < -10 || x > W + 10 || y > H + 10) return;
        ctx.moveTo(x + r, y);
        ctx.arc(x, y, r, 0, Math.PI * 2);
      });
      ctx.fill();
      if (cat === 'player' || cat === 'crate') {
        ctx.strokeStyle = css('--color-bg');
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    });
    if (st.cfg && st.cfg.overlay) {
      ctx.save();
      st.cfg.overlay(ctx, sx, sy, k, st);
      ctx.restore();
    }
    // hervorgehoben
    if (st.hover) {
      const d = st.hover;
      ctx.strokeStyle = css('--color-fg');
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(sx(d.x), sy(d.y), Math.max(5, (d.r || R[d.cat] || 2) * rk + 3), 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  function request(st) {
    if (st.raf) return;
    st.raf = requestAnimationFrame(() => { st.raf = 0; draw(st); });
  }

  function fabT(st) {
    if (!st.fab) return d3.zoomIdentity;
    const [x0, x1, y0, y1] = st.fab;
    const px = (x) => st.ox + (x - X0) * st.s, py = (y) => st.oy + (y - Y0) * st.s;
    const bx0 = px(x0), bx1 = px(x1), by0 = py(y0), by1 = py(y1);
    const k = Math.max(1, Math.min(80, 0.88 * Math.min(st.W / Math.max(10, bx1 - bx0), st.H / Math.max(10, by1 - by0))));
    return d3.zoomIdentity.translate(st.W / 2 - k * (bx0 + bx1) / 2, st.H / 2 - k * (by0 + by1) / 2).scale(k);
  }

  // Bildschirm ↔ Welt (Meter)
  function toWorld(st, mx, my) {
    const t = st.t || d3.zoomIdentity;
    return [X0 + ((mx - t.x) / t.k - st.ox) / st.s, Y0 + ((my - t.y) / t.k - st.oy) / st.s];
  }

  function boxT(st, box, pad) {
    const [x0, x1, y0, y1] = box;
    const px = (x) => st.ox + (x - X0) * st.s, py = (y) => st.oy + (y - Y0) * st.s;
    const bx0 = px(x0), bx1 = px(x1), by0 = py(y0), by1 = py(y1);
    const k = Math.max(1, Math.min(80, (pad || 0.88) * Math.min(st.W / Math.max(10, bx1 - bx0), st.H / Math.max(10, by1 - by0))));
    return d3.zoomIdentity.translate(st.W / 2 - k * (bx0 + bx1) / 2, st.H / 2 - k * (by0 + by1) / 2).scale(k);
  }

  // Eine Kartenansicht. cfg: layers() → Set, overlay(ctx, sx, sy, k), onPick(x, y, nächstes Objekt), height(W), label, tipXY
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
    st.zoom = d3.zoom().scaleExtent([0.8, 120]).on('zoom', (ev) => { st.t = ev.transform; if (ev.sourceEvent) st.moved = true; request(st); });
    d3.select(st.canvas).call(st.zoom);
    st.request = () => request(st);
    st.setExtra = (arr) => { st.extra = arr || []; retree(st); request(st); };
    st.fit = (box, pad, still) => {
      if (!st.W) return;
      st.moved = false;
      const target = box ? boxT(st, box, pad) : fabT(st);
      const sel = d3.select(st.canvas);
      (still || calm() ? sel : sel.transition().duration(500)).call(st.zoom.transform, target);
    };
    const near = (wx, wy, px) => {
      if (!st.tree) return null;
      const t = st.t || d3.zoomIdentity;
      const radius = px / (t.k * st.s);
      let best = null;
      let bd = radius;
      st.tree.visit((node, x0, y0, x1, y1) => {
        if (!node.length) {
          let d = node;
          do {
            const p = d.data;
            if (p.always || st.on.has(p.cat)) {
              const dist = Math.hypot(p.x - wx, p.y - wy) - (p.always ? 4 / (t.k * st.s) : 0);
              if (dist < bd) { bd = dist; best = p; }
            }
          } while ((d = d.next));
        }
        return x0 > wx + radius || x1 < wx - radius || y0 > wy + radius || y1 < wy - radius;
      });
      return best;
    };
    st.canvas.addEventListener('pointermove', (ev) => {
      if (!st.tree || ev.buttons) return;
      const rect = st.canvas.getBoundingClientRect();
      const mx = ev.clientX - rect.left, my = ev.clientY - rect.top;
      const [wx, wy] = toWorld(st, mx, my);
      const best = near(wx, wy, 10);
      if (best !== st.hover) { st.hover = best; request(st); }
      st.canvas.style.cursor = st.cfg.onPick ? (best && best.always ? 'pointer' : 'crosshair') : '';
      if (!best) { st.tip.style.display = 'none'; return; }
      st.tip.style.display = '';
      st.tip.style.left = Math.max(0, Math.min(mx + 12, st.W - 270)) + 'px';
      st.tip.style.top = Math.min(my + 12, st.H - 60) + 'px';
      st.tip.replaceChildren();
      const a = document.createElement('div');
      a.textContent = best.label;
      const b = document.createElement('div');
      b.className = 't2';
      b.textContent = best.sub || ('X ' + gwFmt(best.x) + ' m · Y ' + gwFmt(best.y) + ' m' + (best.z != null ? ' · Höhe ' + gwFmt(best.z) + ' m' : ''));
      st.tip.append(a, b);
    });
    st.canvas.addEventListener('pointerleave', () => { st.tip.style.display = 'none'; if (st.hover) { st.hover = null; request(st); } });
    // Klick ohne Ziehen: d3-zoom unterdrückt den Klick nach dem Verschieben
    if (st.cfg.onPick) {
      st.canvas.addEventListener('click', (ev) => {
        const rect = st.canvas.getBoundingClientRect();
        const [wx, wy] = toWorld(st, ev.clientX - rect.left, ev.clientY - rect.top);
        st.cfg.onPick(Math.round(wx), Math.round(wy), near(wx, wy, 12));
      });
    }
    // Bereich wählen: im Auswahlmodus oder mit gedrückter Umschalttaste ein Rechteck ziehen
    if (st.cfg.select) {
      const sel = st.cfg.select;
      st.zoom.filter((ev) => (ev.type === 'wheel' || !(sel.active() || ev.shiftKey)) && (!ev.ctrlKey || ev.type === 'wheel') && !ev.button);
      let drag = null;
      const at = (ev) => { const r = st.canvas.getBoundingClientRect(); return toWorld(st, ev.clientX - r.left, ev.clientY - r.top); };
      st.canvas.addEventListener('pointerdown', (ev) => {
        if (ev.button !== 0 || !(sel.active() || ev.shiftKey) || !st.P) return;
        drag = {a: at(ev), sx: ev.clientX, sy: ev.clientY};
        st.canvas.setPointerCapture(ev.pointerId);
        st.tip.style.display = 'none';
        ev.preventDefault();
      });
      st.canvas.addEventListener('pointermove', (ev) => {
        if (!drag) return;
        const b = at(ev);
        st.draft = [Math.min(drag.a[0], b[0]), Math.max(drag.a[0], b[0]), Math.min(drag.a[1], b[1]), Math.max(drag.a[1], b[1])];
        request(st);
      });
      const end = (ev) => {
        if (!drag) return;
        const far = Math.hypot(ev.clientX - drag.sx, ev.clientY - drag.sy) > 6;
        const box = st.draft;
        drag = null;
        st.draft = null;
        if (far && box) sel.onSelect(box.map(Math.round));
        request(st);
      };
      st.canvas.addEventListener('pointerup', end);
      st.canvas.addEventListener('pointercancel', end);
    }
    if ('ResizeObserver' in window) {
      st.ro = new ResizeObserver(() => { if (el.clientWidth && st.P && size(el, st)) { st.t = st.t || d3.zoomIdentity; request(st); } });
      st.ro.observe(el);
    }
    return st;
  }

  // Neue Daten oder Größe: true, wenn die Kartendaten neu sind
  function update(el, st) {
    if (!gwReady(el, 'mappoints', 'maplines')) { st.P = null; return false; }
    const fresh = st.P !== dash.data('mappoints').data || st.L !== dash.data('maplines').data;
    const resized = size(el, st);
    st.on = st.cfg.layers();
    let kept = false;
    if (fresh) {
      const had = !!st.tree;
      prepare(st);
      // neuer Autosave: selbst gewählten Ausschnitt behalten
      kept = had && !!st.moved && !!st.t;
      if (!kept) st.t = st.cfg.start ? st.cfg.start(st) || fabT(st) : fabT(st);
      d3.select(st.canvas).call(st.zoom.transform, st.t);
    }
    request(st);
    // true heißt für die Ansichten: neu einpassen
    return fresh && !kept;
  }


  const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  window.gwMap = {mount, update, fabT, X0, X1, Y0, Y1};

  dash.draw('map', {
    mount: (el) => {
      const sec = el.closest('section') || document;
      const st = mount(el, {layers: () => layersOn(sec), label: 'Karte der Welt mit Fabrikgebäuden, Förderbändern, Spielern und Sammelobjekten',
        select: {active: () => !!(window.gwArea && gwArea.active()), onSelect: (b) => window.gwArea && gwArea.select(b)},
        overlay: (ctx, sx, sy) => {
          const draw = (b, draft) => {
            const x = sx(b[0]), y = sy(b[2]), w = sx(b[1]) - x, h = sy(b[3]) - y;
            ctx.fillStyle = 'rgba(208,120,47,' + (draft ? 0.10 : 0.07) + ')';
            ctx.fillRect(x, y, w, h);
            ctx.strokeStyle = '#d0782f';
            ctx.lineWidth = 2;
            ctx.setLineDash(draft ? [6, 4] : []);
            ctx.strokeRect(x, y, w, h);
            ctx.setLineDash([]);
            const txt = Math.round(b[1] - b[0]) + ' × ' + Math.round(b[3] - b[2]) + ' m';
            ctx.font = '600 11px ' + getComputedStyle(document.body).fontFamily;
            const tw = ctx.measureText(txt).width + 10;
            ctx.fillStyle = '#d0782f';
            ctx.fillRect(x, y - 18, tw, 18);
            ctx.fillStyle = '#fff';
            ctx.textBaseline = 'middle';
            ctx.fillText(txt, x + 5, y - 9);
          };
          const b = window.gwArea && gwArea.box();
          if (b && !st.draft) draw(b, false);
          if (st.draft) draw(st.draft, true);
        }});
      window.gwMainMap = st;
      const onLayer = () => { st.on = layersOn(sec); request(st); };
      sec.querySelectorAll('.gw-layer').forEach((c) => c.addEventListener('change', onLayer));
      sec.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => {
        if (b.dataset.view === 'welt') {
          st.moved = false;
          const sel = d3.select(st.canvas);
          (calm() ? sel : sel.transition().duration(500)).call(st.zoom.transform, d3.zoomIdentity);
        } else st.fit();
      }));
      return st;
    },
    update: (el, st) => { update(el, st); },
    unmount: (el, st) => { if (st.ro) st.ro.disconnect(); }
  });
})();
