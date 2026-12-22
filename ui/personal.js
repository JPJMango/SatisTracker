// Anpassen: Aussehen, Navigation und Übersicht nach eigenem Geschmack. Alles liegt in localStorage ('gw-personal-v1'),
// wirkt sofort und lässt sich je Bereich zurücksetzen. Die Bedienung steht in den Einstellungen („Anpassen“).
// Format: {v:1, look:{theme, accent, scale, density, motion}, nav:{order:[tab-ids], hidden:[tab-ids], start}, home:{blocks:[{id,on}], cards:[{id,on,n?}]}, plan:{view}}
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
  const DENS = {compact: 0.72, normal: 1, airy: 1.35};
  const PLANVIEWS = [['kompakt', 'Kompakt'], ['alt', 'Bisher'], ['karten', 'Karten'], ['fluss', 'Fluss'], ['bau', 'Bauliste']];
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
    look: {theme: 'system', accent: '', scale: 100, density: 'normal', motion: 'system', intro: true},
    nav: {order: allTabs.slice(), hidden: [], start: 'last'},
    home: {blocks: BLOCKS.map(([id]) => ({id, on: true})), cards: CARDS.map(([id]) => ({id, on: true}))},
    plan: {view: 'kompakt'}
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
  function norm(raw) {
    const d = defaults(), r = raw && typeof raw === 'object' ? raw : {};
    const lk = r.look || {}, nv = r.nav || {}, hm = r.home || {};
    const s = Number(lk.scale);
    d.look.theme = ['light', 'dark', 'system'].includes(lk.theme) ? lk.theme : 'system';
    d.look.accent = /^#[0-9a-f]{6}$/i.test(lk.accent || '') ? lk.accent.toLowerCase() : '';
    d.look.scale = Number.isFinite(s) ? Math.min(130, Math.max(90, Math.round(s / 5) * 5)) : 100;
    d.look.density = DENS[lk.density] ? lk.density : 'normal';
    d.look.motion = ['calm', 'voll'].includes(lk.motion) ? lk.motion : 'system';
    d.look.intro = lk.intro !== false;
    const seen = new Set();
    const ord = (Array.isArray(nv.order) ? nv.order : []).filter((id) => allTabs.includes(id) && !seen.has(id) && seen.add(id));
    d.nav.order = ord.concat(allTabs.filter((id) => !seen.has(id)));
    d.nav.hidden = (Array.isArray(nv.hidden) ? nv.hidden : []).filter((id, i, a) => allTabs.includes(id) && a.indexOf(id) === i);
    d.nav.start = nv.start === 'last' || nv.start === 'einstellungen' || allTabs.includes(nv.start) ? nv.start : 'last';
    if (!nv.start) d.nav.start = 'last';
    d.home.blocks = normList(hm.blocks, BLOCKS, false);
    d.home.cards = normList(hm.cards, CARDS, true);
    d.plan.view = r.plan && PLANVIEWS.some((v) => v[0] === r.plan.view) ? r.plan.view : 'kompakt';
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
  function applyNav() {
    const rank = (id) => P.nav.order.indexOf(id);
    groups.forEach((g) => {
      const sorted = g.links.slice().sort((a, b) => rank(a.dataset.nav) - rank(b.dataset.nav));
      let prev = g.lbl;
      sorted.forEach((a) => { prev.after(a); prev = a; a.hidden = P.nav.hidden.includes(a.dataset.nav); });
      g.lbl.hidden = sorted.every((a) => a.hidden);
    });
  }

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
    gwSet.sum('look', [{system: 'System', light: 'Hell', dark: 'Dunkel'}[L.theme], {compact: 'Kompakt', normal: 'Normal', airy: 'Luftig'}[L.density], L.scale + ' %'].concat(L.motion === 'calm' ? ['wenig Bewegung'] : []).join(' · '));
    gwSet.sum('nav', tabs + ' von ' + allTabs.length + ' Tabs');
    gwSet.sum('home', P.home.cards.filter((t) => t.on).length + ' von ' + P.home.cards.length + ' Kacheln');
    gwSet.sum('plan', (PLANVIEWS.find((v) => v[0] === P.plan.view) || ['', ''])[1]);
  }
  const rebuild = (id) => { const g = groupEls[id]; if (g) g.body.replaceChildren(g.build()); };
  const row = () => mk('div', 'gw-lrow');
  const lab = (txt, el) => { const l = mk('label', null, txt + ' '); l.append(el); return l; };
  const afterLook = () => { save(); applyLook(); window.dispatchEvent(new Event('gw-theme')); };

  function buildLook() {
    const box = mk('div', 'gw-pe-col');
    const th = mk('select', 'dash-select');
    th.id = 'gw-pe-theme';
    th.setAttribute('aria-label', 'Design');
    [['system', 'System'], ['light', 'Hell'], ['dark', 'Dunkel']].forEach(([v, t]) => th.append(new Option(t, v)));
    th.value = P.look.theme;
    th.addEventListener('change', () => { P.look.theme = th.value; afterLook(); });
    // Akzentfarbe
    const sw = mk('div', 'gw-pe-sw');
    sw.setAttribute('role', 'group');
    sw.setAttribute('aria-label', 'Akzentfarbe');
    const custom = mk('input', 'gw-pe-color');
    custom.type = 'color';
    custom.id = 'gw-pe-accent';
    custom.setAttribute('aria-label', 'Eigene Akzentfarbe');
    custom.value = hexOk(P.look.accent) ? P.look.accent : '#2a78b5';
    const hint = mk('span', 'gw-livestatus');
    const mark = () => {
      sw.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.c === P.look.accent)));
      const bg = getComputedStyle(root).getPropertyValue('--color-bg').trim();
      hint.textContent = P.look.accent && hexOk(bg) && ratio(P.look.accent, bg) < 3 ? 'Wenig Kontrast zum Hintergrund' : '';
      hint.className = 'gw-livestatus' + (hint.textContent ? ' warn' : '');
    };
    ACCENTS.forEach(([c, n]) => {
      const b = btn('gw-pe-swb', '', () => { P.look.accent = c; if (c) custom.value = c; afterLook(); mark(); });
      b.dataset.c = c;
      b.title = n;
      b.setAttribute('aria-label', 'Akzent ' + n);
      if (c) b.style.background = c; else b.classList.add('std');
      sw.append(b);
    });
    custom.addEventListener('input', () => { P.look.accent = custom.value.toLowerCase(); afterLook(); mark(); });
    window.addEventListener('gw-theme', mark);
    // Schriftgröße
    const sc = mk('input');
    sc.type = 'range';
    sc.id = 'gw-pe-scale';
    sc.min = '90'; sc.max = '130'; sc.step = '5';
    sc.value = String(P.look.scale);
    sc.setAttribute('aria-label', 'Schriftgröße in Prozent');
    const scv = mk('span', 'gw-pe-val', P.look.scale + ' %');
    sc.addEventListener('input', () => { P.look.scale = Number(sc.value); scv.textContent = sc.value + ' %'; save(); applyLook(); });
    const de = mk('select', 'dash-select');
    de.id = 'gw-pe-density';
    de.setAttribute('aria-label', 'Dichte');
    [['compact', 'Kompakt'], ['normal', 'Normal'], ['airy', 'Luftig']].forEach(([v, t]) => de.append(new Option(t, v)));
    de.value = P.look.density;
    de.addEventListener('change', () => { P.look.density = de.value; save(); applyLook(); });
    const mo = mk('select', 'dash-select');
    mo.id = 'gw-pe-motion';
    mo.setAttribute('aria-label', 'Bewegung');
    [['system', 'Wie im System'], ['voll', 'Viel (Bänder laufen immer)'], ['calm', 'Wenig']].forEach(([v, t]) => mo.append(new Option(t, v)));
    mo.value = P.look.motion;
    mo.addEventListener('change', () => { P.look.motion = mo.value; save(); applyLook(); });
    const r1 = row(), r2 = row(), r3 = row();
    const it = mk('input');
    it.type = 'checkbox';
    it.id = 'gw-pe-intro';
    it.checked = P.look.intro;
    it.addEventListener('change', () => { P.look.intro = it.checked; save(); });
    const itl = mk('label', 'gw-check');
    itl.append(it, document.createTextNode('Startanimation'));
    r1.append(lab('Design', th), lab('Dichte', de), lab('Bewegung', mo), itl);
    r2.append(mk('span', null, 'Akzent'), sw, custom, hint);
    r3.append(lab('Schriftgröße', sc), scv);
    box.append(r1, r2, r3, gwNote('Strg+Plus/Minus zoomt weiter die ganze Seite.', 'Die Schriftgröße ändert Texte und Abstände, die Karte bleibt scharf. Der Zoom mit Strg+Plus/Minus (nur Desktop-App) vergrößert alles zusammen.', 'Zoom und Schrift'));
    mark();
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

  function buildNav() {
    const box = mk('div', 'gw-pe-col');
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
    box.append(gwNote('Einstellungen und Feedback bleiben sichtbar.', 'Ausgeblendete Tabs findet ihr weiter mit der Suche (Strg+K).', 'Ausgeblendete Tabs'));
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

  group('gw-pe-look', () => { P.look = defaults().look; save(); applyLook(); window.dispatchEvent(new Event('gw-theme')); rebuild('gw-pe-look'); }, buildLook);
  group('gw-pe-nav', () => { P.nav = defaults().nav; save(); applyNav(); rebuild('gw-pe-nav'); }, buildNav);
  group('gw-pe-home', () => { P.home = defaults().home; save(); applyHome(); rebuild('gw-pe-home'); }, buildHome);
  group('gw-pe-plan', () => { setPlanView(defaults().plan.view); rebuild('gw-pe-plan'); }, buildPlan);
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
    box.append(r, gwNote('Die Leiste im Planer schaltet weiter direkt um.', 'Kompakt zeigt Ein- und Ausgänge, Kette und Details auf einem Bildschirm. Bisher ist die gewohnte Grafik. Karten zeigt jede Stufe als Karte, Fluss ein Diagramm mit Zoom, Bauliste eine Einkaufsliste nach Gebäuden. Eine Wahl in der Leiste über dem Ergebnis wird hier gleich mitgemerkt.', 'Planer-Ansicht'));
    return box;
  }

  // Kennzahlen neu rechnen, wenn die Warenbilanz da ist oder wechselt
  dash.draw('persopins', () => { drawPins(); refreshPicker(); });

  applyLook();
  applyNav();
  applyHome();
  window.gwPersonal = {get: () => JSON.parse(JSON.stringify(P)), key: KEY, setPlanView};
})();
