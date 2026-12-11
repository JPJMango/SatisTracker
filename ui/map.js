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
    st.byCat = new Map();
    P.forEach((d) => { if (!st.byCat.has(d.cat)) st.byCat.set(d.cat, []); st.byCat.get(d.cat).push(d); });
    st.lines = new Map();
    L.forEach((d) => { if (!st.lines.has(d.cat)) st.lines.set(d.cat, []); st.lines.get(d.cat).push(d); });
    // Fundamente nach Deckkraft gruppieren
    st.found = d3.groups(st.byCat.get('found') || [], (d) => Math.round(Math.min(0.9, 0.35 + d.n / 30) * 10) / 10);
    st.tree = d3.quadtree().x((d) => d.x).y((d) => d.y).addAll(P.filter((d) => d.label != null));
    const box = P.filter((d) => ['found', 'prod', 'extract', 'power', 'storage', 'special'].includes(d.cat));
    st.fab = box.length ? [d3.min(box, (d) => d.x), d3.max(box, (d) => d.x), d3.min(box, (d) => d.y), d3.max(box, (d) => d.y)] : null;
    st.P = P;
    st.L = L;
  }

  function size(el, st) {
    const W = Math.max(280, el.clientWidth);
    const H = Math.max(360, Math.min(720, Math.round(W * 0.8)));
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
    // hervorgehoben
    if (st.hover) {
      const d = st.hover;
      ctx.strokeStyle = css('--color-fg');
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(sx(d.x), sy(d.y), Math.max(5, (R[d.cat] || 2) * rk + 3), 0, Math.PI * 2);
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

  dash.draw('map', {
    mount: (el) => {
      el.replaceChildren();
      const st = {key: null, off: []};
      st.canvas = document.createElement('canvas');
      st.canvas.setAttribute('role', 'img');
      st.canvas.setAttribute('aria-label', 'Karte der Welt mit Fabrikgebäuden, Förderbändern, Spielern und Sammelobjekten');
      st.ctx = st.canvas.getContext('2d');
      st.tip = document.createElement('div');
      st.tip.className = 'tip';
      st.tip.style.display = 'none';
      el.append(st.canvas, st.tip);
      st.zoom = d3.zoom().scaleExtent([0.8, 120]).on('zoom', (ev) => { st.t = ev.transform; request(st); });
      d3.select(st.canvas).call(st.zoom);
      const sec = el.closest('section') || document;
      st.on = layersOn(sec);
      const onLayer = () => { st.on = layersOn(sec); request(st); };
      sec.querySelectorAll('.gw-layer').forEach((c) => c.addEventListener('change', onLayer));
      const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      sec.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => {
        const target = b.dataset.view === 'welt' ? d3.zoomIdentity : fabT(st);
        (calm() ? d3.select(st.canvas) : d3.select(st.canvas).transition().duration(500)).call(st.zoom.transform, target);
      }));
      // Zeigen: nächstes Objekt in der Nähe
      st.canvas.addEventListener('pointermove', (ev) => {
        if (!st.tree || ev.buttons) return;
        const rect = st.canvas.getBoundingClientRect();
        const mx = ev.clientX - rect.left, my = ev.clientY - rect.top;
        const t = st.t || d3.zoomIdentity;
        const wx = X0 + ((mx - t.x) / t.k - st.ox) / st.s;
        const wy = Y0 + ((my - t.y) / t.k - st.oy) / st.s;
        const radius = 10 / (t.k * st.s);
        let best = null;
        let bd = radius;
        st.tree.visit((node, x0, y0, x1, y1) => {
          if (!node.length) {
            let d = node;
            do {
              const p = d.data;
              if (st.on.has(p.cat)) {
                const dist = Math.hypot(p.x - wx, p.y - wy);
                if (dist < bd) { bd = dist; best = p; }
              }
            } while ((d = d.next));
          }
          return x0 > wx + radius || x1 < wx - radius || y0 > wy + radius || y1 < wy - radius;
        });
        if (best !== st.hover) { st.hover = best; request(st); }
        if (!best) { st.tip.style.display = 'none'; return; }
        st.tip.style.display = '';
        st.tip.style.left = Math.max(0, Math.min(mx + 12, st.W - 270)) + 'px';
        st.tip.style.top = Math.min(my + 12, st.H - 60) + 'px';
        st.tip.replaceChildren();
        const a = document.createElement('div');
        a.textContent = best.label;
        const b = document.createElement('div');
        b.className = 't2';
        b.textContent = 'X ' + gwFmt(best.x) + ' m · Y ' + gwFmt(best.y) + ' m';
        st.tip.append(a, b);
      });
      st.canvas.addEventListener('pointerleave', () => { st.tip.style.display = 'none'; if (st.hover) { st.hover = null; request(st); } });
      if ('ResizeObserver' in window) {
        st.ro = new ResizeObserver(() => { if (st.P && size(el, st)) { st.t = st.t || d3.zoomIdentity; request(st); } });
        st.ro.observe(el);
      }
      return st;
    },
    update: (el, st) => {
      if (!gwReady(el, 'mappoints', 'maplines')) { st.P = null; return; }
      const fresh = st.P !== dash.data('mappoints').data || st.L !== dash.data('maplines').data;
      const resized = size(el, st);
      if (fresh) {
        prepare(st);
        st.t = fabT(st);
        d3.select(st.canvas).call(st.zoom.transform, st.t);
      } else if (resized) request(st);
      st.on = layersOn(el.closest('section') || document);
      request(st);
    },
    unmount: (el, st) => { if (st.ro) st.ro.disconnect(); }
  });
})();
