// Tabs: ein Abschnitt sichtbar, bei genug Breite auch zwei nebeneinander (geteilte Ansicht). Navigation links, rechts, oben oder unten (einklappbar; Lage und Stil: stil.js, leiste.css),
// Hash, letzter Tab und Scrollposition je Tab werden gemerkt. Danach wird der Spielstand geladen.
(function () {
  const KEY = 'gw-nav-v1';
  const DEFAULT = 'uebersicht';
  const secs = Array.from(document.querySelectorAll('.gw .gw-sec'));
  const links = Array.from(document.querySelectorAll('.gw-nav a[data-nav]'));
  const ids = links.map((a) => a.dataset.nav).filter((id) => secs.some((s) => s.id === id));
  // Reihenfolge und Sichtbarkeit in der Leiste kann der Nutzer ändern (personal.js): aktuelle Lage aus dem HTML lesen
  const inNav = () => Array.from(document.querySelectorAll('.gw-nav a[data-nav]')).filter((a) => ids.includes(a.dataset.nav));
  const allIds = () => inNav().map((a) => a.dataset.nav);
  const shownIds = () => inNav().filter((a) => !a.hidden).map((a) => a.dataset.nav);
  const personalStart = () => { try { return JSON.parse(localStorage.getItem('gw-personal-v1') || '{}').nav.start || 'last'; } catch (e) { return 'last'; } };
  const shell = document.querySelector('.gw-shell');
  const toggleBtn = document.querySelector('.gw-navtoggle');
  const calm = () => (window.gwMotion ? gwMotion.calm() : window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const isTab = (id) => ids.includes(id);

  // ---------- gemerkter Zustand ----------
  const S = {tab: null, collapsed: null, pos: {}};
  try { Object.assign(S, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { /* Standard */ }
  if (!S.pos || typeof S.pos !== 'object') S.pos = {};
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify({tab: S.tab, collapsed: S.collapsed, pos: S.pos})); } catch (e) { /* egal */ } };

  // ---------- geteilte Ansicht: links P.l, rechts P.r (oder null), P.act = aktive Hälfte ----------
  const SKEY = 'gw-split-v1';
  const MINW = 360;         // Mindestbreite je Hälfte
  const ON_W = 1100, OFF_W = 1085;   // ab dieser Inhaltsbreite wird geteilt (mit Spielraum gegen Flackern)
  const main = document.querySelector('.gw-main');
  const P = {l: null, r: null, ratio: 0.5, act: 'l'};
  try {
    const q = JSON.parse(localStorage.getItem(SKEY) || 'null');
    if (q && typeof q === 'object') {
      if (isTab(q.l) && isTab(q.r) && q.l !== q.r) { P.l = q.l; P.r = q.r; }
      if (typeof q.ratio === 'number' && q.ratio >= 0.2 && q.ratio <= 0.8) P.ratio = q.ratio;
      if (q.act === 'r') P.act = 'r';
    }
  } catch (e) { /* kaputter Speicher: keine Teilung */ }
  if (!P.r) P.act = 'l';
  const saveSplit = () => { try { localStorage.setItem(SKEY, JSON.stringify({l: P.l, r: P.r, ratio: P.ratio, act: P.act})); } catch (e) { /* egal */ } };
  let wide = false;
  const isSplit = () => !!(P.r && P.l && wide);
  const inSplitDom = () => !!(main && main.classList.contains('gw-split'));
  const other = () => (P.r ? (P.act === 'r' ? P.l : P.r) : null);

  // ---------- Lage der Leiste ----------
  // Quer liegt sie oben und unten, in schmalen Fenstern immer und im Vollbild (dort unten, vollbild.js)
  const root = document.documentElement, navEl = document.querySelector('.gw-nav'), gwEl = document.querySelector('.gw');
  const has = (c) => root.classList.contains(c);
  let lage = '', tipVb = false;
  function place() {
    const vb = has('gw-vb'), h = vb || has('gw-navo') || has('gw-navu') || gwEl.clientWidth <= 760, d = h && (vb || has('gw-navu'));
    root.classList.toggle('gw-navh', h);
    root.classList.toggle('gw-navd', d);
    const neu = [h, d, has('gw-navr'), has('gw-nbd'), shell.classList.contains('gw-navmini'), vb].join();
    if (neu === lage) return;
    const erst = !lage;
    lage = neu;
    if (!erst && has('gw-vb') !== tipVb) { tipVb = has('gw-vb'); applyCollapse(); }
    // Seiten, die sich ins Fenster einpassen, messen bei „resize“ neu
    if (!erst) requestAnimationFrame(() => { window.dispatchEvent(new Event('resize')); reveal(); });
  }
  // Höhe, die eine Leiste unten verdeckt (für Seiten, die genau ins Fenster passen)
  window.gwRand = () => (has('gw-navd') && navEl ? navEl.offsetHeight : 0);
  // Gewählter Tab bleibt in der Leiste sichtbar
  function reveal() {
    const a = navEl.querySelector('a.on');
    if (!a) return;
    const h = has('gw-navh'), at = h ? a.offsetLeft : a.offsetTop, len = h ? a.offsetWidth : a.offsetHeight, pos = h ? navEl.scrollLeft : navEl.scrollTop, room = h ? navEl.clientWidth : navEl.clientHeight;
    if (at >= pos + 30 && at + len <= pos + room - 30) return;
    navEl.scrollTo({[h ? 'left' : 'top']: Math.max(0, at - (room - len) / 2), behavior: calm() ? 'auto' : 'smooth'});
  }
  navEl.addEventListener('wheel', (ev) => {
    if (!has('gw-navh') || ev.ctrlKey || Math.abs(ev.deltaY) <= Math.abs(ev.deltaX) || navEl.scrollWidth <= navEl.clientWidth) return;
    ev.preventDefault();
    navEl.scrollLeft += ev.deltaY;
  }, {passive: false});

  let cur = null;
  const subs = [];
  let settling = false;   // beim Start: Scrollposition wird noch nachjustiert, nicht speichern
  let userScrolled = false;
  ['wheel', 'keydown', 'mousedown', 'touchstart'].forEach((t) => window.addEventListener(t, () => { userScrolled = true; settling = false; }, {passive: true, capture: true}));

  // ---------- Scrollposition je Tab (ungeteilt: Fenster, geteilt: die Hälfte selbst) ----------
  let posT = null;
  window.addEventListener('scroll', () => {
    if (settling || !cur || inSplitDom()) return;
    clearTimeout(posT);
    posT = setTimeout(() => { if (!settling && cur && !inSplitDom()) { S.pos[cur] = Math.round(window.scrollY); save(); } }, 250);
  }, {passive: true});
  const paneT = {};
  if (main) main.addEventListener('scroll', (ev) => {
    const sec = ev.target;
    if (settling || !inSplitDom() || !sec.classList || !sec.classList.contains('gw-sec')) return;
    clearTimeout(paneT[sec.id]);
    paneT[sec.id] = setTimeout(() => { if (!settling && inSplitDom()) { S.pos[sec.id] = Math.round(sec.scrollTop); save(); } }, 250);
  }, true);
  const visibleIds = () => secs.filter((s) => !s.hidden).map((s) => s.id);
  function snapPos() {
    if (inSplitDom()) secs.forEach((s) => { if (!s.hidden) S.pos[s.id] = Math.round(s.scrollTop); });
    else if (cur) S.pos[cur] = Math.round(window.scrollY);
  }
  function restorePos(ids) {
    if (inSplitDom()) ids.forEach((id) => { const s = document.getElementById(id); if (s) s.scrollTop = S.pos[id] || 0; });
    else if (ids.length) window.scrollTo(0, S.pos[ids[0]] || 0);
  }

  const secOf = (el) => (el ? el.closest('.gw-sec') : null);
  // id eines Tabs oder eines Elements in einem Tab -> {tab, el}
  function resolve(id) {
    const el = id ? document.getElementById(id) : null;
    if (!el) return null;
    const sec = secOf(el);
    return sec && isTab(sec.id) ? {tab: sec.id, el: el === sec ? null : el} : null;
  }

  function setHash(id) {
    if (location.hash === '#' + id) return;
    try { history.replaceState(null, '', '#' + id); } catch (e) { /* egal */ }
  }

  // Symbol des neuen Tabs bewegt sich einmal (leiste.css). Die Klasse hängt nicht an „on“, damit die Bewegung beim schnellen Weiterklicken
  // zu Ende läuft. Sie bleibt, bis die Maus weg ist, sonst käme danach gleich noch die kleine Bewegung vom Überfahren.
  function tabSpiel(a) {
    clearTimeout(a.gwSpiel);
    a.classList.remove('gw-tabspiel');
    void a.offsetWidth;   // neu starten, wenn derselbe Tab gleich wieder gewählt wird
    a.classList.add('gw-tabspiel');
    const ende = () => {
      if (a.matches(':hover, :focus-visible')) a.gwSpiel = setTimeout(ende, 400);
      else a.classList.remove('gw-tabspiel');
    };
    a.gwSpiel = setTimeout(ende, 1200);
  }
  function markLinks() {
    const sp = isSplit();
    const oth = sp ? other() : null;
    const vorher = navEl && navEl.querySelector('a.on');   // beim Start leer: dann bewegt sich nichts
    links.forEach((a) => {
      const on = a.dataset.nav === cur;
      if (on && vorher && vorher !== a) tabSpiel(a);
      a.classList.toggle('on', on);
      a.classList.toggle('also', !!oth && a.dataset.nav === oth);
      if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
  }

  // ---------- Trenner ----------
  let bar = null, sep = null, xbtn = null;
  const mainW = () => (main ? main.clientWidth : 0);
  function clampRatio(r) {
    const W = Math.max(1, mainW() - 14);
    const lo = Math.min(0.5, MINW / W);
    return Math.max(lo, Math.min(1 - lo, r));
  }
  function paintBar() {
    if (!bar) return;
    const r = clampRatio(P.ratio);
    main.style.setProperty('--gw-l', Math.round(r * 1000) + 'fr');
    main.style.setProperty('--gw-r', Math.round((1 - r) * 1000) + 'fr');
    const W = Math.max(1, mainW() - 14), lo = Math.min(0.5, MINW / W);
    sep.setAttribute('aria-valuenow', String(Math.round(r * 100)));
    sep.setAttribute('aria-valuemin', String(Math.round(lo * 100)));
    sep.setAttribute('aria-valuemax', String(Math.round((1 - lo) * 100)));
    sep.setAttribute('aria-valuetext', 'Links ' + Math.round(r * 100) + ' Prozent, rechts ' + (100 - Math.round(r * 100)) + ' Prozent');
  }
  function makeBar() {
    if (bar || !main) return;
    bar = document.createElement('div');
    bar.className = 'gw-splitwrap';
    sep = document.createElement('div');
    sep.className = 'gw-splitbar';
    sep.tabIndex = 0;
    sep.setAttribute('role', 'separator');
    sep.setAttribute('aria-orientation', 'vertical');
    sep.setAttribute('aria-label', 'Breite der beiden Seiten');
    sep.title = 'Ziehen oder Pfeiltasten; Doppelklick: Mitte';
    xbtn = document.createElement('button');
    xbtn.type = 'button';
    xbtn.className = 'gw-splitx';
    xbtn.textContent = '✕';
    xbtn.setAttribute('aria-label', 'Rechte Seite schließen');
    xbtn.title = 'Rechte Seite schließen';
    bar.append(sep, xbtn);
    main.append(bar);
    const setRatio = (r, persist) => { P.ratio = clampRatio(r); paintBar(); if (persist) saveSplit(); };
    sep.addEventListener('pointerdown', (ev) => {
      if (ev.button !== 0) return;
      ev.preventDefault();
      sep.setPointerCapture(ev.pointerId);
      main.classList.add('gw-splitting');
      const mv = (e) => {
        const rc = main.getBoundingClientRect();
        setRatio((e.clientX - rc.left - 7) / Math.max(1, rc.width - 14), false);
      };
      const up = () => {
        sep.removeEventListener('pointermove', mv);
        sep.removeEventListener('pointerup', up);
        sep.removeEventListener('pointercancel', up);
        main.classList.remove('gw-splitting');
        saveSplit();
      };
      sep.addEventListener('pointermove', mv);
      sep.addEventListener('pointerup', up);
      sep.addEventListener('pointercancel', up);
    });
    sep.addEventListener('dblclick', () => setRatio(0.5, true));
    sep.addEventListener('keydown', (ev) => {
      const st = ev.shiftKey ? 0.1 : 0.02;
      let r = null;
      if (ev.key === 'ArrowLeft') r = P.ratio - st;
      else if (ev.key === 'ArrowRight') r = P.ratio + st;
      else if (ev.key === 'Home') r = 0;
      else if (ev.key === 'End') r = 1;
      else if (ev.key === 'Enter') r = 0.5;
      if (r == null) return;
      ev.preventDefault();
      setRatio(r, true);
    });
    xbtn.addEventListener('click', () => closeSplit());
  }

  // ---------- Layout anwenden ----------
  function apply() {
    const sp = isSplit();
    cur = P.act === 'r' && P.r ? P.r : P.l;
    const vis = sp ? [P.l, P.r] : [cur];
    secs.forEach((s) => {
      s.hidden = !vis.includes(s.id);
      s.classList.toggle('gw-pl', sp && s.id === P.l);
      s.classList.toggle('gw-pr', sp && s.id === P.r);
      s.classList.toggle('gw-act', sp && s.id === cur);
    });
    if (main) main.classList.toggle('gw-split', sp);
    if (sp) { makeBar(); bar.hidden = false; paintBar(); } else if (bar) bar.hidden = true;
    S.tab = cur;
    markLinks();
    reveal();
    setHash(cur);
    save();
    note();
  }

  // Breite messen: Teilung an- oder abschalten (mit Spielraum)
  function measure() {
    const w = mainW();
    const nw = wide ? w >= OFF_W : w >= ON_W;
    return nw;
  }
  function relayout() {
    const nw = measure();
    if (nw === wide) { if (isSplit()) paintBar(); return; }
    const before = visibleIds();
    snapPos();
    wide = nw;
    apply();
    noteSwap = true;   // nur das Fenster wurde breiter oder schmaler: kein neuer Schritt im Verlauf
    const after = visibleIds();
    // Beim Wechsel zwischen geteilt und ungeteilt zählen die Positionen anders (Hälfte statt Fenster)
    requestAnimationFrame(() => {
      after.forEach((id) => dash.drawStale(document.getElementById(id)));
      restorePos(after);
    });
    if (before.join() !== after.join()) subs.forEach((f) => { try { f(cur); } catch (e) { console.error(e); } });
  }

  // Tab zeigen. opts: {focus, scrollTo (Element oder id), initial, activate}
  // Ist der Tab in der anderen Hälfte offen, geschieht der Sprung dort; nur activate (Klick in der Navigation) oder
  // focus holt diese Hälfte nach vorn.
  function show(id, opts) {
    opts = opts || {};
    if (!opts.initial) window.dispatchEvent(new Event('gw-seite'));   // eine Seite wird verlangt: das Dashboard im Vollbild macht Platz
    let target = opts.scrollTo || null;
    let tab = id;
    if (!isTab(tab)) {
      const r = resolve(id);
      if (!r) return false;
      tab = r.tab;
      target = target || r.el;
    }
    if (typeof target === 'string') target = document.getElementById(target);
    if (target && window.gwAnsicht) gwAnsicht.reveal(target);
    const before = visibleIds();
    const oldCur = cur;
    const wasSplit = inSplitDom();
    if (cur) snapPos();
    let sideJump = false;
    if (P.r && tab === other()) {
      if (opts.activate || opts.focus || !isSplit()) P.act = P.act === 'r' ? 'l' : 'r';
      else sideJump = true;
    } else if (tab !== cur || !P.l) {
      if (P.act === 'r' && P.r) P.r = tab; else P.l = tab;
    }
    apply();
    saveSplit();
    const after = visibleIds();
    const changed = cur !== oldCur;
    const shown = after.filter((t) => !before.includes(t));
    if (target) { for (let d = target.closest('details'); d; d = d.parentElement && d.parentElement.closest('details')) d.open = true; }
    // erst nach dem Sichtbarwerden zeichnen, damit die Breiten stimmen
    requestAnimationFrame(() => {
      after.forEach((t) => dash.drawStale(document.getElementById(t)));
      const targetSec = target ? secOf(target) : null;
      if (target) target.scrollIntoView({behavior: !changed && !shown.length && !calm() ? 'smooth' : 'auto', block: 'start'});
      else if (sideJump && inSplitDom()) { const so = document.getElementById(tab); if (so) so.scrollTop = 0; }
      if (shown.length || wasSplit !== inSplitDom()) restorePos(targetSec ? shown.filter((t) => t !== targetSec.id) : shown);
      if (opts.focus) { const h = document.getElementById(tab).querySelector('h2'); if (h) h.focus({preventScroll: true}); }
      if (changed) subs.forEach((f) => { try { f(cur); } catch (e) { console.error(e); } });
    });
    return true;
  }

  // Hälfte nach vorn holen (Klick oder Fokus in der Hälfte)
  function activateSide(side) {
    if (!P.r || P.act === side) return;
    P.act = side;
    apply();
    saveSplit();
    subs.forEach((f) => { try { f(cur); } catch (e) { console.error(e); } });
  }

  // Tab in eine Hälfte legen: side 'l' oder 'r'. Gleiche Seite nicht zweimal: liegt der Tab in der anderen Hälfte, wird getauscht.
  function openSide(tab, side) {
    if (!isTab(tab)) return false;
    if (!P.r) {
      if (side !== 'r' || tab === cur || !wide) return false;
      P.l = cur; P.r = tab; P.act = 'r';
    } else if (side === 'r') {
      if (tab === P.l) { P.l = P.r; P.r = tab; } else P.r = tab;
      P.act = 'r';
    } else {
      if (tab === P.r) { P.r = P.l; P.l = tab; } else P.l = tab;
      P.act = 'l';
    }
    return finishSplitChange();
  }
  // Neben der aktiven Seite zeigen: rechts, wenn nur eine offen ist, sonst im nicht aktiven Platz. Ist der Tab schon offen, bleibt er wo er ist.
  // keep: angeklicktes Element, das nach dem Umbau sichtbar bleiben soll
  function showBeside(tab, keep) {
    if (!isTab(tab)) return false;
    if (!wide || tab === cur || tab === other()) return show(tab);
    if (!P.r) { P.l = cur; P.r = tab; P.act = 'l'; } else if (P.act === 'r') P.l = tab; else P.r = tab;
    S.pos[tab] = 0;
    finishSplitChange();
    if (keep) requestAnimationFrame(() => requestAnimationFrame(() => { if (keep.isConnected) keep.scrollIntoView({block: 'nearest'}); }));
    return true;
  }

  // ---------- Verlauf: Zurück und Vorwärts über Tabs, geteilte Ansicht und Wiki-Seiten ----------
  const H = {list: [], at: -1};
  let noteT = false, noteSwap = false;
  const backBtn = document.getElementById('gw-hback'), fwdBtn = document.getElementById('gw-hfwd');
  const wikiPage = () => (window.gwWiki && gwWiki.page ? gwWiki.page() : null);
  const tabName = (id) => { const a = links.find((x) => x.dataset.nav === id), t = a && a.querySelector('.gw-navtxt'); return t ? t.textContent.trim() : id; };
  const stepName = (e) => e.vis.map((id) => (id === 'wiki' && e.wiki && gwWiki.nameOf ? 'Wiki: ' + gwWiki.nameOf(e.wiki) : tabName(id))).join(' + ');
  function paintHist() {
    [[backBtn, -1, 'Zurück', 'Alt+←'], [fwdBtn, 1, 'Vorwärts', 'Alt+→']].forEach(([b, d, t, k]) => {
      if (!b) return;
      const e = H.list[H.at + d];
      // aria-disabled statt disabled: der Knopf behält den Fokus, wenn der Verlauf zu Ende ist
      b.setAttribute('aria-disabled', String(!e));
      b.title = (e ? t + ': ' + stepName(e) : t) + ' (' + k + ')';
    });
  }
  // Mehrere Änderungen auf einmal (geteilt öffnen und Wiki-Seite wählen) ergeben einen Schritt
  function note() {
    if (noteT) return;
    noteT = true;
    queueMicrotask(() => {
      noteT = false;
      const vis = visibleIds(), e = {l: P.l, r: P.r, act: P.act, vis, wiki: vis.includes('wiki') ? wikiPage() : null}, c = H.list[H.at];
      const same = c && c.vis.join() === vis.join() && c.wiki === e.wiki;
      if (same || (noteSwap && c)) H.list[H.at] = e;
      else { H.list.splice(H.at + 1); H.list.push(e); if (H.list.length > 80) H.list.shift(); H.at = H.list.length - 1; }
      noteSwap = false;
      paintHist();
    });
  }
  function travel(d) {
    const e = H.list[H.at + d];
    if (!e) return false;
    H.at += d;
    P.l = e.l; P.r = e.r; P.act = e.act;
    noteSwap = true;
    if (e.wiki && e.wiki !== wikiPage()) gwWiki.show(e.wiki);
    finishSplitChange();
    return true;
  }
  if (backBtn) backBtn.addEventListener('click', () => travel(-1));
  if (fwdBtn) fwdBtn.addEventListener('click', () => travel(1));
  document.addEventListener('keydown', (ev) => {
    if (!ev.altKey || ev.ctrlKey || ev.metaKey || ev.shiftKey || (ev.key !== 'ArrowLeft' && ev.key !== 'ArrowRight')) return;
    if (ev.target.closest && ev.target.closest('input:not([type=checkbox]):not([type=radio]), textarea, select, [contenteditable="true"]')) return;
    ev.preventDefault();
    travel(ev.key === 'ArrowLeft' ? -1 : 1);
  });
  // Seitentasten der Maus; ohne preventDefault verließe der Browser die Seite
  ['mousedown', 'mouseup', 'auxclick'].forEach((t) => window.addEventListener(t, (ev) => {
    if (ev.button !== 3 && ev.button !== 4) return;
    ev.preventDefault();
    if (t === 'mouseup') travel(ev.button === 3 ? -1 : 1);
  }, true));

  function closeSplit() {
    if (!P.r) return false;
    P.r = null; P.act = 'l';
    return finishSplitChange();
  }
  function finishSplitChange() {
    window.dispatchEvent(new Event('gw-seite'));
    const before = visibleIds(), oldCur = cur;
    snapPos();
    apply();
    saveSplit();
    const after = visibleIds();
    requestAnimationFrame(() => {
      after.forEach((t) => dash.drawStale(document.getElementById(t)));
      restorePos(after);
      if (cur !== oldCur || before.join() !== after.join()) subs.forEach((f) => { try { f(cur); } catch (e) { console.error(e); } });
    });
    return true;
  }

  window.gwNav = {
    show,
    current: () => cur,
    split: () => ({on: isSplit(), left: P.l, right: P.r, active: P.act, ratio: P.ratio}),
    openSide,
    showBeside,
    back: () => travel(-1),
    forward: () => travel(1),
    note,
    closeSplit,
    list: () => shownIds(),   // sichtbare Tabs in Leistenreihenfolge (Alt+Zahl, Tab-Wechsel)
    all: () => allIds(),      // auch ausgeblendete (Suche)
    on: (f) => { subs.push(f); },
    place,                    // Lage der Leiste neu bestimmen (nach Änderungen unter Anpassen)
    mini: (v) => { if (v !== undefined) { S.collapsed = !!v; save(); applyCollapse(); } return shell.classList.contains('gw-navmini'); },
    step(dir) {
      const v = shownIds();
      if (!v.length) return;
      const i = v.indexOf(cur);
      show(v[i < 0 ? (dir > 0 ? 0 : v.length - 1) : (i + dir + v.length) % v.length], {focus: false});
    }
  };

  // ---------- Hälfte aktivieren: Klick oder Fokus in einer Hälfte ----------
  if (main) {
    const act = (ev) => {
      if (!isSplit()) return;
      const sec = ev.target.closest ? ev.target.closest('.gw-sec') : null;
      if (sec && !sec.hidden && sec.id !== cur) activateSide(sec.id === P.r ? 'r' : 'l');
    };
    main.addEventListener('pointerdown', act, true);
    main.addEventListener('focusin', act, true);
  }

  // ---------- Kontextmenü am Tab: Rechts daneben öffnen ----------
  let menu = null, menuFrom = null;
  function closeMenu(refocus) {
    if (!menu) return;
    menu.remove(); menu = null;
    document.removeEventListener('pointerdown', onMenuDoc, true);
    document.removeEventListener('keydown', onMenuKey, true);
    window.removeEventListener('blur', onMenuBlur);
    if (refocus && menuFrom) menuFrom.focus({preventScroll: true});
    menuFrom = null;
  }
  const onMenuDoc = (ev) => { if (menu && !menu.contains(ev.target)) closeMenu(false); };
  const onMenuBlur = () => closeMenu(false);
  function onMenuKey(ev) {
    if (!menu) return;
    const items = Array.from(menu.querySelectorAll('button:not([disabled])'));
    const i = items.indexOf(document.activeElement);
    if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); closeMenu(true); }
    else if (ev.key === 'Tab') closeMenu(false);
    else if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      ev.preventDefault(); ev.stopPropagation();
      if (items.length) items[(i + (ev.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus({preventScroll: true});
    }
  }
  function openMenu(a, at) {
    closeMenu(false);
    const tab = a ? a.dataset.nav : null;
    if (a && !isTab(tab)) return;
    const canSplit = wide;
    menu = document.createElement('div');
    menu.className = 'gw-fb-menu gw-splitmenu';
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', a ? 'Tab-Aktionen' : 'Leiste einrichten');
    menuFrom = a;
    const item = (label, fn, off) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'gw-fb-mi'; b.setAttribute('role', 'menuitem'); b.textContent = label;
      if (off) b.disabled = true;
      b.addEventListener('click', () => { closeMenu(false); fn(); });
      menu.append(b);
      return b;
    };
    if (a) {
      const sp = isSplit();
      const noRight = !canSplit || (!P.r && tab === cur) || (P.r && tab === P.r);
      item(sp && tab === P.l ? 'Nach rechts tauschen' : 'Rechts daneben öffnen', () => { openSide(tab, 'r'); }, noRight);
      if (sp) item(tab === P.r ? 'Nach links tauschen' : 'Links öffnen', () => { openSide(tab, 'l'); }, tab === P.l);
      if (P.r) item('Geteilte Ansicht schließen', () => { closeSplit(); });
      if (!canSplit) { const n = document.createElement('span'); n.className = 'gw-fb-mnote'; n.textContent = 'Fenster zu schmal für zwei Seiten'; menu.append(n); }
    }
    if (window.gwLeiste) {
      if (a) menu.append(document.createElement('hr'));
      gwLeiste.menu(tab).forEach(([t, f, on]) => { const b = item(t, f); if (on != null) { b.setAttribute('role', 'menuitemradio'); b.setAttribute('aria-checked', String(on)); } });
    }
    document.body.append(menu);
    const r = a ? a.getBoundingClientRect() : {left: at.clientX, right: at.clientX, top: at.clientY, bottom: at.clientY}, m = menu.getBoundingClientRect(), quer = has('gw-navh');
    let left = quer ? r.left : r.right + 6;
    if (left + m.width > window.innerWidth - 8) left = quer ? window.innerWidth - m.width - 8 : Math.max(8, r.left - m.width - 6);
    const top = quer ? (has('gw-navd') ? r.top - m.height - 6 : r.bottom + 6) : r.top;
    menu.style.left = Math.max(8, left) + 'px';
    menu.style.top = Math.max(8, Math.min(top, window.innerHeight - m.height - 8)) + 'px';
    document.addEventListener('pointerdown', onMenuDoc, true);
    document.addEventListener('keydown', onMenuKey, true);
    window.addEventListener('blur', onMenuBlur);
    const first = menu.querySelector('button:not([disabled])') || menu.querySelector('button');
    if (first) first.focus({preventScroll: true});
  }
  links.forEach((a) => a.addEventListener('contextmenu', (ev) => { ev.preventDefault(); ev.stopPropagation(); openMenu(a); }));
  // Rechtsklick auf die freie Fläche der Leiste: Leiste einrichten
  navEl.addEventListener('contextmenu', (ev) => { if (!window.gwLeiste || ev.target.closest('.gw-navfb')) return; ev.preventDefault(); ev.stopPropagation(); openMenu(null, ev); });

  // ---------- Tab an den rechten Rand ziehen ----------
  let zones = [];
  function endDrag() { zones.forEach((z) => z.remove()); zones = []; }
  function zone(rect, side, tab, label) {
    const z = document.createElement('div');
    z.className = 'gw-dropzone';
    z.style.left = rect.left + 'px'; z.style.top = rect.top + 'px'; z.style.width = rect.width + 'px'; z.style.height = rect.height + 'px';
    z.dataset.side = side;
    const t = document.createElement('span');
    t.textContent = label;
    z.append(t);
    z.addEventListener('dragenter', (ev) => { ev.preventDefault(); z.classList.add('over'); });
    z.addEventListener('dragover', (ev) => { ev.preventDefault(); if (ev.dataTransfer) ev.dataTransfer.dropEffect = 'move'; z.classList.add('over'); });
    z.addEventListener('dragleave', () => z.classList.remove('over'));
    z.addEventListener('drop', (ev) => { ev.preventDefault(); endDrag(); openSide(tab, side); });
    document.body.append(z);
    zones.push(z);
  }
  links.forEach((a) => {
    a.addEventListener('dragstart', (ev) => {
      const tab = a.dataset.nav;
      closeMenu(false);
      endDrag();
      if (!main) return;
      if (!wide) return;
      if (ev.dataTransfer) { ev.dataTransfer.setData('text/x-gw-tab', tab); ev.dataTransfer.effectAllowed = 'move'; }
      const rc = main.getBoundingClientRect();
      const top = Math.max(0, rc.top), bottom = Math.min(window.innerHeight, rc.bottom), h = Math.max(120, bottom - top - 8);
      // Zonen erst nach dem Start des Ziehens anlegen, sonst bricht der Browser das Ziehen manchmal ab
      setTimeout(() => {
        if (isSplit()) {
          const l = document.getElementById(P.l).getBoundingClientRect(), r = document.getElementById(P.r).getBoundingClientRect();
          if (tab !== P.l) zone({left: l.left, top: l.top, width: l.width, height: Math.min(l.height, h)}, 'l', tab, 'Links öffnen');
          if (tab !== P.r) zone({left: r.left, top: r.top, width: r.width, height: Math.min(r.height, h)}, 'r', tab, 'Rechts öffnen');
        } else if (tab !== cur) {
          const w = Math.max(240, rc.width * 0.4);
          zone({left: rc.right - w, top: top + 4, width: w, height: h}, 'r', tab, 'Rechts daneben öffnen');
        }
      }, 0);
    });
    a.addEventListener('dragend', () => setTimeout(endDrag, 50));
  });
  window.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') endDrag(); });

  // ---------- Breite beobachten ----------
  if ('ResizeObserver' in window) new ResizeObserver(place).observe(gwEl);
  if (main && 'ResizeObserver' in window) new ResizeObserver(() => relayout()).observe(main);
  window.addEventListener('resize', () => relayout());

  // ---------- Klicks, Hash ----------
  links.forEach((a) => a.addEventListener('click', (ev) => { ev.preventDefault(); show(a.dataset.nav, {activate: true}); }));
  window.addEventListener('hashchange', () => {
    const h = decodeURIComponent((location.hash || '').slice(1));
    if (h && h !== cur) show(h);
  });

  // ---------- Navigation ein- und ausklappen ----------
  const narrow = window.matchMedia('(max-width: 999px)');
  function applyCollapse() {
    const mini = S.collapsed == null ? narrow.matches : !!S.collapsed, tip = mini || has('gw-vb');
    if (shell) shell.classList.toggle('gw-navmini', mini);
    links.forEach((a) => {
      const t = a.querySelector('.gw-navtxt');
      if (tip && t) a.title = t.textContent; else a.removeAttribute('title');
    });
    if (toggleBtn) {
      toggleBtn.setAttribute('aria-pressed', String(mini));
      toggleBtn.setAttribute('aria-label', mini ? 'Navigation ausklappen' : 'Navigation einklappen');
      const t = toggleBtn.querySelector('.gw-navtxt');
      if (t) t.textContent = mini ? 'Ausklappen' : 'Einklappen';
      if (mini) toggleBtn.title = 'Navigation ausklappen'; else toggleBtn.removeAttribute('title');
    }
    place();
  }
  if (toggleBtn) toggleBtn.addEventListener('click', () => {
    S.collapsed = !(shell && shell.classList.contains('gw-navmini'));
    save();
    applyCollapse();
  });
  if (narrow.addEventListener) narrow.addEventListener('change', applyCollapse);
  applyCollapse();

  // ---------- Statusmarken (nur schon vorhandene Daten) ----------
  const liveDot = document.querySelector('.gw-navbadge[data-badge="live"]');
  const riskDot = document.querySelector('.gw-navbadge[data-badge="risks"]');
  function liveBadge() {
    if (!liveDot || !window.gwLive) return;
    const st = gwLive.data ? gwLive.data.status : 'off';
    liveDot.hidden = st === 'off' || !st;
    liveDot.className = 'gw-navbadge gw-dot ' + (st === 'ok' ? 'ok' : st === 'connecting' ? 'warn' : 'bad');
    liveDot.title = st === 'ok' ? 'Live-Daten verbunden' : st === 'connecting' ? 'Live: verbinde …' : 'Live: keine Verbindung';
  }
  if (window.gwLive) { gwLive.on(liveBadge); liveBadge(); }
  if (riskDot) dash.draw('navbadge', () => {
    const n = window.gwRisks ? gwRisks().filter((r) => r.lvl === 'crit' || r.lvl === 'warn').length : 0;
    riskDot.hidden = !n;
    riskDot.textContent = n ? String(n) : '';
    riskDot.title = n ? n + (n === 1 ? ' Risiko braucht Aufmerksamkeit' : ' Risiken brauchen Aufmerksamkeit') : '';
  });

  // ---------- Start: Hash, dann gemerkter Tab, dann Übersicht ----------
  const h = decodeURIComponent((location.hash || '').slice(1));
  const fromHash = h && resolve(h);
  const ps = personalStart();
  const start = fromHash ? fromHash.tab : (ps !== 'last' && isTab(ps) ? ps : isTab(S.tab) ? S.tab : DEFAULT);
  if (P.r && start === P.r) P.act = 'r';
  else if (P.r && start === P.l) P.act = 'l';
  else { P.l = start; P.act = 'l'; if (P.r === start) P.r = null; }
  wide = mainW() >= ON_W;
  const restoring = !fromHash || !fromHash.el;
  settling = restoring && !!S.pos[start];
  show(fromHash && fromHash.el ? h : start, {initial: true});
  if (settling) {
    // Diagramme und Karten ändern beim ersten Zeichnen noch die Höhen: nachjustieren, bis jemand selbst scrollt
    [250, 700, 1400, 2500].forEach((ms) => setTimeout(() => {
      if (!settling || userScrolled) return;
      if (inSplitDom()) visibleIds().forEach((id) => { const s = document.getElementById(id); if (s) s.scrollTop = S.pos[id] || 0; });
      else window.scrollTo(0, S.pos[cur] || 0);
    }, ms));
    setTimeout(() => { settling = false; }, 2700);
  }
  window.gwStart();
})();
