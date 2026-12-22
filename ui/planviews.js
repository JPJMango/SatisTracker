// Produktionsplaner: drei Darstellungen des Ergebnisses (Karten, Fluss, Bauliste) neben der bisherigen Ansicht.
// Gleiche Daten wie die bisherige Grafik (dash.data('plan')), keine eigene Rechnung. Icons nur zur Laufzeit über gwIcon / gwDecorate.
(function () {
  if (!window.dash || !window.gwPU) return;
  const {planRows, fmt, pct, unitOf, mwTxt, mk, colorMap} = window.gwPU;
  // Die gewählte Ansicht liegt dauerhaft in den Anpassungen ('gw-personal-v1' → plan.view). personal.js lädt später, deshalb hier direkt lesen.
  const PKEY = 'gw-personal-v1', OLD = 'gw-planview-proto';
  const VIEWS = [['kompakt', 'Kompakt'], ['alt', 'Bisher'], ['karten', 'Karten'], ['fluss', 'Fluss'], ['bau', 'Bauliste']];
  const okView = (v) => VIEWS.some((x) => x[0] === v);
  const rawP = () => { try { const o = JSON.parse(localStorage.getItem(PKEY) || '{}'); return o && typeof o === 'object' ? o : {}; } catch (e) { return {}; } };
  const writeView = (v) => {
    if (window.gwPersonal && gwPersonal.setPlanView) { gwPersonal.setPlanView(v); return; }
    try { const o = rawP(); o.plan = {view: v}; localStorage.setItem(PKEY, JSON.stringify(o)); } catch (e) { /* egal */ }
  };
  let view = 'kompakt';
  (function () {   // alten Prototyp-Schlüssel einmal übernehmen und löschen
    let old = null;
    try { old = localStorage.getItem(OLD); localStorage.removeItem(OLD); } catch (e) { /* egal */ }
    const o = rawP();
    if (okView(old) && !(o.plan && okView(o.plan.view))) { o.plan = {view: old}; try { localStorage.setItem(PKEY, JSON.stringify(o)); } catch (e) { /* egal */ } }
    if (o.plan && okView(o.plan.view)) view = o.plan.view;
    else if (okView(old)) view = old;
  })();

  const MACH = new Proxy({}, {get: (o, n) => window.gwMach.idOf(n)});

  // Leitungen einer Verbindung nach Stufe gruppieren: [{name, n, util, rate}]
  const lineGroups = (lines, liquid, rate) => {
    const list = window.gwBeltTiers.list(liquid);
    const ls = lines && lines.length ? lines : [{rate: rate || 0}];
    const by = new Map();
    ls.forEach((l) => {
      let t = list.findIndex(([cap]) => l.rate <= cap + 1e-6);
      if (t < 0) t = list.length - 1;
      const g = by.get(t) || {name: list[t][1], cap: list[t][0], n: 0, sum: 0};
      g.n++; g.sum += l.rate;
      by.set(t, g);
    });
    return Array.from(by.keys()).sort((a, b) => b - a).map((t) => {
      const g = by.get(t);
      return {name: g.name, n: g.n, rate: g.sum, util: Math.min(1, g.sum / g.n / g.cap), liquid: !!liquid};
    });
  };
  const gTxt = (g) => (g.n > 1 ? g.n + '× ' : '') + (g.liquid ? 'Rohr ' : 'Band ') + g.name;
  const gsTxt = (gs) => gs.map(gTxt).join(' + ');
  const takt = (s) => s.groups.map((g) => g.n + '× ' + pct(g.clock)).join(' + ');

  // Platzhalter-Baustein für Waren und Maschinen (später durch eigene Symbole ersetzbar): Badge mit Kürzel, Farbe stabil aus der Kennung.
  // Gibt es Spiel-Icons (optional), setzt gwDecorate sie darüber.
  let colOf = () => '';
  const hueOf = (id) => { let h = 7; String(id || '?').split('').forEach((c) => { h = (h * 31 + c.charCodeAt(0)) % 360; }); return h; };
  const abbr = (name, kind) => {
    const n = String(name || '?').trim();
    if (kind === 'mach' && window.gwMach.abbr(n)) return window.gwMach.abbr(n);
    const w = n.split(/[\s-]+/).filter(Boolean);
    return (w.length > 1 ? w[0][0] + w[1][0] : n.slice(0, 2)).replace(/^./, (c) => c.toUpperCase());
  };
  const glyph = (id, kind, name, cls) => {
    const s = mk('span', 'gw-pv-ic' + (kind === 'mach' ? ' mach' : '') + (cls ? ' ' + cls : ''));
    if (id) s.dataset.item = id;
    s.style.setProperty('--pv-h', hueOf(id || name));
    const sym = id && window.gwSym && gwSym.has(id) ? gwSym.el(id) : null;
    if (sym) {
      s.classList.add('gw-sym-on');
      s.title = name || '';
      s.setAttribute('role', 'img');
      s.setAttribute('aria-label', name || '');
      s.append(sym);
    } else s.append(mk('span', 'gw-pv-ch', abbr(name, kind)));
    return s;
  };
  window.gwPV = {glyph, abbr, hueOf};
  const ic = (id, name, cls) => glyph(id, cls === 'mach' ? 'mach' : 'item', name, cls === 'mach' ? '' : cls);
  const bar = (util, color) => {
    const b = mk('span', 'gw-pv-meter');
    const i = mk('i');
    i.style.width = Math.round(Math.max(0.03, util) * 100) + '%';
    if (color) i.style.background = color;
    b.append(i);
    return b;
  };

  // ---------- A) Karten ----------
  function karten(box, d) {
    const {steps, raws, outs, byps, edges, nameOf} = d;
    const cols = new Map();
    const put = (lv, kind, r) => { if (!cols.has(lv)) cols.set(lv, {raw: [], step: [], end: []}); cols.get(lv)[kind].push(r); };
    raws.forEach((r) => put(0, 'raw', r));
    steps.forEach((r) => put(r.level, 'step', r));
    outs.concat(byps).forEach((r) => put(r.level, 'end', r));
    const levels = Array.from(cols.keys()).sort((a, b) => a - b);
    const lastStep = Math.max(...steps.map((s) => s.level));
    const grid = mk('div', 'gw-pv-cols');
    levels.forEach((lv) => {
      const c = cols.get(lv);
      const col = mk('section', 'gw-pv-col');
      const head = c.raw.length ? 'Rohstoffe' : c.end.length && !c.step.length ? 'Ausgang' : lv === lastStep ? 'Endprodukt' : 'Zwischenprodukte · Stufe ' + lv;
      col.append(mk('h4', 'gw-pv-colh', head));
      c.raw.sort((a, b) => b.rate - a.rate).forEach((r) => {
        const card = mk('article', 'gw-pv-card gw-pv-raw');
        const top = mk('div', 'gw-pv-head');
        top.append(ic(r.itemId, r.item, 'lg'), mk('div', 'gw-pv-ttl', r.item), mk('div', 'gw-pv-rate', fmt(r.rate) + unitOf(r.liquid) + '/min'));
        card.append(top);
        const sub = r.supplied ? 'von euch angeliefert' : r.extractors != null ? '≈ ' + r.extractors + '× ' + r.extractor : r.extractor;
        card.append(mk('div', 'gw-pv-sub', sub));
        const gs = lineGroups(null, r.liquid, r.rate);
        const row = mk('div', 'gw-pv-bl');
        row.append(mk('span', 'gw-pv-bt', gsTxt(gs)), bar(gs[0].util, colOf(r.itemId)), mk('span', 'gw-pv-bp', pct(gs[0].util)));
        card.append(row);
        col.append(card);
      });
      c.step.sort((a, b) => a.item.localeCompare(b.item)).forEach((s) => {
        const card = mk('article', 'gw-pv-card');
        const top = mk('div', 'gw-pv-head');
        const t = mk('div', 'gw-pv-ttl');
        t.append(mk('b', null, s.item), mk('span', 'gw-pv-sub', s.recipe));
        top.append(ic(s.itemId, s.item, 'lg'), t, mk('div', 'gw-pv-rate', fmt(s.rate) + '/min'));
        card.append(top);
        const m = mk('div', 'gw-pv-mach');
        const mt = mk('div', 'gw-pv-ttl');
        mt.append(mk('b', null, fmt(s.machines) + '× ' + s.machine), mk('span', 'gw-pv-sub', takt(s) + (s.sloops ? ' · ' + s.sloops + ' Sloops' : '')));
        m.append(ic(MACH[s.machine], s.machine, 'mach'), mt, mk('div', 'gw-pv-mw', mwTxt(s.mw)));
        card.append(m);
        const io = (list, dir) => {
          const ul = mk('ul', 'gw-pv-io');
          list.forEach((x) => {
            const li = mk('li');
            const from = dir === 'in' ? edges.find((e) => e.to === s.key && e.itemId === x.id) : null;
            li.append(mk('span', 'gw-pv-dir', dir === 'in' ? '→' : '←'), ic(x.id, x.name), mk('span', 'gw-pv-nm', x.name + (dir === 'out' && !x.main ? ' (Nebenprodukt)' : '')),
              mk('span', 'gw-pv-num', fmt(x.rate) + unitOf(x.liquid)));
            if (from) li.title = 'von ' + nameOf(from.from);
            ul.append(li);
          });
          return ul;
        };
        card.append(io(s.ins, 'in'), io(s.outs, 'out'));
        const bl = mk('div', 'gw-pv-bls');
        bl.append(mk('div', 'gw-pv-sech', 'Bänder und Rohre'));
        s.ins.concat(s.outs).forEach((x, i) => {
          gsLines(x).forEach((g) => {
            const row = mk('div', 'gw-pv-bl');
            row.append(ic(x.id, x.name, 'sm'), mk('span', 'gw-pv-bt', gTxt(g)), bar(g.util, colOf(x.id)), mk('span', 'gw-pv-bp', pct(g.util)));
            bl.append(row);
          });
        });
        card.append(bl);
        col.append(card);
      });
      c.end.forEach((r) => {
        const card = mk('article', 'gw-pv-card gw-pv-endc' + (r.kind === 'byp' ? ' byp' : ''));
        const top = mk('div', 'gw-pv-head');
        top.append(ic(r.itemId, r.item, 'lg'), mk('div', 'gw-pv-ttl', r.item), mk('div', 'gw-pv-rate', fmt(r.rate) + unitOf(r.liquid) + '/min'));
        card.append(top, mk('div', 'gw-pv-sub', r.kind === 'byp' ? 'Nebenprodukt' : 'Ziel'));
        col.append(card);
      });
      grid.append(col);
    });
    box.append(grid);
  }
  const gsLines = (x) => lineGroups(x.lines, x.liquid, x.rate);

  // ---------- C) Bauliste ----------
  function bauliste(box, d) {
    const {steps, raws, edges, total, nameOf, levelOf} = d;
    const chips = mk('div', 'gw-pv-chips');
    const chip = (k, v) => { const c = mk('span', 'gw-pv-chip'); c.append(mk('span', null, k), mk('b', null, v)); chips.append(c); };
    if (total) {
      chip('Maschinen', fmt(total.machines));
      chip('Strom', mwTxt(total.mw));
      if (total.splitters) chip('Splitter', fmt(total.splitters));
      if (total.mergers) chip('Merger', fmt(total.mergers));
      if (total.junctions) chip('Rohrverteiler', fmt(total.junctions));
      if (total.shards) chip('Kraftsplitter', fmt(total.shards));
      if (total.sloops) chip('Somersloops', fmt(total.sloops));
    }
    const todo = mk('button', 'gw-btn gw-btn-s gw-pv-todo', 'Als To-dos übernehmen');
    todo.type = 'button';
    todo.addEventListener('click', () => { const b = document.querySelector('.gw-plan-todo'); if (b) b.click(); });
    chips.append(todo);
    box.append(chips);

    // nach Gebäude gruppiert
    const by = new Map();
    steps.forEach((s) => { if (!by.has(s.machine)) by.set(s.machine, []); by.get(s.machine).push(s); });
    const groups = Array.from(by.entries()).sort((a, b) => b[1].reduce((x, s) => x + s.machines, 0) - a[1].reduce((x, s) => x + s.machines, 0));
    box.append(mk('h4', 'gw-pv-colh', 'Gebäude'));
    groups.forEach(([name, list]) => {
      const sec = mk('section', 'gw-pv-grp');
      const n = list.reduce((x, s) => x + s.machines, 0), mw = list.reduce((x, s) => x + s.mw, 0);
      const h = mk('div', 'gw-pv-grph');
      h.append(ic(MACH[name], name, 'mach'), mk('b', null, fmt(n) + '× ' + name), mk('span', 'gw-pv-sub', mwTxt(mw)));
      sec.append(h);
      const wrap = mk('div', 'gw-pv-scroll');
      const tb = mk('table', 'gw-pv-tbl');
      const hr = mk('tr');
      ['Ware', 'Anzahl', 'Takt', 'Strom', 'Menge/min'].forEach((t, i) => hr.append(mk('th', i ? 'r' : null, t)));
      { const th = mk('thead'); th.append(hr); tb.append(th); }
      const body = mk('tbody');
      list.sort((a, b) => b.level - a.level || a.item.localeCompare(b.item)).forEach((s) => {
        const tr = mk('tr');
        const c0 = mk('td');
        const w = mk('span', 'gw-pv-cell');
        w.append(ic(s.itemId, s.item), mk('span', null, s.item));
        c0.append(w);
        tr.append(c0, mk('td', 'r', fmt(s.machines)), mk('td', 'r', takt(s) + (s.sloops ? ' · ' + s.sloops + ' Sloops' : '')), mk('td', 'r', mwTxt(s.mw)), mk('td', 'r', fmt(s.rate)));
        body.append(tr);
      });
      tb.append(body);
      wrap.append(tb);
      sec.append(wrap);
      box.append(sec);
    });

    // Rohstoffe
    if (raws.length) {
      box.append(mk('h4', 'gw-pv-colh', 'Rohstoffe'));
      const wrap = mk('div', 'gw-pv-scroll');
      const tb = mk('table', 'gw-pv-tbl');
      const hr = mk('tr');
      ['Ware', 'Menge/min', 'Förderung'].forEach((t, i) => hr.append(mk('th', i === 1 ? 'r' : null, t)));
      { const th = mk('thead'); th.append(hr); tb.append(th); }
      const body = mk('tbody');
      raws.slice().sort((a, b) => b.rate - a.rate).forEach((r) => {
        const tr = mk('tr');
        const c0 = mk('td'), w = mk('span', 'gw-pv-cell');
        w.append(ic(r.itemId, r.item), mk('span', null, r.item));
        c0.append(w);
        tr.append(c0, mk('td', 'r', fmt(r.rate) + unitOf(r.liquid)), mk('td', null, r.supplied ? 'von euch angeliefert' : r.extractors != null ? '≈ ' + r.extractors + '× ' + r.extractor : r.extractor));
        body.append(tr);
      });
      tb.append(body);
      wrap.append(tb);
      box.append(wrap);
    }

    // Bänder und Rohre
    box.append(mk('h4', 'gw-pv-colh', 'Bänder und Rohre'));
    const tiers = new Map();
    edges.forEach((e) => gsLines(e).forEach((g) => {
      const k = (g.liquid ? 'Rohr ' : 'Band ') + g.name;
      tiers.set(k, (tiers.get(k) || 0) + g.n);
    }));
    const tc = mk('div', 'gw-pv-chips');
    Array.from(tiers.entries()).sort((a, b) => a[0].localeCompare(b[0])).forEach(([k, n]) => {
      const c = mk('span', 'gw-pv-chip');
      c.append(mk('span', null, k), mk('b', null, n + '×'));
      tc.append(c);
    });
    box.append(tc);
    const wrap = mk('div', 'gw-pv-scroll');
    const tb = mk('table', 'gw-pv-tbl');
    const hr = mk('tr');
    ['Von', 'Nach', 'Ware', 'Menge/min', 'Stränge'].forEach((t, i) => hr.append(mk('th', i === 3 ? 'r' : null, t)));
    { const th = mk('thead'); th.append(hr); tb.append(th); }
    const body = mk('tbody');
    edges.slice().sort((a, b) => (levelOf(a.from) - levelOf(b.from)) || (levelOf(a.to) - levelOf(b.to)) || a.item.localeCompare(b.item)).forEach((e) => {
      const tr = mk('tr');
      const c2 = mk('td'), w = mk('span', 'gw-pv-cell');
      w.append(ic(e.itemId, e.item), mk('span', null, e.item));
      c2.append(w);
      const gs = gsLines(e);
      tr.append(mk('td', null, nameOf(e.from)), mk('td', null, nameOf(e.to)), c2, mk('td', 'r', fmt(e.rate) + unitOf(e.liquid)), mk('td', null, gsTxt(gs)));
      body.append(tr);
    });
    tb.append(body);
    wrap.append(tb);
    box.append(wrap);
  }

  // ---------- B) Fluss ----------
  const SVGNS = 'http://www.w3.org/2000/svg';
  const sv = (tag, attrs, txt) => {
    const e = document.createElementNS(SVGNS, tag);
    if (attrs) Object.keys(attrs).forEach((k) => e.setAttribute(k, attrs[k]));
    if (txt != null) e.textContent = txt;
    return e;
  };
  const cut = (t, n) => (t.length > n ? t.slice(0, n - 1) + '…' : t);
  const NW = 320, GX = 600, GY = 56;

  function fluss(box, d, made) {
    const {steps, raws, outs, byps, edges, nameOf} = d;
    const nodes = new Map();
    const add = (r, kind, h) => nodes.set(r.key, {id: r.key, kind, d: r, level: r.level, h, w: NW, ins: [], outs: []});
    raws.forEach((r) => add(r, 'raw', 92));
    steps.forEach((r) => add(r, 'step', 124));
    outs.forEach((r) => add(r, 'out', 84));
    byps.forEach((r) => add(r, 'byp', 84));
    const es = edges.filter((e) => nodes.has(e.from) && nodes.has(e.to));
    es.forEach((e) => { nodes.get(e.from).outs.push(e); nodes.get(e.to).ins.push(e); });
    const lv = Array.from(new Set(Array.from(nodes.values()).map((n) => n.level))).sort((a, b) => a - b);
    const cols = lv.map((L) => Array.from(nodes.values()).filter((n) => n.level === L).sort((a, b) => a.d.item.localeCompare(b.d.item)));
    const place = () => cols.forEach((c) => {
      const hs = c.reduce((a, n) => a + n.h, 0) + (c.length - 1) * GY;
      let y = -hs / 2;
      c.forEach((n) => { n.y = y; y += n.h + GY; });
    });
    place();
    const mid = (n) => n.y + n.h / 2;
    const sweep = (fwd) => {
      (fwd ? cols : cols.slice().reverse()).forEach((c) => {
        c.forEach((n) => {
          const nb = (fwd ? n.ins : n.outs).map((e) => nodes.get(fwd ? e.from : e.to));
          n.bc = nb.length ? nb.reduce((a, m) => a + mid(m), 0) / nb.length : mid(n);
        });
        c.sort((a, b) => a.bc - b.bc);
        const hs = c.reduce((a, n) => a + n.h, 0) + (c.length - 1) * GY;
        let y = -hs / 2;
        c.forEach((n) => { n.y = y; y += n.h + GY; });
      });
    };
    // Kreuzungen zählen (Kanten zwischen denselben zwei Spalten) und die beste Reihenfolge behalten
    const crossings = () => {
      let c = 0;
      for (let i = 0; i < es.length; i++) for (let j = i + 1; j < es.length; j++) {
        const a = es[i], b = es[j], af = nodes.get(a.from), at2 = nodes.get(a.to), bf = nodes.get(b.from), bt = nodes.get(b.to);
        if (af.level !== bf.level || at2.level !== bt.level || af === bf || at2 === bt) continue;
        if ((mid(af) - mid(bf)) * (mid(at2) - mid(bt)) < 0) c++;
      }
      return c;
    };
    let best = {c: crossings(), o: cols.map((c) => c.slice())};
    [true, false, true, false, true, false].forEach((f) => {
      sweep(f);
      const c = crossings();
      if (c < best.c) best = {c, o: cols.map((x) => x.slice())};
    });
    best.o.forEach((o, i) => { cols[i] = o; });
    place();
    cols.forEach((c, i) => c.forEach((n) => { n.x = i * GX; }));
    // Ein- und Ausgangshöhen je Kante
    const spread = (n, list, key) => {
      list.sort((a, b) => mid(nodes.get(key === 'in' ? a.from : a.to)) - mid(nodes.get(key === 'in' ? b.from : b.to)));
      const step = Math.min(18, (n.h - 28) / Math.max(1, list.length));
      list.forEach((e, i) => { e[key + 'Y'] = mid(n) + (i - (list.length - 1) / 2) * step; });
    };
    nodes.forEach((n) => { spread(n, n.ins, 'in'); spread(n, n.outs, 'out'); });
    const maxRate = Math.max(1, ...es.map((e) => e.rate));
    const wOf = (e) => Math.max(3, Math.min(30, 30 * e.rate / maxRate));

    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    nodes.forEach((n) => { x0 = Math.min(x0, n.x); y0 = Math.min(y0, n.y); x1 = Math.max(x1, n.x + n.w); y1 = Math.max(y1, n.y + n.h); });
    const PAD = 40;
    x0 -= PAD; y0 -= PAD; x1 += PAD; y1 += PAD;

    const stage = mk('div', 'gw-pv-stage');
    const tools = mk('div', 'gw-pv-tools');
    const btn = (txt, label, fn) => { const b = mk('button', 'gw-btn', txt); b.type = 'button'; if (label) b.setAttribute('aria-label', label); b.addEventListener('click', fn); tools.append(b); return b; };
    const svg = sv('svg', {class: 'gw-pv-svg', role: 'img', 'aria-label': 'Produktionsfluss'});
    const view = {x: x0, y: y0, w: x1 - x0, h: y1 - y0};
    const apply = () => svg.setAttribute('viewBox', view.x + ' ' + view.y + ' ' + view.w + ' ' + view.h);
    const fit = (all) => {
      const cw = stage.clientWidth || 800;
      const W = x1 - x0, H = y1 - y0;
      const s0 = Math.min(cw / W, 1.4), s = all === true ? s0 : Math.max(s0, 0.8);
      if (!document.fullscreenElement && !stage.classList.contains('gw-pv-fs')) stage.style.height = Math.round(Math.min(780, Math.max(380, H * s + 30))) + 'px';
      else stage.style.height = '';
      const ch = stage.clientHeight || 500, s2 = all === true ? Math.min(s0, ch / H) : s;
      view.w = cw / s2; view.h = ch / s2;
      view.x = all === true || W <= view.w ? x0 - (view.w - W) / 2 : x0; view.y = y0 - (view.h - H) / 2;
      apply();
    };
    const zoom = (f, cx, cy) => {
      const r = svg.getBoundingClientRect();
      const px = cx == null ? 0.5 : (cx - r.left) / r.width, py = cy == null ? 0.5 : (cy - r.top) / r.height;
      const nw = Math.min(8000, Math.max(200, view.w / f)), k = nw / view.w;
      view.x += (view.w - nw) * px; view.y += (view.h * (1 - k)) * py;
      view.w = nw; view.h *= k;
      apply();
    };
    btn('−', 'Herauszoomen', () => zoom(1 / 1.25));
    btn('+', 'Hineinzoomen', () => zoom(1.25));
    btn('Einpassen', null, () => fit(true));
    const full = btn('Vollbild', null, () => {
      if (document.fullscreenElement === stage) { document.exitFullscreen().catch(() => {}); return; }
      if (stage.requestFullscreen) stage.requestFullscreen().catch(() => stage.classList.toggle('gw-pv-fs'));
      else stage.classList.toggle('gw-pv-fs');
    });
    const fsChange = () => { full.textContent = document.fullscreenElement === stage ? 'Schließen' : 'Vollbild'; stage.classList.toggle('gw-pv-fs', document.fullscreenElement === stage); setTimeout(fit, 60); };
    document.addEventListener('fullscreenchange', fsChange);
    made.off.push(() => document.removeEventListener('fullscreenchange', fsChange));

    // Kanten
    const eg = sv('g'), ng = sv('g'), lg = sv('g');
    svg.append(eg, ng, lg);
    const bez = (e) => {
      const f = nodes.get(e.from), t = nodes.get(e.to);
      const ax = f.x + f.w, ay = e.outY, bx = t.x, by = e.inY, dx = (bx - ax) * 0.5;
      return {ax, ay, bx, by, dx};
    };
    const at = (b, t) => {
      const u = 1 - t, c1x = b.ax + b.dx, c2x = b.bx - b.dx;
      return {x: u * u * u * b.ax + 3 * u * u * t * c1x + 3 * u * t * t * c2x + t * t * t * b.bx,
        y: u * u * u * b.ay + 3 * u * u * t * b.ay + 3 * u * t * t * b.by + t * t * t * b.by};
    };
    es.forEach((e) => {
      const b = bez(e);
      const p = sv('path', {d: `M${b.ax},${b.ay} C${b.ax + b.dx},${b.ay} ${b.bx - b.dx},${b.by} ${b.bx},${b.by}`, class: 'gw-pv-edge' + (e.liquid ? ' liq' : '')});
      p.style.stroke = colOf(e.itemId);
      p.style.strokeWidth = wOf(e);
      p.append(sv('title', null, e.item + ': ' + fmt(e.rate) + unitOf(e.liquid) + '/min · ' + gsTxt(gsLines(e))));
      eg.append(p);
    });
    // Knoten
    nodes.forEach((n) => {
      const g = sv('g', {class: 'gw-pv-node ' + n.kind, transform: `translate(${n.x},${n.y})`});
      g.append(sv('rect', {class: 'gw-pv-nr', width: n.w, height: n.h, rx: 12}));
      const acc = sv('rect', {class: 'gw-pv-acc', width: 6, height: n.h - 16, x: 0, y: 8, rx: 3});
      acc.style.fill = colOf(n.d.itemId);
      g.append(acc);
      svgIcon(g, n.d.itemId, n.d.item, 18, 16, 48);
      const pre = n.kind === 'out' ? 'Ziel · ' : n.kind === 'byp' ? 'Nebenprodukt · ' : '';
      g.append(sv('text', {class: 'gw-pv-t1', x: 80, y: 38}, cut(n.d.item, 20)));
      g.append(sv('text', {class: 'gw-pv-t2', x: 80, y: 63}, pre + fmt(n.d.rate) + unitOf(n.d.liquid) + '/min'));
      if (n.kind === 'step') {
        const s = n.d;
        svgIcon(g, MACH[s.machine], s.machine, 18, 82, 30);
        g.append(sv('text', {class: 'gw-pv-t3', x: 58, y: 103}, cut(fmt(s.machines) + '× ' + s.machine + ' · ' + takt(s), 28)));
      } else if (n.kind === 'raw') {
        g.append(sv('text', {class: 'gw-pv-t3', x: 80, y: 82}, cut(n.d.supplied ? 'von euch angeliefert' : n.d.extractors != null ? '≈ ' + n.d.extractors + '× ' + n.d.extractor : n.d.extractor, 26)));
      }
      g.append(sv('title', null, n.d.item));
      ng.append(g);
    });
    // Beschriftung an den Kanten: im Zwischenraum rechts neben der Quell-Spalte, je Zwischenraum von oben nach unten entzerrt
    const labs = es.map((e) => {
      const bz = bez(e), tx = bz.ax + Math.min(GX - NW, bz.bx - bz.ax) / 2;
      let lo = 0, hi = 1;
      for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; if (at(bz, m).x < tx) lo = m; else hi = m; }
      const p = at(bz, (lo + hi) / 2), gs = gsLines(e);
      const tier = gs[0].name + (gs[0].n > 1 ? ' ×' + gs[0].n : '') + (gs.length > 1 ? ' +' : '');
      const txt = fmt(e.rate) + unitOf(e.liquid) + ' · ' + (e.liquid ? 'R ' : '') + tier;
      return {e, x: tx, y: p.y, txt, w: Math.min(GX - NW - 12, txt.length * 9.6 + 48), h: 32, gap: nodes.get(e.from).x};
    });
    const byGap = new Map();
    labs.forEach((l) => { if (!byGap.has(l.gap)) byGap.set(l.gap, []); byGap.get(l.gap).push(l); });
    byGap.forEach((list) => {
      list.sort((a, b) => a.y - b.y);
      for (let i = 1; i < list.length; i++) if (list[i].y - list[i - 1].y < 36) list[i].y = list[i - 1].y + 36;
      const shift = (list.reduce((a, l) => a + l.y, 0) - list.reduce((a, l) => a + l.e.outY, 0)) / list.length;   // wieder Richtung Kanten schieben
      list.forEach((l) => { l.y -= Math.max(0, shift); });
      for (let i = 1; i < list.length; i++) if (list[i].y - list[i - 1].y < 36) list[i].y = list[i - 1].y + 36;
    });
    labs.forEach((l) => {
      const g = sv('g', {class: 'gw-pv-lbl', transform: 'translate(' + (l.x - l.w / 2) + ',' + (l.y - l.h / 2) + ')'});
      g.append(sv('rect', {width: l.w, height: l.h, rx: 16}));
      svgIcon(g, l.e.itemId, l.e.item, 6, 5, 22);
      g.append(sv('text', {x: 34, y: 22}, cut(l.txt, Math.floor((l.w - 40) / 9.6))));
      g.append(sv('title', null, l.e.item + ': ' + gsTxt(gsLines(l.e))));
      lg.append(g);
    });

    // Zoom und Verschieben
    svg.addEventListener('wheel', (ev) => { ev.preventDefault(); zoom(ev.deltaY < 0 ? 1.15 : 1 / 1.15, ev.clientX, ev.clientY); }, {passive: false});
    let drag = null;
    gwGreif.still(svg);
    svg.addEventListener('pointerdown', (ev) => { if (ev.button > 2) return; drag = {x: ev.clientX, y: ev.clientY}; svg.setPointerCapture(ev.pointerId); svg.classList.add('drag'); });
    svg.addEventListener('pointermove', (ev) => {
      if (!drag) return;
      const r = svg.getBoundingClientRect(), s = view.w / r.width;
      view.x -= (ev.clientX - drag.x) * s; view.y -= (ev.clientY - drag.y) * s;
      drag = {x: ev.clientX, y: ev.clientY};
      apply();
    });
    const end = () => { drag = null; svg.classList.remove('drag'); };
    svg.addEventListener('pointerup', end);
    svg.addEventListener('pointercancel', end);
    stage.append(svg, tools, mk('span', 'gw-pv-hint', 'Ziehen verschiebt (auch Mausrad-Klick und rechte Taste), Mausrad zoomt'));
    box.append(stage);
    made.fit = fit;
    made.stage = stage;
    if ('ResizeObserver' in window) {
      if (made.ro) made.ro.disconnect();
      made.ro = new ResizeObserver(() => { if (made.fit && made.stage && made.stage.clientWidth) made.fit(); });
      made.ro.observe(stage);
    }
    fit();
  }
  // Spiel-Icon im SVG, sonst Platzhalter mit Anfangsbuchstabe
  const svgIcon = (g, id, name, x, y, size) => {
    const ph = sv('g', {class: 'gw-pv-sph'});
    const mach = !!(id && window.gwMach.MD[id]);
    const c = sv('rect', {x, y, width: size, height: size, rx: mach ? size / 6 : size / 2.6});
    c.style.setProperty('--pv-h', hueOf(id || name));
    const nm = mach ? window.gwMach.nameOf(id) : name;
    const sym = id && window.gwSym && gwSym.has(id) ? gwSym.el(id) : null;
    if (sym) {
      const pad = size * 0.14;
      sym.setAttribute('x', x + pad); sym.setAttribute('y', y + pad);
      sym.setAttribute('width', size - 2 * pad); sym.setAttribute('height', size - 2 * pad);
      ph.classList.add('gw-sym-on');
      ph.append(c, sym);
    } else ph.append(c, sv('text', {x: x + size / 2, y: y + size * 0.64, 'text-anchor': 'middle', style: 'font-size:' + Math.round(size * 0.4) + 'px'}, abbr(nm, mach ? 'mach' : 'item')));
    g.append(ph);
    const u = window.gwIcon ? gwIcon(id) : '';
    if (u) {
      const img = sv('image', {x, y, width: size, height: size, href: u, class: 'gw-ico det'});
      img.addEventListener('load', () => ph.remove());
      img.addEventListener('error', () => img.remove());
      g.append(img);
    }
  };

  // ---------- Umschalter und Einhängen ----------
  const planer = document.getElementById('planer');
  const result = document.getElementById('plan-ergebnis');
  const oldView = document.querySelector('.gw-planview');
  if (!planer || !result || !oldView) return;
  gwGreif.rollen(planer, '.gw-pk-g, .gw-pv-scroll');

  const bar0 = mk('div', 'gw-pv-switch');
  bar0.setAttribute('role', 'group');
  bar0.setAttribute('aria-label', 'Ansicht');
  bar0.append(mk('span', 'gw-pv-swl', 'Ansicht'));
  const seg = mk('div', 'gw-seg');
  VIEWS.forEach(([id, name]) => {
    const l = mk('label');
    const i = mk('input');
    i.type = 'radio'; i.name = 'gw-pv-view'; i.value = id; i.checked = id === view; i.className = 'gw-pv-radio';
    l.append(i, mk('span', null, name));
    seg.append(l);
  });
  bar0.append(seg);
  result.parentNode.insertBefore(bar0, result);

  const host = mk('div', 'gw-pv-host' + (view === 'alt' || view === 'kompakt' ? '' : ' dash-skeleton'));
  host.id = 'plan-pv';
  host.dataset.draw = 'planviews';
  host.dataset.source = 'plan balance';
  oldView.parentNode.insertBefore(host, oldView);

  // Kompakt hat einen eigenen Kasten über dem Ergebnis (plankompakt.js); die Klappbereiche darunter bleiben erreichbar
  const kh = mk('div', 'gw-pk dash-skeleton');
  kh.id = 'plan-kompakt';
  kh.dataset.draw = 'plankompakt';
  kh.dataset.source = 'plan balance storage recipes items';
  result.parentNode.insertBefore(kh, result);
  const own = () => view !== 'alt' && view !== 'kompakt';

  const setView = (v) => {
    view = v;
    host.classList.toggle('dash-skeleton', own() && !host.firstChild);
    sync();
    dash.draw('planviews');
    if (view === 'alt') dash.draw('plangraph');
    if (view === 'kompakt') dash.draw('plankompakt'); else dash.draw('plansummary');
  };
  const sync = () => { oldView.classList.toggle('gw-pv-hide', view !== 'alt'); host.hidden = !own(); planer.classList.toggle('gw-pv-on', own());
    kh.hidden = view !== 'kompakt'; result.hidden = view === 'kompakt'; planer.classList.toggle('gw-pk-on', view === 'kompakt'); };
  bar0.addEventListener('change', (ev) => {
    if (!ev.target.classList.contains('gw-pv-radio')) return;
    setView(ev.target.value);
    writeView(view);
  });
  // Wahl in den Einstellungen (Anpassen → Planer) wirkt sofort
  window.addEventListener('gw-planview', (ev) => {
    const v = ev.detail;
    if (!okView(v) || v === view) return;
    setView(v);
    bar0.querySelectorAll('.gw-pv-radio').forEach((r) => { r.checked = r.value === view; });
  });
  sync();

  const prep = (rows) => {
    const steps = rows.filter((r) => r.kind === 'step'), raws = rows.filter((r) => r.kind === 'raw');
    const outs = rows.filter((r) => r.kind === 'out'), byps = rows.filter((r) => r.kind === 'byp');
    const edges = rows.filter((r) => r.kind === 'edge');
    const names = new Map();
    steps.forEach((r) => names.set(r.key, r.item));
    raws.forEach((r) => names.set(r.key, r.item));
    outs.forEach((r) => names.set(r.key, r.item + ' (Ausgang)'));
    byps.forEach((r) => names.set(r.key, r.item + ' (Nebenprodukt)'));
    const lvl = new Map();
    steps.concat(raws, outs, byps).forEach((r) => lvl.set(r.key, r.level));
    return {steps, raws, outs, byps, edges, total: rows.find((r) => r.kind === 'total'), nameOf: (k) => names.get(k) || k, levelOf: (k) => lvl.get(k) || 0};
  };

  dash.draw('planviews', {
    mount: () => ({off: [], ro: null, fit: null, stage: null}),
    update: (el, made) => {
      sync();
      if (!own()) return;
      const r = dash.data('plan');
      if (r.status === 'loading') return;
      el.classList.remove('dash-skeleton');
      if (made.ro) { made.ro.disconnect(); made.ro = null; }
      made.fit = null; made.stage = null;
      made.off.forEach((f) => f());
      made.off = [];
      if (r.status !== 'ok' || !Array.isArray(r.data)) { el.replaceChildren(mk('p', 'gw-pv-empty', 'Der Plan konnte nicht berechnet werden.')); return; }
      const d = prep(r.data);
      if (!d.steps.length && !d.raws.length) { el.replaceChildren(mk('p', 'gw-pv-empty', '—')); return; }
      colOf = (id) => colorMap(r.data).get(id) || '';
      const box = mk('div', 'gw-pv-view gw-pv-v-' + view);
      if (view === 'karten') karten(box, d);
      else if (view === 'bau') bauliste(box, d);
      else fluss(box, d, made);
      el.replaceChildren(box);
      if (view === 'fluss' && made.fit) made.fit();
    },
    unmount: (el, made) => { (made.off || []).forEach((f) => f()); if (made.ro) made.ro.disconnect(); }
  });
})();
