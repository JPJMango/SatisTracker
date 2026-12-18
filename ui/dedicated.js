// Einstellungen: Spielstand vom Dedicated Server holen (offizielle HTTPS-API des Servers).
// Abfrage, Zertifikatsprüfung und Token liegen in Rust (dedicated.rs). Die Oberfläche bekommt das Token nie zurück, nur „gesetzt“.
// Neue Stände meldet Rust wie einen Autosave (Ereignis save-changed), geladen wird dann auf dem üblichen Weg.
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
  const errText = (e) => (e && e.message) || String(e);
  const hhmm = (ms) => new Date(ms).toLocaleTimeString('de-AT', {hour: '2-digit', minute: '2-digit'});
  let cfg = null, cfgVer = 0;   // zuletzt gelesene Einstellungen (ohne Token); die Version sagt, wann die Felder neu gefüllt werden
  let status = {state: 'off'};
  let ui = {busy: false, msg: '', bad: false, pending: null, server: null};
  let certToast = false;

  const setCfg = (c) => { cfg = c; status = c.status || status; cfgVer++; };

  async function reload() {
    try { setCfg(await app.invoke('ded_get')); } catch (e) { ui.msg = errText(e); ui.bad = true; }
    dash.draw('dedset');
  }

  function srvLine(s) {
    if (!s) return '';
    const h = s.seconds ? gwFmt(s.seconds / 3600, 1) + ' h Spielzeit' : '';
    return ['Spieler ' + s.players + (s.limit ? '/' + s.limit : ''), 'Tier ' + s.tier, h].filter(Boolean).join(' · ');
  }

  dash.draw('dedset', {
    mount: (el) => {
      el.replaceChildren();
      const row1 = mk('div', 'gw-lrow');
      const lon = mk('label', 'gw-check');
      const on = mk('input');
      on.type = 'checkbox';
      lon.append(on, document.createTextNode('Spielstand vom Server holen'));
      const lh = mk('label', null, 'Adresse ');
      const host = mk('input', 'dash-select');
      host.placeholder = '192.168.0.10';
      host.autocomplete = 'off';
      host.setAttribute('aria-label', 'Adresse des Dedicated Servers');
      lh.append(host);
      const lp = mk('label', null, 'Port ');
      const port = mk('input', 'dash-select gw-dedport');
      port.type = 'number';
      port.min = '1';
      port.max = '65535';
      port.setAttribute('aria-label', 'Port des Dedicated Servers');
      lp.append(port);
      row1.append(lon, lh, lp);
      const row2 = mk('div', 'gw-lrow');
      const lt = mk('label', null, 'API-Token ');
      const tok = mk('input', 'dash-select');
      tok.type = 'password';
      tok.autocomplete = 'off';
      tok.setAttribute('aria-label', 'API-Token des Dedicated Servers');
      lt.append(tok, gwInfo('Das Token erzeugt ihr in der Konsole des Servers mit server.GenerateAPIToken. Es hat Admin-Rechte und bleibt auf diesem Rechner: unter Windows in der Anmeldeinformationsverwaltung, nie in Exporten, Plan-Codes oder Feedback. Die App zeigt es nach dem Speichern nicht mehr an. Mit server.InvalidateAPITokens macht ihr alte Tokens ungültig.'));
      const le = mk('label', null, 'Abfrage alle ');
      const every = mk('input', 'dash-select gw-dedport');
      every.type = 'number';
      every.min = '1';
      every.max = '1440';
      every.setAttribute('aria-label', 'Abstand der Abfrage in Minuten');
      le.append(every, document.createTextNode(' Min.'));
      row2.append(lt, le);
      const row3 = mk('div', 'gw-lrow');
      const save = btn('gw-btn', 'Speichern', () => act(async () => { await store(); ui.msg = 'Gespeichert.'; ui.bad = false; }));
      const test = btn('gw-btn', 'Verbindung testen', () => act(testConn));
      const now = btn('gw-btn', 'Jetzt prüfen', async () => { try { await app.invoke('ded_check_now'); ui.msg = ''; } catch (e) { /* egal */ } });
      const forget = btn('gw-btn', 'Zertifikat vergessen', () => act(async () => { setCfg(await app.invoke('ded_trust', {fingerprint: ''})); ui.pending = null; ui.msg = 'Zertifikat vergessen.'; ui.bad = false; }));
      const clear = btn('gw-btn', 'Token löschen', () => act(async () => { tok.value = ''; setCfg(await app.invoke('ded_set', {args: Object.assign(args(), {token: ''})})); ui.msg = 'Token gelöscht.'; ui.bad = false; }));
      row3.append(save, test, now, forget, clear);
      // neues oder geändertes Zertifikat: Fingerprint zeigen, erst nach Bestätigung merken
      const fpBox = mk('div', 'gw-dedfp');
      fpBox.hidden = true;
      const fpTitle = mk('p', 'note');
      const fpCode = mk('code', 'gw-dedfpcode');
      const fpRow = mk('div', 'gw-lrow');
      const yes = btn('gw-btn', 'Diesem Zertifikat vertrauen', () => act(async () => {
        setCfg(await app.invoke('ded_trust', {fingerprint: ui.pending}));
        ui.pending = null;
        await testConn();
      }));
      const no = btn('gw-btn', 'Abbrechen', () => { ui.pending = null; ui.msg = ''; dash.draw('dedset'); });
      fpRow.append(yes, no);
      fpBox.append(fpTitle, fpCode, fpRow);
      const st = mk('p', 'gw-livestatus');
      const srv = mk('p', 'gw-livestatus');
      el.append(row1, row2, row3, fpBox, st, srv,
        gwNote('Nur mit Dedicated Server.', 'Die App fragt den Server im eingestellten Abstand nach dem neuesten Spielstand und lädt ihn, wenn er neuer ist als der zuletzt geladene. Danach läuft alles wie bei einem neuen Autosave. Die Verbindung geht per HTTPS auf den Spielport (meist 7777). Der Server nutzt meist ein selbst signiertes Zertifikat: Beim ersten Verbinden seht ihr dessen Fingerprint und bestätigt ihn einmal. Danach akzeptiert die App nur genau dieses Zertifikat; ändert es sich, verweigert sie die Verbindung. Heruntergeladene Stände liegen im App-Ordner unter server-saves.'));
      return {on, host, port, tok, every, fpBox, fpTitle, fpCode, st, srv, forget, clear, test, save, now};
    },
    update: (el, s) => {
      if (!s.on) return;
      const c = cfg || {on: false, host: '', port: 7777, everyMin: 5, tokenSet: false, fingerprint: ''};
      // Felder nur füllen, wenn Rust neue Einstellungen geliefert hat (sonst gingen Eingaben beim Neuzeichnen verloren)
      if (s.ver !== cfgVer) {
        s.ver = cfgVer;
        s.host.value = c.host;
        s.port.value = String(c.port);
        s.every.value = String(c.everyMin);
        s.on.checked = !!c.on;
      }
      s.tok.placeholder = c.tokenSet ? 'gesetzt' : 'einfügen';
      s.forget.hidden = !c.fingerprint;
      s.clear.hidden = !c.tokenSet;
      [s.on, s.host, s.port, s.tok, s.every, s.save, s.test].forEach((x) => { x.disabled = ui.busy; });
      s.fpBox.hidden = !ui.pending;
      if (ui.pending) {
        s.fpTitle.textContent = c.fingerprint ? 'Das Zertifikat des Servers hat sich geändert. Nur bestätigen, wenn ihr es selbst erneuert habt. SHA-256-Fingerprint:' : 'Zertifikat des Servers (SHA-256-Fingerprint). Vergleicht ihn bei Bedarf mit dem Server:';
        s.fpCode.textContent = ui.pending;
      }
      let t = ui.msg, cls = ui.bad ? 'error' : 'ok';
      if (!t) {
        if (!c.on) t = 'Aus.';
        else if (status.state === 'error') { t = status.message; cls = 'error'; }
        else if (status.state === 'ok') t = 'Zuletzt geprüft um ' + hhmm(status.atMs) + (status.newestName ? ' · neuester Stand: ' + status.newestName : '') + (status.loadedMs ? ' · geladen um ' + hhmm(status.loadedMs) : '');
        else t = 'Wartet auf die erste Abfrage.';
      }
      s.st.textContent = t;
      s.st.className = 'gw-livestatus ' + cls;
      s.srv.textContent = srvLine(ui.server || (c.on && status.state === 'ok' ? status.server : null));
      s.srv.hidden = !s.srv.textContent;
      s.now.hidden = !c.on;
      if (window.gwSet) gwSet.sum('server', !c.on ? 'aus' : status.state === 'error' ? 'Fehler' : 'an');
    }
  });

  function read() {
    const el = document.querySelector('[data-draw="dedset"]');
    return {
      on: el.querySelector('input[type=checkbox]').checked,
      host: el.querySelector('input[aria-label="Adresse des Dedicated Servers"]').value.trim(),
      port: parseInt(el.querySelector('input[aria-label="Port des Dedicated Servers"]').value, 10) || 7777,
      every: parseInt(el.querySelector('input[aria-label="Abstand der Abfrage in Minuten"]').value, 10) || 5,
      token: el.querySelector('input[type=password]').value.trim()
    };
  }
  function args() {
    const r = read();
    return {on: r.on, host: r.host, port: r.port, everyMin: r.every, token: r.token || null};
  }
  async function store() {
    const el = document.querySelector('[data-draw="dedset"]');
    setCfg(await app.invoke('ded_set', {args: args()}));
    el.querySelector('input[type=password]').value = '';   // Token nicht in der Oberfläche halten
  }
  async function act(fn) {
    ui.busy = true;
    ui.msg = '';
    dash.draw('dedset');
    try { await fn(); } catch (e) { ui.msg = errText(e); ui.bad = true; if (e && e.kind === 'cert') ui.bad = true; }
    ui.busy = false;
    dash.draw('dedset');
  }
  async function testConn() {
    await store();
    ui.server = null;
    if (!cfg.host) throw {message: 'Bitte die Adresse des Servers eintragen.'};
    if (!cfg.fingerprint) {
      const p = await app.invoke('ded_probe');
      ui.pending = p.fingerprint;
      ui.msg = 'Noch kein Zertifikat bestätigt.';
      ui.bad = false;
      return;
    }
    try {
      const r = await app.invoke('ded_test');
      ui.server = r.server;
      ui.msg = 'Verbindung steht, Token mit Admin-Rechten ok' + (r.health === 'slow' ? ' (Server langsam)' : '') + '. ' + r.sessions + ' Spielstände' + (r.newest ? ', neuester: ' + r.newest.name : '') + '.';
      ui.bad = false;
    } catch (e) {
      if (e && e.kind === 'cert') {
        // geänderten Fingerprint zeigen; vertrauen nur auf ausdrücklichen Klick
        try { const p = await app.invoke('ded_probe'); ui.pending = p.fingerprint; } catch (e2) { /* Meldung unten */ }
      }
      throw e;
    }
  }

  if (!app.desktop) {
    // Browser-Version: nicht möglich (fremde Server sind dort gesperrt); der Abschnitt ist per .gw-desk ausgeblendet
    return;
  }
  if (T && T.event) T.event.listen('ded-status', (e) => {
    status = e.payload || status;
    if (status.state === 'error' && status.kind === 'cert' && !certToast) {
      certToast = true;
      if (app.toast) app.toast('Dedicated Server: Zertifikat hat sich geändert. Verbindung verweigert.');
    }
    if (status.state !== 'error') certToast = false;
    dash.draw('dedset');
  });
  reload();
})();
