// Einführung beim ersten Start: Kärtchen neben hervorgehobenen Elementen. Rechnet nichts im Hintergrund.
(function () {
  const KEY = 'gw-tour-v1';
  const web = () => document.documentElement.classList.contains('gw-web');
  const mini = () => { const s = document.querySelector('.gw-shell'); return !!(s && s.classList.contains('gw-navmini')); };
  const q = (s) => document.querySelector(s);
  const navLink = (id) => q('.gw-nav a[data-nav="' + id + '"]');
  const calm = () => (window.gwMotion ? gwMotion.calm() : window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const seen = () => { try { return !!(JSON.parse(localStorage.getItem(KEY) || '{}').done); } catch (e) { return false; } };
  const markDone = () => { try { localStorage.setItem(KEY, JSON.stringify({done: true})); } catch (e) { /* egal */ } };

  // el: Element, Liste oder Funktion; null = mittig. desk: nur Desktop-App.
  const STEPS = [
    {t: 'Willkommen', x: () => 'SatisTracker liest deinen Satisfactory-Spielstand und zeigt, was in deiner Fabrik los ist. Die Tour dauert eine Minute.'},
    {t: 'Spielstand', el: () => web() ? [q('#gw-save')] : [q('#gw-save'), q('#gw-follow')].filter(Boolean).map((e) => e.closest('label') || e),
      x: () => web() ? 'Hier wählst du den Spielstand.' : 'Hier wählst du den Spielstand. Neue Autosaves werden automatisch geladen.'},
    {t: 'Navigation', el: () => q('.gw-nav'),
      x: () => mini() ? 'Die Navigation ist eingeklappt: nur Icons. Alt+1 bis Alt+9 wechselt den Tab. Unten klappst du sie aus.' : 'Links wechselst du den Tab, auch mit Alt+1 bis Alt+9. Mit „Einklappen“ wird die Leiste schmal.'},
    {t: 'Übersicht', el: () => { const r = q('#radar'); return gwCur() === 'uebersicht' && r && r.getBoundingClientRect().height > 0 ? r : navLink('uebersicht'); },
      x: () => 'Das Risiko-Radar zeigt, was gerade Aufmerksamkeit braucht: Strom, Engpässe, volle Lager.'},
    {t: 'Karte', el: () => navLink('karte'), x: () => 'Auf der Karte misst du einen Bereich. Ein Klick auf ein Gebäude zeigt seine Daten.'},
    {t: 'Planen', el: () => [navLink('planer'), navLink('ausbau')], x: () => 'Der Produktionsplaner rechnet, was du für eine Ware brauchst. „Ausbau“ zeigt, was neue Vorkommen bringen.'},
    {t: 'Rechner & To-dos', el: () => q('#gw-calcbtn'), x: () => 'Rechner und Aufgabenliste in der Seitenleiste. Alt+R blendet sie ein und aus.'},
    {t: 'Suche', el: () => q('#gw-sxbtn'), x: () => 'Mit Strg+K findest du Tabs, Waren, Gebäude und Rezepte sofort.'},
    {t: 'Einstellungen', desk: true, el: () => navLink('einstellungen'),
      x: () => 'Das Overlay über dem Spiel schaltest du mit Strg+Umschalt+O. Live-Daten kommen über den Mod FRM. Diese Tour: F1.'}
  ];
  const gwCur = () => (window.gwNav ? gwNav.current() : null);

  let root = null, card = null, hole = null, shade = null, steps = [], i = 0, prevFocus = null, raf = 0;
  const mk = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };

  function rectOf(el) {
    const list = (Array.isArray(el) ? el : [el]).filter(Boolean);
    let r = null;
    list.forEach((e) => {
      const b = e.getBoundingClientRect();
      if (!b.width || !b.height) return;
      r = r ? {l: Math.min(r.l, b.left), t: Math.min(r.t, b.top), r: Math.max(r.r, b.right), b: Math.max(r.b, b.bottom)} : {l: b.left, t: b.top, r: b.right, b: b.bottom};
    });
    return r;
  }

  function place() {
    raf = 0;
    if (!root) return;
    const s = steps[i];
    const el = s.el ? s.el() : null;
    const list = (Array.isArray(el) ? el : [el]).filter(Boolean);
    list.forEach((e) => { if (e.scrollIntoView) e.scrollIntoView({block: 'nearest', inline: 'nearest'}); });
    const r = list.length ? rectOf(list) : null;
    const vw = document.documentElement.clientWidth, vh = document.documentElement.clientHeight;
    const cw = Math.min(card.offsetWidth, vw - 16), ch = card.offsetHeight, gap = 14, pad = 6, m = 8;
    let x, y;
    if (!r) {
      hole.hidden = true;
      shade.classList.add('dim');
      x = (vw - cw) / 2; y = (vh - ch) / 2;
    } else {
      hole.hidden = false;
      shade.classList.remove('dim');
      Object.assign(hole.style, {left: r.l - pad + 'px', top: r.t - pad + 'px', width: r.r - r.l + 2 * pad + 'px', height: r.b - r.t + 2 * pad + 'px'});
      const fits = {
        right: vw - r.r - pad - gap - m >= cw, left: r.l - pad - gap - m >= cw,
        below: vh - r.b - pad - gap - m >= ch, above: r.t - pad - gap - m >= ch
      };
      const wide = (r.r - r.l) > vw * 0.5;   // breite Ziele: lieber darunter/darüber
      const order = wide ? ['below', 'above', 'right', 'left'] : ['right', 'below', 'left', 'above'];
      const side = order.find((k) => fits[k]) || 'below';
      if (side === 'right') { x = r.r + pad + gap; y = r.t; }
      else if (side === 'left') { x = r.l - pad - gap - cw; y = r.t; }
      else if (side === 'below') { x = r.l; y = r.b + pad + gap; }
      else { x = r.l; y = r.t - pad - gap - ch; }
    }
    x = Math.max(m, Math.min(x, vw - cw - m));
    y = Math.max(m, Math.min(y, vh - ch - m));
    card.style.left = x + 'px';
    card.style.top = y + 'px';
  }
  const queue = () => { if (!raf) raf = requestAnimationFrame(place); };

  function render() {
    const s = steps[i], last = i === steps.length - 1;
    card.querySelector('.gw-tour-title').textContent = s.t;
    card.querySelector('.gw-tour-text').textContent = s.x();
    card.querySelector('.gw-tour-count').textContent = (i + 1) + ' von ' + steps.length;
    card.querySelector('[data-t=back]').disabled = i === 0;
    card.querySelector('[data-t=next]').textContent = last ? 'Los geht\'s' : 'Weiter';
    card.querySelector('[data-t=skip]').hidden = last;
    place();
    card.focus({preventScroll: true});
  }

  function go(d) {
    const n = i + d;
    if (n < 0) return;
    if (n >= steps.length) { close(); return; }
    i = n;
    render();
  }

  function onKey(ev) {
    if (!root || ev.ctrlKey || ev.altKey || ev.metaKey) return;
    const onBtn = ev.target && ev.target.tagName === 'BUTTON';
    if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); close(); }
    else if (ev.key === 'ArrowRight' || (ev.key === 'Enter' && !onBtn)) { ev.preventDefault(); ev.stopPropagation(); go(1); }
    else if (ev.key === 'ArrowLeft') { ev.preventDefault(); ev.stopPropagation(); go(-1); }
    else if (ev.key === 'Tab') {
      const f = Array.from(card.querySelectorAll('button:not([disabled]):not([hidden])'));
      if (!f.length) return;
      const at = f.indexOf(document.activeElement);
      ev.preventDefault();
      f[(at + (ev.shiftKey ? -1 : 1) + f.length) % f.length].focus();
    }
  }

  function close() {
    if (!root) return;
    markDone();
    document.removeEventListener('keydown', onKey, true);
    window.removeEventListener('resize', queue);
    window.removeEventListener('scroll', queue, true);
    root.remove();
    root = null;
    if (prevFocus && prevFocus.focus && document.contains(prevFocus)) prevFocus.focus({preventScroll: true});
  }

  function open() {
    if (root) return;
    steps = STEPS.filter((s) => !(s.desk && web()));
    i = 0;
    prevFocus = document.activeElement;
    root = mk('div', 'gw-tour' + (calm() ? ' calm' : ''));
    shade = mk('div', 'gw-tour-shade');
    hole = mk('div', 'gw-tour-hole');
    card = mk('div', 'gw-tour-card');
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-modal', 'true');
    card.setAttribute('aria-labelledby', 'gw-tour-title');
    card.setAttribute('aria-describedby', 'gw-tour-text');
    card.tabIndex = -1;
    const h = mk('h3', 'gw-tour-title'); h.id = 'gw-tour-title';
    const p = mk('p', 'gw-tour-text'); p.id = 'gw-tour-text';
    const bar = mk('div', 'gw-tour-bar');
    const cnt = mk('span', 'gw-tour-count');
    cnt.setAttribute('aria-live', 'polite');
    const btn = (k, txt, cls, fn) => { const b = mk('button', 'gw-btn ' + cls, txt); b.type = 'button'; b.dataset.t = k; b.addEventListener('click', fn); return b; };
    const skip = btn('skip', 'Überspringen', 'gw-tour-skip', close);
    const back = btn('back', 'Zurück', '', () => go(-1));
    const next = btn('next', 'Weiter', 'gw-tour-next', () => go(1));
    bar.append(cnt, skip, back, next);
    card.append(h, p, bar);
    root.append(shade, hole, card);
    document.body.append(root);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', queue);
    window.addEventListener('scroll', queue, true);
    render();
  }

  window.gwTour = {open, close, seen};

  // ---------- Wieder aufrufen ----------
  document.addEventListener('click', (ev) => { if (ev.target.closest && ev.target.closest('#gw-tour-again')) open(); });
  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'F1' && !ev.ctrlKey && !ev.altKey && !ev.metaKey && !ev.shiftKey && !root) { ev.preventDefault(); open(); }
  });

  // ---------- Automatischer Start: erst wenn die Seite geladen ist (oder nach höchstens 6 s) ----------
  if (seen()) return;
  const t0 = Date.now();
  (function wait() {
    if (seen() || root) return;
    const ready = document.readyState === 'complete' && !document.documentElement.classList.contains('gw-startet') && (!document.body.classList.contains('gw-loading') || document.body.classList.contains('gw-empty'));
    if (ready && document.body.classList.contains('gw-loading') === false && Date.now() - t0 > 400) { open(); return; }
    if (Date.now() - t0 > 6000) { open(); return; }
    setTimeout(wait, 200);
  })();
})();
