// Spiel-Icons: kommen von eurem eigenen Rechner (Icons-Ordner des Mods Ficsit Remote Monitoring oder ein eigener Ordner)
// oder live vom Mod-Webserver. Die App selbst enthält keine Icons.
(function () {
  const KEY = 'gw-icons-v1';
  const S = {on: true, dir: ''};
  try { Object.assign(S, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { /* Standard */ }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* egal */ } };
  const T = window.__TAURI__;
  const app = window.gwApp || {};
  let status = null;
  const live = () => !!(window.gwLive && gwLive.ok());
  const active = () => S.on && ((status && status.count > 0) || live());

  window.gwIcon = (id) => {
    if (!id || !active()) return '';
    if (T && T.core && T.core.convertFileSrc) return T.core.convertFileSrc(id, 'gwicon');
    return live() ? gwLive.base() + '/Icons/' + encodeURIComponent(id) + '.png' : '';
  };
  window.gwIconsOn = active;

  // Elemente mit data-item bekommen ihr Icon vorangestellt
  window.gwDecorate = (root) => {
    if (!active() || !root || !root.querySelectorAll) return;
    root.querySelectorAll('[data-item]').forEach((el) => {
      const first = el.firstElementChild;
      if (first && first.classList.contains('gw-ico')) return;
      const u = gwIcon(el.dataset.item);
      if (!u) return;
      const img = new Image();
      img.className = 'gw-ico';
      img.alt = '';
      img.decoding = 'async';
      img.loading = 'lazy';
      img.addEventListener('error', () => img.remove());
      img.src = u;
      el.prepend(img);
    });
  };

  function refresh() {
    document.querySelectorAll('.gw-ico').forEach((i) => i.remove());
    if (window.dash && dash.redraw) dash.redraw();
    if (window.gwBus) gwBus.send('icons', {on: active()}, 'overlay');
  }
  window.gwIconsRefresh = refresh;

  async function apply() {
    if (!app.desktop) { status = {count: 0, found: [], dir: null}; return; }
    try { status = await app.invoke('icons_set', {dir: S.dir || null}); } catch (e) { status = {count: 0, found: [], dir: null, err: String(e)}; }
  }

  const mk = (tag, cls, txt) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (txt != null) e.textContent = txt;
    return e;
  };
  if (window.dash) dash.draw('iconset', {
    mount: (el) => {
      el.replaceChildren();
      if (!app.desktop && location.protocol === 'https:') {
        el.append(mk('p', 'note', 'Spiel-Icons zeigt nur die Desktop-App: Sie liest sie aus eurer eigenen Spielinstallation.'));
        return {};
      }
      const row = mk('div', 'gw-lrow');
      const l = mk('label', 'gw-check');
      const on = mk('input');
      on.type = 'checkbox';
      on.addEventListener('change', () => { S.on = on.checked; save(); refresh(); dash.draw('iconset'); });
      l.append(on, document.createTextNode('Icons anzeigen'));
      const pick = mk('button', 'gw-btn', 'Ordner wählen …');
      pick.type = 'button';
      pick.addEventListener('click', async () => {
        if (!(T && T.dialog)) return;
        const d = await T.dialog.open({directory: true, title: 'Ordner mit Icons wählen (Dateien wie Desc_IronPlate_C.png)'});
        if (!d) return;
        S.dir = String(d);
        save();
        await apply();
        refresh();
        dash.draw('iconset');
      });
      const auto = mk('button', 'gw-btn', 'Automatisch suchen');
      auto.type = 'button';
      auto.addEventListener('click', async () => { S.dir = ''; save(); await apply(); refresh(); dash.draw('iconset'); });
      row.append(l, pick, auto);
      const st = mk('p', 'gw-livestatus');
      const prev = mk('div', 'gw-icoprev');
      el.append(row, st, prev, mk('p', 'note', 'Die Icons kommen aus eurem eigenen Spiel und bleiben auf eurem Rechner. Der Mod Ficsit Remote Monitoring legt sie beim ersten Spielstart im Ordner FactoryGame\\Mods\\FicsitRemoteMonitoring\\Icons an. Ein eigener Ordner geht auch, wenn die Dateien wie die Klassennamen heißen, z. B. Desc_IronPlate_C.png.'));
      return {on, st, prev, pick};
    },
    update: (el, st) => {
      if (!st.on) return;
      st.on.checked = S.on;
      st.pick.disabled = !app.desktop;
      const s = status || {};
      let t;
      if (!S.on) t = 'Aus.';
      else if (s.count) t = gwFmt(s.count) + ' Icons aus ' + s.dir + (s.auto ? ' (automatisch gefunden)' : '');
      else if (live()) t = 'Kein Icons-Ordner gefunden; die Icons kommen live vom Mod-Server.';
      else if (S.dir) t = 'Im gewählten Ordner liegen keine passenden Bilder.';
      else t = 'Kein Icons-Ordner gefunden. Mit dem Mod Ficsit Remote Monitoring entsteht er beim ersten Spielstart, oder ihr wählt einen eigenen Ordner.';
      st.st.textContent = t;
      st.st.className = 'gw-livestatus ' + (active() ? 'ok' : 'off');
      st.prev.replaceChildren();
      if (active()) ['Desc_IronPlate_C', 'Desc_ModularFrameHeavy_C', 'Desc_Motor_C', 'Desc_Computer_C', 'Desc_SpaceElevatorPart_7_C', 'Desc_LiquidFuel_C'].forEach((id) => {
        const img = new Image();
        img.className = 'gw-ico big';
        img.alt = '';
        img.addEventListener('error', () => img.remove());
        img.src = gwIcon(id);
        st.prev.append(img);
      });
    }
  });

  apply().then(() => { if (active()) refresh(); if (window.dash) dash.draw('iconset'); });
})();
