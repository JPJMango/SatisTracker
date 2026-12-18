// Spieldaten: Waren, Rezepte, Gebäude und Freischaltungen kommen aus der eigenen Spielinstallation
// (CommunityResources\Docs, Deutsch), sonst gelten die eingebauten Daten von Version 1.0.
// Das Einlesen macht die Desktop-App beim Start; hier steht nur, was gilt, und die Wahl des Spielordners.
(function () {
  const T = window.__TAURI__;
  const app = window.gwApp || {};
  let info = null;
  const mk = (tag, cls, txt) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (txt != null) e.textContent = txt;
    return e;
  };
  async function load() {
    if (!app.desktop) return;
    try { info = await app.invoke('game_data_info'); } catch (e) { info = {source: {kind: 'builtin'}, found: [], err: String(e)}; }
    if (window.dash) dash.draw('gamedata');
  }
  async function set(dir) {
    try { info = await app.invoke('game_data_set', {dir: dir || null}); } catch (e) { info = {source: {kind: 'builtin'}, found: [], err: String(e)}; }
    dash.draw('gamedata');
    // neu lesen, damit die Namen und Rezepte des Spielstands zu den neuen Daten passen
    if (app.reload) app.reload();
  }
  // Welche Daten gelten: in der Desktop-App aus dem Befehl, sonst aus dem Spielstand (Browser-Version)
  const source = () => {
    if (info && info.source) return info.source;
    const g = window.dash && dash.data('__game');
    return g && g.status === 'ok' && g.data[0] ? g.data[0] : null;
  };
  const label = (s) => {
    if (!s) return '';
    if (s.kind === 'docs') return 'Installation (' + (s.lang === 'de' ? 'de' : 'en') + ')';
    return 'eingebaut ' + (s.version || '1.0');
  };

  if (window.dash) dash.draw('gamedata', {
    mount: (el) => {
      el.replaceChildren();
      const st = mk('p', 'gw-livestatus');
      const row = mk('div', 'gw-lrow');
      const pick = mk('button', 'gw-btn', 'Spielordner wählen …');
      pick.type = 'button';
      pick.addEventListener('click', async () => {
        if (!(T && T.dialog)) return;
        const d = await T.dialog.open({directory: true, title: 'Spielordner wählen (der Ordner mit CommunityResources)'});
        if (d) set(String(d));
      });
      const auto = mk('button', 'gw-btn', 'Automatisch suchen');
      auto.type = 'button';
      auto.addEventListener('click', () => set(''));
      row.append(pick, auto);
      el.append(st, row, gwNote('Aus eurer eigenen Installation.',
        'Die App liest Waren, Rezepte, Gebäude und Freischaltungen aus CommunityResources\\Docs im Spielordner (deutsche Namen). Sie liegen nur auf eurem Rechner und gehören nicht zur App. ' +
        'Nach einem Spiel-Update liest die App sie neu ein. Ohne Spielordner gelten die eingebauten Daten von Version 1.0, dort fehlen neuere Rezepte. ' +
        'Die Browser-Version bringt ihre Daten mit.'));
      return {st, row};
    },
    update: (el, s) => {
      if (!s.st) return;
      const src = source();
      s.row.hidden = !app.desktop;
      let t = 'Spieldaten: ' + label(src);
      if (src && src.kind === 'docs' && src.dir) t += ' · ' + src.dir;
      if (src && src.error) t += ' · ' + src.error;
      s.st.textContent = src ? t : 'Spieldaten: wird geladen …';
      s.st.className = 'gw-livestatus ' + (src && src.kind === 'docs' ? 'ok' : 'off');
      if (window.gwSet) gwSet.sum('spieldaten', label(src));
    }
  });

  load();
})();
