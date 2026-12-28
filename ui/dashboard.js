// Dashboard: Hilfen, Kennzahlen, Diagramme und Tabellen (ohne Karte und Planer).
(function () {
  const de = d3.formatLocale({decimal: ',', thousands: '.', grouping: [3], currency: ['', ' €']});
  window.gwFmt = (v, d) => de.format(',.' + (d == null ? (Number.isInteger(v) ? 0 : 1) : d) + 'f')(v);
  const C = {prod: 0, extract: 1, power: 2, storage: 3, belt: 4, pipe: 5, tube: 6, sloop: 7, run: 0, rail: 5, station: 5};
  const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const T = {special: '--color-fg', found: '--cds-chart-muted', node: '--cds-chart-muted', well: '--cds-chart-muted', geyser: '--color-warn', wire: '--cds-chart-reference', slug: '--cds-chart-reference',
    mercer: '--color-ok', pod: '--color-warn', podx: '--cds-chart-muted', crate: '--color-warn', player: '--color-bad', cap: '--cds-chart-grid'};
  // Farben als echte Werte (auch für Canvas)
  window.gwColor = (k) => {
    if (k in C) { const n = dash.colors.length; return dash.colors[C[k] % n]; }
    return T[k] ? css(T[k]) : css('--color-fg-muted');
  };
  const paintSwatches = () => document.querySelectorAll('.gw .sw[data-c]:not(.sym)').forEach((s) => { s.style.background = gwColor(s.dataset.c); });
  paintSwatches();
  if (window.matchMedia) window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', paintSwatches);
  window.addEventListener('gw-theme', paintSwatches);

  // Status-Hilfe für Zeichnungen: true, wenn die Daten da sind.
  window.gwReady = (el, ...ids) => {
    const st = ids.map((id) => dash.data(id).status);
    if (st.every((s) => s === 'ok')) { el.classList.remove('dash-skeleton'); return true; }
    if (st.includes('loading')) return false;
    el.classList.remove('dash-skeleton');
    el.replaceChildren();
    el.textContent = st.includes('error') ? 'Diese Daten konnten nicht geladen werden.' : '—';
    return false;
  };

  // Waagerechte Balken. rows: [{label, v, v2?}]
  window.gwBars = (el, rows, o) => {
    el.replaceChildren();
    if (!rows.length) { el.textContent = o.empty || 'Keine Einträge.'; return; }
    const W = Math.max(240, el.clientWidth), rowH = 22;
    const svg = d3.select(el).append('svg').attr('width', W).attr('height', rows.length * rowH + 6)
      .attr('role', 'img').attr('aria-label', o.aria).style('display', 'block');
    const meas = svg.append('g');
    // erst alle Texte anlegen, dann messen: so rechnet der Browser das Layout nur einmal statt einmal je Text
    const put = (s, cls) => meas.append('text').attr('class', cls).text(s).node(), len = (n) => n.getComputedTextLength();
    const names = rows.map((r) => put(r.label, 'bl')), vals = rows.map((r) => put(o.text(r), 'bv'));
    const shorts = rows.map((r) => put(r.label.length > 34 ? r.label.slice(0, 33) + '…' : r.label, 'bl')), dots = put('…', 'bl');
    // Bild links neben dem Namen
    const iw = window.gwBild && rows.some((r) => r.item) ? 24 : 0;
    const lw = Math.min(W * (W < 440 ? 0.52 : 0.42), (d3.max(names, len) || 0) + 10 + iw);
    const vw = (d3.max(vals, len) || 0) + 10;
    // zu lange Namen kürzen, damit sie nicht links aus der Grafik laufen (schmale Spalten)
    const room = lw - 8 - iw;
    const fit = (n) => {
      const s = n.textContent;
      if (len(n) <= room) return s;
      let i = s.length;
      while (i > 2 && n.getSubStringLength(0, i) + len(dots) > room) i--;
      return s.slice(0, i).trimEnd() + '…';
    };
    rows.forEach((r, i) => { r.short = fit(shorts[i]); });
    meas.remove();
    const max = d3.max(rows, (r) => Math.max(r.v, r.v2 || 0)) || 1;
    const x = d3.scaleLinear().domain([0, max]).range([0, Math.max(30, W - lw - vw)]);
    const g = svg.append('g').attr('transform', 'translate(0,3)');
    const row = g.selectAll('g').data(rows).join('g').attr('transform', (d, i) => 'translate(0,' + i * rowH + ')');
    row.append('text').attr('class', 'bl').attr('x', lw - 8 - iw).attr('y', rowH / 2).attr('text-anchor', 'end').attr('dominant-baseline', 'middle')
      .text((d) => d.short);
    if (iw) {
      row.filter((d) => d.item).each(function (d) { gwBild.svg(this, d.item, d.label, lw - iw - 2, 2, 18); });
    }
    // nach einem neuen Spielstand wachsen die Balken vom alten Wert aus (bewegung.js), sonst stehen sie gleich
    const from = window.gwMotion ? gwMotion.barsFrom(el, rows) : null;
    const grow = (sel, w, i) => {
      if (!from) return sel.attr('width', w);
      return sel.attr('width', (d) => { const o = from.get(d.label); return o ? Math.max(0, x(o[i] || 0)) : 0; })
        .transition().duration(450).ease(d3.easeCubicOut).attr('width', w);
    };
    grow(row.filter((d) => d.v2 != null).append('rect').attr('x', lw).attr('y', 4).attr('height', rowH - 8).attr('rx', 2)
      .style('fill', 'var(--cds-chart-grid)'), (d) => x(d.v2), 1);
    grow(row.append('rect').attr('x', lw).attr('y', 4).attr('height', rowH - 8).attr('rx', 2)
      .style('fill', (d) => o.color ? o.color(d) : dash.colors[0]), (d) => Math.max(d.v > 0 ? 1 : 0, x(d.v)), 0);
    row.append('text').attr('class', 'bv').attr('x', (d) => lw + x(Math.max(d.v, d.v2 || 0)) + 6).attr('y', rowH / 2)
      .attr('dominant-baseline', 'middle').text((d) => o.text(d));
    const tip = d3.select(el).append('div').attr('class', 'tip').style('display', 'none');
    row.append('rect').attr('width', W).attr('height', rowH).style('fill', 'transparent')
      .on('pointerenter pointermove', (ev, d) => {
        const [mx, my] = d3.pointer(ev, el);
        tip.style('display', null).style('left', Math.max(0, Math.min(mx + 12, W - 250)) + 'px').style('top', (my + 14) + 'px');
        tip.selectAll('*').remove();
        tip.append('div').text(d.label);
        tip.append('div').attr('class', 't2').text(o.tip ? o.tip(d) : o.text(d));
      })
      .on('pointerleave', () => tip.style('display', 'none'));
  };

  window.gwRow = (key, cells) => {
    const tr = document.createElement('tr');
    tr.dataset.key = key;
    for (const c of cells) {
      const td = document.createElement('td');
      if (c && typeof c === 'object' && !(c instanceof Node)) { td.textContent = c.t; if (c.cls) td.className = c.cls; if (c.item) td.dataset.item = c.item; }
      else if (c instanceof Node) td.append(c);
      else td.textContent = c;
      tr.append(td);
    }
    return tr;
  };

  // Tabellen nach Spalte sortieren (Klick auf die Kopfzeile)
  const cellVal = (td) => {
    const t = (td ? td.textContent : '').trim();
    const n = Number(t.replace(/\./g, '').replace(',', '.').replace(/[^\d.\-−]/g, '').replace('−', '-'));
    return t !== '' && /\d/.test(t) && Number.isFinite(n) && /^[−\-+]?[\d.,\s]+(%| ?m³| ?MW| ?GW)?$/.test(t) ? n : t.toLowerCase();
  };
  document.addEventListener('click', (ev) => {
    const th = ev.target.closest && ev.target.closest('.gw th[data-field]');
    if (!th) return;
    const tr = th.parentElement, table = th.closest('table'), tb = table && table.tBodies[0];
    if (!tb) return;
    const idx = Array.from(tr.children).indexOf(th);
    const dir = th.dataset.sort === 'desc' ? 'asc' : 'desc';
    tr.querySelectorAll('th').forEach((h) => { delete h.dataset.sort; });
    th.dataset.sort = dir;
    const rows = Array.from(tb.rows);
    rows.sort((a, b) => {
      const x = cellVal(a.cells[idx]), y = cellVal(b.cells[idx]);
      const r = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'de');
      return dir === 'asc' ? r : -r;
    });
    tb.append(...rows);
  });

  // ---------- Kopf ----------
  dash.draw('savetitle', (el) => {
    const r = dash.data('__save');
    if (r.status === 'loading') return;
    el.classList.remove('dash-skeleton');
    el.textContent = r.status === 'ok' && r.data[0] ? r.data[0].session || 'Spielstand' : 'Spielstand';
    if (r.status === 'ok' && r.data[0]) {
      document.title = (r.data[0].session || 'Spielstand') + ' – SatisTracker';
      // auch die Titelleiste und die Taskleiste zeigen die Welt
      const W = window.__TAURI__ && window.__TAURI__.window;
      if (W && W.getCurrentWindow) W.getCurrentWindow().setTitle(document.title).catch(() => {});
    }
  });
  dash.draw('saveinfo', (el) => {
    const r = dash.data('__save');
    if (r.status === 'loading') return;
    el.classList.remove('dash-skeleton');
    el.textContent = r.status === 'ok' && r.data[0] ? r.data[0].name + (r.data[0].modded ? ' (mit Mods)' : '') : '—';
  });

  dash.draw('cell', (el) => {
    const src = el.dataset.source, field = el.dataset.field, where = el.dataset.where || '';
    const r = dash.data(src);
    if (r.status === 'loading') return;
    el.classList.remove('dash-skeleton');
    if (r.status !== 'ok') { el.textContent = '—'; return; }
    const i = where.indexOf('=');
    const k = decodeURIComponent(where.slice(0, i)), v = decodeURIComponent(where.slice(i + 1));
    let row = r.data.find((d) => String(d[k]) === v);
    // Spielstände aus älteren Versionen kennen manche Kennzahl nicht
    if (!row && el.dataset.sonst) { const o = el.dataset.sonst.split('='); row = r.data.find((d) => String(d[o[0]]) === o[1]); }
    if (!row) { el.textContent = '—'; return; }
    const val = row[field];
    el.textContent = typeof val === 'number' ? gwFmt(val) : String(val);
  });

  // Zeit wie oben in der Leiste: Ortszeit statt UTC
  dash.draw('savedat', (el) => {
    const r = dash.data('__save');
    if (r.status === 'loading') return;
    el.classList.remove('dash-skeleton');
    const ms = r.status === 'ok' && r.data[0] && r.data[0].savedMs;
    el.textContent = ms ? new Date(ms).toLocaleString('de-AT', {day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit'}) : '—';
  });
  dash.draw('kapoff', (el) => {
    const r = dash.data('power'), mw = r.status === 'ok' ? r.data.reduce((a, p) => a + (p.offMW || 0), 0) : 0;
    el.textContent = mw >= 50 ? ' · ' + gwFmt(Math.round(mw / 100) / 10) + ' GW ohne Anschluss' : '';
  });

  dash.draw('names', (el) => {
    const r = dash.data('players');
    if (r.status === 'loading') return;
    el.classList.remove('dash-skeleton');
    el.textContent = r.status === 'ok' ? r.data.map((d) => d.name).join(' und ') : '—';
  });

  dash.draw('tiers', (el) => {
    if (!gwReady(el, 'tiers')) return;
    const rows = dash.data('tiers').data.map((d) => ({label: d.tier, v: d.done, v2: d.total}));
    gwBars(el, rows, {aria: 'Balken: gekaufte Meilensteine je Tier', text: (d) => d.v + ' / ' + d.v2,
      color: (d) => d.v >= d.v2 ? 'var(--color-ok)' : dash.colors[0], tip: (d) => d.v + ' von ' + d.v2 + ' Meilensteinen gekauft'});
  });

  dash.draw('mstable', (tb) => {
    const r = dash.data('milestones');
    if (r.status !== 'ok') { tb.replaceChildren(); return; }
    tb.replaceChildren(...r.data.map((d) => gwRow(d.key, [d.milestone, d.item, {t: gwFmt(d.needed), cls: 'r'}, {t: gwFmt(d.paid), cls: 'r'},
      {t: gwFmt(d.missing), cls: 'r' + (d.missing > 0 ? ' bad' : ' ok')}])));
  });

  dash.draw('hdtable', (tb) => {
    const r = dash.data('harddrives');
    if (r.status !== 'ok') { tb.replaceChildren(); return; }
    const sv = (v) => (v == null ? {t: '–', cls: 'r'} : {t: gwFmt(v) + ' %', cls: 'r ' + (v > 0 ? 'ok' : v < 0 ? 'bad' : '')});
    const im = (v) => (!v ? {t: '–', cls: 'r'} : {t: gwFmt(v), cls: 'r ' + (v > 0 ? 'ok' : 'bad')});
    const nm = (name, rec) => ({t: name, cls: name === rec ? 'pick' : ''});
    tb.replaceChildren(...r.data.map((d) => gwRow(String(d.drive), [{t: String(d.drive), cls: 'r'}, nm(d.optionA, d.recommend), sv(d.savingA), im(d.impactA),
      nm(d.optionB, d.recommend), sv(d.savingB), im(d.impactB), {t: d.recommend, cls: 'pick'}, {t: d.reason, cls: 'wrap'}])));
  });

  dash.draw('prodtable', (tb) => {
    const r = dash.data('production');
    if (r.status !== 'ok') { tb.replaceChildren(); return; }
    const bal = dash.data('balance');
    const net = new Map(bal.status === 'ok' ? bal.data.filter((b) => b.itemId).map((b) => [b.itemId, b]) : []);
    // Fehlt eine Zutat, die die ganze Fabrik zu wenig herstellt: Knopf für einen Plan; sonst Hinweis auf die Verteilung.
    const why = (d) => {
      if (!d.missingIds || !net.size || !window.gwPU) return d.reason;
      const box = document.createElement('span');
      box.className = 'gw-why';
      box.append(d.reason);
      const short = d.missingIds.split(',').map((id) => net.get(id)).filter((b) => b && b.net <= -0.5);
      const extra = document.createElement(short.length ? 'button' : 'span');
      if (short.length) {
        extra.type = 'button';
        extra.className = 'gw-btn gw-btn-s';
        extra.textContent = 'planen';
        extra.setAttribute('aria-label', 'Plan für fehlendes ' + short.map((b) => b.item).join(' und '));
        extra.addEventListener('click', () => window.gwPU.planFor(short.map((b) => [b.itemId, Math.ceil(-b.net * 10) / 10])));
      } else {
        extra.className = 'lbl';
        extra.textContent = '· insgesamt genug hergestellt, eher Bänder prüfen';
      }
      box.append(extra);
      return box;
    };
    tb.replaceChildren(...r.data.map((d) => gwRow(d.id, [{t: d.recipe, item: d.outputId}, d.machine, {t: gwFmt(d.machines), cls: 'r'}, {t: gwFmt(d.clock), cls: 'r'},
      {t: gwFmt(d.sloops), cls: 'r'}, {t: gwFmt(d.nominal, 1), cls: 'r'}, {t: gwFmt(d.actual, 1), cls: 'r'},
      {t: gwFmt(d.efficiency), cls: 'r ' + (d.efficiency < 50 ? 'bad' : d.efficiency < 80 ? 'warn' : 'ok')},
      {t: gwFmt(d.idle), cls: 'r' + (d.idle > 0 ? ' bad' : '')}, why(d)])));
  });

  dash.draw('power', (el) => {
    if (!gwReady(el, 'power')) return;
    const kind = el.dataset.kind;
    const rows = dash.data('power').data.filter((d) => d.kind === kind).map((d) => ({label: d.name + ' (' + (d.count - (d.off || 0)) + ')', off: d.off, offMW: d.offMW, v: d.runningMW, v2: d.capacityMW - (d.offMW || 0), fuel: d.fuel, fpm: d.fuelPerMin}));
    gwBars(el, rows, {aria: kind === 'Erzeugung' ? 'Balken: Kraftwerkskapazität und laufende Leistung je Typ' : 'Balken: maximaler und aktueller Verbrauch je Gebäudetyp',
      text: (d) => gwFmt(d.v) + ' / ' + gwFmt(d.v2),
      tip: (d) => (kind === 'Erzeugung' ? 'läuft ' : 'beim Speichern ') + gwFmt(d.v) + ' MW von ' + gwFmt(d.v2) + ' MW' + (d.fuel ? ' · ' + gwFmt(d.fpm, 1) + ' ' + d.fuel + '/min' : '') + (d.off ? ' · ' + 'dazu ' + gwFmt(d.off) + ' ohne Anschluss (' + gwFmt(d.offMW) + ' MW)' : '')});
  });

  // Rohstoffe: Bedarf (farbig) vor der Förderung (grau). Reicht die Förderung nicht, ist der Balken rot.
  dash.draw('raw', (el) => {
    if (!gwReady(el, 'balance')) return;
    const rows = dash.data('balance').data.filter((d) => d.raw && (d.consumed > 0 || d.produced > 0)).sort((a, b) => b.consumed - a.consumed)
      .map((d) => ({label: d.item, item: d.itemId, v: d.consumed, v2: d.produced, unit: d.unit, by: d.madeBy}));
    gwBars(el, rows, {aria: 'Balken: Rohstoffbedarf und Förderung pro Minute',
      text: (d) => gwFmt(d.v) + ' / ' + gwFmt(d.v2) + ' ' + d.unit,
      color: (d) => d.v > d.v2 + 0.5 ? 'var(--color-bad)' : dash.colors[1 % dash.colors.length],
      tip: (d) => 'Bedarf ' + gwFmt(d.v) + ' · Förderung ' + gwFmt(d.v2) + ' ' + d.unit + (d.by ? ' (' + d.by + ')' : '')});
  });

  // Lange Listen: erst die größten, auf Wunsch alle
  const more = {};
  let stockQ = '';
  const moreBtn = (el, key, n) => {
    const d = document.createElement('div'), b = document.createElement('button');
    d.className = 'gw-barmore';
    b.type = 'button'; b.className = 'gw-btn gw-btn-s'; b.id = 'gw-more-' + key;
    b.textContent = more[key] ? 'weniger zeigen' : 'alle ' + n + ' zeigen';
    b.addEventListener('click', () => { more[key] = !more[key]; dash.draw(key); const f = document.getElementById(b.id); if (f) f.focus({preventScroll: true}); });
    d.append(b); el.append(d);
  };

  dash.draw('net', (el) => {
    if (!gwReady(el, 'balance')) return;
    const neg = el.dataset.sign === 'neg';
    let rows = dash.data('balance').data.filter((d) => !d.raw && (neg ? d.net <= -0.5 : d.net >= 0.5));
    rows.sort((a, b) => neg ? a.net - b.net : b.net - a.net);
    const n = rows.length;
    if (!neg && !more.net) rows = rows.slice(0, 15);
    gwBars(el, rows.map((d) => ({label: d.item, item: d.itemId, v: Math.abs(d.net), net: d.net, p: d.produced, c: d.consumed, unit: d.unit})), {
      aria: neg ? 'Balken: Waren mit Soll-Defizit pro Minute' : 'Balken: Waren mit größtem Soll-Überschuss pro Minute',
      text: (d) => (neg ? '−' : '+') + gwFmt(d.v, 1) + ' ' + d.unit,
      color: () => neg ? 'var(--cds-chart-status-critical)' : dash.colors[0],
      tip: (d) => 'hergestellt ' + gwFmt(d.p, 1) + ' · verbraucht ' + gwFmt(d.c, 1) + ' ' + d.unit});
    if (!neg && n > 15) moreBtn(el, 'net', n);
  });

  dash.draw('storage', (el) => {
    if (!gwReady(el, 'storage')) return;
    const all = dash.data('storage').data, q = stockQ.trim().toLowerCase();
    if (el.previousElementSibling && !document.getElementById('gw-stock-q')) {
      const s = document.createElement('input');
      s.type = 'search'; s.id = 'gw-stock-q'; s.className = 'dash-select'; s.placeholder = 'Ware suchen …'; s.setAttribute('aria-label', 'Lagerbestand suchen');
      s.addEventListener('input', () => { stockQ = s.value; dash.draw('storage'); });
      el.before(s);
    }
    const found = q ? all.filter((d) => d.item.toLowerCase().includes(q)) : all;
    const rows = (more.storage || q ? found : found.slice(0, 20)).map((d) => ({label: d.item, item: d.itemId, v: d.amount, where: d.where}));
    gwBars(el, rows, {empty: q ? 'Davon liegt nichts im Lager.' : '', aria: 'Balken: größte Lagerbestände', text: (d) => gwFmt(d.v), color: () => dash.colors[3 % dash.colors.length], tip: (d) => gwFmt(d.v) + ' Stück · ' + d.where});
    if (!q && all.length > 20) moreBtn(el, 'storage', all.length);
  });

  dash.draw('buildings', (el) => {
    if (!gwReady(el, 'buildings')) return;
    const rows = dash.data('buildings').data.map((d) => ({label: d.category, v: d.count}));
    gwBars(el, rows, {aria: 'Balken: Bauteile nach Gruppe', text: (d) => gwFmt(d.v), color: () => dash.colors[2 % dash.colors.length]});
  });

  dash.draw('colltable', (tb) => {
    const r = dash.data('collectibles');
    if (r.status !== 'ok') { tb.replaceChildren(); return; }
    tb.replaceChildren(...r.data.map((d) => {
      const bar = document.createElement('span'); bar.className = 'bar';
      const fill = document.createElement('i'); fill.style.width = (100 * d.collected / d.total) + '%'; fill.style.background = dash.colors[0];
      bar.append(fill);
      return gwRow(d.name, [d.name, {t: gwFmt(d.collected), cls: 'r'}, {t: gwFmt(d.total), cls: 'r'}, bar]);
    }));
  });

  dash.draw('killtable', (tb) => {
    const r = dash.data('kills');
    if (r.status !== 'ok') { tb.replaceChildren(); return; }
    tb.replaceChildren(...r.data.map((d) => gwRow(d.creature, [d.creature, {t: gwFmt(d.count), cls: 'r'}])));
  });

  // ---------- Alternativrezepte ----------
  dash.calc('altcounts', {
    inputs: ['alternates'],
    fn: (alternates) => ['Freigeschaltet', 'Jetzt wählbar', 'Per Festplatte erreichbar', 'Noch gesperrt', 'Unbekannt']
      .map((status) => ({status, count: alternates.filter((a) => a.status === status).length}))
  });

  const altSort = {key: null, dir: 'asc'}, altOpen = new Map();
  let altRows = [], altHin = new Map();
  window.gwAltRows = () => altRows;
  // Was nur auf Englisch passt, steht klein neben dem Namen: der englische Rezeptname oder z. B. „Zutat: Steel Beam“
  window.gwAltHinweis = (id) => (altHin.get(id) || []).map((h) => window.gwText.marke((h.art ? h.art + ': ' : '') + h.en));
  dash.draw('alttable', (tb) => {
    const r = dash.data('alternates');
    if (r.status !== 'ok') { tb.replaceChildren(); return; }
    const sel = document.querySelector('.gw-altfilter'), mine = document.querySelector('.gw-altmine');
    const st = sel ? sel.value : '', onlyMine = mine ? mine.checked : false;
    const qin = document.querySelector('.gw-altq'), cnt = document.querySelector('.gw-altn');
    const words = (qin ? qin.value : '').toLowerCase().split(/\s+/).filter(Boolean);
    const treffer = words.length ? window.gwText.alternativen(r.data, qin.value) : null;
    altHin = new Map(treffer ? treffer.map((t) => [t.x.id, t.hinweise]) : []);
    const rows = (treffer ? treffer.map((t) => t.x) : r.data).filter((d) => (!st || d.status === st) && (!onlyMine || d.producing > 0));
    if (cnt) cnt.textContent = (words.length || st || onlyMine) ? rows.length + ' von ' + r.data.length : '';
    // Treffer als <mark> (per DOM, kein innerHTML)
    const hl = (td) => {
      if (!words.length) return;
      const t = td.textContent, low = t.toLowerCase(), spans = [];
      for (const w of words) for (let i = low.indexOf(w); i >= 0; i = low.indexOf(w, i + w.length)) spans.push([i, i + w.length]);
      if (!spans.length) return;
      spans.sort((a, b) => a[0] - b[0]);
      const merged = [spans[0].slice()];
      for (const s of spans.slice(1)) { const l = merged[merged.length - 1]; if (s[0] <= l[1]) l[1] = Math.max(l[1], s[1]); else merged.push(s.slice()); }
      const parts = []; let pos = 0;
      for (const [a, b] of merged) {
        if (a > pos) parts.push(t.slice(pos, a));
        const m = document.createElement('mark'); m.className = 'gw-hit'; m.textContent = t.slice(a, b); parts.push(m); pos = b;
      }
      if (pos < t.length) parts.push(t.slice(pos));
      td.replaceChildren(...parts);
    };
    const cls = {'Freigeschaltet': 's0', 'Jetzt wählbar': 's1', 'Per Festplatte erreichbar': 's2', 'Noch gesperrt': 's3', 'Unbekannt': 's4'};
    // Sortierung: Standard = „Jetzt wählbar“ zuerst, dann größte Ersparnis; per Spaltenkopf umschaltbar
    const stOrder = ['Jetzt wählbar', 'Per Festplatte erreichbar', 'Freigeschaltet', 'Noch gesperrt', 'Unbekannt'];
    const sv = (d) => d.saving == null ? -Infinity : d.saving;
    const byName = (a, b) => a.name.localeCompare(b.name, 'de');
    const keyFn = {
      name: byName,
      status: (a, b) => stOrder.indexOf(a.status) - stOrder.indexOf(b.status) || sv(b) - sv(a) || byName(a, b),
      saving: (a, b) => (sv(a) === sv(b) ? 0 : sv(a) < sv(b) ? -1 : 1) || byName(a, b),
      machine: (a, b) => String(a.machine).localeCompare(String(b.machine), 'de') || byName(a, b)
    };
    const so = altSort;
    const cmp = so.key ? (a, b) => (so.dir === 'desc' ? -1 : 1) * keyFn[so.key](a, b)
      : (a, b) => ((a.status === 'Jetzt wählbar' ? 0 : 1) - (b.status === 'Jetzt wählbar' ? 0 : 1)) || sv(b) - sv(a) || byName(a, b);
    rows.sort(cmp);
    altRows = rows;
    if (window.gwAnsicht && gwAnsicht.get('alternativrezepte') !== 'std') { dash.draw('an-alt'); return; }   // Kartenansicht (ansichten.js)
    const table = tb.closest('table');
    if (table) table.querySelectorAll('thead th[data-sortkey]').forEach((th) => {
      th.setAttribute('aria-sort', so.key === th.dataset.sortkey ? (so.dir === 'desc' ? 'descending' : 'ascending') : 'none');
    });
    const el = (tag, c, t) => { const e = document.createElement(tag); if (c) e.className = c; if (t != null) e.textContent = t; return e; };
    const rc = dash.data('recipes'), main = new Map(rc.status === 'ok' ? rc.data.map((x) => [x.id, x.outs[0] && x.outs[0][0]]) : []), prodOf = (id) => main.get(id);
    const out = [];
    rows.forEach((d) => {
      const pill = el('span', 'pill ' + (cls[d.status] || ''), d.status);
      const tr = document.createElement('tr');
      tr.dataset.key = d.id; tr.className = 'gw-alt-row';
      const tdN = el('td', 'gw-alt-c'), tdS = el('td'), tdV = el('td', 'r'), tdM = el('td', 'gw-alt-m', d.machine), tdA = el('td', 'gw-alt-a');
      tdS.append(pill);
      if (d.saving == null) tdV.textContent = '–';
      else { tdV.textContent = gwFmt(d.saving) + ' %'; if (d.saving > 0) tdV.classList.add('ok'); else if (d.saving < 0) tdV.classList.add('bad'); }
      tdN.dataset.label = tdS.dataset.label = tdV.dataset.label = tdM.dataset.label = '';
      // Aufklapp-Knopf mit Name und Ware
      // (Namen liegen neben dem Knopf, nicht darin: so bleiben sie Wiki-Links)
      const tg = el('button', 'gw-alt-tg'); tg.type = 'button';
      tg.setAttribute('aria-label', 'Details zu ' + d.name);
      tg.append(el('span', 'gw-alt-chev'));
      const nmT = el('span', 'gw-alt-nm', d.name), mk = el('span', 'gw-alt-mk', d.makes || ''), tx = el('span', 'gw-alt-tx');
      tx.append(nmT, mk);
      const cw = el('div', 'gw-alt-cw'); cw.append(tg); if (window.gwPV) { const o = prodOf(d.id); if (o) cw.append(gwPV.glyph(o, 'item', d.product, 'sm')); } cw.append(tx); tdN.append(cw);
      if (window.gwPlanRecipe) {
        const go = el('button', 'gw-alt-go', 'Planen'); go.type = 'button';
        go.setAttribute('aria-label', d.name + ' im Planer ausprobieren');
        go.addEventListener('click', (ev) => { ev.stopPropagation(); window.gwPlanRecipe(d.id); });
        tdA.append(go);
      }
      tr.append(tdN, tdS, tdV, tdM, tdA);
      // Details
      const dt = document.createElement('tr'); dt.className = 'gw-alt-det'; dt.dataset.for = d.id;
      const dtd = el('td'); dtd.colSpan = 5;
      const dl = el('dl', 'gw-alt-dl'), hits = [];
      const add = (label, val, cl) => {
        if (val == null || val === '') return;
        const dd = el('dd', '', val), f = el('div', 'gw-alt-f' + (cl ? ' ' + cl : '')); f.append(el('dt', '', label), dd); dl.append(f); hits.push(dd);
      };
      add('Maschine', d.machine, 'gw-alt-dm');
      add('Ergebnis/min', d.makes);
      add('Zutaten/min', d.inputs);
      add('Rohstoffe je Stück', (d.altRaw || '–') + (d.stdRaw ? ' (Standard: ' + d.stdRaw + ')' : ''));
      if (d.drive != null) add('Festplatte', String(d.drive));
      add('eure Maschinen fürs Produkt', gwFmt(d.producing));
      add('Hinweis', d.note, 'gw-alt-note');
      if (window.gwRezept) { const k = el('div', 'gw-rz-kopf'), f = gwRezept.fluss(d.id); if (f) { k.append(f, gwRezept.daten(d.id)); dtd.append(k); } }
      dtd.append(dl); dt.append(dtd);
      hl(nmT); hl(mk); hits.forEach(hl);
      window.gwAltHinweis(d.id).forEach((m) => nmT.after(m));
      // Treffer nur in den Details: Zeile von selbst aufklappen
      const auto = words.length > 0 && hits.some((h) => h.querySelector('mark'));
      const open = altOpen.has(d.id) ? altOpen.get(d.id) : auto;
      const did = 'alt-d-' + d.id.replace(/[^\w-]/g, '_');
      dt.id = did; tg.setAttribute('aria-controls', did);
      const setOpen = (o) => { tg.setAttribute('aria-expanded', String(o)); dt.hidden = !o; tr.classList.toggle('open', o); };
      setOpen(open);
      const flip = () => { const o = tg.getAttribute('aria-expanded') !== 'true'; altOpen.set(d.id, o); setOpen(o); };
      tg.addEventListener('click', (ev) => { ev.stopPropagation(); flip(); });
      tr.addEventListener('click', (ev) => { if (!ev.target.closest('button, a')) flip(); });
      out.push(tr, dt);
    });
    tb.replaceChildren(...out);
    if (!rows.length) {
      const tr = document.createElement('tr'), td = document.createElement('td');
      td.colSpan = 5; td.textContent = 'Keine Rezepte für diese Auswahl.';
      tr.append(td); tb.append(tr);
    }
  });
  // Spaltenkopf: erster Klick sortiert, zweiter dreht um, dritter zurück zur Standardreihenfolge
  const altNat = {name: 'asc', status: 'asc', saving: 'desc', machine: 'asc'};
  document.querySelectorAll('.gw-alt-sort').forEach((btn) => btn.addEventListener('click', () => {
    const k = btn.closest('th').dataset.sortkey;
    if (altSort.key !== k) { altSort.key = k; altSort.dir = altNat[k]; }
    else if (altSort.dir === altNat[k]) altSort.dir = altSort.dir === 'asc' ? 'desc' : 'asc';
    else altSort.key = null;
    dash.draw('alttable');
  }));
  document.querySelectorAll('.gw-altfilter, .gw-altmine').forEach((c) => c.addEventListener('change', () => dash.draw('alttable')));
  const altq = document.querySelector('.gw-altq');
  if (altq) {
    altq.addEventListener('input', () => dash.draw('alttable'));
    altq.addEventListener('keydown', (e) => { if (e.key === 'Escape' && altq.value) { e.preventDefault(); e.stopPropagation(); altq.value = ''; dash.draw('alttable'); } });
  }
})();
