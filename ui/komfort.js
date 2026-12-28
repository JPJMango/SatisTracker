// Komfort: Zoom, Nach-oben-Knopf, Kontextmenü, Tastenkürzel-Übersicht.
(function () {
  const T = window.__TAURI__;
  const desktop = !!(T && T.core);
  const KEY = 'gw-komfort-v1';
  const S = {zoom: 1};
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
  // nur in der Desktop-App; im Browser bleibt dessen eigener Zoom
  if (desktop) document.addEventListener('keydown', (ev) => {
    if (!(ev.ctrlKey || ev.metaKey) || ev.altKey) return;
    if (ev.key === '+' || ev.key === '=' || ev.code === 'NumpadAdd') { ev.preventDefault(); step(1); }
    else if (ev.key === '-' || ev.code === 'NumpadSubtract') { ev.preventDefault(); step(-1); }
    else if (ev.key === '0' || ev.code === 'Numpad0') { ev.preventDefault(); applyZoom(1, true); }
  });
  // Strg+Mausrad außerhalb von Karten und Planer (die zoomen selbst)
  if (desktop) document.addEventListener('wheel', (ev) => {
    if (!ev.ctrlKey || ev.target.closest('.map, .plan, canvas, svg')) return;
    ev.preventDefault();
    step(ev.deltaY < 0 ? 1 : -1);
  }, {passive: false});
  if (desktop && Math.abs(S.zoom - 1) > 0.001) applyZoom(S.zoom, false);

  // ---------- Nach oben (die Scrollposition je Tab merkt nav.js) ----------
  let topT = null;
  window.addEventListener('scroll', () => {
    clearTimeout(topT);
    topT = setTimeout(() => { topBtn.hidden = window.scrollY < window.innerHeight * 1.2; }, 150);
  }, {passive: true});

  const topBtn = document.createElement('button');
  topBtn.type = 'button';
  topBtn.className = 'gw-totop';
  topBtn.textContent = '↑';
  topBtn.title = 'Nach oben (Pos1)';
  topBtn.setAttribute('aria-label', 'Nach oben');
  topBtn.hidden = true;
  topBtn.addEventListener('click', () => window.scrollTo({top: 0, behavior: (window.gwMotion ? gwMotion.calm() : window.matchMedia('(prefers-reduced-motion: reduce)').matches) ? 'auto' : 'smooth'}));
  document.body.append(topBtn);

  // ---------- Kein Browser-Kontextmenü in der App (außer in Eingabefeldern) ----------
  if (desktop) {
    document.addEventListener('contextmenu', (ev) => {
      if (!ev.target.closest('input, textarea, [contenteditable="true"]') && !window.getSelection().toString()) ev.preventDefault();
    });
  }

  // ---------- Tabs per Tastatur: Alt+1 … Alt+9, Strg+Tab, Strg+Umschalt+Tab ----------
  document.addEventListener('keydown', (ev) => {
    if (!window.gwNav) return;
    if (ev.altKey && !ev.ctrlKey && !ev.metaKey && /^Digit[1-9]$/.test(ev.code)) {
      const id = gwNav.list()[Number(ev.code.slice(5)) - 1];
      if (id) { ev.preventDefault(); gwNav.show(id); }
    } else if (ev.ctrlKey && !ev.altKey && !ev.metaKey && ev.key === 'Tab') {
      ev.preventDefault();
      gwNav.step(ev.shiftKey ? -1 : 1);
    }
  });

  // ---------- Übersicht der Tastenkürzel ----------
  if (window.dash) dash.draw('keyhelp', (el) => {
    if (el.childElementCount) return;
    const rows = [
      ['Strg+K', 'Suchen: Tabs, Waren, Gebäude, Rezepte, Einstellungen'],
      ['Alt+R', 'Rechner und To-dos ein- und ausblenden'], ['Alt+T', 'neue Aufgabe eintippen'],
      ['Alt+1 … Alt+9', 'Tab der Navigation öffnen (von oben nach unten gezählt)'],
      ['F11', 'Vollbild mit eigenem Dashboard, Anzeigen, Uhr und Rundlauf (Esc beendet)'],
      ['Pfeiltasten / Umschalt+Pfeile / Entf', 'Dashboard: Fenster am Titel verschieben, Größe ändern, entfernen (Strg+Z holt zurück)'],
      ['Strg+Tab / Strg+Umschalt+Tab', 'nächster und vorheriger Tab'],
      ['Alt+← / Alt+→ / Seitentasten der Maus', 'Zurück und vorwärts: Tabs und Wiki-Seiten'],
      ['Klick auf einen Warennamen', 'Wiki daneben öffnen, bei zwei offenen Seiten im nicht aktiven Platz'],
      ['Rechtsklick / Umschalt+F10 auf einem Tab', 'Seite rechts daneben öffnen (Tab auch an den rechten Rand ziehen), Favorit, ausblenden'],
      ['Strg+Plus / Strg+Minus / Strg+0', 'Schrift und Oberfläche größer, kleiner, normal (auch Strg+Mausrad)'],
      ['Strg+Umschalt+O', 'Overlay ein- und ausblenden, auch im Spiel'], ['Strg+Umschalt+M', 'Overlay bedienen oder Klicks ans Spiel'],
      ['Enter im Rechner', 'rechnen und in den Verlauf schreiben'], ['Esc im Rechner', 'Eingabe leeren, nochmal: Seitenleiste zu'],
      ['F1', 'Einführung noch einmal zeigen'],
      ['Mausrad, Ziehen', 'Karte und Planer zoomen und verschieben'],
      ['Mausrad gedrückt / rechte Taste / Leertaste', 'Karte: mit jedem Werkzeug verschieben; die ersten beiden auch im Planer'],
      ['Strg+Ziehen', 'Karte: Rechteck auswählen (mit Umschalt dazu, mit Alt weg)'], ['Strg+Klick', 'Karte: Insel dazunehmen oder herausnehmen'],
      ['Pfeiltasten / + / − / F', 'Karte: schieben, zoomen, Auswahl oder ganze Fabrik zeigen'],
      ['V / R / L / I', 'Karte: Bewegen, Rechteck, Lasso, Insel'], ['Umschalt / Alt beim Auswählen', 'zur Auswahl hinzufügen, davon abziehen'],
      ['Strg+Z / Entf', 'Karte: letzten Auswahlschritt zurück, Auswahl aufheben'], ['Esc auf der Karte', 'Details schließen, dann zurück zu Bewegen'], ['Bild↑ / Bild↓', 'Karte: eine Etage höher oder tiefer']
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
      const pair = document.createElement('div');
      pair.append(dt, dd);
      dl.append(pair);
    });
    el.append(dl);
  });
})();
