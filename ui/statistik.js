// Statistik: Verlauf über alle bekannten Spielstände einer Welt und Vergleich zweier Stände.
// Desktop: die App merkt sich jeden Stand (history.json im App-Datenordner). Browser: der Datensatz „history“ im Export.
(function () {
  const app = window.gwApp || {};
  const mk = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  };
  const fmt = (v, d) => gwFmt(v, d);
  const r1 = (v) => Math.round(v * 10) / 10;
  // große Zahlen kurz: 72,7 Mio.
  const fmtC = (v) => {
    const a = Math.abs(v);
    if (a >= 1e9) return fmt(r1(v / 1e9)) + ' Mrd.';
    if (a >= 1e6) return fmt(r1(v / 1e6)) + ' Mio.';
    if (a >= 1e5) return fmt(Math.round(v / 1e3)) + ' Tsd.';
    return fmt(a >= 100 ? Math.round(v) : r1(v));
  };
  const fmtH = (h) => fmt(r1(h)) + ' h';
  const fmtDay = (ms) => new Date(ms).toLocaleString('de-AT', {day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit'});
  const short = (n) => String(n || '').replace(/^.*?_(autosave_\d+|continue)$/i, '$1');

  const KEY = 'gw-verlauf-v1';
  const S = {range: 'all', items: null};
  try { Object.assign(S, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { /* Standard */ }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify({range: S.range, items: S.items})); } catch (e) { /* egal */ } };

  // ---------- Verlauf laden ----------
  const tidy = (list) => {
    const seen = new Map();
    (list || []).forEach((h) => { if (h && h.metrics && h.savedMs != null) seen.set(h.savedMs, h); });
    return [...seen.values()].sort((a, b) => a.savedMs - b.savedMs);
  };
  let H = {key: null, list: null, err: null, busy: false};
  const waiting = new Set();
  function history(name) {
    const s = dash.data('__save');
    if (s.status !== 'ok') return {state: 'busy'};
    const cur = s.data[0];
    if (!app.desktop) {
      const h = dash.data('history');
      return {state: 'ok', list: tidy(h.status === 'ok' ? h.data : []), cur};
    }
    if (name) waiting.add(name);
    const key = app.current() + '|' + cur.savedMs;
    if (H.key !== key) {
      H = {key, list: null, err: null, busy: true};
      const done = () => { H.busy = false; waiting.forEach((n) => dash.draw(n)); };
      app.invoke('history', {path: app.current()})
        .then((d) => { if (H.key === key) { H.list = tidy(d); done(); } })
        .catch((e) => { if (H.key === key) { H.err = String(e); done(); } });
    }
    if (H.busy) return {state: 'busy'};
    if (H.err) return {state: 'error', err: H.err};
    return {state: 'ok', list: H.list, cur};
  }
  window.gwHistory = history;

  function emptyNote(box, list) {
    const one = list.length === 1;
    box.append(gwNote(one ? 'Erst ein Spielstand bekannt.' : 'Noch kein Spielstand bekannt.',
      app.desktop ? 'Die App merkt sich jeden Spielstand dieser Welt, auch wenn der Autosave später überschrieben wird. Ab dem zweiten Stand erscheinen hier Kurven und Vergleiche.'
        : 'Diese Browser-Version enthält nur einen Spielstand. In der Desktop-App sammelt sich der Verlauf von selbst.'));
  }
  function status(box, h) {
    box.replaceChildren();
    if (h.state === 'busy') { box.append(mk('span', 'lbl', 'Verlauf wird zusammengestellt …')); return true; }
    if (h.state === 'error') { box.append(mk('span', 'lbl', 'Verlauf nicht verfügbar: ' + h.err)); return true; }
    if (h.list.length < 2) { emptyNote(box, h.list); return true; }
    return false;
  }
  const hours = (h) => h.playSeconds / 3600;
  const metric = (h, k) => (h.metrics && typeof h.metrics[k] === 'number' ? h.metrics[k] : null);

  // ---------- Liniendiagramm mit gemeinsamer Zeitachse ----------
  // o: {title, unit, series: [{name, color, v: [Wert je Stand]}]}; rows: die Stände; xdom: Spielzeit-Bereich; group: alle Diagramme der Ansicht
  const SVGNS = 'http://www.w3.org/2000/svg';
  function lineChart(host, o, rows, xdom, group) {
    const card = mk('div', 'gw-vl-card');
    host.append(card);
    const hd = mk('div', 'gw-vl-hd');
    hd.append(mk('h4', null, o.title));
    const unit = o.unit ? ' ' + o.unit : '';
    const multi = o.series.length > 1;
    const big = mk('span', 'gw-vl-big');
    if (!multi) hd.append(big);
    card.append(hd);
    const leg = mk('div', 'gw-vl-leg');
    const legVals = o.series.map((s) => {
      const it = mk('span', 'gw-vl-li');
      const sw = mk('i');
      sw.style.background = s.color;
      const v = mk('b');
      it.append(sw, document.createTextNode(s.name + ' '), v);
      leg.append(it);
      return v;
    });
    if (multi) card.append(leg);
    const wrap = mk('div', 'gw-vl-plot');
    card.append(wrap);

    const xs = rows.map(hours);
    const W = Math.max(240, Math.floor(wrap.clientWidth || card.clientWidth || 320));
    const Hh = 150;
    const all = o.series.flatMap((s) => s.v.filter((v) => v != null));
    let lo = d3.min(all), hi = d3.max(all);
    if (lo >= 0 && lo < hi * 0.35) lo = 0;
    if (lo === hi) { hi = hi + (Math.abs(hi) || 1) * 0.1; lo = lo - (Math.abs(lo) || 1) * 0.1; if (lo < 0 && d3.min(all) >= 0) lo = 0; }
    const y = d3.scaleLinear().domain([lo, hi]).nice(4);
    const yt = y.ticks(4);
    const yLbl = yt.map(fmtC);
    const ML = Math.max(26, 8 + 6.4 * d3.max(yLbl, (t) => t.length));
    const ends = multi ? o.series.map((s) => s.name) : [];
    const MR = multi ? 14 + 6.2 * d3.max(ends, (t) => t.length) : 10;
    const MT = 8, MB = 22;
    const x = d3.scaleLinear().domain(xdom).range([ML, W - MR]);
    y.range([Hh - MB, MT]);

    const svg = document.createElementNS(SVGNS, 'svg');
    svg.setAttribute('width', W);
    svg.setAttribute('height', Hh);
    svg.setAttribute('role', 'img');
    svg.setAttribute('tabindex', '0');
    const last = (s) => { for (let i = s.v.length - 1; i >= 0; i--) if (s.v[i] != null) return i; return -1; };
    const first = (s) => s.v.findIndex((v) => v != null);
    svg.setAttribute('aria-label', o.title + ', ' + o.series.map((s) => {
      const a = first(s), b = last(s);
      return s.name + ' von ' + fmtC(s.v[a]) + ' auf ' + fmtC(s.v[b]) + unit;
    }).join(', ') + '. Pfeiltasten wählen einen Spielstand.');
    const sel = d3.select(svg);
    // Raster und Achsen zurückhaltend
    sel.append('g').attr('class', 'gw-vl-grid').selectAll('line').data(yt).join('line')
      .attr('x1', ML).attr('x2', W - MR).attr('y1', (t) => Math.round(y(t)) + 0.5).attr('y2', (t) => Math.round(y(t)) + 0.5);
    sel.append('g').attr('class', 'gw-vl-ax').selectAll('text').data(yt).join('text')
      .attr('x', ML - 6).attr('y', (t) => y(t)).attr('dy', '0.32em').attr('text-anchor', 'end').text((t, i) => yLbl[i]);
    const xt = x.ticks(Math.max(2, Math.min(6, Math.floor((W - ML - MR) / 70))));
    sel.append('g').attr('class', 'gw-vl-ax').selectAll('text').data(xt).join('text')
      .attr('x', (t) => x(t)).attr('y', Hh - 6).attr('text-anchor', 'middle').text((t) => fmt(t) + ' h');
    // Linien, Punkte bei wenigen Ständen
    o.series.forEach((s) => {
      const line = d3.line().defined((v) => v != null).x((v, i) => x(xs[i])).y((v) => y(v));
      sel.append('path').attr('class', 'gw-vl-line').attr('d', line(s.v)).attr('stroke', s.color);
      if (xs.length <= 24) {
        sel.append('g').selectAll('circle').data(s.v.map((v, i) => [v, i]).filter((p) => p[0] != null)).join('circle')
          .attr('class', 'gw-vl-dot').attr('cx', (p) => x(xs[p[1]])).attr('cy', (p) => y(p[0])).attr('r', 3).attr('fill', s.color);
      }
    });
    // Namen am Linienende, Überlappungen auseinanderschieben
    if (multi) {
      const lab = o.series.map((s, i) => ({i, y: last(s) >= 0 ? y(s.v[last(s)]) : null, name: s.name})).filter((l) => l.y != null).sort((a, b) => a.y - b.y);
      for (let k = 1; k < lab.length; k++) if (lab[k].y - lab[k - 1].y < 12) lab[k].y = lab[k - 1].y + 12;
      const over = lab.length ? lab[lab.length - 1].y - (Hh - MB + 4) : 0;
      if (over > 0) lab.forEach((l) => { l.y -= over; });
      sel.append('g').attr('class', 'gw-vl-end').selectAll('text').data(lab).join('text')
        .attr('x', W - MR + 6).attr('y', (l) => l.y).attr('dy', '0.32em').text((l) => l.name);
    }
    // Hover: Fadenkreuz, Punkte, Tooltip; alle Diagramme der Ansicht zeigen denselben Stand
    const hov = sel.append('g').attr('class', 'gw-vl-hov').style('display', 'none');
    const vline = hov.append('line').attr('y1', MT).attr('y2', Hh - MB);
    const hdots = o.series.map((s) => hov.append('circle').attr('r', 4).attr('fill', s.color));
    wrap.append(svg);
    const tip = mk('div', 'tip');
    tip.hidden = true;
    wrap.append(tip);

    const lastAny = d3.max(o.series, last);
    const setVals = (i) => {
      o.series.forEach((s, k) => {
        let j = i;
        if (j == null) j = last(s);
        const v = j >= 0 ? s.v[j] : null;
        legVals[k].textContent = v == null ? '–' : fmtC(v) + unit;
      });
      if (!multi) {
        const s = o.series[0];
        const j = i == null ? last(s) : i;
        big.textContent = j >= 0 && s.v[j] != null ? fmtC(s.v[j]) + unit : '–';
      }
    };
    setVals(null);
    const me = {
      show(i, active) {
        hov.style('display', null);
        const cx = x(xs[i]);
        vline.attr('x1', cx).attr('x2', cx);
        o.series.forEach((s, k) => {
          const v = s.v[i];
          hdots[k].style('display', v == null ? 'none' : null).attr('cx', cx).attr('cy', v == null ? 0 : y(v));
        });
        setVals(i);
        if (!active) { tip.hidden = true; return; }
        tip.replaceChildren();
        tip.append(mk('div', null, fmtH(xs[i]) + ' · ' + short(rows[i].name)), mk('div', 't2', fmtDay(rows[i].savedMs)));
        o.series.forEach((s) => {
          const row = mk('div', 'gw-vl-tr');
          const sw = mk('i');
          sw.style.background = s.color;
          row.append(sw, document.createTextNode((multi ? s.name + ': ' : '') + (s.v[i] == null ? '–' : fmt(Math.abs(s.v[i]) >= 100 ? Math.round(s.v[i]) : r1(s.v[i])) + unit)));
          tip.append(row);
        });
        tip.hidden = false;
        const tw = tip.offsetWidth;
        tip.style.left = Math.max(0, Math.min(W - tw, cx + (cx > W / 2 ? -tw - 12 : 12))) + 'px';
        tip.style.top = '6px';
      },
      hide() { hov.style('display', 'none'); tip.hidden = true; setVals(null); },
    };
    group.push(me);
    let cur = null;
    const near = (px) => {
      const v = x.invert(px);
      let bi = 0;
      xs.forEach((t, i) => { if (Math.abs(t - v) < Math.abs(xs[bi] - v)) bi = i; });
      return bi;
    };
    const showAll = (i) => { cur = i; group.forEach((g) => g.show(i, g === me)); };
    const hideAll = () => { cur = null; group.forEach((g) => g.hide()); };
    svg.addEventListener('pointermove', (ev) => {
      const r = svg.getBoundingClientRect();
      const px = ev.clientX - r.left;
      if (px < ML - 6 || px > W - MR + 6) { hideAll(); return; }
      const i = near(px);
      if (i !== cur) showAll(i);
    });
    svg.addEventListener('pointerleave', hideAll);
    svg.addEventListener('keydown', (ev) => {
      if (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight') {
        ev.preventDefault();
        const i = cur == null ? lastAny : Math.max(0, Math.min(xs.length - 1, cur + (ev.key === 'ArrowRight' ? 1 : -1)));
        showAll(i);
      } else if (ev.key === 'Escape') hideAll();
    });
    svg.addEventListener('blur', hideAll);
    return me;
  }

  // ---------- Verlauf ----------
  const CHARTS = [
    {title: 'Strom', unit: 'GW', series: [['capGW', 'Kraftwerke gebaut'], ['consMax', 'Verbrauch max.'], ['consSnap', 'beim Speichern']]},
    {title: 'Sink-Punkte gesamt', series: [['sinkPoints', 'Sink-Punkte']]},
    {title: 'Sink-Punkte pro Minute', series: [['sinkRate', 'pro Minute']]},
    {title: 'Produktionsmaschinen', series: [['machines', 'alle'], ['idle', 'unter 50 %'], ['blocked', 'Ausgang voll']]},
    {title: 'Platzierte Bauteile', series: [['buildings', 'Bauteile']]},
    {title: 'Wege', unit: 'km', series: [['beltKm', 'Bänder'], ['wireKm', 'Leitungen'], ['pipeKm', 'Rohre'], ['tubeKm', 'Hypertubes']]},
    {title: 'Treibstoff', unit: 'm³/min', series: [['fuelMade', 'Produktion'], ['fuelNeed', 'Bedarf']]},
    {title: 'Forschung', series: [['mam', 'MAM'], ['alts', 'Alternativrezepte']]},
    {title: 'Verstärker in Maschinen', series: [['shards', 'Power Shards'], ['sloopsUsed', 'Somersloops']]},
  ];
  const RANGES = [['all', 'Alles'], [20, 'Letzte 20 h'], [5, 'Letzte 5 h']];

  function itemNames() {
    const it = dash.data('items');
    const m = new Map();
    if (it.status === 'ok') it.data.forEach((d) => m.set(d.id, d.name));
    return m;
  }
  // Maschinentypen im Verlauf: Klassenname (Build_…) → Anzeigename; ältere Einträge tragen schon den Namen
  function typeName(k) {
    if (!/^Build_/.test(k)) return k;
    const w = dash.data('wiki'), W = w.status === 'ok' && Array.isArray(w.data) && w.data[0] ? w.data[0] : null;
    const b = W && W.buildings.find((x) => x.id === k.replace('Build_', 'Desc_'));
    return b ? b.name : k.replace(/^Build_|_C$/g, '');
  }
  // Produktion je Ware; Rohstoffe ohne Herstellung zeigen den Verbrauch
  function itemSeries(rows, id) {
    const p = rows.map((h) => (h.items && h.items[id] ? h.items[id][0] : 0));
    if (p.some((v) => v > 0)) return {v: p, use: false};
    return {v: rows.map((h) => (h.items && h.items[id] ? h.items[id][1] : 0)), use: true};
  }

  dash.draw('verlauf', (box) => {
    const h = history('verlauf');
    if (status(box, h)) return;
    let rows = h.list;
    const span = hours(rows[rows.length - 1]) - hours(rows[0]);
    const canRange = rows.length >= 3 && span > 5;
    if (canRange && S.range !== 'all') {
      const cut = hours(rows[rows.length - 1]) - S.range;
      const sub = rows.filter((r) => hours(r) >= cut - 1e-6);
      if (sub.length >= 2) rows = sub;
    }
    const a = rows[0], b = rows[rows.length - 1];
    const dh = hours(b) - hours(a);

    // Kopf: Zeitraum und Wahl
    const top = mk('div', 'gw-vl-top');
    top.append(mk('p', 'note', rows.length + ' Spielstände von ' + fmtH(hours(a)) + ' bis ' + fmtH(hours(b)) + ' Spielzeit · ' + fmtDay(a.savedMs) + ' bis ' + fmtDay(b.savedMs)));
    if (canRange) {
      const seg = mk('div', 'gw-vl-seg');
      seg.setAttribute('role', 'group');
      seg.setAttribute('aria-label', 'Zeitraum');
      RANGES.forEach(([k, label]) => {
        if (k !== 'all' && span <= k) return;
        const bt = mk('button', null, label);
        bt.type = 'button';
        bt.setAttribute('aria-pressed', String(S.range === k));
        bt.addEventListener('click', () => { S.range = k; save(); dash.draw('verlauf'); });
        seg.append(bt);
      });
      top.append(seg);
    }
    box.append(top);

    // Kennzahlen über den Zeitraum
    const tiles = mk('div', 'tiles gw-vl-tiles');
    const tile = (lbl, val, unit, ctx) => {
      const c = mk('div', 'card');
      c.append(mk('div', 'lbl', lbl));
      const v = mk('div', 'val', val);
      if (unit) v.append(mk('span', 'unit', unit));
      c.append(v, mk('div', 'ctx', ctx));
      tiles.append(c);
    };
    const d = (k) => (metric(b, k) != null && metric(a, k) != null ? metric(b, k) - metric(a, k) : null);
    const sign = (v) => (v > 0 ? '+' : v < 0 ? '−' : '±');
    tile('Gespielt im Zeitraum', fmt(r1(dh)), 'h', short(a.name) + ' → ' + short(b.name));
    if (d('sinkPoints') != null && dh > 0.05) tile('Sink-Punkte pro Spielstunde', fmtC(d('sinkPoints') / dh), null, 'insgesamt ' + sign(d('sinkPoints')) + fmtC(Math.abs(d('sinkPoints'))));
    if (d('machines') != null) tile('Produktionsmaschinen', sign(d('machines')) + fmt(Math.abs(d('machines'))), null, fmt(metric(a, 'machines')) + ' → ' + fmt(metric(b, 'machines')));
    if (d('capGW') != null) tile('Kraftwerkskapazität', sign(d('capGW')) + fmt(r1(Math.abs(d('capGW')))), 'GW', fmt(metric(a, 'capGW')) + ' → ' + fmt(metric(b, 'capGW')) + ' GW');
    box.append(tiles);

    const xdom = [hours(a), hours(b)];
    if (xdom[0] === xdom[1]) xdom[1] += 1;
    const group = [];
    const C = dash.colors;
    const grid = mk('div', 'gw-vl-grid2');
    box.append(grid);
    CHARTS.forEach((c) => {
      const series = c.series.map(([k, name], i) => ({name, color: C[i % C.length], v: rows.map((r) => metric(r, k))}))
        .filter((s) => s.v.filter((v) => v != null).length >= 2);
      if (!series.length) return;
      lineChart(grid, {title: c.title, unit: c.unit, series}, rows, xdom, group);
    });

    // Warenproduktion: bis zu vier Waren
    const names = itemNames();
    const known = new Set();
    rows.forEach((r) => Object.keys(r.items || {}).forEach((id) => known.add(id)));
    if (known.size) {
      const sec = mk('div', 'gw-vl-items');
      box.append(sec);   // vor dem Zeichnen einhängen, sonst hat das Diagramm keine Breite
      sec.append(mk('h3', null, 'Warenproduktion pro Minute'));
      if (!Array.isArray(S.items)) {
        // Start: die drei meistproduzierten festen Zwischenprodukte
        const lastI = b.items || {};
        const it = dash.data('items');
        const solid = new Set(it.status === 'ok' ? it.data.filter((d) => !d.liquid && !d.raw).map((d) => d.id) : Object.keys(lastI));
        S.items = Object.keys(lastI).filter((id) => lastI[id][0] > 0 && solid.has(id)).sort((p, q) => lastI[q][0] - lastI[p][0]).slice(0, 3);
      }
      S.items = S.items.filter((id) => known.has(id)).slice(0, 4);
      const bar = mk('div', 'gw-vl-pick');
      S.items.forEach((id, i) => {
        const chip = mk('span', 'gw-vl-chip');
        const sw = mk('i');
        sw.style.background = C[i % C.length];
        const nm = mk('span', null, names.get(id) || id);
        nm.dataset.item = id;
        const x = mk('button', null, '×');
        x.type = 'button';
        x.setAttribute('aria-label', (names.get(id) || id) + ' entfernen');
        x.addEventListener('click', () => { S.items = S.items.filter((q) => q !== id); save(); dash.draw('verlauf'); });
        chip.append(sw, nm, x);
        bar.append(chip);
      });
      if (S.items.length < 4) {
        const sl = mk('select', 'dash-select');
        sl.setAttribute('aria-label', 'Ware hinzufügen');
        sl.append(new Option('+ Ware hinzufügen …', ''));
        [...known].filter((id) => !S.items.includes(id)).map((id) => [id, names.get(id) || id]).sort((p, q) => p[1].localeCompare(q[1], 'de'))
          .forEach(([id, n]) => sl.append(new Option(n, id)));
        sl.addEventListener('change', () => { if (sl.value) { S.items.push(sl.value); save(); dash.draw('verlauf'); } });
        bar.append(sl);
      }
      sec.append(bar);
      const series = S.items.map((id, i) => {
        const s = itemSeries(rows, id);
        return {name: (names.get(id) || id) + (s.use ? ' (Verbrauch)' : ''), color: C[i % C.length], v: s.v};
      });
      if (series.length) {
        const g2 = mk('div', 'gw-vl-grid1');
        sec.append(g2);
        lineChart(g2, {title: series.length === 1 ? series[0].name : 'Ausgewählte Waren', unit: '/min', series}, rows, xdom, group);
      } else sec.append(mk('p', 'note', 'Oben eine Ware wählen.'));
      sec.append(gwNote('Soll-Werte pro Minute.', 'Was die Maschinen beim Speichern herstellen würden, so wie in der Warenbilanz. Rohstoffe ohne Herstellung zeigen ihren Verbrauch.'));
    }

    // Tabelle
    const det = mk('details', 'gw-vl-tab');
    det.append(mk('summary', null, 'Als Tabelle'));
    const tw = mk('div', 'tw');
    const t = mk('table', 'gw-vl-t');
    const cols = [['Spielstand'], ['Gespeichert'], ['Spielzeit h', null, true], ['Sink-Punkte', 'sinkPoints'], ['Maschinen', 'machines'], ['unter 50 %', 'idle'], ['Kapazität GW', 'capGW'], ['Bauteile', 'buildings'], ['Bänder km', 'beltKm'], ['MAM', 'mam'], ['Alternativ', 'alts']];
    const th = mk('thead'), trh = mk('tr');
    cols.forEach((c, i) => trh.append(mk('th', i >= 2 ? 'r' : null, c[0])));
    th.append(trh);
    const tb = mk('tbody');
    rows.slice().reverse().forEach((r) => {
      const tr = mk('tr');
      tr.append(mk('td', null, short(r.name)), mk('td', null, fmtDay(r.savedMs)), mk('td', 'r', fmt(r1(hours(r)))));
      cols.slice(3).forEach((c) => { const v = metric(r, c[1]); tr.append(mk('td', 'r', v == null ? '–' : fmt(v))); });
      tb.append(tr);
    });
    t.append(th, tb);
    tw.append(t);
    det.append(tw);
    box.append(det);
  });

  // ---------- Vergleich ----------
  const CMP = [
    ['playHours', 0], ['sinkPoints', 1], ['sinkRate', 1], ['capGW', 1], ['runGW', 1], ['consMax', 0], ['consSnap', 0], ['fuelMade', 1], ['fuelNeed', 0],
    ['machines', 1], ['idle', -1], ['blocked', -1], ['buildings', 1], ['beltKm', 0], ['pipeKm', 0], ['tubeKm', 0], ['wireKm', 0],
    ['tier', 1], ['phase', 1], ['mam', 1], ['alts', 1], ['unclaimed', -1], ['shards', 1], ['sloopsUsed', 1], ['coupons', 0], ['kills', 0],
  ];
  const pick = {a: null, b: null};
  function deltaCell(v, dir, unit) {
    const td = mk('td', 'r gw-vg-d');
    if (v == null) { td.textContent = '–'; return td; }
    const z = Math.abs(v) < 0.05;
    if (z) { td.textContent = '±0'; td.classList.add('zero'); return td; }
    td.textContent = (v > 0 ? '▲ +' : '▼ −') + fmt(Math.abs(v) >= 100 ? Math.round(Math.abs(v)) : r1(Math.abs(v))) + (unit || '');
    if (dir) td.classList.add((v > 0) === (dir > 0) ? 'ok' : 'bad');
    return td;
  }
  function table(head, cls) {
    const tw = mk('div', 'tw');
    const t = mk('table', cls);
    const th = mk('thead'), tr = mk('tr');
    head.forEach((h, i) => tr.append(mk('th', i ? 'r' : null, h)));
    th.append(tr);
    const tb = mk('tbody');
    t.append(th, tb);
    tw.append(t);
    return {tw, tb};
  }
  // lange Listen: erst die größten Veränderungen, Rest auf Wunsch
  function moreRows(tb, list, n, render, label) {
    const show = (all) => { tb.replaceChildren(); (all ? list : list.slice(0, n)).forEach((r) => tb.append(render(r))); };
    show(false);
    if (list.length <= n) return null;
    const bt = mk('button', 'gw-btn', 'Alle ' + list.length + ' ' + label + ' zeigen');
    bt.type = 'button';
    bt.addEventListener('click', () => {
      const all = bt.dataset.all !== '1';
      bt.dataset.all = all ? '1' : '';
      show(all);
      bt.textContent = all ? 'Nur die größten Veränderungen' : 'Alle ' + list.length + ' ' + label + ' zeigen';
      if (window.gwDecorate) window.gwDecorate(tb);
    });
    return bt;
  }

  dash.draw('vergleich', (box) => {
    const h = history('vergleich');
    if (status(box, h)) return;
    const list = h.list;
    const ov = dash.data('overview');
    const meta = new Map(ov.status === 'ok' ? ov.data.map((r) => [r.key, r]) : []);
    const byMs = (ms) => list.find((r) => r.savedMs === ms);
    let B = byMs(pick.b) || byMs(h.cur.savedMs) || list[list.length - 1];
    let A = byMs(pick.a);
    if (!A || A === B) A = list[list.indexOf(B) - 1] || list.find((r) => r !== B);

    const bar = mk('div', 'gw-vg-bar');
    const mkSel = (lbl, curr, set) => {
      const l = mk('label');
      l.append(mk('span', 'lbl', lbl));
      const s = mk('select', 'dash-select');
      list.slice().reverse().forEach((r) => s.append(new Option(short(r.name) + ' · ' + fmtDay(r.savedMs) + ' · ' + fmtH(hours(r)), String(r.savedMs))));
      s.value = String(curr.savedMs);
      s.addEventListener('change', () => { set(Number(s.value)); dash.draw('vergleich'); });
      l.append(s);
      return l;
    };
    const sw = mk('button', 'gw-btn', '⇄ tauschen');
    sw.type = 'button';
    sw.addEventListener('click', () => { pick.a = B.savedMs; pick.b = A.savedMs; dash.draw('vergleich'); });
    bar.append(mkSel('Stand A', A, (v) => { pick.a = v; pick.b = B.savedMs; }), sw, mkSel('Stand B', B, (v) => { pick.b = v; pick.a = A.savedMs; }));
    box.append(bar);
    const dh = hours(B) - hours(A);
    box.append(mk('p', 'note', dh >= 0 ? 'B liegt ' + fmtH(dh) + ' Spielzeit nach A.' : 'B liegt ' + fmtH(-dh) + ' Spielzeit vor A: die Veränderungen zählen rückwärts.'));

    // Kennzahlen
    const two = mk('div', 'gw-vg-two');
    const k = mk('div');
    k.append(mk('h3', null, 'Kennzahlen'));
    const kt = table(['Kennzahl', 'A', 'B', 'Veränderung'], 'gw-vg-t');
    CMP.forEach(([key, dir]) => {
      const a = metric(A, key), b = metric(B, key);
      if (a == null && b == null) return;
      const m = meta.get(key) || {label: key, unit: ''};
      const u = m.unit && !/^von /.test(m.unit) ? ' ' + m.unit : '';
      const tr = mk('tr');
      tr.append(mk('td', null, m.label), mk('td', 'r', a == null ? '–' : fmt(a) + u), mk('td', 'r', b == null ? '–' : fmt(b) + u),
        deltaCell(a == null || b == null ? null : b - a, dir, u));
      kt.tb.append(tr);
    });
    k.append(kt.tw);
    two.append(k);

    // Maschinen nach Typ
    const m = mk('div');
    m.append(mk('h3', null, 'Maschinen nach Typ'));
    const ba = A.builds || {}, bb = B.builds || {};
    const types = [...new Set([...Object.keys(ba), ...Object.keys(bb)])].map((n) => ({n: typeName(n), a: ba[n] || 0, b: bb[n] || 0})).map((r) => ({...r, d: r.b - r.a}));
    if (!types.length) m.append(mk('p', 'note', 'Für diese Stände sind keine Maschinenzahlen gespeichert.'));
    else {
      const ch = types.filter((r) => r.d).sort((p, q) => Math.abs(q.d) - Math.abs(p.d) || p.n.localeCompare(q.n, 'de'));
      const same = types.length - ch.length;
      const mt = table(['Typ', 'A', 'B', 'Veränderung'], 'gw-vg-t');
      ch.forEach((r) => {
        const tr = mk('tr');
        tr.append(mk('td', null, r.n), mk('td', 'r', fmt(r.a)), mk('td', 'r', fmt(r.b)), deltaCell(r.d, 0));
        mt.tb.append(tr);
      });
      if (ch.length) m.append(mt.tw);
      m.append(mk('p', 'note', ch.length ? (same ? same + ' weitere Typen unverändert.' : '') : 'Keine Veränderung bei den Maschinen.'));
    }
    two.append(m);
    box.append(two);

    // Waren
    const w = mk('div', 'gw-vg-items');
    w.append(mk('h3', null, 'Warenproduktion pro Minute'));
    const ia = A.items || {}, ib = B.items || {};
    const names = itemNames();
    const items = [...new Set([...Object.keys(ia), ...Object.keys(ib)])].map((id) => {
      const a = ia[id] ? ia[id][0] : 0, b = ib[id] ? ib[id][0] : 0;
      return {id, n: names.get(id) || id, a, b, d: b - a};
    }).filter((r) => (r.a > 0 || r.b > 0) && Math.abs(r.d) >= 0.05).sort((p, q) => Math.abs(q.d) - Math.abs(p.d));
    if (!Object.keys(ia).length || !Object.keys(ib).length) w.append(mk('p', 'note', 'Für einen der beiden Stände sind keine Warenzahlen gespeichert. Die App liest sie nach, solange die Datei noch existiert.'));
    else if (!items.length) w.append(mk('p', 'note', 'Keine Veränderung bei der Produktion.'));
    else {
      const it = table(['Ware', 'A', 'B', 'Veränderung', 'in %'], 'gw-vg-t');
      const render = (r) => {
        const tr = mk('tr');
        const nm = mk('td', null, r.n);
        nm.dataset.item = r.id;
        const pct = r.a > 0 ? Math.round((r.d / r.a) * 100) : null;
        tr.append(nm, mk('td', 'r', fmt(r1(r.a))), mk('td', 'r', fmt(r1(r.b))), deltaCell(r.d, 0), mk('td', 'r', pct == null ? 'neu' : (pct > 0 ? '+' : pct < 0 ? '−' : '±') + fmt(Math.abs(pct)) + ' %'));
        return tr;
      };
      const more = moreRows(it.tb, items, 15, render, 'Waren');
      w.append(it.tw);
      if (more) w.append(more);
      w.append(gwNote('Soll-Werte pro Minute.', 'Hergestellte Menge laut Rezept und Takt beim Speichern, wie in der Warenbilanz. Rohstoffe aus Minern zählen hier nicht.'));
    }
    box.append(w);
  });
})();
