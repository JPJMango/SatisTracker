// Einstellungen im Hauptfenster: Overlay (und dessen Daten), Updates.
(function () {
  if (!window.dash) return;
  const app = window.gwApp || {};
  const T = window.__TAURI__;
  const mk = (tag, cls, txt) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (txt != null) e.textContent = txt;
    return e;
  };
  const btn = (cls, txt, fn) => {
    const b = mk('button', cls, txt);
    b.type = 'button';
    b.addEventListener('click', fn);
    return b;
  };

  // ---------- Overlay: Einstellungen ----------
  const OKEY = 'gw-overlay-v1';
  const BLOCKS = [['power', 'Strom'], ['risks', 'Risiko-Radar'], ['starving', 'Unterversorgt (live)'], ['elev', 'Weltraumlift'], ['todos', 'To-dos'], ['calc', 'Rechner'], ['recipe', 'Rezeptrechner']];
  // Kachelliste wie im Overlay: alte Einstellung (blocks) wird übernommen, neue Kacheln hängen hinten dran.
  const normO = (v) => {
    v = v || {};
    const seen = new Set(), tiles = [];
    (Array.isArray(v.tiles) ? v.tiles : []).forEach((t) => {
      if (!t || !BLOCKS.some((b) => b[0] === t.id) || seen.has(t.id)) return;
      seen.add(t.id);
      tiles.push({id: t.id, on: !!t.on, folded: !!t.folded});
    });
    BLOCKS.forEach(([id]) => {
      if (!seen.has(id)) tiles.push({id, on: v.blocks && v.blocks[id] != null ? !!v.blocks[id] : id !== 'recipe', folded: false});
    });
    const c = Object.assign({opacity: 0.88, size: 'm'}, v, {tiles, recipe: Object.assign({item: '', rate: 60, rec: '', raw: false}, v.recipe || {})});
    delete c.blocks;
    return c;
  };
  let O = normO({});
  try { O = normO(JSON.parse(localStorage.getItem(OKEY) || '{}')); } catch (e) { /* Standard */ }
  const saveO = () => {
    try { localStorage.setItem(OKEY, JSON.stringify(O)); } catch (e) { /* egal */ }
    if (window.gwBus) gwBus.send('ovcfg', O, 'overlay');
  };
  let ovState = {visible: false, interactive: false, shortcuts: true};

  // ---------- Overlay: Daten ----------
  const ovMap = () => {
    const r = dash.data('overview');
    return r.status === 'ok' ? new Map(r.data.map((x) => [x.key, x.value])) : new Map();
  };
  function payload() {
    const ov = ovMap();
    const lv = window.gwLive && gwLive.ok();
    const P = lv ? gwLive.power() : null;
    const out = {src: lv ? 'live' : 'save', icons: !!(window.gwIconsOn && gwIconsOn()), iconMap: window.gwIconMap ? gwIconMap() : {}};
    out.world = lv && gwLive.data.session && gwLive.data.session.SessionName ? gwLive.data.session.SessionName : (document.getElementById('gw-save') || {}).selectedOptions?.[0]?.textContent || '';
    out.at = lv ? new Date(gwLive.data.at).toLocaleTimeString('de-AT', {hour: '2-digit', minute: '2-digit', second: '2-digit'}) : (ov.get('saved') || '');
    if (P) out.power = {cons: P.cons, cap: P.cap, max: P.max, fuse: P.fuse};
    else if (ov.size) out.power = {cons: (ov.get('consSnap') || 0) * 1000, cap: (ov.get(ov.has('gridGW') ? 'gridGW' : 'capGW') || 0) * 1000, max: (ov.get(ov.has('gridMax') ? 'gridMax' : 'consMax') || 0) * 1000, fuse: false};
    out.risks = window.gwRisks ? gwRisks().slice(0, 4) : [];
    out.starving = lv ? gwLive.starving().slice(0, 4).map((s) => ({id: s.id, name: s.name, miss: s.miss})) : [];
    const stp = lv ? gwLive.stopped() : null;
    out.stopped = stp ? stp.length : ov.size ? ov.get('idle') : null;
    // Weltraumlift
    const le = lv && gwLive.data.elev && gwLive.data.elev[0];
    if (le && le.CurrentPhase) out.elev = {items: le.CurrentPhase.map((p) => ({id: p.ClassName, name: p.Name, done: p.TotalCost - p.RemainingCost, total: p.TotalCost})), ready: !!le.UpgradeReady};
    else {
      const e = dash.data('elevator');
      if (e.status === 'ok' && e.data.length) out.elev = {phase: e.data[0].phase, items: e.data.map((p) => ({id: p.itemId, name: p.item, done: p.delivered, total: p.need, stock: p.stock}))};
    }
    return out;
  }
  let syncT = null;
  function sync() {
    clearTimeout(syncT);
    syncT = setTimeout(() => { if (window.gwBus) gwBus.send('ovdata', payload(), 'overlay'); }, 150);
  }
  window.gwOverlaySync = sync;
  if (window.gwBus) {
    gwBus.on('ovhello', () => { gwBus.send('ovcfg', O, 'overlay'); gwBus.send('ovdata', payload(), 'overlay'); sendRecipes(true); });
    // Änderungen aus dem Overlay übernehmen (nicht zurücksenden)
    gwBus.on('ovcfg', (c) => { O = normO(c); dash.draw('ovset'); });
  }
  // Schlanke Rezept- und Itemtabelle für den Rezeptrechner im Overlay, nur wenn sich die Daten ändern
  let sentRc = null, sentIt = null;
  const arr = (v) => (typeof v === 'string' ? JSON.parse(v) : v || []);
  function sendRecipes(force) {
    if (!window.gwBus) return;
    const rc = dash.data('recipes'), it = dash.data('items');
    if (rc.status !== 'ok' || it.status !== 'ok') return;
    if (!force && rc.data === sentRc && it.data === sentIt) return;
    sentRc = rc.data;
    sentIt = it.data;
    try {
      gwBus.send('ovrecipes', {
        recipes: rc.data.map((r) => ({id: r.id, name: r.name, machine: r.machine, machineId: r.machineId, time: r.time, ins: arr(r.ins), outs: arr(r.outs),
          alt: !!r.alt, unlocked: !!r.unlocked, std: !!r.std, mw: r.mw, exp: r.exp})),
        items: it.data.map((i) => ({id: i.id, name: i.name, liquid: !!i.liquid, raw: !!i.raw, producible: !!i.producible, world: i.world, sink: i.sink}))
      }, 'overlay');
    } catch (e) { console.error(e); }
  }
  dash.draw('ovrecipes', () => sendRecipes(false));
  if (window.gwLive) gwLive.on(sync);
  // läuft, sobald ein Spielstand geladen ist
  dash.draw('ovsync', (el) => { if (dash.data('overview').status === 'ok') sync(); void el; });

  if (T && T.event) {
    T.event.listen('overlay-state', (e) => { ovState = e.payload || ovState; dash.draw('ovset'); });
    app.invoke('overlay_status').then((s) => { ovState = s; dash.draw('ovset'); }).catch(() => {});
  }

  dash.draw('ovset', {
    mount: (el) => {
      el.replaceChildren();
      // im Artefakt (https) geht kein eigenes Fenster auf
      if (!app.desktop && location.protocol === 'https:') {
        el.append(mk('p', 'note', 'Nur in der Desktop-App.'));
        return {};
      }
      const row = mk('div', 'gw-lrow');
      const show = btn('gw-btn', 'Overlay einblenden', async () => {
        if (app.desktop) { ovState = await app.invoke('overlay_show', {visible: !ovState.visible}); dash.draw('ovset'); }
        else window.open('overlay.html', 'gw-overlay', 'width=380,height=600');
      });
      const inter = btn('gw-btn', 'Overlay bedienen', async () => {
        if (app.desktop) { ovState = await app.invoke('overlay_show', {interactive: !ovState.interactive}); dash.draw('ovset'); }
      });
      row.append(show, inter);
      const keys = mk('p', 'gw-livestatus');
      const blocks = mk('div', 'gw-lkinds');
      const checks = new Map();
      BLOCKS.forEach(([k, name]) => {
        const l = mk('label', 'gw-check');
        const c = mk('input');
        c.type = 'checkbox';
        c.checked = !!(O.tiles.find((t) => t.id === k) || {}).on;
        c.addEventListener('change', () => { const t = O.tiles.find((x) => x.id === k); if (t) { t.on = c.checked; saveO(); } });
        checks.set(k, c);
        l.append(c, document.createTextNode(name));
        blocks.append(l);
      });
      const row2 = mk('div', 'gw-lrow');
      const lo = mk('label', null, 'Deckkraft ');
      const op = mk('input');
      op.type = 'range';
      op.min = '0.4';
      op.max = '1';
      op.step = '0.02';
      op.value = String(O.opacity);
      op.setAttribute('aria-label', 'Deckkraft des Overlays');
      op.addEventListener('input', () => { O.opacity = Number(op.value); saveO(); });
      lo.append(op);
      const ls = mk('label', null, 'Schrift ');
      const sz = mk('select', 'dash-select');
      [['s', 'klein'], ['m', 'mittel'], ['l', 'groß']].forEach(([v, t]) => sz.append(new Option(t, v)));
      sz.value = O.size;
      sz.addEventListener('change', () => { O.size = sz.value; saveO(); });
      ls.append(sz);
      row2.append(lo, ls);
      el.append(row, keys, mk('div', 'lbl', 'Was das Overlay zeigt'), blocks,
        row2,
        gwNote('Braucht Fenster oder randloses Vollbild.', 'Nicht im exklusiven Vollbild. Klicks gehen normal ans Spiel; zum Abhaken oder Rechnen auf „bedienen“ umschalten. Dann zieht ihr es an der Kopfzeile und ändert die Größe unten rechts. Kacheln lassen sich auch im Overlay mit „Anpassen“ ändern.'));
      return {show, inter, keys, checks};
    },
    update: (el, st) => {
      if (!st.checks) return;
      st.checks.forEach((c, k) => { c.checked = !!(O.tiles.find((t) => t.id === k) || {}).on; });
      if (window.gwSet) gwSet.sum('overlay', ovState.visible ? 'an' : 'aus');
      st.show.textContent = app.desktop ? (ovState.visible ? 'Overlay ausblenden' : 'Overlay einblenden') : 'Overlay in neuem Fenster öffnen (Test)';
      st.inter.hidden = !app.desktop;
      st.inter.textContent = ovState.interactive ? 'Klicks wieder ans Spiel' : 'Overlay bedienen';
      st.keys.className = 'gw-livestatus ' + (ovState.shortcuts === false ? 'error' : 'ok');
      st.keys.textContent = ovState.shortcuts === false ? (ovState.shortcutError || 'Die Tastenkürzel sind von einem anderen Programm belegt.') + ' Die Knöpfe gehen trotzdem.'
        : 'Strg+Umschalt+O: ein/aus · Strg+Umschalt+M: bedienen. Auch im Spiel.';
    }
  });

  // ---------- Updates ----------
  const UKEY = 'gw-update-v1';
  const U = {auto: true};
  try { Object.assign(U, JSON.parse(localStorage.getItem(UKEY) || '{}')); } catch (e) { /* Standard */ }
  let upd = {state: 'idle', info: null, err: '', version: ''};
  // Hinweis auf ein bereitliegendes Update: Punkt an „Einstellungen“ und einmal pro Version ein Toast mit Klick dorthin
  let announced = '';
  function announce(r) {
    const dot = document.querySelector('.gw-navbadge[data-badge="update"]');
    if (dot) { dot.hidden = false; dot.title = 'Version ' + r.version + ' ist da'; }
    if (announced === r.version) return;
    window.dispatchEvent(new CustomEvent('gw-update'));
    announced = r.version;
    const txt = 'Version ' + r.version + ' ist da – in den Einstellungen installieren';
    if (app.toast) app.toast(txt);
    const t = document.getElementById('gw-toast');
    if (t) { t.style.cursor = 'pointer'; t.dataset.upd = txt; }
  }
  window.gwUpdateNotice = announce;
  // Für den Tab „Änderungen“: liegt ein Update bereit?
  window.gwUpdateInfo = () => (upd.state === 'available' ? upd.info : null);
  const toastEl = document.getElementById('gw-toast');
  if (toastEl) toastEl.addEventListener('click', () => {
    if (toastEl.dataset.upd && toastEl.textContent === toastEl.dataset.upd) {
      toastEl.hidden = true;
      if (window.gwNav) gwNav.show('einstellungen', {scrollTo: 'updates'});
    }
  });
  async function check(quiet) {
    if (!app.desktop) return;
    const prev = Object.assign({}, upd);
    upd.state = 'checking';
    dash.draw('updset');
    try {
      const r = await app.invoke('update_check');
      upd = {state: r.available ? 'available' : 'current', info: r, err: '', version: r.current};
      if (r.available) { banner(r); announce(r); }
    } catch (e) {
      // stille Prüfung: einen schon gefundenen Hinweis nicht durch einen Netzfehler überschreiben
      if (quiet && prev.state === 'available') upd = prev;
      else upd = {state: 'error', info: null, err: String(e), version: upd.version};
    }
    dash.draw('updset');
  }
  async function install() {
    upd.state = 'installing';
    dash.draw('updset');
    if (app.toast) app.toast('Update wird geladen …');
    try { await app.invoke('update_install'); } catch (e) { upd = {state: 'error', info: upd.info, err: String(e), version: upd.version}; dash.draw('updset'); }
  }
  function banner(r) {
    const bar = document.querySelector('.gw-appbar');
    if (!bar || document.getElementById('gw-updbtn')) return;
    const b = btn('gw-btn gw-updbtn', 'Update auf ' + r.version + ' installieren', install);
    b.id = 'gw-updbtn';
    b.title = r.notes || 'Neue Version auf GitHub';
    bar.insertBefore(b, document.getElementById('gw-loadinfo'));
  }
  if (T && T.event) T.event.listen('update-progress', (e) => {
    const p = e.payload || {};
    if (app.toast && p.total) app.toast('Update wird geladen: ' + Math.round(100 * p.got / p.total) + ' %');
  });

  dash.draw('updset', {
    mount: (el) => {
      el.replaceChildren();
      // steht immer oben in den Einstellungen: Version, Stand, Knöpfe
      const ver = mk('h3', 'gw-ver');
      const st = mk('p', 'gw-livestatus');
      const row = mk('div', 'gw-lrow');
      const now = btn('gw-btn', 'Nach Updates suchen', () => check(false));
      const neu = btn('gw-btn', 'Was ist neu', () => { if (window.gwNav) gwNav.show('aenderungen'); else if (window.gwNeu) gwNeu.open(); });
      const go = btn('gw-btn gw-updbtn', 'Jetzt installieren', install);
      const l = mk('label', 'gw-check');
      const c = mk('input');
      c.type = 'checkbox';
      c.checked = U.auto;
      c.addEventListener('change', () => { U.auto = c.checked; try { localStorage.setItem(UKEY, JSON.stringify(U)); } catch (e) { /* egal */ } });
      l.append(c, document.createTextNode('beim Start automatisch suchen'));
      // im Browser gibt es nichts zu suchen oder zu installieren
      now.hidden = l.hidden = !app.desktop;
      row.append(go, now, neu, l);
      if (app.desktop) row.append(gwNote('', 'Neue Versionen kommen als GitHub-Release. Die App prüft die Signatur, installiert und startet neu. Einstellungen, Verlauf und To-dos bleiben.', 'Wie Updates laufen'));
      el.append(ver, st, row);
      return {ver, now, go, st};
    },
    update: (el, st) => {
      const v = upd.version || window.gwAppVersion || (!app.desktop && window.GW_NEU && GW_NEU[0] ? GW_NEU[0].v : '');
      st.ver.textContent = 'SatisTracker' + (v ? ' ' + v : '');
      el.classList.toggle('new', upd.state === 'available');
      st.now.disabled = !app.desktop || upd.state === 'checking' || upd.state === 'installing';
      st.go.hidden = upd.state !== 'available';
      if (upd.state === 'available') st.go.textContent = 'Version ' + upd.info.version + ' installieren';
      const t = {idle: app.desktop ? 'Noch nicht gesucht.' : 'Browser-Version. Updates gibt es nur in der Desktop-App.', checking: 'Suche …', current: 'Ihr habt die neueste Version.',
        available: 'Version ' + (upd.info && upd.info.version) + ' ist da.' + (upd.info && upd.info.notes ? ' ' + upd.info.notes : ''), installing: 'Lädt und installiert …', error: upd.err}[upd.state];
      st.st.textContent = t;
      st.st.className = 'gw-livestatus ' + (upd.state === 'error' ? 'error' : upd.state === 'available' ? 'warn' : 'ok');
    }
  });

  if (app.desktop) {
    app.invoke('app_info').then((i) => { window.gwAppVersion = i.version; upd.version = i.version; dash.draw('updset'); }).catch(() => {});
    if (U.auto) setTimeout(() => check(true), 5000);
    // während die App läuft: alle 6 Stunden still nachsehen (nur bei automatischer Suche)
    setInterval(() => { if (U.auto && upd.state !== 'installing' && upd.state !== 'checking') check(true); }, 6 * 3600 * 1000);
  }
})();
