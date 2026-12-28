// Ansichten je Seite: kleiner Umschalter rechts oben (oder neben der Überschrift, zu der er gehört).
// Die erste Ansicht ist immer die bisherige. Beide zeigen dieselben Daten. Gemerkt wird je Seite in 'gw-ansicht-v1'.
// Karte und Produktionsplaner haben eigene Umschalter (kartenansicht.js, planviews.js).
(function () {
  if (!window.dash || !window.gwPU) return;
  const {mk, fmt, mwTxt, unitOf, byItem} = window.gwPU, KEY = 'gw-ansicht-v1', $ = (s) => document.querySelector(s);
  const f1 = (v) => gwFmt(v, Math.abs(v - Math.round(v)) < 0.05 ? 0 : 1);
  const IC = {
    liste: '<path d="M4 6h16M4 12h16M4 18h16"/>', kacheln: '<path d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z"/>', balken: '<path d="M4 6h15M4 12h9M4 18h5"/>', tabelle: '<path d="M4 5h16v14H4zM4 10h16M10 5v14"/>',
    spalten: '<path d="M4 5h4v14H4zM10 5h4v9h-4zM16 5h4v6h-4z"/>', cockpit: '<path d="M4 17a8 8 0 0 1 16 0M12 17l4-6"/>', gross: '<path d="M4 5h16v14H4zM7 15l4-4 3 2 4-5"/>', duell: '<path d="M4 5h7v14H4zM13 5h7v14h-7z"/>', neu: '<path d="M4 7h9M4 12h6M4 17h9M18 6v12M15 9l3-3 3 3"/>', mosaik: '<path d="M4 4h4v4H4zM10 4h4v4h-4zM16 4h4v4h-4zM4 10h4v4H4zM10 10h4v4h-4zM16 10h4v4h-4zM4 16h4v4H4zM10 16h4v4h-4z"/>', blasen: '<circle cx="9" cy="10" r="6"/><circle cx="18" cy="17" r="3"/><circle cx="18.5" cy="7" r="1.5"/>', kreis: '<circle cx="12" cy="12" r="8.5"/><path d="M5 7c5 4 9 4 14 0M6 18c2-6 2-9 1-13M18 18c-2-6-2-9-1-13"/>', fluss: '<path d="M3 6c9 0 9 12 18 12M3 6c9 0 9-1 18-1M3 14c8 0 9-2 18-2"/>', flaechen: '<path d="M4 4h16v16H4zM13 4v16M13 12h7M4 14h9"/>', ring: '<path d="M12 4a8 8 0 1 0 8 8M12 4v8h8"/>'
  };
  // at: Element, in dessen Zeile der Umschalter kommt · std: was nur in der bisherigen Ansicht zu sehen ist · neu: Zeichnungen, die nach dem Wechsel neu müssen
  const DEF = {
    uebersicht: {at: '#uebersicht .gw-sechead', v: [['std', 'Liste', 'liste'], ['cockpit', 'Leitstand', 'cockpit']]},
    engpaesse: {at: '#gw-an-h-auslastung', v: [['std', 'Tabelle', 'tabelle'], ['grund', 'Nach Grund', 'spalten'], ['mosaik', 'Mosaik', 'mosaik']], std: ['#engpaesse .sec > .tw']},
    bilanz: {at: '#bilanz .gw-sechead', v: [['std', 'Balken', 'balken'], ['tabelle', 'Tabelle', 'tabelle'], ['blasen', 'Blasen', 'blasen'], ['kreis', 'Kreis', 'kreis']], std: ['#bilanz .two'], neu: ['raw', 'net']},
    strom: {at: '#strom .gw-sechead', v: [['std', 'Balken', 'balken'], ['fluss', 'Fluss', 'fluss']], std: ['#strom .sec > .two', '#strom .sec > .legend'], neu: ['power']},
    verlauf: {at: '#verlauf .gw-sechead', v: [['klein', 'Klein', 'kacheln'], ['std', 'Normal', 'duell'], ['gross', 'Groß', 'gross']], neu: ['verlauf']},
    vergleich: {at: '#vergleich .gw-sechead', v: [['std', 'Alles', 'liste'], ['neu', 'Nur Änderungen', 'neu']]},
    lager: {at: '#lager .gw-sechead', v: [['std', 'Balken', 'balken'], ['kacheln', 'Kacheln', 'kacheln'], ['flaechen', 'Flächen', 'flaechen']], std: ['#lager .two'], neu: ['storage', 'buildings']},
    vorhaben: {at: '#vorhaben .gw-sechead', v: [['std', 'Brett', 'spalten'], ['liste', 'Liste', 'liste']], neu: ['vorhaben']},
    alternativrezepte: {at: '#alternativrezepte .gw-sechead', v: [['std', 'Tabelle', 'tabelle'], ['karten', 'Karten', 'kacheln']], std: ['#alternativrezepte .sec > .tw'], neu: ['alttable']},
    festplatten: {at: '#festplatten h3', v: [['std', 'Tabelle', 'tabelle'], ['duell', 'Gegenüber', 'duell']], std: ['#festplatten .tw']},
    sammeln: {at: '#sammeln .gw-sechead', v: [['std', 'Tabelle', 'tabelle'], ['ringe', 'Ringe', 'ring']], std: ['#sammelobjekte .tw']}
  };
  const cur = {};
  try { const o = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; Object.keys(DEF).forEach((k) => { if (DEF[k].v.some((v) => v[0] === o[k])) cur[k] = o[k]; }); } catch (e) { /* Standard */ }
  const get = (k) => cur[k] || 'std', is = (k, v) => get(k) === v;
  const keep = () => { try { localStorage.setItem(KEY, JSON.stringify(cur)); } catch (e) { /* gilt bis zum Schließen */ } };
  const host = (k, id, anchor, src) => { const e = mk('div', 'gw-an'); e.id = 'gw-an-' + k; e.dataset.draw = 'an-' + id; e.dataset.source = src; $(anchor).after(e); return e; };

  const sync = (k) => {
    const d = DEF[k], v = get(k), r = $(k === 'festplatten' ? '#festplatten' : '#' + k);
    r.dataset.ansicht = v;
    (d.std || []).forEach((s) => document.querySelectorAll(s).forEach((e) => e.classList.toggle('gw-an-weg', v !== 'std')));
    const h = document.getElementById('gw-an-' + k); if (h) h.hidden = v === 'std';
    d.sw.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === v)));
  };
  const redraw = (k) => { (DEF[k].neu || []).forEach((n) => dash.draw(n)); const h = document.getElementById('gw-an-' + k); if (h && !h.hidden) dash.draw(h.dataset.draw); };
  const set = (k, v) => {
    if (!DEF[k] || is(k, v)) return;
    if (v === 'std') delete cur[k]; else cur[k] = v;
    keep(); sync(k); redraw(k);
    const s = $(k === 'festplatten' ? '#festplatten' : '#' + k + ' > .sec');
    if (s && s.animate && !(window.gwMotion && gwMotion.calm())) s.animate([{opacity: 0.35}, {opacity: 1}], {duration: 160, easing: 'ease-out'});
  };
  window.gwAnsicht = {
    get, set,
    // Ein Sprung zu etwas, das nur in der bisherigen Ansicht steht, schaltet dorthin zurück
    reveal: (el) => { const w = el.closest('.gw-an-weg'); if (!w) return; Object.keys(DEF).forEach((k) => { if ((DEF[k].std || []).some((s) => w.matches(s))) set(k, 'std'); }); }
  };
  window.addEventListener('storage', (e) => { if (e.key !== KEY) return; let o = {}; try { o = JSON.parse(e.newValue || '{}') || {}; } catch (x) { /* leer */ } Object.keys(DEF).forEach((k) => { const v = DEF[k].v.some((y) => y[0] === o[k]) ? o[k] : 'std'; if (v !== get(k)) { if (v === 'std') delete cur[k]; else cur[k] = v; sync(k); redraw(k); } }); });

  // ---------- Umschalter ----------
  const ausl = [...document.querySelectorAll('#engpaesse .sec > h3')].pop(); ausl.id = 'gw-an-h-auslastung';
  Object.entries(DEF).forEach(([k, d]) => {
    const at = $(d.at), sw = mk('div', 'gw-mv-sw gw-an-sw'); sw.setAttribute('role', 'group'); sw.setAttribute('aria-label', 'Ansicht'); d.sw = sw; sw.id = 'gw-an-sw-' + k;
    d.v.forEach(([v, t, ic]) => { const b = mk('button'); b.type = 'button'; b.dataset.v = v; b.title = 'Ansicht: ' + t; b.setAttribute('aria-label', t); b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true">' + IC[ic] + '</svg>'; b.append(mk('span', null, t)); b.addEventListener('click', () => set(k, v)); sw.append(b); });
    if (at.matches('h3')) { const row = mk('div', 'gw-an-row'); at.before(row); row.append(at, sw); } else at.append(sw);
  });
  host('engpaesse', 'engpaesse', '#engpaesse .sec > .tw', 'production balance storage machines');
  host('strom', 'strom', '#strom .sec > .two', 'power overview');
  host('bilanz', 'bilanz', '#bilanz .two', 'balance storage production recipes');
  host('lager', 'lager', '#lager .two', 'storage balance');
  host('alternativrezepte', 'alt', '#alternativrezepte .sec > .tw', 'alternates recipes');
  host('festplatten', 'hd', '#festplatten .tw', 'harddrives alternates');
  host('sammeln', 'sammeln', '#sammelobjekte .tw', 'collectibles');
  host('uebersicht', 'uebersicht', '#uebersicht .gw-sechead', 'overview elevator production tiers');
  Object.keys(DEF).forEach(sync);

  // ---------- Bausteine ----------
  const pic = (id, name, cls) => window.gwPV.glyph(id, 'item', name, cls);
  // Name, der beim Anklicken das Wiki öffnet
  const wl = (id, name, cls) => { const s = mk('span', 'gw-wl' + (cls ? ' ' + cls : ''), name); if (id) s.dataset.item = id; return s; };
  const bar = (p, cls) => { const b = mk('span', 'gw-an-bar'), i = mk('i', cls); i.style.width = Math.max(0, Math.min(100, p)) + '%'; b.append(i); return b; };
  const search = (id, ph, fn) => { const s = mk('input', 'dash-select'); s.type = 'search'; s.id = id; s.placeholder = ph; s.setAttribute('aria-label', ph.replace(' …', '')); s.addEventListener('input', () => fn(s.value.trim().toLowerCase())); return s; };
  const rest = (s, net) => { if (!(net < -0.05)) return ''; if (!s) return 'leer'; const m = s / -net; return m < 90 ? Math.round(m) + ' min' : m < 2880 ? f1(m / 60) + ' h' : f1(m / 1440) + ' Tage'; };
  const btn = (t, fn, cls) => { const b = mk('button', cls || 'gw-btn gw-btn-s', t); b.type = 'button'; b.addEventListener('click', fn); return b; };

  // ---------- Übersicht: Leitstand ----------
  dash.draw('an-uebersicht', (el) => {
    if (el.hidden || dash.data('overview').status !== 'ok') return;
    const ov = new Map(dash.data('overview').data.map((x) => [x.key, Number(x.value) || 0])), box = mk('div', 'gw-an-uhren');
    const cap = ov.get('gridGW') ?? ov.get('capGW'), max = ov.get('gridMax') ?? ov.get('consMax'), use = ov.get('consSnap'), m = ov.get('machines'), idle = ov.get('idle');
    const el1 = dash.data('elevator'), E = el1.status === 'ok' ? el1.data : [], lift = E.length ? E.reduce((a, p) => a + Math.min(1, (p.delivered + p.stock) / p.need), 0) / E.length * 100 : null;
    const t = dash.data('tiers'), T = t.status === 'ok' ? t.data : [], done = T.reduce((a, x) => a + x.done, 0), all = T.reduce((a, x) => a + x.total, 0);
    const meter = (tab, name, p, big, sub, cls) => {
      const b = btn('', () => gwNav.show(tab), 'gw-an-uhr'), s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 100 58'); s.setAttribute('aria-hidden', 'true');
      const q = Math.max(0, Math.min(100, p)); ['g', 'v'].forEach((c) => { const a = document.createElementNS(s.namespaceURI, 'path'); a.setAttribute('d', 'M8 52a42 42 0 0 1 84 0'); a.setAttribute('pathLength', '100'); a.setAttribute('class', c === 'g' ? 'g' : 'v ' + cls); if (c === 'v') a.setAttribute('stroke-dasharray', q + ' 100'); if (c === 'g' || q > 0.5) s.append(a); });
      const d = mk('span'); d.append(mk('small', null, name), mk('b', null, big), mk('small', null, sub)); b.append(s, d); return b;
    };
    if (cap) box.append(meter('strom', 'Strom', 100 * use / cap, f1(use) + ' von ' + f1(cap) + ' GW', max > cap ? 'bei Volllast fehlen ' + f1(max - cap) + ' GW' : 'reicht auch bei Volllast', use > cap * 0.95 ? 'bad' : max > cap ? 'warn' : 'ok'));
    if (m) { const p = 100 * (m - idle) / m; box.append(meter('engpaesse', 'Maschinen', p, fmt(m - idle) + ' von ' + fmt(m) + ' laufen', fmt(ov.get('blocked') || 0) + ' mit vollem Ausgang', p < 30 ? 'bad' : p < 70 ? 'warn' : 'ok')); }
    if (lift != null) box.append(meter('weltraumlift', 'Weltraumlift Phase ' + E[0].phase, lift, Math.floor(lift) + ' % da', E.filter((p) => p.delivered + p.stock >= p.need).length + ' von ' + E.length + ' Teilen fertig', 'akz'));
    if (all) box.append(meter('fortschritt', 'Meilensteine', 100 * done / all, done + ' von ' + all, 'Tier ' + ov.get('tier') + ' erreicht', 'akz'));
    el.classList.remove('dash-skeleton'); el.replaceChildren(box);
  });

  // ---------- Engpässe: nach Grund ----------
  dash.draw('an-engpaesse', (el) => {
    if (el.hidden || !gwReady(el, 'production', 'balance')) return;
    if (is('engpaesse', 'mosaik')) { gwAbstrakt.mosaik(el); return; }
    const net = byItem('balance'), cols = [['fehlt', 'Zutat fehlt', 'Mehr herstellen oder besser verteilen'], ['voll', 'Ausgang voll', 'Dahinter nimmt nichts mehr ab'], ['aus', 'Kein Strom oder angehalten', 'Im Spiel nachsehen'], ['laeuft', 'Läuft', 'Mindestens die Hälfte der Maschinen arbeitet']], by = {fehlt: [], voll: [], aus: [], laeuft: []};
    dash.data('production').data.forEach((r) => { by[r.idle * 2 <= r.machines ? 'laeuft' : /^Fehlt/.test(r.reason) ? 'fehlt' : r.reason === 'Ausgang voll' ? 'voll' : 'aus'].push(r); });
    const box = mk('div', 'gw-an-cols');
    cols.forEach(([k, n, hint]) => {
      const c = mk('section', 'gw-an-col ' + k), h = mk('div', 'gw-an-colh'), l = mk('div', 'gw-an-coll'), L = by[k]; c.setAttribute('aria-label', n);
      h.append(mk('h4', null, n), mk('span', 'lbl', k === 'laeuft' ? fmt(L.length) : fmt(L.reduce((a, r) => a + r.idle, 0)) + ' stehen')); c.append(h, mk('p', 'lbl', hint));
      L.sort((a, b) => (k === 'laeuft' ? a.efficiency - b.efficiency : b.idle - a.idle)).forEach((r) => {
        const e = mk('div', 'gw-an-rz'), t = mk('div'); e.append(pic(r.outputId, r.output, 'sm'), t);
        const top = mk('div', 'gw-an-rt'); top.append(wl(r.outputId, r.recipe), mk('span', 'lbl', (r.machines - r.idle) + ' von ' + r.machines + ' laufen'));
        t.append(top, bar(r.efficiency, r.efficiency < 50 ? 'bad' : r.efficiency < 80 ? 'warn' : 'ok'));
        if (k === 'fehlt') {
          const ids = r.missingIds.split(',').filter(Boolean), w = mk('div', 'gw-an-miss'); w.append('fehlt: '); ids.forEach((id, i) => { if (i) w.append(', '); w.append(wl(id, (net.get(id) || {}).item || id)); });
          const short = ids.map((id) => net.get(id)).filter((b) => b && b.net <= -0.5);
          w.append(short.length ? btn('planen', () => window.gwPU.planFor(short.map((b) => [b.itemId, Math.ceil(-b.net * 10) / 10]))) : mk('span', 'lbl', ' · insgesamt genug, Bänder prüfen')); t.append(w);
        } else if (k === 'aus') t.append(mk('div', 'lbl', r.reason || 'Unklar'));
        l.append(e);
      });
      if (!L.length) l.append(mk('p', 'lbl', 'Nichts.'));
      c.append(l); box.append(c);
    });
    el.replaceChildren(box);
  });

  dash.draw('an-strom', (el) => { if (!el.hidden && gwReady(el, 'power', 'overview')) gwAbstrakt.fluss(el); });

  // ---------- Warenbilanz: Tabelle ----------
  let bq = '', bf = 'alle';
  dash.draw('an-bilanz', (el) => {
    if (el.hidden || !gwReady(el, 'balance', 'storage')) return;
    if (is('bilanz', 'blasen')) { gwAbstrakt.blasen(el); return; }
    if (is('bilanz', 'kreis')) { gwAbstrakt.kreis(el); return; }
    const st = byItem('storage'), top = mk('div', 'gw-an-tools'), tw = mk('div', 'tw'), t = mk('table', 'stack-md gw-an-bt'), tb = mk('tbody'), n = mk('span', 'lbl'); n.setAttribute('aria-live', 'polite');
    const F = [['alle', 'Alle', () => true], ['minus', 'Fehlt', (r) => r.net <= -0.5], ['plus', 'Überschuss', (r) => r.net >= 0.5], ['roh', 'Rohstoffe', (r) => r.raw]], rows = [];
    const filt = () => { const f = F.find((x) => x[0] === bf)[2]; let k = 0; rows.forEach(([tr, r]) => { const on = f(r) && (!bq || (r.item + ' ' + r.madeBy + ' ' + r.usedBy).toLowerCase().includes(bq)); tr.hidden = !on; if (on) k++; }); n.textContent = k === rows.length ? k + ' Waren' : k + ' von ' + rows.length; };
    const s = search('gw-an-bq', 'Ware suchen …', (v) => { bq = v; filt(); }); s.value = bq; top.append(s);
    const g = mk('div', 'gw-an-filt'); F.forEach(([id, label]) => { const b = btn(label, () => { bf = id; g.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); filt(); }); b.setAttribute('aria-pressed', String(bf === id)); g.append(b); }); top.append(g, n);
    const hr = mk('tr'); [['item', 'Ware'], ['produced', 'hergestellt', 1], ['consumed', 'verbraucht', 1], ['net', 'Saldo/min', 1], ['stock', 'im Lager', 1], ['', 'reicht', 1], ['usedBy', 'verbraucht von']].forEach(([f, h, r]) => { const th = mk('th', r ? 'r' : null, h); if (f) th.dataset.field = f; hr.append(th); }); const thead = mk('thead'); thead.append(hr);
    dash.data('balance').data.filter((r) => r.itemId).forEach((r) => {
      const tr = mk('tr'), nm = mk('td'), u = r.unit === 'm³/min' ? ' m³' : '', a = (st.get(r.itemId) || {}).amount || 0, c = mk('span', 'gw-an-nm'); c.append(pic(r.itemId, r.item, 'sm'), wl(r.itemId, r.item)); nm.append(c);
      const td = (v, l, cls) => { const x = mk('td', cls == null ? 'r' : cls, v); x.dataset.label = l; return x; };
      tr.append(nm, td(f1(r.produced) + u, 'hergestellt'), td(f1(r.consumed) + u, 'verbraucht'), td((r.net > 0.05 ? '+' : r.net < -0.05 ? '−' : '') + f1(Math.abs(r.net)) + u, 'Saldo/min', 'r ' + (r.net <= -0.5 ? 'bad' : r.net >= 0.5 ? 'ok' : '')), td(a ? fmt(a) : u ? '–' : '0', 'im Lager'), td(u ? '' : rest(a, r.net), 'reicht'), td(r.usedBy || '–', 'verbraucht von', 'wrap lbl'));
      rows.push([tr, r]); tb.append(tr);
    });
    t.append(thead, tb); tw.append(t); filt();
    const act = document.activeElement && document.activeElement.id === 'gw-an-bq'; el.replaceChildren(top, tw); if (act) s.focus();
  });

  // ---------- Lager: Kacheln wie im Spiel ----------
  let lq = '';
  dash.draw('an-lager', (el) => {
    if (el.hidden || !gwReady(el, 'storage', 'balance')) return;
    if (is('lager', 'flaechen')) { gwAbstrakt.flaechen(el, rest); return; }
    const bal = byItem('balance'), top = mk('div', 'gw-an-tools'), g = mk('div', 'gw-an-kach'), n = mk('span', 'lbl'), tiles = []; n.setAttribute('aria-live', 'polite');
    const filt = () => { let k = 0; tiles.forEach(([b, d]) => { b.hidden = !!lq && !d.item.toLowerCase().includes(lq); if (!b.hidden) k++; }); n.textContent = k === tiles.length ? k + ' Waren im Lager' : k + ' von ' + tiles.length; };
    const s = search('gw-an-lq', 'Lager durchsuchen …', (v) => { lq = v; filt(); }); s.value = lq; top.append(s, n);
    dash.data('storage').data.forEach((d) => {
      const r = bal.get(d.itemId), net = r ? r.net : 0, b = btn('', () => gwWiki.open(d.itemId, null, b), 'gw-an-kachel'); b.title = d.item + ': ' + fmt(d.amount) + ' · ' + d.where + (r ? ' · Saldo ' + (net > 0 ? '+' : net < 0 ? '−' : '±') + f1(Math.abs(net)) + '/min' : '');
      b.append(pic(d.itemId, d.item), mk('b', null, fmt(d.amount)), mk('span', null, d.item));
      if (net <= -0.5) b.append(mk('small', d.amount / -net < 120 ? 'bad' : 'warn', 'reicht ' + rest(d.amount, net))); else if (net >= 0.5) b.append(mk('small', 'ok', '+' + f1(net) + '/min'));
      tiles.push([b, d]); g.append(b);
    });
    filt(); el.replaceChildren(top, g);
  });

  // ---------- Alternativrezepte: Karten ----------
  const PC = {'Freigeschaltet': 's0', 'Jetzt wählbar': 's1', 'Per Festplatte erreichbar': 's2', 'Noch gesperrt': 's3'};
  const prodId = () => { const r = dash.data('recipes'); return new Map(r.status === 'ok' ? r.data.map((x) => [x.id, x.outs[0] && x.outs[0][0]]) : []); };
  const sav = (v) => mk('b', v > 0 ? 'ok' : v < 0 ? 'bad' : null, v == null ? '–' : (v > 0 ? '−' : v < 0 ? '+' : '±') + fmt(Math.abs(v)) + ' %');
  dash.draw('an-alt', (el) => {
    if (el.hidden || !gwReady(el, 'alternates')) return;
    const rows = window.gwAltRows ? gwAltRows() : dash.data('alternates').data, ids = prodId(), g = mk('div', 'gw-an-karten');
    rows.forEach((d) => {
      const c = mk('article', 'gw-an-karte'), h = mk('div', 'gw-an-kh'), t = mk('div'), id = ids.get(d.id); t.append(wl(id, d.name, 'n'), ...(window.gwAltHinweis ? gwAltHinweis(d.id) : []), mk('span', 'pill ' + (PC[d.status] || ''), d.status)); h.append(pic(id, d.product), t);
      const s = mk('div', 'gw-an-sav'); s.append(sav(d.saving), mk('small', null, 'Rohstoffe')); h.append(s);
      c.append(...[h, gwRezept.fluss(d.id), gwRezept.daten(d.id)].filter(Boolean));
      const f = mk('div', 'gw-an-kf'); f.append(mk('span', 'lbl', (d.drive != null ? 'Festplatte ' + d.drive : '') + (d.drive != null && d.producing ? ' · ' : '') + (d.producing ? 'ihr habt ' + fmt(d.producing) + ' Maschinen dafür' : ''))); if (window.gwPlanRecipe) { const b = btn('Planen', () => gwPlanRecipe(d.id)); b.setAttribute('aria-label', d.name + ' im Planer ausprobieren'); f.append(b); }
      c.append(f); g.append(c);
    });
    if (!rows.length) g.append(mk('p', 'note', 'Keine Rezepte für diese Auswahl.'));
    el.replaceChildren(g); if (window.gwDecorate) gwDecorate(g);
  });

  // ---------- Festplatten: zwei Rezepte gegenüber ----------
  dash.draw('an-hd', (el) => {
    if (el.hidden || !gwReady(el, 'harddrives', 'alternates')) return;
    const alt = new Map(dash.data('alternates').data.map((a) => [a.name, a])), ids = prodId(), g = mk('div', 'gw-an-duelle');
    dash.data('harddrives').data.forEach((d) => {
      const c = mk('article', 'gw-an-duell'); c.append(mk('div', 'lbl', 'Festplatte ' + d.drive)); const two = mk('div', 'gw-an-zwei');
      [['optionA', 'savingA'], ['optionB', 'savingB']].forEach(([o, s]) => {
        const a = alt.get(d[o]), win = d[o] === d.recommend, e = mk('div', 'gw-an-opt' + (win ? ' best' : '')), id = a && ids.get(a.id), t = mk('div'), h = mk('div', 'gw-an-kh');
        t.append(wl(id, d[o], 'n')); if (win) t.append(mk('small', 'ok', 'Empfehlung')); h.append(pic(id, a ? a.product : d[o], 'sm'), t); e.append(h);
        if (a) e.append(...[gwRezept.fluss(a.id), gwRezept.daten(a.id)].filter(Boolean));
        const v = mk('div', 'gw-an-sav'); v.append(sav(d[s]), mk('small', null, 'Rohstoffe je Stück')); e.append(v); two.append(e);
      });
      c.append(two, mk('p', 'lbl', d.reason)); g.append(c);
    });
    if (!g.childElementCount) g.append(mk('p', 'note', 'Gerade wartet keine Festplatte.'));
    el.replaceChildren(g); if (window.gwDecorate) gwDecorate(g);
  });

  // ---------- Sammelobjekte: Ringe ----------
  dash.draw('an-sammeln', (el) => {
    if (el.hidden || !gwReady(el, 'collectibles')) return;
    const g = mk('div', 'gw-an-ringe'), NS = 'http://www.w3.org/2000/svg';
    dash.data('collectibles').data.forEach((d) => {
      const c = mk('div', 'gw-an-ring'), s = document.createElementNS(NS, 'svg'), p = 100 * d.collected / d.total; s.setAttribute('viewBox', '0 0 80 80'); s.setAttribute('role', 'img'); s.setAttribute('aria-label', d.name + ': ' + d.collected + ' von ' + d.total);
      ['g', 'v'].forEach((k) => { const o = document.createElementNS(NS, 'circle'); [['cx', 40], ['cy', 40], ['r', 33], ['pathLength', 100], ['class', k + ' akz']].forEach(([a, v]) => o.setAttribute(a, v)); if (k === 'v') o.setAttribute('stroke-dasharray', p + ' 100'); if (k === 'g' || p > 0) s.append(o); });
      const t = document.createElementNS(NS, 'text'); t.setAttribute('x', 40); t.setAttribute('y', 45); t.textContent = Math.floor(p) + ' %'; s.append(t);
      const x = mk('div'); x.append(mk('b', null, d.name), mk('span', null, fmt(d.collected) + ' von ' + fmt(d.total)), mk('span', 'lbl', d.remaining ? 'noch ' + fmt(d.remaining) : 'alle gefunden')); c.append(s, x); g.append(c);
    });
    el.replaceChildren(g);
  });
})();
