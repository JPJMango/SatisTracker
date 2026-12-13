// Komfort: Zoom, Lesestelle merken, Nach-oben-Knopf, Kontextmenü, Tastenkürzel-Übersicht.
(function () {
  const T = window.__TAURI__;
  const desktop = !!(T && T.core);
  const KEY = 'gw-komfort-v1';
  const S = {zoom: 1, pos: null};
  try { Object.assign(S, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { /* Standard */ }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* egal */ } };
  const toast = (t) => { if (window.gwApp && gwApp.toast) gwApp.toast(t); };

  // ---------- Zoom: Strg+Plus, Strg+Minus, Strg+0, Strg+Mausrad ----------
  const STEPS = [0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.4, 1.5, 1.75, 2];
  function applyZoom(z, show) {
    S.zoom = Math.min(2, Math.max(0.67, Math.round(z * 100) / 100));
    save();
    const wv = desktop && T.webview && T.webview.getCurrentWebview ? T.webview.getCurrentWebview() : null;
    if (wv && wv.setZoom) wv.setZoom(S.zoom).catch(() => { document.documentElement.style.zoom = String(S.zoom); });
    else document.documentElement.style.zoom = String(S.zoom);
    if (show) toast('Zoom ' + Math.round(S.zoom * 100) + ' %');
  }
  const step = (dir) => {
    const i = STEPS.findIndex((s) => s >= S.zoom - 0.001);
    const at = i < 0 ? STEPS.length - 1 : i;
    applyZoom(STEPS[Math.max(0, Math.min(STEPS.length - 1, at + dir))], true);
  };
  document.addEventListener('keydown', (ev) => {
    if (!(ev.ctrlKey || ev.metaKey) || ev.altKey) return;
    if (ev.key === '+' || ev.key === '=' || ev.code === 'NumpadAdd') { ev.preventDefault(); step(1); }
    else if (ev.key === '-' || ev.code === 'NumpadSubtract') { ev.preventDefault(); step(-1); }
    else if (ev.key === '0' || ev.code === 'Numpad0') { ev.preventDefault(); applyZoom(1, true); }
  });
  // Strg+Mausrad außerhalb von Karten und Planer (die zoomen selbst)
  document.addEventListener('wheel', (ev) => {
    if (!ev.ctrlKey || ev.target.closest('.map, .plan, canvas, svg')) return;
    ev.preventDefault();
    step(ev.deltaY < 0 ? 1 : -1);
  }, {passive: false});
  if (Math.abs(S.zoom - 1) > 0.001) applyZoom(S.zoom, false);

  // ---------- Lesestelle: beim nächsten Start wieder dort ----------
  const secs = () => Array.from(document.querySelectorAll('.gw .gw-sec'));
  let posT = null;
  window.addEventListener('scroll', () => {
    clearTimeout(posT);
    posT = setTimeout(() => {
      const top = 70;
      const s = secs().find((x) => x.getBoundingClientRect().bottom > top);
      S.pos = s ? {id: s.id, off: Math.round(top - s.getBoundingClientRect().top)} : null;
      save();
      topBtn.hidden = window.scrollY < window.innerHeight * 1.2;
    }, 200);
  }, {passive: true});
  let restored = false, userScrolled = false;
  ['wheel', 'keydown', 'mousedown', 'touchstart'].forEach((t) => window.addEventListener(t, () => { userScrolled = true; }, {passive: true, capture: true}));
  function restore() {
    if (restored || !S.pos || location.hash) { restored = true; return; }
    restored = true;
    const pos = S.pos;
    const s = document.getElementById(pos.id);
    if (!s) return;
    // Diagramme und Karten ändern beim ersten Zeichnen noch die Höhen: nachjustieren, bis jemand selbst scrollt
    const go = () => { if (!userScrolled) window.scrollTo(0, Math.max(0, s.getBoundingClientRect().top + window.scrollY - 70 + (pos.off || 0))); };
    [250, 700, 1400, 2500].forEach((ms) => setTimeout(go, ms));
  }
  if (window.dash) dash.draw('restorepos', () => { if (dash.data('overview').status === 'ok') restore(); });

  // ---------- Nach oben ----------
  const topBtn = document.createElement('button');
  topBtn.type = 'button';
  topBtn.className = 'gw-totop';
  topBtn.textContent = '↑';
  topBtn.title = 'Nach oben (Pos1)';
  topBtn.setAttribute('aria-label', 'Nach oben');
  topBtn.hidden = true;
  topBtn.addEventListener('click', () => window.scrollTo({top: 0, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'}));
  document.body.append(topBtn);

  // ---------- Kein Browser-Kontextmenü in der App (außer in Eingabefeldern) ----------
  if (desktop) {
    document.addEventListener('contextmenu', (ev) => {
      if (!ev.target.closest('input, textarea, [contenteditable="true"]') && !window.getSelection().toString()) ev.preventDefault();
    });
  }

  // ---------- Abschnitte per Tastatur: Alt+1 … Alt+9 ----------
  document.addEventListener('keydown', (ev) => {
    if (!ev.altKey || ev.ctrlKey || ev.metaKey || !/^Digit[1-9]$/.test(ev.code)) return;
    const links = Array.from(document.querySelectorAll('.gw-nav a[data-nav]'));
    const a = links[Number(ev.code.slice(5)) - 1];
    if (a) { ev.preventDefault(); a.click(); }
  });

  // ---------- Übersicht der Tastenkürzel ----------
  if (window.dash) dash.draw('keyhelp', (el) => {
    if (el.childElementCount) return;
    const rows = [
      ['Alt+R', 'Rechner und To-dos ein- und ausblenden'], ['Alt+T', 'neue Aufgabe eintippen'],
      ['Alt+1 … Alt+9', 'zu den Abschnitten der Navigation springen'],
      ['Strg+Plus / Strg+Minus / Strg+0', 'Schrift und Oberfläche größer, kleiner, normal (auch Strg+Mausrad)'],
      ['Strg+Umschalt+O', 'Overlay ein- und ausblenden, auch im Spiel'], ['Strg+Umschalt+M', 'Overlay bedienen oder Klicks ans Spiel'],
      ['Enter im Rechner', 'rechnen und in den Verlauf schreiben'], ['Esc im Rechner', 'Eingabe leeren, nochmal: Seitenleiste zu'],
      ['Mausrad, Ziehen', 'Karte und Planer zoomen und verschieben']
    ];
    const dl = document.createElement('dl');
    dl.className = 'gw-keys';
    rows.forEach(([k, t]) => {
      const dt = document.createElement('dt');
      k.split(' / ').forEach((part, i) => {
        if (i) dt.append(' / ');
        const kbd = document.createElement('kbd');
        kbd.textContent = part;
        dt.append(kbd);
      });
      const dd = document.createElement('dd');
      dd.textContent = t;
      dl.append(dt, dd);
    });
    el.append(dl);
  });
})();
