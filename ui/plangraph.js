// Produktionsplaner: Manifold-Grafik. Daten aus planner.js, Hilfen aus planui.js (window.gwPU).
(function () {
  if (!window.dash || !window.gwPU) return;
  const {planRows, fmt, pct, unitOf, mwTxt, mk, calm, colorMap, beltTxt, beltFor, GR, getSel, select, byItem} = window.gwPU;

  const cutTo = (t, px, fs) => { const m = Math.max(4, Math.floor(px / (fs * 0.56))); return t.length > m ? t.slice(0, m - 1) + '…' : t; };
  const LG = 6;     // Abstand paralleler Leitungen
  const MAXL = 6;   // höchstens so viele Leitungen je Ware zeichnen
  const nLines = (x) => Math.min(MAXL, (x.lines || []).length || 1);

  function layout(rows) {
    const steps = rows.filter((r) => r.kind === 'step');
    const raws = rows.filter((r) => r.kind === 'raw');
    const byps = rows.filter((r) => r.kind === 'byp');
    const outs = rows.filter((r) => r.kind === 'out');
    const edges = rows.filter((r) => r.kind === 'edge');
    const C = {MAXI: 12, MW: 26, SP: 34, LINE: 20, HEAD: 52, PADX: 14, X0: 76};
    const nodes = new Map();
    steps.forEach((s) => {
      const shown = Math.max(1, Math.min(s.machines, C.MAXI));
      const w = Math.max(270, C.X0 + shown * C.SP + 70);
      const n = {id: 'step:' + s.itemId, kind: 'step', d: s, w, level: s.level, shown, inY: {}, outY: {}};
      let y = C.HEAD + 10;
      s.ins.forEach((x) => { n.inY[x.id] = y; y += C.LINE + (nLines(x) - 1) * LG; });
      n.machY = y - 10 + 14;
      y = n.machY + C.MW + 30;
      s.outs.forEach((x) => { n.outY[x.id] = y; y += C.LINE + (nLines(x) - 1) * LG; });
      n.h = y - C.LINE + 14;
      nodes.set(n.id, n);
    });
    raws.forEach((r) => nodes.set('raw:' + r.itemId, {id: 'raw:' + r.itemId, kind: 'raw', d: r, w: 220, h: 64, level: r.level, inY: {}, outY: {[r.itemId]: 26}}));
    outs.forEach((o) => nodes.set(o.key, {id: o.key, kind: 'out', d: o, w: 210, h: 70, level: o.level, inY: {[o.itemId]: 30}, outY: {}}));
    byps.forEach((b) => nodes.set('byp:' + b.itemId, {id: 'byp:' + b.itemId, kind: 'byp', d: b, w: 210, h: 70, level: b.level, inY: {[b.itemId]: 30}, outY: {}}));
    const cols = new Map();
    nodes.forEach((n) => { if (!cols.has(n.level)) cols.set(n.level, []); cols.get(n.level).push(n); });
    const levels = Array.from(cols.keys()).sort((a, b) => a - b);
    const gapLanes = new Map();
    edges.forEach((e) => { const t = nodes.get(e.to); if (t) gapLanes.set(t.level, (gapLanes.get(t.level) || 0) + nLines(e)); });
    let x = 20;
    const colX = new Map(), colW = new Map();
    levels.forEach((L, i) => {
      const w = Math.max(...cols.get(L).map((n) => n.w));
      if (i > 0) x += 48 + (gapLanes.get(L) || 0) * 8;
      colX.set(L, x); colW.set(L, w); x += w;
    });
    // Vertikal: von rechts nach links an den Abnehmern ausrichten (Nebenprodukte danach)
    const placed = new Map();
    for (let i = levels.length - 1; i >= 0; i--) {
      const list = cols.get(levels[i]).filter((n) => n.kind !== 'byp');
      list.forEach((n) => {
        const ys = [];
        edges.forEach((e) => {
          if (e.from !== n.id) return;
          const t = placed.get(e.to);
          if (t) ys.push(t.y + (t.inY[e.itemId] || 0));
        });
        const own = n.outY[n.d.itemId] != null ? n.outY[n.d.itemId] : n.h / 2;
        n.want = ys.length ? ys.reduce((a, b) => a + b, 0) / ys.length - own : 0;
      });
      list.sort((a, b) => a.want - b.want);
      let cur = -Infinity;
      list.forEach((n) => {
        n.y = Math.max(cur, n.want);
        n.x = colX.get(levels[i]) + (colW.get(levels[i]) - n.w);
        cur = n.y + n.h + 30;
        placed.set(n.id, n);
      });
    }
    // Nebenprodukte rechts neben ihrer Quelle, ohne andere Blöcke zu überdecken
    const bn = Array.from(nodes.values()).filter((n) => n.kind === 'byp');
    bn.forEach((n) => {
      const ys = edges.filter((e) => e.to === n.id).map((e) => { const s = placed.get(e.from); return s ? s.y + (s.outY[e.itemId] || 0) : null; }).filter((v) => v != null);
      n.want = ys.length ? ys.reduce((a, b) => a + b, 0) / ys.length - n.inY[n.d.itemId] : 0;
      n.x = colX.get(n.level) + (colW.get(n.level) - n.w);
    });
    bn.sort((a, b) => a.want - b.want).forEach((n) => {
      const taken = Array.from(placed.values()).filter((o) => o.level === n.level);
      let y = n.want;
      for (let guard = 0; guard < 60; guard++) {
        const hit = taken.find((o) => y < o.y + o.h + 24 && y + n.h + 24 > o.y);
        if (!hit) break;
        y = hit.y + hit.h + 24;
      }
      n.y = y;
      placed.set(n.id, n);
    });
    let minY = Infinity, maxY = -Infinity;
    nodes.forEach((n) => { minY = Math.min(minY, n.y); maxY = Math.max(maxY, n.y + n.h); });
    nodes.forEach((n) => { n.y += 20 - minY; });
    // Kanten: jede Leitung bekommt eine eigene Spur in der Lücke vor der Zielspalte
    const laneIdx = new Map();
    const paths = [];
    edges.forEach((e) => {
      const s = nodes.get(e.from), t = nodes.get(e.to);
      if (!s || !t) return;
      const k = nLines(e);
      const srcLines = s.kind === 'step' ? nLines(s.d.outs.find((o) => o.id === e.itemId) || {}) : k;
      const sx = s.x + s.w, sy0 = s.y + (s.outY[e.itemId] != null ? s.outY[e.itemId] : s.h / 2);
      const tx = t.x, ty0 = t.y + (t.inY[e.itemId] != null ? t.inY[e.itemId] : t.h / 2);
      const li = laneIdx.get(t.level) || 0;
      laneIdx.set(t.level, li + k);
      const ds = [];
      for (let j = 0; j < k; j++) {
        const sy = sy0 + Math.min(j, srcLines - 1) * LG, ty = ty0 + j * LG;
        const gx = colX.get(t.level) - 16 - (li + j) * 8;
        ds.push(t.level > s.level ? `M${sx},${sy}H${gx}V${ty}H${tx}`
          : `M${sx},${sy}h${12 + j * 4}V${Math.max(s.y + s.h, t.y + t.h) + 14 + j * LG}H${tx - 12 - j * 4}V${ty}H${tx}`);
      }
      paths.push({e, ds});
    });
    return {nodes, paths, W: x + 20, H: maxY - minY + 40, C};
  }

  // Welche Leitung versorgt die gezeigte Maschine i (von "shown" Maschinen, insgesamt "total")?
  const lineOfShown = (x, i, shown, total) => {
    const lines = (x.lines || []).slice(0, MAXL);
    if (lines.length < 2) return 0;
    if (!lines.every((l) => l.n)) return Math.min(lines.length - 1, Math.floor(i * lines.length / shown));
    const m = shown >= total ? i : Math.round(i * (total - 1) / Math.max(1, shown - 1));
    let acc = 0;
    for (let j = 0; j < lines.length; j++) { acc += lines[j].n; if (m < acc) return j; }
    return lines.length - 1;
  };

  function render(el, made) {
    el.replaceChildren();
    GR.mark = () => {}; GR.focus = () => {}; GR.hl = () => {};
    const rows = dash.data('plan').data;
    if (!rows.some((r) => r.kind === 'step')) {
      const t = rows.find((r) => r.kind === 'total');
      el.append(mk('p', 'gw-pempty', t && t.mode === 'input'
        ? 'Gebt oben mindestens einen Eingang an, der für diese Ware gebraucht wird.'
        : 'Für diese Ware ist kein Fertigungsschritt nötig.'));
      return;
    }
    const L = layout(rows), C = L.C;
    const bal = byItem('balance');
    const gameTip = (id) => {
      const b = bal.get(id);
      if (!b || !(b.produced > 0 || b.consumed > 0)) return '';
      return 'eure Fabrik: ' + fmt(b.produced) + ' hergestellt, ' + fmt(b.consumed) + ' verbraucht (' + (b.net >= 0 ? '+' : '−') + fmt(Math.abs(b.net)) + ')';
    };
    const CM = colorMap(rows);
    const col = (id) => CM.get(id) || 'var(--color-fg-muted)';
    const big = !!el.closest('.big');
    const W = Math.max(280, el.clientWidth);
    const H = big ? Math.max(320, el.clientHeight) : Math.max(400, Math.min(640, Math.round(L.H * Math.min(1.1, (W - 20) / L.W)) + 80));
    const svg = d3.select(el).append('svg').attr('width', W).attr('height', H).style('display', 'block')
      .attr('role', 'group').attr('aria-label', 'Fertigungsplan im Manifold-Stil: Eingänge links, Endprodukte und Nebenprodukte rechts. Ein Klick auf einen Block öffnet die Details.');
    const pat = svg.append('defs').append('pattern').attr('id', 'gw-dots').attr('width', 24).attr('height', 24).attr('patternUnits', 'userSpaceOnUse');
    pat.append('circle').attr('cx', 1.5).attr('cy', 1.5).attr('r', 1).attr('class', 'dot');
    const root = svg.append('g');
    root.append('rect').attr('x', -5000).attr('y', -5000).attr('width', L.W + 10000).attr('height', L.H + 10000).attr('fill', 'url(#gw-dots)');
    const tip = d3.select(el).append('div').attr('class', 'tip').style('display', 'none');
    const show = (ev, lines) => {
      const [mx, my] = d3.pointer(ev, el);
      tip.style('display', null).style('left', Math.max(0, Math.min(mx + 14, W - 280)) + 'px').style('top', Math.max(0, Math.min(my + 14, H - 110)) + 'px');
      tip.selectAll('*').remove();
      tip.append('div').text(lines[0]);
      lines.slice(1).filter(Boolean).forEach((l) => tip.append('div').attr('class', 't2').text(l));
    };
    const hide = () => tip.style('display', 'none');

    // Bänder und Rohre, je Leitung eine Linie
    const eg = root.append('g');
    L.paths.forEach(({e, ds}) => {
      const g = eg.append('g').attr('class', 'edge').datum(e);
      ds.forEach((d) => g.append('path').attr('d', d).attr('class', 'eline').style('stroke', col(e.itemId)).style('stroke-dasharray', e.liquid ? '7 4' : null));
      ds.forEach((d) => g.append('path').attr('d', d).attr('class', 'ehit'));
      g.on('pointerenter', () => hl({edge: e}))
        .on('pointermove', (ev) => show(ev, [e.item, fmt(e.rate) + unitOf(e.liquid) + '/min · ' + beltTxt(e.lines, e.liquid, e.rate)]))
        .on('pointerleave', () => { hide(); hl(null); });
    });

    // Blöcke
    const ng = root.append('g');
    const farText = (g, n, a, b) => {
      g.append('rect').attr('class', 'fartint').attr('width', n.w).attr('height', n.h).attr('rx', 10).style('fill', col(n.d.itemId));
      g.append('text').attr('class', 'fl fl1').attr('x', n.w / 2).attr('text-anchor', 'middle').datum({n, text: a, line: 1});
      g.append('text').attr('class', 'fl fl2').attr('x', n.w / 2).attr('text-anchor', 'middle').datum({n, text: b, line: 2});
    };
    // Spiel-Icon im Block, wenn vorhanden
    const icon = (g, id, x, y, size) => {
      const u = window.gwIcon ? gwIcon(id) : '';
      if (!u) return false;
      g.append('image').attr('class', 'gw-ico det').attr('href', u).attr('x', x).attr('y', y).attr('width', size).attr('height', size)
        .on('error', function () { this.remove(); });
      return true;
    };
    const label = (g, x, y, txt, maxW, anchor, cls) => g.append('text').attr('class', (cls || 'tl') + ' det').attr('x', x).attr('y', y)
      .attr('text-anchor', anchor || 'start').text(cutTo(txt, maxW, cls === 'tls' ? 8.5 : 10));
    const diamond = (g, cx, y, c) => g.append('rect').attr('class', 'spl det').attr('x', cx - 4).attr('y', y - 4).attr('width', 8).attr('height', 8)
      .attr('transform', `rotate(45 ${cx} ${y})`).style('stroke', c);
    const ports = (g, x, y, k, c) => { for (let j = 0; j < k; j++) g.append('circle').attr('class', 'port det').attr('cx', x).attr('cy', y + j * LG).attr('r', k > 1 ? 3.2 : 4.5).style('fill', c); };
    const inLines = (n, itemId) => Math.max(1, ...L.paths.filter((p) => p.e.to === n.id && p.e.itemId === itemId).map((p) => p.ds.length));
    const outLines = (n, itemId) => Math.max(1, ...L.paths.filter((p) => p.e.from === n.id && p.e.itemId === itemId).map((p) => p.ds.length));

    L.nodes.forEach((n) => {
      const g = ng.append('g').attr('class', 'node n-' + n.kind).attr('transform', `translate(${n.x},${n.y})`).datum(n);
      const d = n.d;
      let tipLines;
      if (n.kind === 'raw') {
        const u = unitOf(d.liquid);
        const k = outLines(n, d.itemId);
        g.append('rect').attr('class', 'blk' + (d.supplied ? (d.left >= -1e-6 ? ' sup' : ' short') : '')).attr('width', n.w).attr('height', n.h).attr('rx', 10);
        g.append('rect').attr('x', 0).attr('y', 10).attr('width', 5).attr('height', n.h - 20).attr('rx', 2).style('fill', col(d.itemId));
        const ric = icon(g, d.itemId, n.w - 30, 8, 22);
        g.append('text').attr('class', 't1 det').attr('x', 16).attr('y', 21).text(cutTo(d.item, n.w - (ric ? 56 : 30), 12.5));
        g.append('text').attr('class', 't2 det').attr('x', 16).attr('y', 38).text(fmt(d.rate) + u + '/min gebraucht' + (k > 1 ? ' · ' + k + (d.liquid ? ' Rohre' : ' Bänder') : ''));
        const sub = d.supplied
          ? (d.made > 1e-6 ? 'angeliefert, ganz genutzt · Rest ' + fmt(d.made) + u + ' im Plan'
            : 'angeliefert ' + fmt(d.avail) + u + (d.left >= -1e-6 ? ' · übrig ' + fmt(Math.max(0, d.left)) + u : ' · fehlt ' + fmt(-d.left) + u))
          : (d.extractors != null ? '≈ ' + d.extractors + '× ' + d.extractor : d.extractor);
        g.append('text').attr('class', 't3 det' + (d.supplied && d.left < -1e-6 ? ' bad' : '')).attr('x', 16).attr('y', 53).text(cutTo(sub, n.w - 24, 10));
        ports(g, n.w, n.outY[d.itemId], k, col(d.itemId));
        farText(g, n, d.item, fmt(d.rate) + u + '/min');
        tipLines = [d.item, fmt(d.rate) + u + '/min gebraucht', d.supplied ? 'angeliefert: ' + fmt(d.avail) + u + '/min' : sub,
          d.worldShare != null ? pct(d.worldShare / 100) + ' des Weltvorkommens' : ''];
      } else if (n.kind === 'out' || n.kind === 'byp') {
        const u = unitOf(d.liquid), isB = n.kind === 'byp';
        g.append('rect').attr('class', 'blk ' + (isB ? 'bypn' : 'outn')).attr('width', n.w).attr('height', n.h).attr('rx', 10);
        const many = L.nodes.size && rows.filter((r) => r.kind === 'out').length > 1;
        const inMode = (rows.find((r) => r.kind === 'total') || {}).mode === 'input';
        g.append('text').attr('class', 't3 det').attr('x', 18).attr('y', 18).text(isB ? 'Nebenprodukt · Klick: Vorschläge'
          : !many ? 'Endprodukt' : d.main ? (inMode ? 'Endprodukt · so viel wie möglich' : 'Endprodukt 1') : (inMode ? 'weiteres Endprodukt · fest' : 'weiteres Endprodukt'));
        const oic = icon(g, d.itemId, n.w - 36, 10, 26);
        g.append('text').attr('class', 't1 det').attr('x', 18).attr('y', 36).text(cutTo(d.item, n.w - (oic ? 58 : 28), 12.5));
        g.append('text').attr('class', (isB ? 't2' : 'tbig') + ' det').attr('x', 18).attr('y', isB ? 56 : 59).text(fmt(d.rate) + u + ' /min');
        ports(g, 0, n.inY[d.itemId], inLines(n, d.itemId), col(d.itemId));
        farText(g, n, d.item, (isB ? 'Nebenprodukt ' : '') + fmt(d.rate) + u + '/min');
        tipLines = isB ? ['Nebenprodukt: ' + d.item, fmt(d.rate) + u + '/min bleiben übrig', 'Klick: was ihr damit machen könnt'] : ['Endprodukt: ' + d.item, fmt(d.rate) + u + '/min', gameTip(d.itemId)];
        if (isB) {
          g.attr('tabindex', 0).attr('role', 'button').attr('aria-label', 'Nebenprodukt ' + d.item + ', ' + fmt(d.rate) + u + ' pro Minute. Vorschläge öffnen');
          g.on('click', () => select(n.id)).on('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); select(n.id); } });
        }
      } else {
        const s = d;
        g.attr('tabindex', 0).attr('role', 'button').attr('aria-label', s.item + ', ' + s.machines + '× ' + s.machine + '. Details öffnen');
        g.append('rect').attr('class', 'blk' + (s.locked ? ' locked' : '')).attr('width', n.w).attr('height', n.h).attr('rx', 10);
        g.append('path').attr('class', 'hdr').attr('d', `M0,10a10,10 0 0 1 10,-10H${n.w - 10}a10,10 0 0 1 10,10V44H0Z`).style('fill', col(s.itemId));
        const sic = icon(g, s.itemId, C.PADX - 3, 8, 20);
        g.append('text').attr('class', 't1 det').attr('x', C.PADX + (sic ? 21 : 0)).attr('y', 20).text(cutTo(s.item, n.w - 120 - (sic ? 21 : 0), 12.5));
        g.append('text').attr('class', 't2 det').attr('x', n.w - C.PADX).attr('y', 20).attr('text-anchor', 'end').text(s.machine);
        const gb = bal.get(s.itemId);
        const tags = [s.forGoals.length > 1 ? 'für ' + s.forGoals.length + ' Endprodukte' : '', gb && gb.produced > 0 ? 'im Spiel ' + fmt(gb.produced) + '/min' : ''].filter(Boolean).join(' · ');
        if (tags) g.append('text').attr('class', 'ttag det').attr('x', n.w - C.PADX).attr('y', 37).attr('text-anchor', 'end').text(tags);
        g.append('text').attr('class', 't2 det').attr('x', C.PADX).attr('y', 37)
          .text(cutTo(s.groups.map((gr) => gr.n + '× ' + pct(gr.clock)).join(' + ') + ' · ' + mwTxt(s.mw) + (s.sloops ? ' · ' + s.sloops + ' Sloops' : '')
            + (s.shards ? ' · ' + s.shards + ' Shards' : '') + (s.locked ? ' · gesperrt' : ''), n.w - 2 * C.PADX - (tags ? tags.length * 5.4 + 10 : 0), 10.5));
        const mx = (i) => C.X0 + i * C.SP;
        const cxOf = (i) => mx(i) + C.MW / 2;
        const idx = Array.from({length: n.shown}, (v, i) => i);
        // Eingänge: je Leitung eine Sammelleitung mit Splitter vor jeder ihrer Maschinen
        s.ins.forEach((x) => {
          const y0 = n.inY[x.id], c = col(x.id), k = nLines(x);
          for (let j = 0; j < k; j++) {
            const mine = idx.filter((i) => lineOfShown(x, i, n.shown, s.machines) === j);
            const y = y0 + j * LG;
            const end = mine.length ? cxOf(mine[mine.length - 1]) : cxOf(n.shown - 1);
            g.append('line').attr('class', 'bus det').attr('x1', 0).attr('x2', end).attr('y1', y).attr('y2', y)
              .style('stroke', c).style('stroke-dasharray', x.liquid ? '6 4' : null);
            mine.forEach((i, m) => {
              g.append('line').attr('class', 'drop det').attr('x1', cxOf(i)).attr('x2', cxOf(i)).attr('y1', y).attr('y2', n.machY).style('stroke', c);
              if (m < mine.length - 1) {
                if (x.liquid) g.append('circle').attr('class', 'det').attr('cx', cxOf(i)).attr('cy', y).attr('r', 3).style('fill', c);
                else diamond(g, cxOf(i), y, c);
              }
            });
            if (k > 1) {
              const l = x.lines[j];
              label(g, end + 8, y + 3, fmt(l.rate) + unitOf(x.liquid) + (l.n ? ' · ' + l.n + '×' : ''), n.w - end - 10, 'start', 'tls');
            }
          }
          ports(g, 0, y0, k, c);
          label(g, 8, y0 - 5, x.name + ' · ' + fmt(x.rate) + unitOf(x.liquid) + '/min · ' + (k > 1 ? k + (x.liquid ? ' Rohre' : ' Bänder') : beltFor(x.rate, x.liquid)), n.w - 16);
        });
        // Maschinen
        const clocks = [];
        s.groups.forEach((gr) => { for (let k = 0; k < gr.n && clocks.length < n.shown; k++) clocks.push(gr.clock); });
        const lastGroup = s.groups[s.groups.length - 1];
        if (s.machines > n.shown && lastGroup) clocks[n.shown - 1] = lastGroup.clock;
        const cmax = Math.max(...s.groups.map((gr) => gr.clock), 1e-9);
        g.append('text').attr('class', 't1 det').attr('x', C.PADX).attr('y', n.machY + 18).text(fmt(s.machines) + '×');
        for (let i = 0; i < n.shown; i++) {
          const c = clocks[i] || cmax;
          const part = c < cmax - 1e-6;
          g.append('rect').attr('class', 'mach det' + (c > 1 + 1e-6 ? ' oc' : '')).attr('x', mx(i)).attr('y', n.machY).attr('width', C.MW).attr('height', C.MW).attr('rx', 4)
            .style('stroke-dasharray', part ? '3 2' : null);
          const fill = Math.min(1, c / cmax);
          g.append('rect').attr('class', 'det').attr('x', mx(i) + 3).attr('y', n.machY + 3 + (C.MW - 6) * (1 - fill)).attr('width', C.MW - 6).attr('height', (C.MW - 6) * fill)
            .attr('rx', 2).style('fill', col(s.itemId)).style('opacity', 0.45);
          g.append('text').attr('class', 'mab det').attr('x', cxOf(i)).attr('y', n.machY + C.MW / 2 + 3.5).attr('text-anchor', 'middle').text(window.gwMach.abbr(s.machine) || s.machine.slice(0, 2));
          g.append('text').attr('class', 'mclk det').attr('x', cxOf(i)).attr('y', n.machY + C.MW + 11).attr('text-anchor', 'middle').text(fmt(Math.round(c * 100)) + '%');
          if (s.boost > 1) g.append('circle').attr('class', 'sloop det').attr('cx', mx(i) + C.MW - 1).attr('cy', n.machY + 1).attr('r', 3.6);
        }
        if (s.machines > n.shown) {
          g.append('text').attr('class', 't2 det').attr('x', mx(n.shown) + 2).attr('y', n.machY + 17).text('+ ' + fmt(s.machines - n.shown) + ' weitere');
        }
        // Ausgänge: je Leitung Merger, die ihre Maschinengruppe einsammeln
        s.outs.forEach((x) => {
          const y0 = n.outY[x.id], c = col(x.id), k = nLines(x);
          for (let j = 0; j < k; j++) {
            const mine = idx.filter((i) => lineOfShown(x, i, n.shown, s.machines) === j);
            const y = y0 + j * LG;
            const start = mine.length ? cxOf(mine[0]) : cxOf(0);
            mine.forEach((i, m) => {
              g.append('line').attr('class', 'drop det').attr('x1', cxOf(i)).attr('x2', cxOf(i)).attr('y1', n.machY + C.MW + 14).attr('y2', y).style('stroke', c);
              if (m > 0) {
                if (x.liquid) g.append('circle').attr('class', 'det').attr('cx', cxOf(i)).attr('cy', y).attr('r', 3).style('fill', c);
                else diamond(g, cxOf(i), y, c);
              }
            });
            g.append('line').attr('class', 'bus det').attr('x1', start).attr('x2', n.w).attr('y1', y).attr('y2', y)
              .style('stroke', c).style('stroke-dasharray', x.liquid ? '6 4' : null);
            if (k > 1) {
              const l = x.lines[j];
              label(g, start - 8, y + 3, fmt(l.rate) + unitOf(x.liquid) + (l.n ? ' · ' + l.n + '×' : ''), start - 10, 'end', 'tls');
            }
          }
          const users = L.paths.filter((p) => p.e.from === n.id && p.e.itemId === x.id).length;
          label(g, n.w - 8, y0 - 5, (x.main ? '' : 'Nebenprodukt: ') + x.name + ' · ' + fmt(x.rate) + unitOf(x.liquid) + '/min · '
            + (k > 1 ? k + (x.liquid ? ' Rohre' : ' Bänder') : beltFor(x.rate, x.liquid)) + (users > 1 ? ' · an ' + users + ' Stellen' : ''), n.w - 16, 'end');
          ports(g, n.w, y0, k, c);
        });
        farText(g, n, s.item, fmt(s.machines) + '× ' + s.machine);
        const split = s.ins.concat(s.outs).filter((x) => (x.lines || []).length > 1).map((x) => x.name + ': ' + beltTxt(x.lines, x.liquid, x.rate));
        tipLines = [s.item + ' – ' + s.recipe, s.machines + '× ' + s.machine + ' (' + s.groups.map((gr) => gr.n + '× ' + pct(gr.clock)).join(' + ') + ')',
          'rein: ' + s.ins.map((x) => fmt(x.rate) + ' ' + x.name).join(', '), 'raus: ' + s.outs.map((x) => fmt(x.rate) + ' ' + x.name).join(', '),
          mwTxt(s.mw) + ' · ' + s.splitters + ' Splitter · ' + s.mergers + ' Merger' + (s.shards ? ' · ' + s.shards + ' Shards' : '') + (s.sloops ? ' · ' + s.sloops + ' Sloops' : ''),
          ...split, s.forGoals.length > 1 ? 'gebraucht für ' + s.forGoals.join(', ') : '', gameTip(s.itemId), 'Klick: Details und Rezeptvergleich'];
        g.on('click', () => select(n.id))
          .on('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); select(n.id); } });
      }
      g.on('pointerenter', () => hl({node: n.id}))
        .on('pointermove', (ev) => show(ev, tipLines))
        .on('pointerleave', () => { hide(); hl(null); });
    });

    const edgeSel = eg.selectAll('g.edge'), nodeSel = ng.selectAll('g.node');
    const hl = (f) => {
      if (f && moving) return;
      if (!f) { svg.classed('focus', false); edgeSel.classed('on', false); nodeSel.classed('on', false); return; }
      const on = new Set(f.node ? [f.node] : []);
      const match = f.item ? (e) => e.itemId === f.item : f.node ? (e) => e.from === f.node || e.to === f.node : (e) => e === f.edge;
      edgeSel.classed('on', (e) => { const m = match(e); if (m) { on.add(e.from); on.add(e.to); } return m; });
      nodeSel.classed('on', (n) => on.has(n.id) || (f.item && n.kind === 'step' && n.d.outs.some((o) => o.id === f.item)));
      svg.classed('focus', true);
    };
    const mark = () => nodeSel.classed('sel', (n) => n.id === getSel());
    mark();

    // Übersicht beim Herauszoomen: Namen in gleichbleibender Schriftgröße
    const flSel = ng.selectAll('text.fl');
    let lastK = 0;
    const updFar = (k) => {
      const far = k < 0.75;
      svg.classed('far', far);
      if (!far || (lastK && Math.abs(lastK - k) / lastK < 0.03)) return;
      lastK = k;
      const f1 = 13 / k, f2 = 11 / k, gap = 3 / k;
      flSel.each(function (t) {
        const n = t.n, two = n.h * k >= 34;
        const top = n.h / 2 - (two ? f1 + gap + f2 : f1) / 2;
        const fs = t.line === 1 ? f1 : f2;
        d3.select(this).style('font-size', fs + 'px').style('stroke-width', (4 / k) + 'px')
          .attr('y', t.line === 1 ? top + f1 * 0.8 : top + f1 + gap + f2 * 0.8)
          .style('display', t.line === 2 && !two ? 'none' : null)
          .text(cutTo(t.text, n.w + 24 / k, fs));
      });
    };
    // Während Zoomen und Ziehen: Kleinschrift und Hervorhebung aus, Übersichtsschrift erst am Ende anpassen.
    // So bleibt das Bild auch bei großen Plänen flüssig.
    let moving = false, endT = 0, curK = 1;
    gwGreif.still(svg.node());
    const zoom = d3.zoom().scaleExtent([0.08, 3]).filter(gwGreif.filter)
      .on('start', (ev) => {
        if (ev.sourceEvent && ev.sourceEvent.type === 'mousedown') svg.classed('gw-greift', true);
        clearTimeout(endT);
        if (!moving) { moving = true; svg.classed('moving', true); hide(); hl(null); }
      })
      .on('zoom', (ev) => {
        root.attr('transform', ev.transform);
        if (ev.sourceEvent) made.moved = true;
        curK = ev.transform.k;
        const far = curK < 0.75;
        if (far !== svg.classed('far')) updFar(curK);
      })
      .on('end', (ev) => {
        svg.classed('gw-greift', false);
        // selbst gezoomt oder verschoben: bei neuem Autosave oder anderer Fensterbreite so lassen
        if (made.moved) made.userT = {t: ev.transform, plan: planSig()};
        clearTimeout(endT);
        endT = setTimeout(() => { moving = false; svg.classed('moving', false); updFar(curK); }, 120);
      });
    svg.call(zoom).on('dblclick.zoom', null);
    const fit = () => {
      const k = Math.min(1.1, (W - 20) / L.W, (H - 20) / L.H);
      return d3.zoomIdentity.translate((W - L.W * k) / 2, Math.max(4, (H - L.H * k) / 2)).scale(k);
    };
    // gleicher Plan wie vorher und vom Nutzer verschoben: Ansicht behalten
    const keep = made.userT && made.userT.plan === planSig() ? made.userT.t : null;
    if (!keep) made.userT = null;
    made.moved = !!keep;
    svg.call(zoom.transform, keep || fit());
    const go = (t) => (calm() ? svg.call(zoom.transform, t) : svg.transition().duration(350).call(zoom.transform, t));
    GR.hl = hl;
    GR.mark = mark;
    GR.focus = (id) => {
      const n = L.nodes.get(id);
      if (!n) return;
      const k = Math.max(0.9, d3.zoomTransform(svg.node()).k);
      go(d3.zoomIdentity.translate(W / 2 - k * (n.x + n.w / 2), H / 2 - k * (n.y + n.h / 2)).scale(k));
    };
    const view = el.closest('.gw-planview') || document;
    (made.off || []).forEach((f) => f());
    made.off = [];
    const bind = (selector, h) => view.querySelectorAll(selector).forEach((b) => {
      b.addEventListener('click', h);
      made.off.push(() => b.removeEventListener('click', h));
    });
    bind('.gw-plan-fit', () => { made.moved = false; made.userT = null; go(fit()); });
    bind('.gw-plan-zin', () => (made.moved = true) && (calm() ? svg.call(zoom.scaleBy, 1.4) : svg.transition().duration(200).call(zoom.scaleBy, 1.4)));
    bind('.gw-plan-zout', () => (made.moved = true) && (calm() ? svg.call(zoom.scaleBy, 1 / 1.4) : svg.transition().duration(200).call(zoom.scaleBy, 1 / 1.4)));
  }

  // Welcher Plan gerade zu sehen ist (ohne Breite und Spielstand-Nummer)
  function planSig() {
    const p = dash.params();
    return JSON.stringify([p.planItem, p.planRate, p.planPick, p.planLocked, p.planMode, p.planInputs, p.planOC, p.planClock, p.planEven, p.planSloop, p.planSplit, p.planMore, p.planByp, p.planStep, p.planMiner, p.planMinerClock, p.planNode]);
  }
  const graphKey = (el) => {
    const p = dash.params();
    const big = !!el.closest('.big');
    return el.clientWidth + '|' + (big ? 'big' + el.clientHeight : '') + '|' + JSON.stringify([p.planItem, p.planRate, p.planPick, p.planLocked, p.planMode,
      p.planInputs, p.planOC, p.planClock, p.planEven, p.planSloop, p.planSplit, p.planMore, p.planByp, p.planStep, p.planMiner, p.planMinerClock, p.planNode]) + '|' + dash.data('plan').data.length + '|' + dash.data('balance').status + '|' + (dash.gen || 0) + '|' + (window.gwIconsOn && gwIconsOn() ? 'ico' : '');
  };
  const updateGraph = (el, made) => {
    const st = dash.data('plan').status;
    if (st === 'loading') return;
    el.classList.remove('dash-skeleton');
    if (st !== 'ok') { el.replaceChildren(); el.textContent = 'Der Plan konnte nicht berechnet werden.'; made.key = null; return; }
    const key = graphKey(el);
    if (made.key === key) return;
    made.key = key;
    render(el, made);
  };
  dash.draw('plangraph', {
    mount: (el) => {
      const made = {key: null, off: []};
      if ('ResizeObserver' in window) {
        made.ro = new ResizeObserver(() => { if (el.clientWidth && made.key !== null) updateGraph(el, made); });
        made.ro.observe(el);
      }
      return made;
    },
    update: updateGraph,
    unmount: (el, made) => { (made.off || []).forEach((f) => f()); if (made.ro) made.ro.disconnect(); }
  });
})();
