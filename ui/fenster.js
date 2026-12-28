// Eigenes Dashboard im Vollbild (vollbild.js): frei wählbare Fenster auf einem Raster mit 24 Spalten; 16 Zeilen füllen den Bildschirm.
// Am Titel ziehen verschiebt, an Rand oder Ecke ziehen ändert die Größe, die anderen weichen aus (Rechnung in raster.js).
// Gespeichert in 'gw-fenster-v1': {v:1, fest, l:[{id, t (Art), x, y, w, h, o (Optionen)}]}.
// Eine neue Art braucht nur einen Eintrag in ARTEN: name, icon, was, g (Größe), min, bau(el, f), dazu opt (Auswahlfelder), tab, titel, voll (ohne Rand und Rollen).
(function () {
  const main = document.querySelector('.gw-main');
  if (!window.gwRaster || !window.dash || !window.gwPU || !main) return;
  const R = window.gwRaster, {mk, fmt, mwTxt} = window.gwPU, KEY = 'gw-fenster-v1', ZEILEN = 16, LUFT = 10, MAX = 40, SCHMAL = 900;
  const root = document.documentElement, EASE = 'cubic-bezier(.2, .8, .2, 1)';
  const calm = () => (window.gwMotion ? gwMotion.calm() : false);
  const ico = (d) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); s.innerHTML = d; return s; };
  const btn = (cls, txt, label, fn) => { const b = mk('button', cls, txt); b.type = 'button'; if (label) { b.title = label; b.setAttribute('aria-label', label); } b.addEventListener('click', fn); return b; };
  const ZEICHEN = {opt: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>', auf: '<path d="M14 4h6v6M20 4l-8 8M10 5H5v14h14v-5"/>', gross: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>', weg: '<path d="M6 6l12 12M18 6 6 18"/>'};
  const text = (el, s) => el.replaceChildren(mk('p', 'note', s));
  const wert = (k) => { const o = dash.data('overview'), r = o.status === 'ok' && o.data.find((x) => x.key === k); return r && typeof r.value === 'number' ? r.value : null; };

  // ---------- Inhalte ----------
  // vorhandene Zeichnung aus einem Tab noch einmal, hier im Fenster
  const zeichnung = (name, source, data) => (el) => { const d = mk('div', /^(power|raw|net|storage|tiers|buildings)$/.test(name) ? 'chart' : null); d.dataset.draw = name; d.dataset.source = source; Object.assign(d.dataset, data || {}); el.append(d); };
  const eigen = (name, source) => (el, f) => { const d = mk('div', 'gw-fe-in'); d.dataset.draw = name; d.dataset.source = source; d.dataset.fe = f.id; el.append(d); };
  const von = (el) => S.l.find((f) => f.id === el.dataset.fe);

  const planVon = (f) => {
    const id = f.o.plan, G = window.gwProjekte, p = id && G ? G.list().find((x) => x.id === id) : null;
    if (id && !p) return null;
    if (!p) { const r = dash.data('plan'); return {name: 'Offener Plan', rows: r.status === 'ok' ? r.data : null}; }
    const q = dash.params(), extra = {};
    ['planBelt', 'planPipe', 'planMiner', 'planMinerClock', 'planNode'].forEach((k) => { if (q[k] !== undefined) extra[k] = q[k]; });
    return {name: p.name, params: Object.assign({}, p.params, extra)};
  };
  dash.draw('fe-plan', {
    mount: (el) => {
      const st = {off: [], ro: null, fit: null, stage: null, fuell: true, rows: null, key: '', art: '', bild: 0};
      // Die Kette misst ihr Fenster: beim Ziehen am Rand je Bild einmal neu
      st.maß = new ResizeObserver(() => { if (st.art !== 'kette' || st.bild) return; st.bild = requestAnimationFrame(() => { st.bild = 0; const g = el.firstElementChild; if (g && st.rows && st.art === 'kette' && el.clientWidth) gwKette(g, st.rows); }); });
      st.maß.observe(el);
      return st;
    },
    update: (el, st) => {
      const f = von(el), p = f && planVon(f);
      if (!f) return;
      if (!p) { st.art = ''; text(el, 'Diesen Plan gibt es nicht mehr. Unter „Optionen“ einen anderen wählen.'); return; }
      let rows = p.rows;
      if (p.params) {
        const key = dash.gen + JSON.stringify(p.params);
        if (key !== st.key || !st.fertig) { st.fertig = gwProjekte.rowsFor(p.params); st.key = key; }
        rows = st.fertig;
      }
      if (!Array.isArray(rows)) { st.art = ''; text(el, dash.data('recipes').status === 'loading' ? 'Plan wird gerechnet …' : 'Der Plan konnte nicht berechnet werden.'); return; }
      st.rows = rows; st.art = f.o.sicht;
      const t = rows.find((r) => r.kind === 'total'), outs = rows.filter((r) => r.kind === 'out');
      titel(f, (f.o.plan ? p.name : outs[0] ? outs[0].item + (outs.length > 1 ? ' + ' + (outs.length - 1) : '') : p.name), t ? (outs[0] ? fmt(outs[0].rate) + '/min · ' : '') + fmt(t.machines) + ' Maschinen · ' + mwTxt(t.mw) : '');
      if (f.o.sicht === 'kette') { const g = mk('div', 'gw-pk-g'); el.replaceChildren(g); gwKette(g, rows); } else gwPV.zeichne(el, rows, f.o.sicht, st);
    },
    unmount: (el, st) => { st.maß.disconnect(); if (st.ro) st.ro.disconnect(); st.off.forEach((x) => x()); }
  });

  const EBENEN = {
    fabrik: ['prod', 'extract', 'power', 'storage', 'special', 'found', 'belt', 'pipe', 'player'],
    logistik: ['prod', 'extract', 'power', 'storage', 'special', 'belt', 'pipe', 'tube', 'rail', 'station', 'wire', 'player'],
    erkunden: ['special', 'player', 'crate', 'sloop', 'mercer', 'slug', 'pod', 'found']
  };
  dash.draw('fe-karte', {
    mount: (el) => {
      const st = gwMap.mount(el, {label: 'Karte der Welt', islands: true, names: true, height: () => Math.max(120, el.clientHeight), layers: () => new Set(EBENEN[(von(el) || {o: {}}).o.zeigt] || EBENEN.fabrik)});
      return st;
    },
    update: (el, st) => gwMap.update(el, st),
    unmount: (el, st) => gwMap.unmount(el, st)
  });

  const KENN = {
    last: ['Netzlast', () => { const c = wert('gridGW') || wert('capGW'), v = wert('consSnap'); return c && v != null ? [Math.round(100 * v / c) + ' %', v / c >= 0.95 ? 'bad' : v / c >= 0.8 ? 'warn' : 'ok'] : null; }],
    verbrauch: ['Stromverbrauch', 'consSnap', 'GW', 1], kapazitaet: ['Kraftwerkskapazität', 'capGW', 'GW', 1], maschinen: ['Produktionsmaschinen', 'machines'], idle: ['Maschinen unter 50 %', 'idle'], blockiert: ['Blockierte Maschinen', 'blocked'],
    coupons: ['Coupons ungenutzt', 'coupons'], sink: ['Sink-Punkte', 'sinkPoints'], hd: ['Festplatten offen', 'unclaimed'], alts: ['Alternativrezepte', 'alts'], tier: ['Tier', 'tier'],
    zeit: ['Spielzeit', 'playHours', 'h', 1], band: ['Förderband', 'beltKm', 'km', 1], bau: ['Bauteile', 'buildings'], shards: ['Power Shards verbaut', 'shards'], sloops: ['Somersloops in Maschinen', 'sloopsUsed']
  };
  dash.draw('fe-wert', (el) => {
    const f = von(el), k = f && KENN[f.o.was];
    if (!k) return;
    const w = typeof k[1] === 'function' ? k[1]() : wert(k[1]) == null ? null : [gwFmt(wert(k[1]), k[3]), ''], b = mk('b', w ? w[1] : null, w ? w[0] : '—');
    if (w && k[2]) b.append(mk('small', null, ' ' + k[2]));
    titel(f, k[0]);
    el.replaceChildren(b);
  });
  const uhren = () => { const d = new Date(); brett.querySelectorAll('[data-draw="fe-uhr"]').forEach((el) => { const t = d.toLocaleTimeString('de', {hour: '2-digit', minute: '2-digit'}); if (el.dataset.t === t) return; el.dataset.t = t; el.replaceChildren(mk('b', null, t), mk('span', null, d.toLocaleDateString('de-AT', {weekday: 'long', day: 'numeric', month: 'long'}))); }); };
  dash.draw('fe-uhr', () => uhren());
  // Strom, Mangel und Meldungen teilen sich den Inhalt mit den Tafeln der Leitwarte (vollbild.js)
  dash.draw('fe-strom', (el) => { const r = window.gwVollbild && gwVollbild.teile.strom(); if (r) el.replaceChildren(r); else text(el, 'Noch kein Strom.'); });
  dash.draw('fe-mangel', (el) => { if (!window.gwVollbild) return; const l = gwVollbild.teile.mangel(40); if (l && l.length) el.replaceChildren(...l); else text(el, l ? 'Nichts fehlt.' : 'Lädt …'); });
  dash.draw('fe-todo', (el) => {
    if (!window.gwTodo) return;
    const act = document.activeElement, tippt = act && el.contains(act) && act.matches('.gw-fe-neu') ? act.value : null;
    const neu = mk('input', 'dash-select gw-fe-neu'), l = gwTodo.list().sort((a, b) => a.done - b.done);
    neu.placeholder = 'Neue Aufgabe, Enter'; neu.setAttribute('aria-label', 'Neue Aufgabe');
    neu.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && neu.value.trim()) { const t = neu.value.trim(); neu.value = ''; gwTodo.neu(t); } });
    el.replaceChildren(neu, ...l.map((t) => { const z = mk('label', 'gw-fe-todo' + (t.done ? ' done' : '')), c = mk('input'); c.type = 'checkbox'; c.checked = t.done; c.addEventListener('change', () => gwTodo.done(t.id, c.checked)); z.append(c, mk('span', null, t.text)); if (t.tag) z.title = t.tag; return z; }));
    if (!l.length) el.append(mk('p', 'note', 'Keine Aufgaben.'));
    if (tippt != null) { neu.value = tippt; neu.focus({preventScroll: true}); }
  });
  window.addEventListener('gw-todos', () => { if (an()) dash.draw('fe-todo'); });
  const notiz = (el, f) => { const t = mk('textarea', 'gw-fe-notiz'); t.placeholder = 'Notiz …'; t.maxLength = 4000; t.value = f.o.text || ''; t.setAttribute('aria-label', 'Notiz'); t.addEventListener('input', () => { const g = S.l.find((x) => x.id === f.id); if (g) { g.o.text = t.value; save(); } }); el.append(t); };

  const plaene = () => [['', 'Offener Plan']].concat(window.gwProjekte ? gwProjekte.list().map((p) => [p.id, p.name]) : []);
  const ARTEN = {
    plan: {gr: 'Planen', name: 'Produktionsplan', icon: 'planer', was: 'Kette, Fluss, Karten oder Bauliste eines Plans', g: [12, 9], min: [5, 4], voll: true, tab: 'planer', bau: eigen('fe-plan', 'plan recipes items balance'),
      opt: [{k: 'plan', n: 'Plan', l: plaene}, {k: 'sicht', n: 'Ansicht', l: () => [['kette', 'Kette'], ['fluss', 'Fluss'], ['karten', 'Karten'], ['bau', 'Bauliste']]}],
      geh: (f) => { if (f.o.plan && gwProjekte.list().some((p) => p.id === f.o.plan) && gwProjekte.openId() !== f.o.plan) gwProjekte.open(f.o.plan); gwNav.show('planer'); }},
    todo: {gr: 'Planen', name: 'To-dos', icon: 'projekte', was: 'Aufgaben abhaken und eintragen', g: [6, 7], min: [4, 3], bau: eigen('fe-todo', '')},
    notiz: {gr: 'Planen', name: 'Notiz', icon: 'vorhaben', was: 'Freier Text', g: [5, 5], min: [3, 3], voll: true, bau: notiz},
    karte: {gr: 'Fabrik', name: 'Karte', icon: 'karte', was: 'Eure Fabrik, zoomen und verschieben', g: [10, 9], min: [5, 5], voll: true, tab: 'karte', bau: eigen('fe-karte', 'mappoints maplines machines islands'), opt: [{k: 'zeigt', n: 'Ebenen', l: () => [['fabrik', 'Fabrik'], ['logistik', 'Logistik'], ['erkunden', 'Erkunden']]}]},
    mangel: {gr: 'Fabrik', name: 'Mangel pro Minute', icon: 'engpaesse', was: 'Waren, von denen zu wenig entsteht', g: [6, 7], min: [4, 3], tab: 'engpaesse', bau: eigen('fe-mangel', 'balance')},
    meldungen: {gr: 'Fabrik', name: 'Meldungen', icon: 'uebersicht', was: 'Was gerade Aufmerksamkeit braucht', g: [8, 7], min: [5, 3], tab: 'uebersicht', bau: zeichnung('risks', 'overview balance storage elevator production fuels')},
    defizite: {gr: 'Fabrik', name: 'Defizite planen', icon: 'engpaesse', was: 'Defizite mit Knopf zum Planen', g: [10, 8], min: [5, 4], tab: 'engpaesse', bau: zeichnung('deficits', 'balance production storage')},
    bilanz: {gr: 'Fabrik', name: 'Überschuss und Defizit', icon: 'bilanz', was: 'Balken je Ware', g: [8, 8], min: [5, 4], tab: 'bilanz', opt: [{k: 'sign', n: 'Zeigt', l: () => [['pos', 'Überschüsse'], ['neg', 'Defizite']]}], titel: (f) => (f.o.sign === 'neg' ? 'Größte Defizite' : 'Größte Überschüsse'), bau: (el, f) => zeichnung('net', 'balance', {sign: f.o.sign})(el)},
    rohstoffe: {gr: 'Fabrik', name: 'Rohstoffe', icon: 'ausbau', was: 'Bedarf und Förderung', g: [8, 7], min: [5, 3], tab: 'bilanz', bau: zeichnung('raw', 'balance')},
    lager: {gr: 'Fabrik', name: 'Lager', icon: 'lager', was: 'Größte Bestände', g: [8, 8], min: [5, 4], tab: 'lager', bau: zeichnung('storage', 'storage')},
    strom: {gr: 'Strom', name: 'Strom', icon: 'strom', was: 'Netzlast als Anzeige', g: [5, 6], min: [3, 4], voll: true, tab: 'strom', bau: eigen('fe-strom', 'overview')},
    netz: {gr: 'Strom', name: 'Stromnetz', icon: 'strom', was: 'Verbrauch, Reserve, Warnungen', g: [12, 7], min: [6, 4], tab: 'strom', bau: zeichnung('stromnetz', 'overview power grids machines')},
    werke: {gr: 'Strom', name: 'Kraftwerke und Verbraucher', icon: 'stromplaner', was: 'Leistung je Gebäude', g: [8, 7], min: [5, 3], tab: 'strom', opt: [{k: 'kind', n: 'Zeigt', l: () => [['Erzeugung', 'Kraftwerke'], ['Verbrauch', 'Verbraucher']]}], titel: (f) => (f.o.kind === 'Verbrauch' ? 'Verbraucher (MW)' : 'Kraftwerke (MW)'), bau: (el, f) => zeichnung('power', 'power', {kind: f.o.kind})(el)},
    lift: {gr: 'Fortschritt', name: 'Weltraumlift', icon: 'fortschritt', was: 'Was für die Phase noch fehlt', g: [9, 7], min: [5, 4], tab: 'fortschritt', bau: zeichnung('elevator', 'elevator overview production')},
    tiers: {gr: 'Fortschritt', name: 'Meilensteine je Tier', icon: 'fortschritt', was: 'Gekauft und offen', g: [6, 6], min: [5, 3], tab: 'fortschritt', bau: zeichnung('tiers', 'tiers')},
    seit: {gr: 'Fortschritt', name: 'Seit dem letzten Spielstand', icon: 'vergleich', was: 'Was sich verändert hat', g: [8, 5], min: [5, 3], tab: 'vergleich', bau: zeichnung('changes', 'overview')},
    verlauf: {gr: 'Fortschritt', name: 'Verlauf', icon: 'verlauf', was: 'Kennzahlen über alle Spielstände', g: [12, 9], min: [7, 5], tab: 'verlauf', bau: zeichnung('verlauf', 'overview items wiki')},
    wert: {gr: 'Anzeigen', name: 'Kennzahl', icon: 'uebersicht', was: 'Eine Zahl, groß', g: [4, 3], min: [2, 2], voll: true, bau: eigen('fe-wert', 'overview'), opt: [{k: 'was', n: 'Zahl', l: () => Object.keys(KENN).map((k) => [k, KENN[k][0]])}]},
    uhr: {gr: 'Anzeigen', name: 'Uhr', icon: 'aenderungen', was: 'Uhrzeit und Datum', g: [4, 3], min: [2, 2], voll: true, bau: eigen('fe-uhr', '')}
  };
  const minVon = (f) => ARTEN[f.t].min;

  // ---------- Zustand ----------
  const neuId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const optNorm = (t, o) => { const r = {}; (ARTEN[t].opt || []).forEach((q) => { const v = o && o[q.k], l = q.l(); r[q.k] = q.k === 'plan' ? (typeof v === 'string' ? v : '') : l.some((x) => x[0] === v) ? v : l[0][0]; }); if (t === 'notiz') r.text = String((o && o.text) || '').slice(0, 4000); return r; };
  const START = [['plan', 0, 0, 14, 9], ['karte', 14, 0, 10, 9], ['strom', 0, 9, 5, 7], ['mangel', 5, 9, 6, 7], ['meldungen', 11, 9, 7, 7], ['lift', 18, 9, 6, 7]];
  const start = () => START.map(([t, x, y, w, h]) => ({id: neuId(), t, x, y, w, h, o: optNorm(t)}));
  const norm = (l) => {
    const ids = new Set(), ganz = (v, a, b, s) => (Number.isFinite(v) ? R.eng(Math.round(v), a, b) : s);
    return R.rutschen(l.filter((f) => f && typeof f.id === 'string' && Object.prototype.hasOwnProperty.call(ARTEN, f.t) && !ids.has(f.id) && ids.add(f.id)).slice(0, MAX).map((f) => {
      const A = ARTEN[f.t], w = ganz(f.w, A.min[0], R.N, A.g[0]);
      return {id: f.id, t: f.t, w, h: ganz(f.h, A.min[1], 60, A.g[1]), x: ganz(f.x, 0, R.N - w, 0), y: ganz(f.y, 0, 999, 0), o: optNorm(f.t, f.o)};
    }));
  };
  const S = {fest: false, l: null};
  try { const o = JSON.parse(localStorage.getItem(KEY) || '{}'); if (o && Array.isArray(o.l)) S.l = norm(o.l); S.fest = !!(o && o.fest); } catch (e) { /* kaputt: Start-Anordnung */ }
  if (!S.l) S.l = start();
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify({v: 1, fest: S.fest, l: S.l})); } catch (e) { /* egal */ } };
  const zurueck = [];
  const merke = (alt) => { zurueck.push(JSON.stringify(alt || S.l)); if (zurueck.length > 50) zurueck.shift(); knoepfe(); };
  const setze = (l, keinMerken) => { if (!keinMerken) merke(); S.l = l; save(); abgleich(); };
  const undo = () => {
    const s = zurueck.pop();
    if (!s) return;
    const texte = new Map(S.l.filter((f) => f.t === 'notiz').map((f) => [f.id, f.o.text]));   // Getipptes bleibt, nur die Anordnung geht zurück
    S.l = norm(JSON.parse(s)); S.l.forEach((f) => { if (texte.has(f.id)) f.o.text = texte.get(f.id); });
    save(); abgleich(); knoepfe();
  };

  // ---------- Brett ----------
  const brett = mk('div', 'gw-fe'), ziel = mk('div', 'gw-fe-ziel'), leer = mk('div', 'gw-fe-leer');
  brett.hidden = true; brett.setAttribute('role', 'region'); brett.setAttribute('aria-label', 'Mein Dashboard'); ziel.hidden = true;
  leer.append(mk('p', null, 'Noch keine Fenster.'), btn('gw-btn', 'Fenster hinzufügen', null, () => katalog(true)));
  brett.append(ziel, leer); main.prepend(brett);
  if (window.gwGreif) gwGreif.rollen(brett, '.gw-pk-g, .gw-pv-scroll');
  const an = () => !brett.hidden;
  const F = new Map();   // id -> {el, kopf, name, zusatz, leib, key}
  let mass = {b: 0, sp: 1, ze: 40, hoehe: 600, schmal: false}, zug = null, gross = null;

  const messen = () => {
    const z = brett.currentCSSZoom || 1, b = brett.clientWidth, oben = brett.getBoundingClientRect().top + scrollY;
    const hoehe = Math.max(420, Math.floor((innerHeight - oben - gwRand() - 22) / z));
    mass = {b, z, hoehe, sp: (b + LUFT) / R.N, ze: Math.max(26, (hoehe + LUFT) / ZEILEN), schmal: b < SCHMAL};
  };
  const kasten = (f) => ({x: f.x * mass.sp, y: f.y * mass.ze, w: f.w * mass.sp - LUFT, h: f.h * mass.ze - LUFT});
  const lege = (el, k) => { el.style.transform = 'translate(' + k.x + 'px,' + k.y + 'px)'; el.style.width = k.w + 'px'; el.style.height = k.h + 'px'; };
  // Alle Fenster an ihren Platz; das gezogene folgt der Maus. ruhig: ohne Gleiten (Fenstergröße geändert)
  function platzieren(l, ruhig) {
    if (ruhig) brett.classList.add('still');
    let unten = 0;
    if (mass.schmal) l.slice().sort(R.vonOben).forEach((f) => { const k = {x: 0, y: unten, w: mass.b, h: Math.max(140, f.h * mass.ze - LUFT)}; if (F.has(f.id)) lege(F.get(f.id).el, k); unten += k.h + LUFT; });
    else l.forEach((f) => { const k = kasten(f), e = F.get(f.id); unten = Math.max(unten, k.y + k.h); if (e && f.id !== gross && !(zug && zug.id === f.id)) lege(e.el, k); });
    if (gross && F.has(gross)) { lege(F.get(gross).el, {x: 0, y: Math.max(0, (scrollY - (brett.getBoundingClientRect().top + scrollY) + brettOben()) / mass.z), w: mass.b, h: mass.hoehe}); }
    brett.style.height = Math.max(mass.hoehe, unten) + 'px';
    brett.classList.toggle('schmal', mass.schmal);
    if (ruhig) { void brett.offsetWidth; brett.classList.remove('still'); }
  }
  const brettOben = () => { const k = document.querySelector('.gw-vbkopf'); return k ? k.getBoundingClientRect().height + 12 : 72; };

  function titel(f, t, zusatz) { const e = F.get(f.id); if (!e) return; e.name.textContent = t; e.name.title = t + (zusatz ? ' · ' + zusatz : ''); e.zusatz.textContent = zusatz || ''; e.kopf.setAttribute('aria-label', 'Fenster ' + t); }
  function fuelle(f, e) {
    const A = ARTEN[f.t];
    dash.drop(e.leib);
    e.leib.replaceChildren(); e.key = JSON.stringify(f.o);
    e.leib.classList.toggle('voll', !!A.voll);
    titel(f, A.titel ? A.titel(f) : A.name);
    A.bau(e.leib, f);
    e.leib.querySelectorAll('[data-draw]').forEach((d) => dash.one(d));
  }
  function neuesFenster(f) {
    const A = ARTEN[f.t], el = mk('section', 'gw-fe-f gw-fe-t-' + f.t), kopf = mk('header', 'gw-fe-k'), name = mk('b'), zusatz = mk('span', 'gw-fe-z'), kn = mk('span', 'gw-fe-kn'), leib = mk('div', 'gw-fe-l');
    kopf.tabIndex = 0; kopf.setAttribute('role', 'group');
    kopf.append(ico('<use href="#gi-' + A.icon + '"/>'), name, zusatz, kn);
    const e = {el, kopf, name, zusatz, leib, key: ''}, jetzt = () => S.l.find((x) => x.id === f.id);
    const k = (d, label, fn) => { const b = btn('gw-fe-b', null, label, fn); b.append(ico(d)); kn.append(b); return b; };
    if (A.opt) { const b = k(ZEICHEN.opt, 'Optionen', () => optionen(jetzt(), e, b)); b.setAttribute('aria-expanded', 'false'); e.optB = b; }
    if (A.tab) k(ZEICHEN.auf, 'Als Seite öffnen', () => (A.geh ? A.geh(jetzt()) : gwNav.show(A.tab)));
    e.grossB = k(ZEICHEN.gross, 'Groß zeigen', () => vergroessern(f.id));
    k(ZEICHEN.weg, 'Entfernen', () => weg(f.id));
    el.append(kopf, leib);
    ['w', 'o', 's', 'so', 'sw'].forEach((r) => { const g = mk('i', 'gw-fe-g gw-fe-g-' + r); g.dataset.r = r; el.append(g); });
    F.set(f.id, e);
    brett.append(el);
    return e;
  }
  // Fenster und Liste angleichen: neue anlegen, entfernte weg, geänderte Optionen neu füllen
  function abgleich(ruhig) {
    if (!an()) return;
    if (gross && !S.l.some((f) => f.id === gross)) gross = null;
    F.forEach((e, id) => { if (!S.l.some((f) => f.id === id)) { F.delete(id); dash.drop(e.leib); const a = !calm() && e.el.animate([{opacity: 1}, {opacity: 0, scale: '.94'}], {duration: 160, easing: 'ease-in', fill: 'forwards'}); if (a) { a.onfinish = () => e.el.remove(); } else e.el.remove(); } });
    messen();
    const frisch = [];
    S.l.forEach((f) => { if (!F.has(f.id)) { const e = neuesFenster(f); e.el.classList.add('neu'); lege(e.el, kasten(f)); frisch.push([f, e]); } });
    platzieren(S.l, ruhig);
    frisch.forEach(([f, e], i) => { fuelle(f, e); void e.el.offsetWidth; e.el.classList.remove('neu'); if (!calm()) e.el.animate([{opacity: 0, scale: '.94'}, {opacity: 1, scale: '1'}], {duration: 260, delay: Math.min(i, 8) * 35, easing: EASE, fill: 'backwards'}); });
    S.l.forEach((f) => { const e = F.get(f.id); if (e.key !== JSON.stringify(f.o) && f.t !== 'notiz') fuelle(f, e); else if (f.t === 'notiz') { const t = e.leib.querySelector('textarea'); if (t && t.value !== f.o.text) t.value = f.o.text; } });
    brett.classList.toggle('fest', S.fest);
    leer.hidden = S.l.length > 0;
  }
  function weg(id) { optZu(); setze(R.rutschen(R.kopie(S.l).filter((f) => f.id !== id))); if (window.gwApp) gwApp.toast('Fenster entfernt. „Zurück“ holt es wieder.'); }
  function dazu(t) {
    if (S.l.length >= MAX) { gwApp.toast('Mehr als ' + MAX + ' Fenster gehen nicht.'); return; }
    if (gross) vergroessern(gross);
    const A = ARTEN[t], [w, h] = A.g, f = Object.assign({id: neuId(), t, w, h, o: optNorm(t)}, R.platz(S.l, w, h));
    if (t === 'plan' && window.gwProjekte && gwProjekte.openId()) f.o.plan = '';
    setze(R.kopie(S.l).concat(f));
    const e = F.get(f.id);
    if (e) { e.el.classList.add('blitz'); setTimeout(() => e.el.classList.remove('blitz'), 1200); const r = kasten(S.l.find((x) => x.id === f.id)); window.scrollTo({top: r.y + r.h > mass.hoehe ? r.y * mass.z : 0, behavior: calm() ? 'auto' : 'smooth'}); }
  }
  function vergroessern(id) {
    const war = gross;
    gross = gross === id ? null : id;
    F.forEach((e, k) => { e.el.classList.toggle('gross', k === gross); const t = k === gross ? 'Wieder klein (Esc)' : 'Groß zeigen'; e.grossB.title = t; e.grossB.setAttribute('aria-label', t); });
    if (war && F.has(war)) { const el = F.get(war).el; el.classList.add('oben'); setTimeout(() => el.classList.remove('oben'), 260); }
    platzieren(S.l);
  }

  // ---------- Optionen eines Fensters ----------
  let optE = null;
  const optZu = () => { if (!optE) return; optE.box.remove(); optE.b.setAttribute('aria-expanded', 'false'); optE = null; };
  function optionen(f, e, b) {
    const war = optE && optE.b === b;
    optZu();
    if (war || !f) return;
    const box = mk('div', 'gw-fe-opt');
    ARTEN[f.t].opt.forEach((q) => {
      const l = mk('label', null, q.n), s = mk('select', 'dash-select');
      q.l().forEach(([v, n]) => s.append(new Option(n, v)));
      s.value = f.o[q.k];
      s.addEventListener('change', () => { const n = R.kopie(S.l), g = n.find((x) => x.id === f.id); g.o = Object.assign({}, g.o, {[q.k]: s.value}); setze(n); });
      l.append(s); box.append(l);
    });
    e.kopf.after(box); b.setAttribute('aria-expanded', 'true');
    optE = {box, b, el: e.el};
    box.querySelector('select').focus({preventScroll: true});
  }
  document.addEventListener('pointerdown', (ev) => { if (optE && !optE.box.contains(ev.target) && !optE.b.contains(ev.target)) optZu(); }, true);

  // ---------- Ziehen: verschieben und Größe ändern ----------
  const zeigZiel = (f) => { ziel.hidden = !f; if (f) lege(ziel, kasten(f)); };
  brett.addEventListener('pointerdown', (ev) => {
    if (ev.button !== 0 || zug || S.fest || mass.schmal || gross) return;
    const g = ev.target.closest('.gw-fe-g'), k = ev.target.closest('.gw-fe-k');
    if (!g && (!k || ev.target.closest('button'))) return;
    const el = ev.target.closest('.gw-fe-f'), id = Array.from(F.keys()).find((x) => F.get(x).el === el), f = S.l.find((x) => x.id === id);
    if (!f) return;
    if (g) ev.preventDefault();
    zug = {id, el, r: g ? g.dataset.r : '', pid: ev.pointerId, x0: ev.clientX, y0: ev.clientY + scrollY, cx: ev.clientX, cy: ev.clientY, k0: kasten(f), f, l0: S.l, l: S.l, los: false, bild: 0, wo: ''};
  });
  function anfangen() {
    zug.los = true;
    optZu();
    try { brett.setPointerCapture(zug.pid); } catch (e) { /* Zeiger schon weg */ }
    zug.el.classList.add('zieht'); brett.classList.add('aktiv'); brett.dataset.zug = zug.r || 'move';
    zeigZiel(zug.f);
  }
  function schritt() {
    if (!zug) return;
    zug.bild = 0;
    // am oberen und unteren Rand weiterrollen
    const u = innerHeight - gwRand() - 10, d = zug.cy > u - 40 ? Math.min(18, (zug.cy - u + 40) / 3) : zug.cy < 90 && scrollY > 0 ? -Math.min(18, (90 - zug.cy) / 3) : 0;
    if (d) { const s = scrollY; window.scrollBy(0, d); if (scrollY !== s) zug.bild = requestAnimationFrame(schritt); }
    const dx = (zug.cx - zug.x0) / mass.z, dy = (zug.cy + scrollY - zug.y0) / mass.z, k = Object.assign({}, zug.k0), [mw, mh] = minVon(zug.f), r = zug.r;
    let l, wo;
    if (!r) {
      k.x = R.eng(k.x + dx, 0, mass.b - k.w); k.y = Math.max(0, k.y + dy);
      const x = Math.round(k.x / mass.sp), y = Math.round(k.y / mass.ze);
      wo = x + ',' + y;
      if (wo !== zug.wo) l = R.schieben(zug.l0, zug.id, x, y);
    } else {
      const kb = mw * mass.sp - LUFT, kh = mh * mass.ze - LUFT;
      if (r.includes('o')) k.w = R.eng(k.w + dx, kb, mass.b - k.x);
      if (r.includes('w')) { const re = k.x + k.w; k.x = R.eng(k.x + dx, 0, re - kb); k.w = re - k.x; }
      if (r.includes('s')) k.h = Math.max(kh, k.h + dy);
      const x = r.includes('w') ? Math.round(k.x / mass.sp) : zug.f.x, re = r.includes('w') ? zug.f.x + zug.f.w : Math.round((k.x + k.w + LUFT) / mass.sp), h = Math.max(mh, Math.round((k.h + LUFT) / mass.ze));
      wo = x + ',' + re + ',' + h;
      if (wo !== zug.wo) l = R.groesse(zug.l0, zug.id, {x, w: Math.max(mw, re - x), h}, (o) => minVon(o)[0]);
    }
    lege(zug.el, k);
    if (l) { zug.wo = wo; zug.l = l; platzieren(l); zeigZiel(l.find((x) => x.id === zug.id)); }
  }
  brett.addEventListener('pointermove', (ev) => {
    if (!zug || ev.pointerId !== zug.pid) return;
    zug.cx = ev.clientX; zug.cy = ev.clientY;
    if (!zug.los) { if (!ev.buttons) { zug = null; return; } if (Math.hypot(ev.clientX - zug.x0, ev.clientY + scrollY - zug.y0) < 4) return; anfangen(); }
    if (!zug.bild) zug.bild = requestAnimationFrame(schritt);
  });
  function ende(gilt) {
    if (!zug) return;
    const z = zug;
    if (z.bild) { cancelAnimationFrame(z.bild); if (gilt) schritt(); }
    zug = null;
    if (z.bild) cancelAnimationFrame(z.bild);
    if (!z.los) return;
    try { brett.releasePointerCapture(z.pid); } catch (e) { /* schon frei */ }
    z.el.classList.remove('zieht'); brett.classList.remove('aktiv'); delete brett.dataset.zug; zeigZiel(null);
    void z.el.offsetWidth;   // ab hier gleitet es wieder: vom Mauszeiger auf den Rasterplatz
    const wie = (l) => l.map((f) => [f.id, f.x, f.y, f.w, f.h].join()).join('|');
    if (gilt && wie(z.l) !== wie(z.l0)) { merke(z.l0); S.l = z.l; save(); }
    platzieren(S.l);
  }
  brett.addEventListener('pointerup', (ev) => { if (zug && ev.pointerId === zug.pid) ende(true); });
  brett.addEventListener('pointercancel', () => ende(false));
  brett.addEventListener('lostpointercapture', () => { if (zug && zug.los) ende(true); });
  brett.addEventListener('dblclick', (ev) => { const k = ev.target.closest('.gw-fe-k'); if (!k || ev.target.closest('button')) return; F.forEach((e, id) => { if (e.kopf === k) vergroessern(id); }); });

  // ---------- Tasten ----------
  window.addEventListener('keydown', (ev) => {
    if (!an()) return;
    if (ev.key === 'Escape') {
      if (zug && zug.los) ende(false); else if (optE) { const b = optE.b; optZu(); b.focus({preventScroll: true}); } else if (!kat.hidden) katalog(false); else if (gross && !offen()) vergroessern(gross); else return;
      ev.preventDefault(); ev.stopPropagation(); return;
    }
    if ((ev.ctrlKey || ev.metaKey) && !ev.shiftKey && !ev.altKey && ev.key.toLowerCase() === 'z' && !ev.target.closest('input, textarea, select') && !(document.body.classList.contains('gw-side-open') && ev.target.closest('.gw-side')) && zurueck.length) { ev.preventDefault(); ev.stopPropagation(); undo(); return; }
    const k = ev.target.classList && ev.target.classList.contains('gw-fe-k') ? ev.target : null;
    if (!k || ev.ctrlKey || ev.altKey || ev.metaKey) return;
    const id = Array.from(F.keys()).find((x) => F.get(x).kopf === k), f = S.l.find((x) => x.id === id), d = {ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1]}[ev.key];
    if (ev.key === 'Enter') { ev.preventDefault(); vergroessern(id); return; }
    if (!f || S.fest || mass.schmal || gross || (!d && ev.key !== 'Delete')) return;
    ev.preventDefault();
    if (!d) { weg(id); return; }
    const [mw, mh] = minVon(f);
    if (ev.shiftKey) setze(R.groesse(S.l, id, {x: f.x, w: Math.max(mw, f.w + d[0]), h: Math.max(mh, f.h + d[1])}, (o) => minVon(o)[0]));
    else {
      // nach unten so weit, bis sich wirklich etwas ändert (Fenster rutschen sonst zurück)
      let l = S.l;
      for (let i = 1; i <= 60; i++) { l = R.schieben(S.l, id, f.x + d[0] * i, Math.max(0, f.y + d[1] * i)); const n = l.find((x) => x.id === id); if (n.x !== f.x || n.y !== f.y || !d[1]) break; }
      setze(l);
    }
    k.scrollIntoView({block: 'nearest'});
  }, true);
  const offen = () => Array.from(document.querySelectorAll('dialog[open], [role=dialog], [role=menu], [role=listbox], .gw-info-pop')).some((e) => e.getClientRects().length);

  // ---------- Auswahl der Fenster ----------
  const kat = mk('div', 'gw-fe-kat'), liste = mk('div', 'gw-fe-kl');
  kat.hidden = true; kat.setAttribute('role', 'dialog'); kat.setAttribute('aria-label', 'Fenster hinzufügen');
  (function () {
    const h = mk('header');
    h.append(mk('b', null, 'Fenster hinzufügen'), btn('gw-btn gw-btn-s', 'Standard-Anordnung', 'Alle Fenster durch die Standard-Anordnung ersetzen (Zurück holt sie wieder)', () => { if (gross) vergroessern(gross); setze(start()); }), btn('gw-fe-x', '×', 'Schließen', () => katalog(false)));
    const gr = new Map();
    Object.keys(ARTEN).forEach((t) => { const a = ARTEN[t]; if (!gr.has(a.gr)) { const s = mk('section'); s.append(mk('h3', null, a.gr)); gr.set(a.gr, s); liste.append(s); } const b = btn('gw-fe-ka', null, null, () => dazu(t)), s = mk('span'); b.dataset.art = t; s.append(mk('b', null, a.name), mk('small', null, a.was)); b.append(ico('<use href="#gi-' + a.icon + '"/>'), s); gr.get(a.gr).append(b); });
    kat.append(h, liste);
  })();
  document.body.append(kat);
  function katalog(on) {
    kat.hidden = !on; plusB.setAttribute('aria-expanded', String(on));
    if (on) { kat.style.setProperty('--gw-accent', getComputedStyle(brett).getPropertyValue('--gw-accent')); liste.querySelector('button').focus({preventScroll: true}); } else if (an()) plusB.focus({preventScroll: true});
  }
  document.addEventListener('pointerdown', (ev) => { if (!kat.hidden && !kat.contains(ev.target) && !plusB.contains(ev.target)) { kat.hidden = true; plusB.setAttribute('aria-expanded', 'false'); } }, true);

  // ---------- Knöpfe in der Kopfleiste der Leitwarte ----------
  const kb = (txt, d, label, fn) => { const b = btn('gw-btn gw-fe-kb', null, label, fn); b.append(ico(d), mk('span', null, txt)); return b; };
  const plusB = kb('Fenster', '<path d="M12 5v14M5 12h14"/>', 'Fenster hinzufügen', () => katalog(kat.hidden)), undoB = kb('Zurück', '<path d="M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3"/>', 'Letzte Änderung am Dashboard zurücknehmen (Strg+Z)', undo);
  const festB = kb('Sperren', '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>', 'Anordnung sperren: Fenster lassen sich nicht mehr verschieben', () => { S.fest = !S.fest; save(); knoepfe(); brett.classList.toggle('fest', S.fest); });
  plusB.setAttribute('aria-haspopup', 'dialog'); plusB.setAttribute('aria-expanded', 'false'); plusB.id = 'gw-fe-plus'; undoB.id = 'gw-fe-undo'; festB.id = 'gw-fe-fest';
  function knoepfe() { undoB.disabled = !zurueck.length; festB.setAttribute('aria-pressed', String(S.fest)); }
  knoepfe();

  // ---------- Zeigen und Verbergen ----------
  let uhrT = 0, breite = 0;
  function zeigen(on) {
    if (on === an()) return;
    if (!on) { ende(false); optZu(); kat.hidden = true; plusB.setAttribute('aria-expanded', 'false'); if (gross) vergroessern(gross); }
    root.classList.toggle('gw-fe-an', on);
    brett.hidden = !on;
    clearInterval(uhrT);
    if (on) { window.scrollTo(0, 0); uhrT = setInterval(uhren, 1000); breite = brett.clientWidth; abgleich(true); brett.querySelectorAll('[data-draw="fe-plan"], [data-draw="fe-todo"]').forEach((el) => dash.one(el)); dash.drawStale(brett); }
    else { dash.drawStale(main); window.dispatchEvent(new Event('resize')); }
  }
  const neuMessen = () => { if (!an() || zug) return; breite = brett.clientWidth; messen(); platzieren(S.l, true); };
  new ResizeObserver(() => { if (an() && Math.abs(brett.clientWidth - breite) > 1) neuMessen(); }).observe(brett);
  window.addEventListener('resize', neuMessen);

  window.gwFenster = {an, zeigen, knoepfe: [plusB, undoB, festB], liste: () => R.kopie(S.l), arten: () => Object.keys(ARTEN), dazu, setze: (l) => setze(norm(l)), undo};
})();
