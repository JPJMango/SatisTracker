"""Bilder für Waren und Gebäude: eigene Zeichnung überall, mit hinterlegtem Ordner die Spiel-Icons im selben Rahmen. Nutzt erzeugte Platzhalter, keine Spielgrafiken. Bilder ic_*.png nach $GW_TEST_OUT."""
import base64, os, struct, sys, tempfile, zlib
BASE = os.environ.get('GW_TEST_URL', 'http://127.0.0.1:8765'); OUT = os.environ.get('GW_TEST_OUT') or tempfile.gettempdir()
from playwright.sync_api import sync_playwright
fails, errs = [], []
def check(name, ok, info=''):
    print(('ok   ' if ok else 'FAIL ') + name, '' if ok else info)
    if not ok: fails.append(name)
def png(r, g, b, n=128):
    raw = b''.join(b'\0' + b''.join(bytes((r, g, b, 255 if (x - n / 2) ** 2 + (y - n / 2) ** 2 < (n * .45) ** 2 else 0)) for x in range(n)) for y in range(n)); c = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d))
    return b'\x89PNG\r\n\x1a\n' + c(b'IHDR', struct.pack('>IIBBBBB', n, n, 8, 6, 0, 0, 0)) + c(b'IDAT', zlib.compress(raw)) + c(b'IEND', b'')
RED, BLUE = png(220, 40, 40), png(40, 80, 220)
FILES = {'Desc_IronIngot_C.png': RED, 'Desc_Wire_C_256.png': RED, 'desc-cable-c.png': RED, 'Iron Plate.png': RED, 'unter/Steel Beam.png': RED, 'IconDesc_Motor_256.png': RED, 'Fuel.png': RED, 'SmelterMk1.png': RED, 'High-Speed Connector_64.png': RED, 'Desc_Rotor_C.png': b'kein bild', 'liesmich.txt': b'x', 'Fremd.png': BLUE}
WANT = {'Desc_IronIngot_C', 'Desc_Wire_C', 'Desc_Cable_C', 'Desc_IronPlate_C', 'Desc_SteelPlate_C', 'Desc_Motor_C', 'Desc_LiquidFuel_C', 'Desc_SmelterMk1_C', 'Desc_HighSpeedConnector_C'}
INIT = "localStorage.setItem('gw-tour-v1', '{\"done\":true}'); localStorage.setItem('gw-neu-v1', '99.0.0');"
READY = "() => window.dash && dash.data('wiki').status === 'ok' && dash.data('plan').status === 'ok' && !document.documentElement.classList.contains('gw-startet')"
# Lage aller Texte und Kästen: muss mit und ohne Spiel-Icons gleich sein
LAGE = "() => [...document.querySelectorAll('.gw-sec:not([hidden]) :is(td, th, h3, button, p, .gw-pv-ic, .gw-bild, .gw-pk-nd, .gw-wl)')].map((e) => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map((v) => Math.round(v)).join(); }).join('|')"
TABS = ('engpaesse', 'lager', 'fortschritt', 'logistik', 'alternativrezepte', 'planer', 'wiki', 'stromplaner')
with sync_playwright() as p, tempfile.TemporaryDirectory() as tmp:
    for n, d in FILES.items(): q = os.path.join(tmp, n); os.makedirs(os.path.dirname(q), exist_ok=True); open(q, 'wb').write(d)
    b = p.chromium.launch(); c = b.new_context(viewport={'width': 1440, 'height': 1000}, reduced_motion='reduce'); pg = c.new_page(); ev = pg.evaluate
    pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: m.type == 'error' and errs.append(m.text)); pg.add_init_script(INIT); pg.goto(BASE + '/index.html#einstellungen'); pg.wait_for_function(READY, timeout=20000); pg.wait_for_timeout(500)
    def lagen():
        o = {}
        for t in TABS: ev("(t) => gwNav.show(t)", t); pg.wait_for_timeout(450); ev("() => scrollTo(0, 0)"); o[t] = ev(LAGE)
        return o
    lagen(); pg.wait_for_timeout(500); vor = lagen(); ev("() => gwNav.show('engpaesse')"); pg.wait_for_timeout(300); check('ohne Ordner: Zeichnungen in Listen', pg.locator('#engpaesse td .gw-bild .gw-sym').count() > 5 and pg.locator('img.gw-echt').count() == 0)
    check('kein Bild mitten im Fließtext', pg.locator('.gw-fl > .gw-bild').count() == 0 and pg.locator('#engpaesse .gw-fl').count() > 0)
    ev("() => gwNav.show('einstellungen')"); pg.wait_for_timeout(200); check('Einstellungen sagen, was gilt', 'eigene Zeichnungen' in pg.inner_text('#icons-einst .gw-livestatus') and not pg.is_visible('#gw-ic-weg'))
    pg.set_input_files('#gw-ic-file', tmp); pg.wait_for_function("() => /gefunden/.test(document.querySelector('#icons-einst .gw-livestatus').textContent)", timeout=15000); got = set(ev("() => dash.data('wiki').data[0].items.concat(dash.data('wiki').data[0].buildings).filter((e) => gwIcon(e.id)).map((e) => e.id)"))
    check('Dateien richtig zugeordnet (Klasse, Name, Größe am Ende, Unterordner)', got == WANT, (got - WANT, WANT - got)); check('Anzahl steht da', pg.inner_text('#icons-einst .gw-livestatus').startswith(f'{len(WANT)} von 274'), pg.inner_text('#icons-einst .gw-livestatus'))
    pg.click('.gw-ic-fehlt summary'); pg.wait_for_timeout(400); check('Liste der fehlenden', pg.locator('.gw-ic-liste > div').count() == 274 - len(WANT) and 'Desc_Rotor_C.png' in pg.inner_text('.gw-ic-liste')); pg.locator('#icons-einst').scroll_into_view_if_needed(); pg.screenshot(path=os.path.join(OUT, 'ic_einstellungen.png')); pg.click('.gw-ic-fehlt summary')
    pg.wait_for_timeout(400); nach = lagen(); check('Layout mit und ohne Spiel-Icons gleich', vor == nach, [t for t in TABS if vor[t] != nach[t]])
    ev("() => gwNav.show('wiki')"); ev("() => gwWiki.open('Desc_IronIngot_C')"); pg.wait_for_timeout(300); vis = lambda s: ev("(s) => { const b = document.querySelector(s); return [getComputedStyle(b.querySelector('.gw-sym')).visibility, b.querySelector('img') ? getComputedStyle(b.querySelector('img')).opacity : null]; }", s)
    check('Spiel-Icon da: Zeichnung weg', vis('.gw-wtitle .gw-bild') == ['hidden', '1'], vis('.gw-wtitle .gw-bild')); ev("() => gwWiki.open('Desc_Rotor_C')"); pg.wait_for_timeout(200); check('kaputte Datei: Zeichnung bleibt', vis('.gw-wtitle .gw-bild') == ['visible', None])
    ev("() => gwNav.show('planer')")
    for v in ('karten', 'fluss', 'alt', 'kompakt'):
        pg.locator(f'.gw-pv-radio[value={v}]').evaluate('e => e.click()'); pg.wait_for_timeout(800); q = ev("() => [document.querySelectorAll('#planer :is(.echt)').length, document.querySelectorAll('#planer :is([data-bild], .gw-pv-sph):not(.echt)').length]"); check(f'Planer {v}: echte und gezeichnete gemischt', q[0] > 0 and q[1] > 0, q)
        ev("(v) => { const e = document.querySelector(v === 'alt' ? '#plan-grafik' : '.gw-pk-g, .gw-pv-stage, .gw-pv-cols'); if (e) e.scrollIntoView({block: 'center'}); }", v); pg.wait_for_timeout(200); pg.screenshot(path=os.path.join(OUT, f'ic_{v}.png'))
    pg.reload(); pg.wait_for_function(READY, timeout=20000); pg.wait_for_function("() => gwIcon('Desc_Wire_C') !== ''", timeout=4000); check('bleibt nach dem Neuladen', len(ev("() => gwIcon('Desc_Wire_C')")) < 20000)
    ev("() => gwNav.show('einstellungen')"); pg.wait_for_timeout(300); pg.click('#gw-ic-on'); pg.wait_for_timeout(300); check('ausschalten: überall Zeichnungen', pg.locator('img.gw-echt').count() == 1 * 0 and ev("() => gwIcon('Desc_Wire_C')") == ''); pg.click('#gw-ic-on'); pg.wait_for_timeout(300); check('wieder an', ev("() => gwIcon('Desc_Wire_C')") != '')
    pg.click('#gw-ic-weg'); pg.wait_for_timeout(400); check('entfernen', ev("() => gwIcon('Desc_Wire_C')") == '' and pg.locator('.gw-ic-probe img').count() == 0); pg.reload(); pg.wait_for_function(READY, timeout=20000); pg.wait_for_timeout(500); check('bleibt entfernt', ev("() => gwIcon('Desc_Wire_C')") == '')
    c.close()
    # Desktop-App: Ordner über die App, Bilder über gwicon
    TAURI = """window.__TAURI__ = {core: {convertFileSrc: (id, s) => '""" + BASE + """/__' + s + '/' + encodeURIComponent(id), invoke: async (c, a) => {
      if (c === 'list_saves') return [{path: 'x.sav', folder: '', session: 'S', name: 'n', savedMs: 1, modifiedMs: 1, playSeconds: 1, size: 1}]; if (c === 'read_save') return (await fetch('dev-data.json')).text(); if (c === 'app_info') return {version: '99.0.0', roots: []};
      if (c === 'icons_set') return a.dir ? {dir: a.dir, auto: false, count: 4, names: ['desc_ironingot_c', 'steel_beam', 'high_speed_connector', 'desc_wire_c'], found: []} : {dir: null, auto: true, count: 0, names: [], found: []}; return null; }},
      dialog: {open: async () => 'D:\\\\Icons'}, event: {listen: async () => () => {}, emit: async () => {}}};"""
    c = b.new_context(viewport={'width': 1440, 'height': 1000}, reduced_motion='reduce'); pg = c.new_page(); ev = pg.evaluate; req = []; pg.on('pageerror', lambda e: errs.append(str(e))); pg.add_init_script(TAURI + INIT)
    def serve(r): n = r.request.url.split('/')[-1]; req.append(n); r.fulfill(status=404) if n == 'desc_wire_c' else r.fulfill(body=RED, content_type='image/png')
    pg.route('**/__gwicon/*', serve); pg.goto(BASE + '/index.html#einstellungen'); pg.wait_for_function(READY, timeout=20000); pg.wait_for_timeout(500); check('App ohne Ordner: Zeichnungen, keine Anfragen', not req and 'eigene Zeichnungen' in pg.inner_text('#icons-einst .gw-livestatus'))
    pg.click('#gw-ic-pick'); pg.wait_for_function("() => /von 274/.test(document.querySelector('#icons-einst .gw-livestatus').textContent)", timeout=5000); check('App: Ordner gewählt', 'D:\\Icons' in pg.inner_text('#icons-einst .gw-livestatus'), pg.inner_text('#icons-einst .gw-livestatus'))
    ev("() => gwNav.show('wiki')"); ev("() => gwWiki.open('Desc_SteelPlate_C')"); pg.wait_for_timeout(400); check('App: Bild unter dem Dateinamen angefragt', 'steel_beam' in req and ev("() => document.querySelector('.gw-wtitle .gw-bild').classList.contains('echt')"), req[:6]); check('App: nur vorhandene angefragt', set(req) <= {'desc_ironingot_c', 'steel_beam', 'high_speed_connector', 'desc_wire_c'}, set(req)); k = req.count('desc_wire_c'); ev("() => gwWiki.open('Desc_Wire_C')"); pg.wait_for_timeout(300); check('App: Ladefehler fällt auf die Zeichnung zurück', ev("() => { const b = document.querySelector('.gw-wtitle .gw-bild'); return !b.classList.contains('echt') && !b.querySelector('img') && !!b.querySelector('.gw-sym'); }")); check('fürs Overlay: abweichende Namen', ev("() => gwIconMap()").get('Desc_SteelPlate_C') == 'steel_beam')
    # Overlay: Zeichnung ohne, Bild mit Icons
    pg = c.new_page(); pg.on('pageerror', lambda e: errs.append('overlay ' + str(e))); pg.goto(BASE + '/overlay.html'); pg.wait_for_timeout(500); check('Overlay lädt mit Zeichnungen', pg.evaluate("() => !!window.gwSym && !!gwSym.el('Desc_Wire_C')"))
    b.close()
check('keine JS-Fehler', not errs, errs[:3])
print('FEHLER:', fails) if fails else print('alles ok'); sys.exit(bool(fails))
