"""Dedicated Server in den Einstellungen: Eingabe, Token nie im Klartext zurück, Fingerprint-Bestätigung (Trust-on-first-use),
geändertes Zertifikat, Verbindung testen, Browser-Version blendet den Abschnitt aus.
Startet fakededicated/server.py (HTTPS mit selbst signiertem Zertifikat, Spielstand aus dem Spielordner) und prüft zuerst dessen Protokoll
(Token, Fehlerformat, Download). Die Tauri-Befehle ded_* werden im Browser durch eine Attrappe ersetzt, die die Antworten der Rust-Seite nachstellt
(die echte Logik prüfen die Rust-Tests in src-tauri/src/dedicated.rs).
Aufruf: python3 dedicated.py   (UI-Server wie in README.md auf Port 8765, oder GW_TEST_URL)"""
import hashlib, http.client, json, os, ssl, subprocess, sys, tempfile, time
BASE = os.environ.get('GW_TEST_URL', 'http://127.0.0.1:8765')
OUT = os.environ.get('GW_TEST_OUT') or tempfile.gettempdir()
HERE = os.path.dirname(os.path.abspath(__file__))
from playwright.sync_api import sync_playwright

PORT, TOKEN = 8443, 'TEST-TOKEN'
out, fails = {}, []


def check(name, ok, info=None):
    out[name] = info if info is not None else bool(ok)
    if not ok:
        fails.append(name)


def start_server(*extra):
    p = subprocess.Popen([sys.executable, os.path.join(HERE, 'fakededicated', 'server.py'), '--port', str(PORT), '--token', TOKEN, *extra],
                         stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    info = json.loads(p.stdout.readline())
    return p, info


def api(fp, fn, data=None, token=TOKEN):
    """Eine Anfrage mit festgelegtem Fingerprint (wie die App): (Status, Header, Körper)"""
    ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
    ctx.check_hostname = False
    ctx.verify_mode = ssl.CERT_NONE
    c = http.client.HTTPSConnection('127.0.0.1', PORT, context=ctx, timeout=10)
    c.connect()
    got = ':'.join('%02X' % b for b in hashlib.sha256(c.sock.getpeercert(True)).digest())
    if got != fp:
        raise RuntimeError('Fingerprint ' + got)
    h = {'Content-Type': 'application/json'}
    if token:
        h['Authorization'] = 'Bearer ' + token
    c.request('POST', '/api/v1', json.dumps({'function': fn, 'data': data or {}}), h)
    r = c.getresponse()
    body = r.read()
    return r.status, dict(r.getheaders()), body


SHIM = r"""
(() => {
  const S = window.__ded = {cfg: {on: false, host: '', port: 7777, everyMin: 5, fingerprint: '', tokenSet: false}, token: '', calls: [], fp: 'AA:BB', mode: 'ok', listeners: {}};
  const view = () => Object.assign({}, S.cfg, {status: {state: S.cfg.on ? 'wait' : 'off'}});
  const handlers = {
    list_saves: () => [{path: 'x.sav', folder: '', session: 'S', name: 'n', savedMs: 1, modifiedMs: 1, playSeconds: 1, size: 1}], read_save: () => fetch('dev-data.json').then((r) => r.text()), watch_save: () => null, history: () => [], app_info: () => ({version: '0.0.0', roots: []}), overlay_status: () => ({visible: false, interactive: false, shortcuts: true}),
    ded_get: () => view(),
    ded_set: (w) => {
      // wie Tauri: die Werte kommen im Argument „args“ (Rust: ded_set(…, args: SetArgs))
      if (!w || !w.args) throw 'invalid args `args` for command `ded_set`: command ded_set missing required key args';
      const a = w.args;
      if (a.token !== null && a.token !== undefined) { S.token = a.token; S.cfg.tokenSet = !!a.token; }
      let host = a.host, port = a.port;
      const m = /^([^:]+):(\d+)$/.exec(host);
      if (m) { host = m[1]; port = parseInt(m[2], 10); }   // wie split_host_port in Rust
      if (S.cfg.host !== host || S.cfg.port !== port) S.cfg.fingerprint = '';
      Object.assign(S.cfg, {on: a.on, host, port, everyMin: a.everyMin});
      return view();
    },
    ded_probe: () => ({fingerprint: S.fp, same: S.cfg.fingerprint === S.fp}),
    ded_trust: (a) => { S.cfg.fingerprint = a.fingerprint; return view(); },
    ded_test: () => {
      if (S.mode === 'cert') throw {kind: 'cert', message: 'Das Zertifikat des Servers hat sich geändert. Verbindung verweigert.'};
      if (S.mode === 'auth') throw {kind: 'auth', message: 'Der Server lehnt das Token ab. Es ist ungültig oder hat keine Admin-Rechte.'};
      return {health: 'healthy', server: {players: 2, limit: 4, tier: 5, seconds: 7200}, sessions: 3, newest: {name: 'Welt_autosave_1'}};
    },
    ded_check_now: () => null
  };
  window.__TAURI__ = {
    core: {invoke: async (cmd, a) => { S.calls.push([cmd, JSON.parse(JSON.stringify(a || {}))]); const h = handlers[cmd]; if (!h) throw 'unbekannt: ' + cmd; return h(a); }},
    event: {emit: async () => {}, listen: async (n, cb) => { (S.listeners[n] = S.listeners[n] || []).push(cb); return () => {}; }}
  };
})();
"""


def page(b, desktop):
    pg = b.new_page(viewport={'width': 1300, 'height': 1000})
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    if desktop:
        pg.add_init_script(SHIM)
    pg.goto(BASE + '/index.html#einstellungen')
    pg.evaluate("localStorage.setItem('gw-tour-v1', JSON.stringify({done: true})); localStorage.setItem('gw-neu-v1', '99')")
    pg.reload()
    return pg, errs


def main():
    # 1. Protokoll des Fake-Servers
    srv, info = start_server()
    try:
        fp = info['fingerprint']
        s, _, body = api(fp, 'HealthCheck', token=None)
        check('health ohne Token', s == 200 and json.loads(body)['data']['health'] == 'healthy')
        s, _, body = api(fp, 'EnumerateSessions', token='falsch')
        check('falsches Token 401 mit Fehlerformat', s == 401 and 'errorCode' in json.loads(body), s)
        s, _, body = api(fp, 'QueryServerState')
        check('QueryServerState', s == 200 and json.loads(body)['data']['serverGameState']['numConnectedPlayers'] == 2, s)
        s, _, body = api(fp, 'EnumerateSessions')
        sess = json.loads(body)['data']['sessions']
        heads = [h for x in sess for h in x['saveHeaders']]
        check('EnumerateSessions', s == 200 and heads and 'saveDateTime' in heads[0], len(heads))
        newest = max(heads, key=lambda h: h['saveDateTime'])
        s, hd, body = api(fp, 'DownloadSaveGame', {'SaveName': newest['saveName']})
        path = os.path.join(info['saveDir'], newest['saveName'] + '.sav')
        check('DownloadSaveGame liefert die Datei', s == 200 and 'Content-Disposition' in hd and body == open(path, 'rb').read(), len(body))
        s, _, body = api(fp, 'DownloadSaveGame', {'SaveName': 'gibt-es-nicht'})
        check('Download unbekannter Stand 404', s == 404 and json.loads(body)['errorCode'] == 'file_not_found')
    finally:
        srv.terminate()

    # 2. Oberfläche
    with sync_playwright() as p:
        b = p.chromium.launch()
        pg, errs = page(b, True)
        pg.wait_for_selector('[data-draw=dedset] input[type=password]', timeout=10000)
        d = lambda: pg.evaluate('window.__ded')
        sel = '[data-draw=dedset]'
        check('Abschnitt sichtbar', pg.is_visible(sel + ' .gw-btn'))
        pg.fill(sel + ' input[aria-label="Adresse des Dedicated Servers"]', '192.168.0.10:7788')
        pg.fill(sel + ' input[type=password]', 'GEHEIM-ABC')
        pg.check(sel + ' input[type=checkbox]')
        pg.click(sel + ' button:has-text("Speichern")')
        pg.wait_for_function("() => window.__ded.cfg.tokenSet")
        check('Adresse und Port getrennt gespeichert', d()['cfg']['host'] == '192.168.0.10' and d()['cfg']['port'] == 7788, d()['cfg'])
        check('Token ging an Rust', d()['token'] == 'GEHEIM-ABC')
        pg.wait_for_function("() => document.querySelector('[data-draw=dedset] input[type=password]').placeholder === 'gesetzt'")
        check('Tokenfeld leer, zeigt „gesetzt“', pg.input_value(sel + ' input[type=password]') == '' and True)
        html = pg.content() + json.dumps(pg.evaluate('({...localStorage})'))
        check('Token nirgends in Seite oder localStorage', 'GEHEIM-ABC' not in html)
        # erster Test: Fingerprint zeigen, noch kein ded_test
        pg.click(sel + ' button:has-text("Verbindung testen")')
        pg.wait_for_selector(sel + ' .gw-dedfpcode:visible', timeout=5000)
        check('Fingerprint wird gezeigt', pg.inner_text(sel + ' .gw-dedfpcode') == 'AA:BB')
        check('vor Bestätigung kein ded_test', not any(c[0] == 'ded_test' for c in d()['calls']))
        pg.screenshot(path=os.path.join(OUT, 'ded_fp.png'))
        pg.click(sel + ' button:has-text("Diesem Zertifikat vertrauen")')
        pg.wait_for_function("() => window.__ded.cfg.fingerprint === 'AA:BB'")
        pg.wait_for_function("() => document.querySelector('[data-draw=dedset] .gw-livestatus').textContent.includes('Verbindung steht')", timeout=5000)
        txt = pg.inner_text(sel + ' .gw-livestatus')
        check('Test meldet Erfolg und neuesten Stand', 'Welt_autosave_1' in txt and 'Admin' in txt, txt)
        check('Serverzustand angezeigt', 'Spieler 2/4' in pg.inner_text(sel) and 'Tier 5' in pg.inner_text(sel))
        check('Fingerprint-Box wieder zu', not pg.is_visible(sel + ' .gw-dedfpcode'))
        pg.screenshot(path=os.path.join(OUT, 'ded_ok.png'))
        # Zertifikat geändert
        pg.evaluate("window.__ded.mode = 'cert'; window.__ded.fp = 'CC:DD'")
        pg.click(sel + ' button:has-text("Verbindung testen")')
        pg.wait_for_selector(sel + ' .gw-dedfpcode:visible', timeout=5000)
        txt = pg.inner_text(sel + ' .gw-livestatus')
        check('Änderung gemeldet, neuer Fingerprint zur Prüfung', 'geändert' in txt and pg.inner_text(sel + ' .gw-dedfpcode') == 'CC:DD', txt)
        check('Fehlerstil', 'error' in pg.get_attribute(sel + ' .gw-livestatus', 'class'))
        check('alter Fingerprint bleibt bis zur Bestätigung', d()['cfg']['fingerprint'] == 'AA:BB')
        pg.screenshot(path=os.path.join(OUT, 'ded_changed.png'))
        pg.click(sel + ' button:has-text("Abbrechen")')
        # Token abgelehnt
        pg.evaluate("window.__ded.mode = 'auth'")
        pg.click(sel + ' button:has-text("Verbindung testen")')
        pg.wait_for_function("() => document.querySelector('[data-draw=dedset] .gw-livestatus').textContent.includes('Token')", timeout=5000)
        check('falsches Token gemeldet', True)
        # Status-Ereignis aus Rust
        pg.evaluate("window.__ded.listeners['ded-status'].forEach(f => f({payload: {state: 'error', kind: 'cert', message: 'Zertifikat geändert', atMs: Date.now()}}))")
        # Adresse ändern verwirft das bestätigte Zertifikat
        pg.fill(sel + ' input[aria-label="Adresse des Dedicated Servers"]', '10.0.0.5')
        pg.click(sel + ' button:has-text("Speichern")')
        pg.wait_for_function("() => window.__ded.cfg.host === '10.0.0.5'")
        check('neue Adresse verwirft Zertifikat', d()['cfg']['fingerprint'] == '')
        pg.click(sel + ' button:has-text("Token löschen")')
        pg.wait_for_function("() => !window.__ded.cfg.tokenSet")
        check('Token löschen', d()['token'] == '')
        check('keine JS-Fehler (Desktop)', not errs, errs)
        pg.close()

        # Suche findet den Abschnitt
        pg, errs = page(b, True)
        pg.keyboard.press('Control+k')
        pg.keyboard.type('Dedicated')
        time.sleep(0.4)
        check('Suche findet „Dedicated Server“', 'Dedicated Server' in (pg.inner_text('body')))
        pg.close()

        # Browser-Version: Abschnitt weg
        pg, errs = page(b, False)
        time.sleep(0.5)
        check('Browser-Version blendet ihn aus', not pg.is_visible('#server-einst'))
        check('keine JS-Fehler (Browser)', not errs, errs)
        b.close()
    print(json.dumps(out, ensure_ascii=False, indent=1))
    if fails:
        sys.exit('FEHLER: ' + ', '.join(fails))


main()
