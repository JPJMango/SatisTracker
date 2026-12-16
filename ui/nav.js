// Tabs: immer nur ein Abschnitt sichtbar. Navigation links (einklappbar), Hash, letzter Tab und Scrollposition je Tab
// werden gemerkt. Danach wird der Spielstand geladen.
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
  const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const isTab = (id) => ids.includes(id);

  // ---------- gemerkter Zustand ----------
  const S = {tab: null, collapsed: null, pos: {}};
  try { Object.assign(S, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { /* Standard */ }
  if (!S.pos || typeof S.pos !== 'object') S.pos = {};
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify({tab: S.tab, collapsed: S.collapsed, pos: S.pos})); } catch (e) { /* egal */ } };

  let cur = null;
  const subs = [];
  let settling = false;   // beim Start: Scrollposition wird noch nachjustiert, nicht speichern
  let userScrolled = false;
  ['wheel', 'keydown', 'mousedown', 'touchstart'].forEach((t) => window.addEventListener(t, () => { userScrolled = true; settling = false; }, {passive: true, capture: true}));

  // ---------- Scrollposition je Tab ----------
  let posT = null;
  window.addEventListener('scroll', () => {
    if (settling || !cur) return;
    clearTimeout(posT);
    posT = setTimeout(() => { if (!settling && cur) { S.pos[cur] = Math.round(window.scrollY); save(); } }, 250);
  }, {passive: true});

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

  function markLinks(id) {
    links.forEach((a) => {
      const on = a.dataset.nav === id;
      a.classList.toggle('on', on);
      if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
  }

  // Tab zeigen. opts: {focus, scrollTo (Element oder id), initial}
  function show(id, opts) {
    opts = opts || {};
    let target = opts.scrollTo || null;
    let tab = id;
    if (!isTab(tab)) {
      const r = resolve(id);
      if (!r) return false;
      tab = r.tab;
      target = target || r.el;
    }
    if (typeof target === 'string') target = document.getElementById(target);
    const changed = tab !== cur;
    if (changed && cur) { S.pos[cur] = Math.round(window.scrollY); }
    if (changed) {
      secs.forEach((s) => { s.hidden = s.id !== tab; });
      cur = tab;
      S.tab = tab;
      markLinks(tab);
      setHash(tab);
      save();
    }
    if (target) { for (let d = target.closest('details'); d; d = d.parentElement && d.parentElement.closest('details')) d.open = true; }
    const sec = document.getElementById(tab);
    // erst nach dem Sichtbarwerden zeichnen, damit die Breiten stimmen
    requestAnimationFrame(() => {
      if (cur !== tab) return;
      dash.drawStale(sec);
      if (target) target.scrollIntoView({behavior: !changed && !calm() ? 'smooth' : 'auto', block: 'start'});
      else if (changed) window.scrollTo(0, S.pos[tab] || 0);
      if (opts.focus) { const h = sec.querySelector('h2'); if (h) h.focus({preventScroll: true}); }
      if (changed) subs.forEach((f) => { try { f(tab); } catch (e) { console.error(e); } });
    });
    return true;
  }

  window.gwNav = {
    show,
    current: () => cur,
    list: () => shownIds(),   // sichtbare Tabs in Leistenreihenfolge (Alt+Zahl, Tab-Wechsel)
    all: () => allIds(),      // auch ausgeblendete (Suche)
    on: (f) => { subs.push(f); },
    step(dir) {
      const v = shownIds();
      if (!v.length) return;
      const i = v.indexOf(cur);
      show(v[i < 0 ? (dir > 0 ? 0 : v.length - 1) : (i + dir + v.length) % v.length], {focus: false});
    }
  };

  // ---------- Klicks, Hash ----------
  links.forEach((a) => a.addEventListener('click', (ev) => { ev.preventDefault(); show(a.dataset.nav); }));
  window.addEventListener('hashchange', () => {
    const h = decodeURIComponent((location.hash || '').slice(1));
    if (h && h !== cur) show(h);
  });

  // ---------- Navigation ein- und ausklappen ----------
  const narrow = window.matchMedia('(max-width: 999px)');
  function applyCollapse() {
    const mini = S.collapsed == null ? narrow.matches : !!S.collapsed;
    if (shell) shell.classList.toggle('gw-navmini', mini);
    links.forEach((a) => {
      const t = a.querySelector('.gw-navtxt');
      if (mini && t) a.title = t.textContent; else a.removeAttribute('title');
    });
    if (toggleBtn) {
      toggleBtn.setAttribute('aria-pressed', String(mini));
      toggleBtn.setAttribute('aria-label', mini ? 'Navigation ausklappen' : 'Navigation einklappen');
      const t = toggleBtn.querySelector('.gw-navtxt');
      if (t) t.textContent = mini ? 'Ausklappen' : 'Einklappen';
      if (mini) toggleBtn.title = 'Navigation ausklappen'; else toggleBtn.removeAttribute('title');
    }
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
  const start = fromHash ? h : (ps !== 'last' && isTab(ps) ? ps : isTab(S.tab) ? S.tab : DEFAULT);
  const restoring = !fromHash || !fromHash.el;
  settling = restoring && !!S.pos[fromHash ? fromHash.tab : start];
  show(start, {initial: true});
  if (settling) {
    // Diagramme und Karten ändern beim ersten Zeichnen noch die Höhen: nachjustieren, bis jemand selbst scrollt
    const y = S.pos[cur] || 0;
    [250, 700, 1400, 2500].forEach((ms) => setTimeout(() => { if (settling && !userScrolled) window.scrollTo(0, y); }, ms));
    setTimeout(() => { settling = false; }, 2700);
  }
  window.gwStart();
})();
