// Startbild beim Öffnen der App: das Logo baut sich auf und fliegt dann an seinen Platz oben links. Läuft über dem Einlesen und hält es nicht auf.
// Steht als einziges Skript im <head>, damit Startbild und Thema schon beim ersten Bild stimmen.
// Einmal je Fenster (nicht beim Neuladen), nicht bei „Bewegung: wenig“ oder „Bewegung reduzieren“, abschaltbar unter Aussehen. Klick oder Taste überspringt.
(function () {
  const root = document.documentElement, FLAG = 'gw-start-v1';
  const MIN = 1150, MAX = 4500;   // so lange braucht der Aufbau; spätestens dann die App zeigen, auch wenn noch eingelesen wird
  let L = {};
  try { L = (JSON.parse(localStorage.getItem('gw-personal-v1') || '{}') || {}).look || {}; } catch (e) { /* Standard */ }
  window.gwHostTheme = root.dataset.theme;   // personal.js: vorgegebenes Thema, bevor das eigene gesetzt wird
  if (L.theme === 'light' || L.theme === 'dark') root.dataset.theme = L.theme;
  // zuletzt gerechneter Stil (stil.js), damit Farben und Schrift nicht erst nachrutschen
  try {
    const c = JSON.parse(localStorage.getItem('gw-look-css-v1') || 'null'), t = root.dataset.theme;
    if (c && c.d === (t === 'dark' || (t !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches))) {
      Object.keys(c.set).forEach((k) => { if (/^--/.test(k)) root.style.setProperty(k, c.set[k]); });
      c.cls.forEach((k) => { if (/^gw-/.test(k)) root.classList.add(k); });
    }
  } catch (e) { /* Standard */ }
  let seen = false;
  try { seen = sessionStorage.getItem(FLAG) === '1'; sessionStorage.setItem(FLAG, '1'); } catch (e) { /* ohne Speicher: zeigen */ }
  const calm = L.motion === 'calm' || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  if (seen || calm || L.intro === false || !root.animate) return;
  root.classList.add('gw-startet');
  const t0 = performance.now();
  let gone = false;

  function leave(fast) {
    if (gone) return;
    gone = true;
    ['pointerdown', 'keydown'].forEach((t) => window.removeEventListener(t, skip, true));
    const box = document.getElementById('gw-startbild'), end = () => { root.classList.remove('gw-startet', 'gw-startet-weg'); if (box) box.remove(); };
    if (!box) { end(); return; }
    const ms = fast ? 220 : 460, ease = 'cubic-bezier(.5, 0, .15, 1)', o = {duration: ms, easing: ease, fill: 'forwards'};
    const logo = box.querySelector('.gw-sb-logo'), ziel = document.querySelector('.gw-brand img');
    const a = logo.getBoundingClientRect(), b = ziel && ziel.getBoundingClientRect();
    root.classList.add('gw-startet-weg');
    // Logo an den Platz in der Kopfleiste, Name und Hintergrund blenden aus, die App rückt sanft nach
    if (b && b.width && !fast) logo.animate([{transform: 'none'}, {transform: 'translate(' + (b.left + b.width / 2 - a.left - a.width / 2) + 'px,' + (b.top + b.height / 2 - a.top - a.height / 2) + 'px) scale(' + b.width / a.width + ')'}], o);
    else logo.animate([{opacity: 1}, {opacity: 0}], o);
    box.querySelector('.gw-sb-text').animate([{opacity: 1, transform: 'none'}, {opacity: 0, transform: 'translateY(-6px)'}], {duration: ms * 0.4, fill: 'forwards'});
    const shell = document.querySelector('.gw-shell');
    if (shell && !fast) shell.animate([{transform: 'translateY(14px)'}, {transform: 'none'}], {duration: ms + 120, easing: 'cubic-bezier(.2, .8, .2, 1)'});
    box.querySelector('.gw-sb-bg').animate([{opacity: 1}, {opacity: 0}], o).onfinish = end;
    setTimeout(end, ms + 400);   // falls das Fenster im Hintergrund liegt
  }
  function skip() { leave(true); }
  ['pointerdown', 'keydown'].forEach((t) => window.addEventListener(t, skip, true));
  (function wait() {
    if (gone) return;
    const t = performance.now() - t0, b = document.body, ds = window.dash && dash.data('__save');
    const ready = document.readyState === 'complete' && b && !b.classList.contains('gw-loading') && (b.classList.contains('gw-empty') || (ds && ds.status !== 'loading'));
    // zwei Bilder warten: dann ist die erste Seite fertig gezeichnet und der Flug ruckelt nicht
    if ((ready && t >= MIN) || t >= MAX) { requestAnimationFrame(() => requestAnimationFrame(() => leave(false))); return; }
    setTimeout(wait, 50);
  })();
})();
