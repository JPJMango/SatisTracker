// Anpassen: Aussehen, Navigation und Übersicht nach eigenem Geschmack. Alles liegt in localStorage ('gw-personal-v1'),
// wirkt sofort und lässt sich je Bereich zurücksetzen. Die Bedienung steht in den Einstellungen („Anpassen“).
// Format: {v:1, look:{theme, accent, scale, density, motion, intro, … Felder aus stil.js}, styles:[{n, look}], nav:{order:[tab-ids], hidden:[tab-ids], fav:[tab-ids], start}, home:{blocks:[{id,on}], cards:[{id,on,n?}]}, plan:{view, alt}}
(function () {
  if (!window.dash || !document.querySelector('.gw-nav')) return;
  const KEY = 'gw-personal-v1';
  const mk = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  const btn = (cls, txt, fn) => { const b = mk('button', cls, txt); b.type = 'button'; b.addEventListener('click', fn); return b; };
  const root = document.documentElement;

  // ---------- Bausteine ----------
  const BLOCKS = [['radar', 'Risiko-Radar'], ['seit', 'Seit dem letzten Spielstand'], ['kennzahlen', 'Kennzahlen-Kacheln']];
  const CARDS = [['k-zeit', 'Spielzeit'], ['k-kap', 'Kraftwerkskapazität'], ['k-verbr', 'Stromverbrauch'], ['k-sink', 'AWESOME-Sink'], ['k-hd', 'Festplatten'],
    ['k-sloop', 'Somersloops'], ['k-band', 'Förderbänder'], ['k-bau', 'Bauteile']];
  const ACCENTS = [['', 'Standard'], ['#2f8f5b', 'Grün'], ['#d0782f', 'Orange'], ['#c2412d', 'Rot'], ['#7d5fb2', 'Violett'], ['#2f9aa0', 'Türkis'], ['#c65f9a', 'Rosa'], ['#b88a1e', 'Gold'], ['#6b7280', 'Grau']];
  const DENS = gwStil.DENS;
  const DNAME = {tight: 'Sehr eng', compact: 'Eng', normal: 'Normal', airy: 'Luftig', wide: 'Sehr luftig'};
  const PLANVIEWS = [['kompakt', 'Kompakt'], ['alt', 'Bisher'], ['karten', 'Karten'], ['fluss', 'Fluss'], ['bau', 'Bauliste']];
  const ALTSIZES = [['klein', 'Klein'], ['mittel', 'Mittel'], ['gross', 'Groß']];
  const isPin = (id) => typeof id === 'string' && id.startsWith('pin:');

  // ---------- Navigation aus dem HTML lesen (ursprüngliche Gruppen, noch unverändert) ----------
  const navEl = document.querySelector('.gw-nav');
  const groups = [];
  (function () {
    let g = null;
    Array.from(navEl.children).forEach((el) => {
      if (el.classList.contains('gw-navlbl')) { g = {lbl: el, name: el.textContent, links: []}; groups.push(g); }
      else if (el.classList.contains('gw-navsp')) g = null;
      else if (g && el.matches('a[data-nav]') && el.dataset.nav !== 'einstellungen') g.links.push(el);
    });
  })();
  const allTabs = groups.flatMap((g) => g.links.map((a) => a.dataset.nav));
  const tabName = (id) => { const a = navEl.querySelector('a[data-nav="' + id + '"] .gw-navtxt'); return a ? a.textContent : id; };

  // ---------- Zustand ----------
  const defaults = () => ({
    v: 1,
    look: {theme: 'system', accent: '', scale: 100, density: 'normal', motion: 'system', intro: true, ...gwStil.DEF},
    styles: [],
    nav: {order: allTabs.slice(), hidden: [], fav: [], start: 'last'},
    home: {blocks: BLOCKS.map(([id]) => ({id, on: true})), cards: CARDS.map(([id]) => ({id, on: true}))},
    plan: {view: 'kompakt', alt: 'mittel'}
  });
  function normList(list, known, allowPins) {
    const seen = new Set(), out = [];
    (Array.isArray(list) ? list : []).forEach((t) => {
      if (!t || typeof t.id !== 'string' || seen.has(t.id)) return;
      if (!known.some((k) => k[0] === t.id) && !(allowPins && isPin(t.id) && t.id.length > 4)) return;
      seen.add(t.id);
      const e = {id: t.id, on: t.on !== false};
      if (isPin(t.id) && typeof t.n === 'string') e.n = t.n.slice(0, 80);
      out.push(e);
    });
    known.forEach(([id]) => { if (!seen.has(id)) out.push({id, on: true}); });
    return out;
  }
  function normLook(raw) {
    const l = raw && typeof raw === 'object' ? raw : {}, o = defaults().look, s = Number(l.scale);
    o.theme = ['light', 'dark', 'system'].includes(l.theme) ? l.theme : 'system';
    o.accent = /^#[0-9a-f]{6}$/i.test(l.accent || '') ? l.accent.toLowerCase() : '';
    o.scale = Number.isFinite(s) ? Math.min(150, Math.max(80, Math.round(s / 5) * 5)) : 100;
    o.density = DENS[l.density] ? l.density : 'normal';
    o.motion = ['calm', 'voll'].includes(l.motion) ? l.motion : 'system';
    o.intro = l.intro !== false;
    return Object.assign(o, gwStil.norm(l));
  }
  function norm(raw) {
    const d = defaults(), r = raw && typeof raw === 'object' ? raw : {};
    const nv = r.nav || {}, hm = r.home || {};
    d.look = normLook(r.look);
    d.styles = (Array.isArray(r.styles) ? r.styles : []).filter((x) => x && typeof x.n === 'string' && x.n.trim()).slice(0, 12).map((x) => ({n: x.n.trim().slice(0, 24), look: normLook(x.look)}));
    const seen = new Set();
    const ord = (Array.isArray(nv.order) ? nv.order : []).filter((id) => allTabs.includes(id) && !seen.has(id) && seen.add(id));
    d.nav.order = ord.concat(allTabs.filter((id) => !seen.has(id)));
    d.nav.hidden = (Array.isArray(nv.hidden) ? nv.hidden : []).filter((id, i, a) => allTabs.includes(id) && a.indexOf(id) === i);
    d.nav.fav = (Array.isArray(nv.fav) ? nv.fav : []).filter((id, i, a) => allTabs.includes(id) && a.indexOf(id) === i);
    d.nav.start = nv.start === 'last' || nv.start === 'einstellungen' || allTabs.includes(nv.start) ? nv.start : 'last';
    if (!nv.start) d.nav.start = 'last';
    d.home.blocks = normList(hm.blocks, BLOCKS, false);
    d.home.cards = normList(hm.cards, CARDS, true);
    d.plan.view = r.plan && PLANVIEWS.some((v) => v[0] === r.plan.view) ? r.plan.view : 'kompakt';
    d.plan.alt = r.plan && ALTSIZES.some((v) => v[0] === r.plan.alt) ? r.plan.alt : 'mittel';
    return d;
  }
  let P = defaults();
  try { P = norm(JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { /* Standard */ }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(P)); } catch (e) { /* egal */ } sums(); };

  // ---------- Aussehen anwenden ----------
  const hexOk = (h) => /^#[0-9a-f]{6}$/i.test(h || '');
  const lum = (h) => {
    const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  // weiße Schrift auf Akzent, wenn lesbar (4,5:1), sonst dunkle
  const onAccent = (a) => (ratio('#ffffff', a) >= 4.5 || ratio('#ffffff', a) >= ratio('#1c1b19', a) ? '#ffffff' : '#1c1b19');
  const BASE = {'--cds-font-size-caption': 12.5, '--cds-font-size-body': 14, '--cds-font-size-heading': 17, '--cds-font-size-title': 28};
  const GAPS = {'--cds-gap-xs': 4, '--cds-gap-sm': 8, '--cds-gap-md': 12, '--cds-gap-lg': 20, '--cds-gap-xl': 28, '--cds-pad-md': 12, '--cds-pad-lg': 18};
  let ownTheme = false, hostTheme;
  function applyLook() {
    const L = P.look, gw = document.querySelector('.gw');
    // „System“ lässt ein vorgegebenes Thema (claude.ai setzt data-theme) stehen und nimmt nur das eigene zurück
    if (L.theme === 'light' || L.theme === 'dark') { if (!ownTheme) { hostTheme = 'gwHostTheme' in window ? window.gwHostTheme : root.dataset.theme; ownTheme = true; } root.dataset.theme = L.theme; }
    else if (ownTheme) { ownTheme = false; if (hostTheme) root.dataset.theme = hostTheme; else delete root.dataset.theme; }
    gwStil.apply(L);
    if (window.gwNav) gwNav.place();
    if (L.accent) root.style.setProperty('--gw-focus', L.accent); else root.style.removeProperty('--gw-focus');
    if (gw) {
      if (L.accent) { gw.style.setProperty('--gw-accent', L.accent); gw.style.setProperty('--gw-on-accent', onAccent(L.accent)); }
      else { gw.style.removeProperty('--gw-accent'); gw.style.removeProperty('--gw-on-accent'); }
    }
    const f = L.scale / 100;
    Object.keys(BASE).forEach((k) => { if (f === 1) root.style.removeProperty(k); else root.style.setProperty(k, Math.round(BASE[k] * f * 100) / 100 + 'px'); });
    if (f === 1) document.body.style.removeProperty('font-size'); else document.body.style.fontSize = Math.round(14 * f * 100) / 100 + 'px';
    // Bewegung „wenig“: keine Übergänge und Animationen (wie „Bewegung reduzieren“ im System)
    root.classList.toggle('gw-calm', L.motion === 'calm');
    root.classList.toggle('gw-voll', L.motion === 'voll');
    const d = DENS[L.density];
    Object.keys(GAPS).forEach((k) => { if (d === 1) root.style.removeProperty(k); else root.style.setProperty(k, Math.round(GAPS[k] * d * 10) / 10 + 'px'); });
  }

  // ---------- Navigation anwenden ----------
  const favLbl = mk('div', 'gw-navlbl', 'Favoriten');
  groups[0].lbl.before(favLbl);
  function applyNav() {
    const rank = (id) => P.nav.order.indexOf(id), fav = P.nav.fav;
    let last = favLbl;
    fav.forEach((id) => { const a = navEl.querySelector('a[data-nav="' + id + '"]'); last.after(a); last = a; a.hidden = P.nav.hidden.includes(id); });
    favLbl.hidden = fav.every((id) => P.nav.hidden.includes(id));
    groups.forEach((g) => {
      const sorted = g.links.filter((a) => !fav.includes(a.dataset.nav)).sort((a, b) => rank(a.dataset.nav) - rank(b.dataset.nav));
      let prev = g.lbl;
      sorted.forEach((a) => { prev.after(a); prev = a; a.hidden = P.nav.hidden.includes(a.dataset.nav); });
      g.lbl.hidden = sorted.every((a) => a.hidden);
    });
  }

  // ---------- Menü und Ziehen in der Leiste ----------
  const navDone = () => { save(); applyNav(); rebuild('gw-pe-nav'); if (window.gwNav) gwNav.place(); };
  const setLage = (k, v) => { P.look[k] = v; afterLook(); rebuild('gw-pe-nav'); };
  const LAGEN = [['links', 'Links'], ['rechts', 'Rechts'], ['oben', 'Oben'], ['unten', 'Unten']];
  // Einträge fürs Kontextmenü (nav.js): am Tab oder, ohne Tab, auf der freien Fläche
  window.gwLeiste = {
    menu(tab) {
      const zu = ['Leiste anpassen …', () => { gwNav.show('gw-pe-nav'); const d = groupEls['gw-pe-nav'].body.closest('details'); if (d) d.open = true; }];
      if (!tab) return LAGEN.map(([v, t]) => ['Leiste ' + t.toLowerCase(), () => setLage('nav', v), P.look.nav === v])
        .concat([[P.look.navart === 'band' ? 'Förderband abbauen' : 'Als Förderband', () => setLage('navart', P.look.navart === 'band' ? 'schlicht' : 'band')], zu]);
      if (!allTabs.includes(tab)) return [zu];
      const isFav = P.nav.fav.includes(tab);
      return [[isFav ? 'Aus Favoriten nehmen' : 'Zu Favoriten', () => { P.nav.fav = isFav ? P.nav.fav.filter((x) => x !== tab) : P.nav.fav.concat(tab); navDone(); }],
        ['Ausblenden', () => { P.nav.hidden.push(tab); navDone(); gwApp.toast('Ausgeblendet. Wieder einblenden: Einstellungen → Navigation'); }], zu];
    },
    favs: () => P.nav.fav.filter((id) => !P.nav.hidden.includes(id))
  };
  // Tab auf einen anderen seiner Gruppe ziehen: umordnen
  const gruppe = (id) => (P.nav.fav.includes(id) ? P.nav.fav : (groups.find((g) => g.links.some((a) => a.dataset.nav === id)) || {links: []}).links.map((a) => a.dataset.nav).filter((x) => !P.nav.fav.includes(x)));
  let zieht = null, ziel = null;
  const weg = () => { if (ziel) ziel.classList.remove('gw-nziel', 'nach'); ziel = null; };
  const nach = (a, ev) => { const r = a.getBoundingClientRect(); return root.classList.contains('gw-navh') ? ev.clientX > r.left + r.width / 2 : ev.clientY > r.top + r.height / 2; };
  navEl.addEventListener('dragstart', (ev) => { const a = ev.target.closest && ev.target.closest('a[data-nav]'); zieht = a && allTabs.includes(a.dataset.nav) ? a.dataset.nav : null; if (zieht && ev.dataTransfer) ev.dataTransfer.effectAllowed = 'move'; });
  navEl.addEventListener('dragover', (ev) => {
    const a = ev.target.closest && ev.target.closest('a[data-nav]');
    weg();
    if (!zieht || !a || a.dataset.nav === zieht || !gruppe(zieht).includes(a.dataset.nav)) return;
    ev.preventDefault();
    if (ev.dataTransfer) ev.dataTransfer.dropEffect = 'move';
    ziel = a; a.classList.add('gw-nziel'); a.classList.toggle('nach', nach(a, ev));
  });
  navEl.addEventListener('dragleave', (ev) => { if (!navEl.contains(ev.relatedTarget)) weg(); });
  navEl.addEventListener('drop', (ev) => {
    if (!zieht || !ziel) return;
    ev.preventDefault();
    const list = P.nav.fav.includes(zieht) ? P.nav.fav : P.nav.order, to = ziel.dataset.nav, dahinter = nach(ziel, ev);
    weg();
    list.splice(list.indexOf(zieht), 1);
    list.splice(list.indexOf(to) + (dahinter ? 1 : 0), 0, zieht);
    navDone();
  });
  navEl.addEventListener('dragend', () => { weg(); zieht = null; });

  // ---------- Übersicht anwenden ----------
  const pinEls = new Map();
  const balMap = () => {
    const r = dash.data('balance');
    return r.status === 'ok' ? new Map(r.data.filter((b) => b.itemId).map((b) => [b.itemId, b])) : new Map();
  };
  function pinCard(id) {
    const itemId = id.slice(4);
    let c = pinEls.get(id);
    if (c) return c;
    c = mk('div', 'card gw-kpin');
    c.id = 'k-pin-' + itemId;
    c.dataset.pin = itemId;
    const x = btn('gw-kpin-x', '✕', () => {
      P.home.cards = P.home.cards.filter((t) => t.id !== id);
      save(); applyHome(); renderHome();
    });
    x.title = 'Kennzahl lösen';
    c.append(mk('div', 'lbl'), mk('div', 'val'), mk('div', 'ctx'), x);
    pinEls.set(id, c);
    return c;
  }
  function drawPins() {
    const m = balMap();
    pinEls.forEach((c, id) => {
      const itemId = id.slice(4), row = m.get(itemId), ent = P.home.cards.find((t) => t.id === id);
      const lbl = c.querySelector('.lbl'), val = c.querySelector('.val'), ctx = c.querySelector('.ctx');
      lbl.textContent = row ? row.item : (ent && ent.n) || itemId;
      c.querySelector('.gw-kpin-x').setAttribute('aria-label', 'Kennzahl lösen: ' + lbl.textContent);
      if (!row) { val.textContent = '—'; ctx.textContent = m.size ? 'Nicht in dieser Bilanz' : ''; return; }
      const u = row.unit || '/min';
      const n = Math.round(row.net * 10) / 10;
      val.replaceChildren(mk('span', 'gw-kpin-net ' + (n > 0.04 ? 'pos' : n < -0.04 ? 'neg' : ''), (n > 0 ? '+' : '') + gwFmt(n, 1)), mk('span', 'unit', u));
      ctx.textContent = 'Saldo · Produktion ' + gwFmt(row.produced, 1) + ' · Verbrauch ' + gwFmt(row.consumed, 1);
    });
  }
  function applyHome() {
    const sec = document.querySelector('#uebersicht > .sec'), tiles = document.getElementById('kennzahlen');
    if (!sec || !tiles) return;
    const hold = sec.querySelector('[data-draw="persopins"]');
    P.home.blocks.forEach((b) => {
      const el = document.getElementById(b.id);
      if (!el) return;
      sec.append(el);
      el.classList.toggle('gw-poff', !b.on);   // nicht „hidden“: extras.js setzt das für „Seit dem letzten Spielstand“ selbst
    });
    if (hold) sec.append(hold);
    const live = new Set(P.home.cards.map((c) => c.id));
    pinEls.forEach((c, id) => { if (!live.has(id)) { c.remove(); pinEls.delete(id); } });
    P.home.cards.forEach((t) => {
      const el = isPin(t.id) ? pinCard(t.id) : document.getElementById(t.id);
      if (!el) return;
      tiles.append(el);
      el.classList.toggle('gw-poff', !t.on);
    });
    drawPins();
  }

  // ---------- Sortierbare Liste (Ziehen, Auf/Ab, Haken) ----------
  // items: [{id, label, on}], onChange(neue Liste), opts.remove: Entfernen-Knopf
  function sortList(items, onChange, opts) {
    opts = opts || {};
    const list = mk('div', 'gw-pe-list');
    let dragging = false, refocus = null;
    const commit = (next) => { items = next; onChange(items.map((x) => Object.assign({}, x))); render(); };
    function startDrag(ev, row) {
      ev.preventDefault();
      dragging = true;
      row.classList.add('gw-pe-drag');
      const h = window;   // Umhängen der Zeile löst die Pointer-Erfassung, deshalb am Fenster lauschen
      const mv = (e) => {
        let before = null;
        for (const r of Array.from(list.children)) {
          if (r === row) continue;
          const b = r.getBoundingClientRect();
          if (e.clientY < b.top + b.height / 2) { before = r; break; }
        }
        if (before !== row.nextElementSibling) list.insertBefore(row, before);
      };
      const up = () => {
        h.removeEventListener('pointermove', mv);
        h.removeEventListener('pointerup', up);
        h.removeEventListener('pointercancel', up);
        dragging = false;
        const next = Array.from(list.children).map((r) => items.find((t) => t.id === r.dataset.id)).filter(Boolean);
        commit(next);
      };
      h.addEventListener('pointermove', mv);
      h.addEventListener('pointerup', up);
      h.addEventListener('pointercancel', up);
    }
    function move(i, dir) {
      const j = i + dir;
      if (j < 0 || j >= items.length) return;
      const next = items.slice();
      [next[i], next[j]] = [next[j], next[i]];
      refocus = ['[data-id="' + items[i].id + '"] .' + (dir < 0 ? 'gw-pe-up' : 'gw-pe-down'), '[data-id="' + items[i].id + '"] .' + (dir < 0 ? 'gw-pe-down' : 'gw-pe-up')];
      commit(next);
    }
    function render() {
      if (dragging) return;
      list.replaceChildren();
      items.forEach((it, i) => {
        const row = mk('div', 'gw-pe-row');
        row.dataset.id = it.id;
        const hd = mk('span', 'gw-pe-handle', '⠿');
        hd.title = 'Ziehen zum Verschieben';
        hd.addEventListener('pointerdown', (ev) => startDrag(ev, row));
        const l = mk('label', 'gw-check gw-pe-name');
        const c = mk('input');
        c.type = 'checkbox';
        c.checked = !!it.on;
        c.setAttribute('aria-label', it.label + ' anzeigen');
        c.addEventListener('change', () => { it.on = c.checked; onChange(items.map((x) => Object.assign({}, x))); });
        l.append(c, document.createTextNode(it.label));
        const tb = (cls, txt, label, fn, dis) => {
          const b = btn('gw-pe-btn ' + cls, txt, fn);
          b.title = label;
          b.setAttribute('aria-label', label + ': ' + it.label);
          b.disabled = !!dis;
          return b;
        };
        row.append(hd, l, tb('gw-pe-up', '▲', 'Nach oben', () => move(i, -1), i === 0), tb('gw-pe-down', '▼', 'Nach unten', () => move(i, 1), i === items.length - 1));
        if (opts.remove) row.append(tb('gw-pe-del', '✕', 'Lösen', () => commit(items.filter((x) => x !== it))));
        list.append(row);
      });
      if (refocus) {
        const b = refocus.map((q) => list.querySelector(q)).find((x) => x && !x.disabled);
        if (b) b.focus();
        refocus = null;
      }
    }
    render();
    return list;
  }

  // ---------- Einstellungen: Aufbau ----------
  const groupEls = {};
  // füllt das Thema mit dieser id (Gerüst in index.html, Auf- und Zuklappen in einst.js)
  function group(id, reset, build) {
    const host = document.querySelector('#' + id + ' > .gw-set-body');
    if (!host) return;
    const body = mk('div', 'gw-pe-body');
    host.append(body, btn('gw-btn gw-mini gw-pe-reset', 'Zurücksetzen', reset));
    groupEls[id] = {body, build};
    body.append(build());
  }
  // Kurzstand für die zugeklappten Themen
  function sums() {
    if (!window.gwSet) return;
    const L = P.look, tabs = allTabs.filter((id) => !P.nav.hidden.includes(id)).length;
    gwSet.sum('look', [{system: 'System', light: 'Hell', dark: 'Dunkel'}[L.theme], DNAME[L.density], L.scale + ' %'].concat(L.motion === 'calm' ? ['wenig Bewegung'] : []).join(' · '));
    gwSet.sum('nav', tabs + ' von ' + allTabs.length + ' Tabs');
    gwSet.sum('home', P.home.cards.filter((t) => t.on).length + ' von ' + P.home.cards.length + ' Kacheln');
    gwSet.sum('plan', (PLANVIEWS.find((v) => v[0] === P.plan.view) || ['', ''])[1]);
  }
  const rebuild = (id) => { const g = groupEls[id]; if (g) g.body.replaceChildren(g.build()); };
  const row = () => mk('div', 'gw-lrow');
  const lab = (txt, el) => { const l = mk('label', null, txt + ' '); l.append(el); return l; };
  const afterLook = () => { save(); applyLook(); window.dispatchEvent(new Event('gw-theme')); gwStil.recolor(); };

  // Auswahl als Knopfreihe: opts [[Wert, Text]], key in P.look
  function seg(id, label, key, opts, redo) {
    const w = mk('div', 'gw-pe-feld'), g = mk('div', 'gw-pe-seg');
    g.id = id;
    g.setAttribute('role', 'group');
    g.setAttribute('aria-label', label);
    opts.forEach(([v, t]) => {
      const b = btn('', t, () => { P.look[key] = v; afterLook(); mark(); if (redo) redo(); });
      b.dataset.v = v;
      g.append(b);
    });
    const mark = () => g.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === String(P.look[key]))));
    mark();
    w.append(mk('span', 'gw-pe-lbl', label), g);
    return w;
  }
  const check = (id, txt, key) => {
    const l = mk('label', 'gw-check'), c = mk('input');
    c.type = 'checkbox'; c.id = id; c.checked = !!P.look[key];
    c.addEventListener('change', () => { P.look[key] = c.checked; afterLook(); });
    l.append(c, document.createTextNode(txt));
    return l;
  };
  // Diese Felder lässt ein fertiger Stil stehen
  const KEEP = ['motion', 'intro', 'width'].concat(gwStil.NAVK);
  const styleLook = (x) => normLook(Object.assign(defaults().look, x));
  const sameStyle = (x) => { const s = styleLook(x); return Object.keys(s).every((k) => KEEP.includes(k) || (k === 'toneOwn' && s.tone !== 'eigen') || (k === 'fontOwn' && s.font !== 'eigen') || s[k] === P.look[k]); };
  function wear(x) {
    const s = styleLook(x);
    KEEP.forEach((k) => { s[k] = P.look[k]; });
    P.look = s;
    afterLook();
    rebuild('gw-pe-look');
  }
  // Nur Abweichungen vom Standard: kurzer Code
  const PRE = 'STIL1.';
  const toCode = () => { const d = defaults().look, o = {}; Object.keys(P.look).forEach((k) => { if (!KEEP.includes(k) && P.look[k] !== d[k]) o[k] = P.look[k]; }); return PRE + btoa(unescape(encodeURIComponent(JSON.stringify(o)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
  const fromCode = (c) => { try { const t = String(c).trim(); if (!t.startsWith(PRE)) return null; const o = JSON.parse(decodeURIComponent(escape(atob(t.slice(PRE.length).replace(/-/g, '+').replace(/_/g, '/'))))); return o && typeof o === 'object' && !Array.isArray(o) ? o : null; } catch (e) { return null; } };
  // Kleines Vorschaubild eines Stils
  function styleCard(name, x, act, del) {
    const L = styleLook(x), dark = L.theme === 'dark' || (L.theme === 'system' && gwStil.isDark()), p = gwStil.palette(L, dark);
    const w = mk('div', 'gw-pe-stil'), b = btn('gw-pe-stilb', '', act), v = mk('span', 'gw-pe-vor'), k = mk('span', 'gw-pe-vork'), a = mk('span', 'gw-pe-vora', 'Aa');
    const fam = L.head === 'standard' ? '"Iowan Old Style", Georgia, serif' : gwStil.family(L.head === 'text' ? L.font : L.head, L.fontOwn);
    v.style.background = p['--color-page'];
    k.style.cssText = 'background:' + p['--color-bg'] + ';border:1px solid ' + (L.card === 'rahmen' ? p['--color-border-line'] : 'transparent') + ';border-radius:' + gwStil.CORNERS[L.corner] * 0.7 + 'px;color:' + p['--color-fg'] + (L.card === 'schatten' ? ';box-shadow:0 2px 6px rgba(0,0,0,.18)' : '');
    a.style.fontFamily = fam;
    const l1 = mk('i'), l2 = mk('i');
    l1.style.background = L.accent || (dark ? '#5aa6e0' : '#2a78b5');
    l2.style.background = p['--color-fg-muted'];
    k.append(a, l1, l2);
    v.append(k);
    b.append(v, mk('span', 'gw-pe-stiln', name));
    b.setAttribute('aria-pressed', String(sameStyle(x)));
    w.append(b);
    if (del) { const d = btn('gw-pe-stilx', '×', del); d.title = 'Löschen'; d.setAttribute('aria-label', name + ' löschen'); w.append(d); }
    return w;
  }

  let markTheme = null;
  window.addEventListener('gw-theme', () => { if (markTheme) markTheme(); });
  function buildLook() {
    const box = mk('div', 'gw-pe-col'), again = () => rebuild('gw-pe-look');
    const part = (t, ...els) => { const p = mk('div', 'gw-pe-teil'); p.append(mk('h4', null, t), ...els); box.append(p); return p; };
    // Fertige und eigene Stile
    const cards = mk('div', 'gw-pe-stile');
    gwStil.PRESETS.forEach(([id, n, x]) => { const c = styleCard(n, x, () => wear(x)); c.dataset.stil = id; cards.append(c); });
    P.styles.forEach((x, i) => cards.append(styleCard(x.n, x.look, () => wear(x.look), () => { P.styles.splice(i, 1); save(); again(); })));
    const nm = mk('input', 'dash-select');
    nm.id = 'gw-pe-stilname'; nm.maxLength = 24; nm.placeholder = 'Name';
    nm.setAttribute('aria-label', 'Name für den eigenen Stil');
    const keepIt = () => {
      const n = nm.value.trim();
      if (!n) { nm.focus(); return; }
      const e = {n, look: normLook(P.look)}, i = P.styles.findIndex((x) => x.n === n);
      if (i >= 0) P.styles[i] = e; else if (P.styles.length >= 12) { gwApp.toast('Höchstens 12 eigene Stile. Lösche zuerst einen.'); return; } else P.styles.push(e);
      save(); again();
    };
    nm.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') keepIt(); });
    const sr = row();
    sr.append(nm, btn('gw-btn', 'Als eigenen Stil merken', keepIt));
    part('Stil', cards, sr);

    // Farben
    const th = mk('select', 'dash-select');
    th.id = 'gw-pe-theme';
    th.setAttribute('aria-label', 'Design');
    [['system', 'System'], ['light', 'Hell'], ['dark', 'Dunkel']].forEach(([v, t]) => th.append(new Option(t, v)));
    th.value = P.look.theme;
    th.addEventListener('change', () => { P.look.theme = th.value; afterLook(); again(); });
    const tones = mk('div', 'gw-pe-sw gw-pe-toene');
    tones.id = 'gw-pe-tone';
    tones.setAttribute('role', 'group');
    tones.setAttribute('aria-label', 'Farbwelt');
    const own = mk('input', 'gw-pe-color');
    own.type = 'color'; own.id = 'gw-pe-toneown'; own.value = P.look.toneOwn;
    own.setAttribute('aria-label', 'Eigener Farbton');
    own.addEventListener('input', () => { P.look.toneOwn = own.value.toLowerCase(); P.look.tone = 'eigen'; afterLook(); });
    gwStil.TONES.forEach(([id, n]) => {
      const b = btn('gw-pe-ton', '', () => { P.look.tone = id; afterLook(); }), dot = mk('i');
      b.dataset.v = id;
      b.append(dot, document.createTextNode(n));
      tones.append(b);
    });
    const sw = mk('div', 'gw-pe-sw');
    sw.setAttribute('role', 'group');
    sw.setAttribute('aria-label', 'Akzentfarbe');
    const custom = mk('input', 'gw-pe-color');
    custom.type = 'color';
    custom.id = 'gw-pe-accent';
    custom.setAttribute('aria-label', 'Eigene Akzentfarbe');
    custom.value = hexOk(P.look.accent) ? P.look.accent : '#2a78b5';
    const hint = mk('span', 'gw-livestatus');
    markTheme = () => {
      sw.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.c === P.look.accent)));
      const dark = gwStil.isDark();
      tones.querySelectorAll('button').forEach((b) => {
        const p = gwStil.palette(Object.assign({}, P.look, {tone: b.dataset.v}), dark);
        b.setAttribute('aria-pressed', String(b.dataset.v === P.look.tone));
        const f = b.dataset.v === 'eigen' ? P.look.toneOwn : (gwStil.TONES.find((x) => x[0] === b.dataset.v) || [])[2] || '#d8cfbd';   // links die Fläche, rechts der Ton
        b.firstChild.style.background = 'linear-gradient(135deg,' + p['--color-page'] + ' 45%,' + f + ' 45%)';
      });
      own.hidden = P.look.tone !== 'eigen';
      const bg = getComputedStyle(root).getPropertyValue('--color-bg').trim();
      hint.textContent = P.look.accent && hexOk(bg) && ratio(P.look.accent, bg) < 3 ? 'Wenig Kontrast zum Hintergrund' : '';
      hint.className = 'gw-livestatus' + (hint.textContent ? ' warn' : '');
      cards.querySelectorAll('.gw-pe-stilb').forEach((b, i) => { const x = i < gwStil.PRESETS.length ? gwStil.PRESETS[i][2] : (P.styles[i - gwStil.PRESETS.length] || {}).look; b.setAttribute('aria-pressed', String(!!x && sameStyle(x))); });
    };
    ACCENTS.forEach(([c, n]) => {
      const b = btn('gw-pe-swb', '', () => { P.look.accent = c; if (c) custom.value = c; afterLook(); });
      b.dataset.c = c;
      b.title = n;
      b.setAttribute('aria-label', 'Akzent ' + n);
      if (c) b.style.background = c; else b.classList.add('std');
      sw.append(b);
    });
    custom.addEventListener('input', () => { P.look.accent = custom.value.toLowerCase(); afterLook(); });
    const feld = (t, ...e) => { const w = mk('div', 'gw-pe-feld'), g = mk('div', 'gw-lrow'); g.append(...e); w.append(mk('span', 'gw-pe-lbl', t), g); return w; };
    part('Farben', feld('Design', th, check('gw-pe-contrast', 'Mehr Kontrast', 'contrast')), feld('Farbwelt', tones, own), feld('Akzent', sw, custom, hint),
      seg('gw-pe-sig', 'Gut und schlecht', 'sig', [['standard', 'Grün / Rot'], ['blau', 'Blau / Orange']]));

    // Schrift
    const fonts = mk('div', 'gw-pe-seg gw-pe-fonts');
    fonts.id = 'gw-pe-font';
    fonts.setAttribute('role', 'group');
    fonts.setAttribute('aria-label', 'Schriftart');
    const fo = mk('input', 'dash-select'), foInfo = mk('span', 'gw-livestatus');
    fo.id = 'gw-pe-fontown'; fo.maxLength = 60; fo.placeholder = 'z. B. Arial'; fo.value = P.look.fontOwn;
    fo.setAttribute('aria-label', 'Name der eigenen Schrift');
    const markF = () => {
      fonts.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === P.look.font)));
      ownRow.hidden = P.look.font !== 'eigen';
      const n = P.look.fontOwn, ok = n && gwStil.installed(n);
      foInfo.textContent = !n ? 'Name einer Schrift, die auf diesem Gerät installiert ist' : ok ? 'gefunden' : 'nicht gefunden, es gilt Standard';
      foInfo.className = 'gw-livestatus ' + (!n ? '' : ok ? 'ok' : 'warn');
    };
    gwStil.FONTS.concat([['eigen', 'Eigene …']]).forEach(([id, n]) => {
      const b = btn('', n, () => { P.look.font = id; afterLook(); markF(); if (id === 'eigen') fo.focus(); });
      b.dataset.v = id;
      if (id !== 'eigen') { b.style.fontFamily = gwStil.family(id); if (!gwStil.hier(id)) { b.disabled = P.look.font !== id; b.title = 'Auf diesem Gerät nicht installiert'; } }
      fonts.append(b);
    });
    fo.addEventListener('input', () => { P.look.fontOwn = gwStil.norm({fontOwn: fo.value}).fontOwn; afterLook(); markF(); });
    const ownRow = feld('Eigene Schrift', fo, foInfo);
    const sc = mk('input');
    sc.type = 'range';
    sc.id = 'gw-pe-scale';
    sc.min = '80'; sc.max = '150'; sc.step = '5';
    sc.value = String(P.look.scale);
    sc.setAttribute('aria-label', 'Schriftgröße in Prozent');
    const scv = mk('span', 'gw-pe-val', P.look.scale + ' %');
    sc.addEventListener('input', () => { P.look.scale = Number(sc.value); scv.textContent = sc.value + ' %'; save(); applyLook(); markTheme(); });
    part('Schrift', feld('Schriftart', fonts), ownRow, seg('gw-pe-head', 'Überschriften und große Zahlen', 'head', [['standard', 'Buchschrift'], ['text', 'Wie der Text'], ['bahn', 'Technisch'], ['mono', 'Terminal']]), feld('Größe', sc, scv),
      gwNote('Strg+Plus/Minus zoomt weiter die ganze Seite.', 'Die Schriftgröße ändert Texte und Abstände, die Karte bleibt scharf. Der Zoom mit Strg+Plus/Minus (nur Desktop-App) vergrößert alles zusammen.', 'Zoom und Schrift'));
    markF();

    // Abstand und Form
    part('Abstand und Form', seg('gw-pe-density', 'Luft zwischen Bereichen', 'density', Object.keys(DNAME).map((k) => [k, DNAME[k]])),
      seg('gw-pe-rows', 'Höhe von Zeilen und Knöpfen', 'rows', [['eng', 'Niedrig'], ['normal', 'Normal'], ['hoch', 'Hoch']]),
      seg('gw-pe-corner', 'Ecken', 'corner', [['eckig', 'Eckig'], ['klein', 'Leicht'], ['normal', 'Normal'], ['rund', 'Rund'], ['sehr', 'Sehr rund']]),
      seg('gw-pe-card', 'Kästen', 'card', [['rahmen', 'Rahmen'], ['schatten', 'Schatten'], ['flach', 'Flach']]),
      seg('gw-pe-width', 'Breite des Inhalts', 'width', [['voll', 'Ganzes Fenster'], ['breit', '1.600 px'], ['mittel', '1.300 px']]));

    // Bewegung
    const mo = mk('select', 'dash-select');
    mo.id = 'gw-pe-motion';
    mo.setAttribute('aria-label', 'Bewegung');
    [['system', 'Wie im System'], ['voll', 'Viel (Bänder laufen immer)'], ['calm', 'Wenig']].forEach(([v, t]) => mo.append(new Option(t, v)));
    mo.value = P.look.motion;
    mo.addEventListener('change', () => { P.look.motion = mo.value; save(); applyLook(); });
    const pm = part('Bewegung', feld('Bewegung', mo, check('gw-pe-intro', 'Startanimation', 'intro')));

    // Teilen
    const code = mk('input', 'dash-select gw-pe-code');
    code.id = 'gw-pe-code'; code.placeholder = 'Stil-Code einfügen';
    code.setAttribute('aria-label', 'Stil-Code');
    const use = () => { const o = fromCode(code.value); if (!o) { gwApp.toast('Das ist kein gültiger Stil-Code.'); return; } wear(o); gwApp.toast('Stil übernommen'); };
    code.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') use(); });
    const pt = part('Mit Mitspielern teilen', feld('Mein Stil', btn('gw-btn', 'Code kopieren', async () => {
      const c = toCode();
      try { await navigator.clipboard.writeText(c); gwApp.toast('Stil-Code kopiert'); } catch (e) { code.value = c; code.select(); gwApp.toast('Code steht im Feld: mit Strg+C kopieren'); }
    })), feld('Anderer Stil', code, btn('gw-btn', 'Übernehmen', use)));
    const rechts = mk('div', 'gw-pe-stapel');
    rechts.append(pm, pt);
    box.append(rechts);
    markTheme();
    return box;
  }

  // Einklappbarer Block (standardmäßig zu); Zustand getrennt von gw-personal-v1 in 'gw-personal-ui-v1'
  const UIKEY = 'gw-personal-ui-v1';
  const foldState = () => { try { const o = JSON.parse(localStorage.getItem(UIKEY)); return o && typeof o === 'object' ? o : {}; } catch (e) { return {}; } };
  function fold(key, content, summary) {
    const d = mk('details', 'gw-pe-fold');
    d.dataset.fold = key;
    d.open = foldState()[key] === true;
    const sm = mk('summary', 'gw-pe-sum');
    const upd = () => { sm.textContent = summary(); };
    upd();
    d.addEventListener('toggle', () => { const o = foldState(); o[key] = d.open; try { localStorage.setItem(UIKEY, JSON.stringify(o)); } catch (e) { /* voll/gesperrt */ } });
    d.append(sm, content);
    return {el: d, upd};
  }

  // Kleines Bild eines Fensters mit Leiste
  function bild(lage, band) {
    const NS = 'http://www.w3.org/2000/svg', s = document.createElementNS(NS, 'svg'), quer = lage === 'oben' || lage === 'unten';
    const add = (n, o) => { const e = document.createElementNS(NS, n); Object.keys(o).forEach((k) => e.setAttribute(k, o[k])); s.append(e); };
    s.setAttribute('viewBox', '0 0 62 42'); s.setAttribute('aria-hidden', 'true');
    add('rect', {x: 1, y: 1, width: 60, height: 40, rx: 4});
    const b = quer ? {x: 4, y: lage === 'oben' ? 4 : 30, width: 54, height: 8} : {x: lage === 'links' ? 4 : 46, y: 4, width: 12, height: 34};
    add('rect', {class: band ? 'g' : 'b', rx: 1.5, ...b});
    if (band) for (let i = 0; i < (quer ? 5 : 4); i++) add('rect', {class: 'q', rx: 1, width: 7, height: 6, x: quer ? 7 + i * 10 : b.x + 2.5, y: quer ? b.y + 1 : 7 + i * 7.6});
    const x = lage === 'links' ? 21 : 8, y = lage === 'oben' ? 19 : 11;
    for (let i = 0; i < (quer ? 2 : 3); i++) add('path', {class: 't', d: 'M' + x + ' ' + (y + i * 8) + 'h' + (quer ? 44 : 32)});
    return s;
  }
  function wahl(id, label, key, opts, pic) {
    const w = mk('div', 'gw-pe-feld'), g = mk('div', 'gw-pe-lagen');
    g.id = id; g.setAttribute('role', 'group'); g.setAttribute('aria-label', label);
    opts.forEach(([v, t]) => {
      const b = btn('gw-pe-lage', '', () => { setLage(key, v); const n = document.querySelector('#' + id + ' [data-v="' + v + '"]'); if (n) n.focus({preventScroll: true}); });
      b.dataset.v = v; b.setAttribute('aria-pressed', String(P.look[key] === v)); b.append(pic(v), mk('span', null, t)); g.append(b);
    });
    w.append(mk('span', 'gw-pe-lbl', label), g);
    return w;
  }

  function buildNav() {
    const box = mk('div', 'gw-pe-col');
    const quer = P.look.nav === 'oben' || P.look.nav === 'unten';
    box.append(wahl('gw-pe-navside', 'Lage', 'nav', LAGEN, (v) => bild(v, P.look.navart === 'band')),
      wahl('gw-pe-navart', 'Stil', 'navart', [['schlicht', 'Schlicht'], ['band', 'Förderband']], (v) => bild(P.look.nav, v === 'band')));
    if (!quer) box.append(seg('gw-pe-navbr', 'Breite', 'navbr', [['schmal', 'Schmal'], ['normal', 'Normal'], ['breit', 'Breit']]));
    if (P.look.navart !== 'band') box.append(seg('gw-pe-navfl', 'Hintergrund', 'navfl', [['ohne', 'Ohne'], ['kasten', 'Kasten'], ['akzent', 'Akzentfarbe']]));
    const haken = row(), mini = mk('label', 'gw-check'), mc = mk('input');
    mc.type = 'checkbox'; mc.id = 'gw-pe-navmini'; mc.checked = document.querySelector('.gw-shell').classList.contains('gw-navmini');
    mc.addEventListener('change', () => gwNav.mini(mc.checked));
    mini.append(mc, document.createTextNode('Nur Symbole'));
    haken.append(mini, check('gw-pe-navico', 'Symbole neben dem Text', 'navico'), check('gw-pe-navgrp', 'Gruppen anzeigen', 'navgrp'));
    box.append(haken);
    const st = mk('select', 'dash-select');
    st.id = 'gw-pe-start';
    st.setAttribute('aria-label', 'Start-Tab');
    st.append(new Option('Zuletzt geöffneter Tab', 'last'));
    allTabs.concat(['einstellungen']).forEach((id) => st.append(new Option(tabName(id), id)));
    st.value = P.nav.start;
    st.addEventListener('change', () => { P.nav.start = st.value; save(); });
    const r = row();
    r.append(lab('Start mit', st));
    box.append(r);
    const cols = mk('div', 'gw-pe-cols');
    const navSum = () => {
      const vis = allTabs.filter((id) => !P.nav.hidden.includes(id)).length;
      const moved = P.nav.order.some((id, i) => id !== allTabs[i]);
      return 'Tabs: ' + vis + ' von ' + allTabs.length + ' sichtbar' + (moved ? ' · Reihenfolge angepasst' : '');
    };
    const nf = fold('nav', cols, navSum);
    groups.forEach((g) => {
      const ids = P.nav.order.filter((id) => g.links.some((a) => a.dataset.nav === id));
      const items = ids.map((id) => ({id, label: tabName(id), on: !P.nav.hidden.includes(id)}));
      const wrap = mk('div', 'gw-pe-sub');
      wrap.append(mk('div', 'lbl', g.name), sortList(items, (next) => {
        // Reihenfolge dieser Gruppe zurück in die Gesamtliste, Sichtbarkeit in hidden
        const own = new Set(next.map((x) => x.id));
        const rest = P.nav.order.filter((id) => !own.has(id));
        const firstAt = P.nav.order.findIndex((id) => own.has(id));
        P.nav.order = rest.slice(0, firstAt).concat(next.map((x) => x.id), rest.slice(firstAt));
        P.nav.hidden = P.nav.hidden.filter((id) => !own.has(id)).concat(next.filter((x) => !x.on).map((x) => x.id));
        save(); applyNav(); nf.upd();
      }));
      cols.append(wrap);
    });
    box.append(nf.el);
    box.append(gwNote('Rechtsklick auf einen Tab: Favorit, ausblenden. Ziehen ordnet um.', 'Einstellungen und Feedback bleiben immer sichtbar. Ausgeblendete Tabs findet ihr weiter mit der Suche (Strg+K). Rechtsklick auf die freie Fläche der Leiste ändert ihre Lage.', 'Ausgeblendete Tabs'));
    return box;
  }

  let pickEl = null;
  function refreshPicker() {
    if (!pickEl) return;
    const m = balMap(), have = new Set(P.home.cards.map((c) => c.id));
    const cur = pickEl.value;
    const rows = Array.from(m.values()).filter((b) => !have.has('pin:' + b.itemId)).sort((a, b) => a.item.localeCompare(b.item, 'de'));
    pickEl.replaceChildren(new Option(rows.length || m.size ? 'Ware wählen …' : 'Noch kein Spielstand', ''));
    rows.forEach((b) => pickEl.append(new Option(b.item, b.itemId)));
    if (rows.some((b) => b.itemId === cur)) pickEl.value = cur;
  }
  const nameOfCard = (t) => (isPin(t.id) ? 'Kennzahl: ' + (t.n || t.id.slice(4)) : (CARDS.find((c) => c[0] === t.id) || [0, t.id])[1]);
  function buildHome() {
    const box = mk('div', 'gw-pe-col');
    const b1 = mk('div', 'gw-pe-sub');
    b1.append(mk('div', 'lbl', 'Abschnitte'), sortList(P.home.blocks.map((t) => ({id: t.id, label: BLOCKS.find((b) => b[0] === t.id)[1], on: t.on})), (next) => {
      P.home.blocks = next.map((x) => ({id: x.id, on: x.on}));
      save(); applyHome();
    }));
    const b2 = mk('div', 'gw-pe-sub');
    let cf = null;
    const cardList = sortList(P.home.cards.map((t) => ({id: t.id, label: nameOfCard(t), on: t.on})), (next) => {
      P.home.cards = next.map((x) => { const o = {id: x.id, on: x.on}; const old = P.home.cards.find((t) => t.id === x.id); if (old && old.n) o.n = old.n; return o; });
      save(); applyHome();
      refreshPicker();
      if (cf) cf.upd();
    }, {remove: true});
    const cardSum = () => { const n = P.home.cards.length, on = P.home.cards.filter((t) => t.on).length; return 'Kacheln: ' + on + ' von ' + n + ' sichtbar'; };
    cf = fold('cards', cardList, cardSum);
    b2.append(cf.el);
    const pin = row();
    pickEl = mk('select', 'dash-select');
    pickEl.id = 'gw-pe-pin';
    pickEl.setAttribute('aria-label', 'Ware aus der Warenbilanz');
    const add = btn('gw-btn', 'Kennzahl anheften', () => {
      const id = pickEl.value;
      if (!id) return;
      const b = balMap().get(id);
      P.home.cards.push({id: 'pin:' + id, on: true, n: b ? b.item : id});
      save(); applyHome(); renderHome();
    });
    add.id = 'gw-pe-pinadd';
    pin.append(pickEl, add);
    b2.append(pin);
    box.append(b1, b2, gwNote('Angeheftet: Saldo einer Ware aus der Warenbilanz.', 'Die Kachel zeigt Saldo, Produktion und Verbrauch pro Minute der gewählten Ware und rechnet bei jedem neuen Spielstand neu.', 'Kennzahl anheften'));
    refreshPicker();
    return box;
  }
  function renderHome() { rebuild('gw-pe-home'); }

  group('gw-pe-look', () => { const n = {}; gwStil.NAVK.forEach((k) => { n[k] = P.look[k]; }); P.look = Object.assign(defaults().look, n); afterLook(); rebuild('gw-pe-look'); }, buildLook);
  group('gw-pe-nav', () => { P.nav = defaults().nav; gwStil.NAVK.forEach((k) => { P.look[k] = gwStil.DEF[k]; }); afterLook(); if (window.gwNav) gwNav.mini(false); applyNav(); rebuild('gw-pe-nav'); }, buildNav);
  group('gw-pe-home', () => { P.home = defaults().home; save(); applyHome(); rebuild('gw-pe-home'); }, buildHome);
  group('gw-pe-plan', () => { setPlanView(defaults().plan.view); setAltSize(defaults().plan.alt); rebuild('gw-pe-plan'); }, buildPlan);
  sums();

  // ---------- Planer: Standard-Ansicht ----------
  function setPlanView(v) {
    if (!PLANVIEWS.some((x) => x[0] === v)) return;
    P.plan.view = v;
    save();
    const sel = document.getElementById('gw-pe-planview');
    if (sel && sel.value !== v) sel.value = v;
    window.dispatchEvent(new CustomEvent('gw-planview', {detail: v}));
  }
  // Größe der Rezeptkarten im Planer (planalt.js, planner.css)
  function applyAltSize() {
    root.dataset.altsize = P.plan.alt;
    document.querySelectorAll('#gw-pe-altsize button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === P.plan.alt)));
    window.dispatchEvent(new CustomEvent('gw-altsize'));
  }
  function setAltSize(v) {
    if (!ALTSIZES.some((x) => x[0] === v)) return;
    P.plan.alt = v;
    save();
    applyAltSize();
  }
  function buildPlan() {
    const box = mk('div', 'gw-pe-col');
    const sel = mk('select', 'dash-select');
    sel.id = 'gw-pe-planview';
    sel.setAttribute('aria-label', 'Standard-Ansicht im Planer');
    PLANVIEWS.forEach(([v, t]) => sel.append(new Option(t, v)));
    sel.value = P.plan.view;
    sel.addEventListener('change', () => setPlanView(sel.value));
    const r = row();
    r.append(lab('Ansicht im Planer', sel));
    const gr = mk('div', 'gw-pe-feld'), g = mk('div', 'gw-pe-seg');
    g.id = 'gw-pe-altsize';
    g.setAttribute('role', 'group');
    g.setAttribute('aria-label', 'Größe der Alternativrezepte im Planer');
    ALTSIZES.forEach(([v, t]) => { const b = btn('', t, () => setAltSize(v)); b.dataset.v = v; b.setAttribute('aria-pressed', String(v === P.plan.alt)); g.append(b); });
    gr.append(mk('span', 'gw-pe-lbl', 'Alternativrezepte'), g);
    box.append(r, gr, gwNote('Die Leiste im Planer schaltet weiter direkt um.', 'Kompakt zeigt Ein- und Ausgänge, Kette und Details auf einem Bildschirm. Bisher ist die gewohnte Grafik. Karten zeigt jede Stufe als Karte, Fluss ein Diagramm mit Zoom, Bauliste eine Einkaufsliste nach Gebäuden. Eine Wahl in der Leiste über dem Ergebnis wird hier gleich mitgemerkt.', 'Planer-Ansicht'));
    return box;
  }

  // Kennzahlen neu rechnen, wenn die Warenbilanz da ist oder wechselt
  dash.draw('persopins', () => { drawPins(); refreshPicker(); });

  applyLook();
  applyNav();
  applyHome();
  applyAltSize();
  window.gwPersonal = {get: () => JSON.parse(JSON.stringify(P)), key: KEY, setPlanView, setAltSize};
})();
