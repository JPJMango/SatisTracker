"""Bahnhöfe auf der Karte: Ebene an/aus (gemerkt, Gruppen-Häkchen, Vorlagen), Name am Symbol und im Tooltip, Schalter auf den kleinen
Karten (Logistik), ältere Daten ohne Bahnhöfe, hell und dunkel. Bilder nach $GW_TEST_OUT bzw. Temp-Ordner (bf_*.png)."""
import json, os, tempfile
BASE = os.environ.get('GW_TEST_URL', 'http://127.0.0.1:8765')
OUT = os.environ.get('GW_TEST_OUT') or tempfile.gettempdir()
from playwright.sync_api import sync_playwright
fails, errs = [], []
def check(name, ok, info=''):
    print(('ok   ' if ok else 'FAIL ') + name, '' if ok else info)
    if not ok: fails.append(name)
CB = "#karte .gw-layer[value=station]"
LAUT = "() => window.gwMainMap && gwMainMap.P && gwMainMap.W"
def start(pg, tab='karte', theme='light', view='karte'):
    pg.goto(BASE + '/index.html#' + tab)
    pg.evaluate("([t, v]) => { localStorage.clear(); localStorage.setItem('gw-tour-v1', '{\"done\":true}'); localStorage.setItem('gw-neu-v1', '99.0.0'); localStorage.setItem('gw-karte-v1', JSON.stringify({v, open: 'wege'})); localStorage.setItem('gw-personal-v1', JSON.stringify({look: {theme: t}})); }", [theme, view])
    pg.reload()
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1440, 'height': 900})
    pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: m.type == 'error' and errs.append(m.text))
    ev = pg.evaluate; start(pg); pg.wait_for_function(LAUT, timeout=20000); pg.wait_for_timeout(700)
    L = ev("() => dash.data('mappoints').data.filter((p) => p.cat === 'station')")
    check('Spielstand hat Bahnhöfe mit Namen', len(L) > 0 and all(x['label'].startswith('Bahnhof') for x in L), L[:2]); print('     ', len(L), 'Bahnhöfe')
    check('Ebene ist anfangs an', ev("() => gwMainMap.on.has('station')"))
    # Farbe des Schilds in der Bildmitte; ein Bahnhof mit etwas Abstand zu den anderen
    s = max(L, key=lambda a: min([((a['x'] - c['x']) ** 2 + (a['y'] - c['y']) ** 2) ** .5 for c in L if c is not a] or [0]))
    PIX = "(s) => { const st = gwMainMap, [x, y] = st.toScreen(s.x, s.y), k = st.dpr || 1, d = st.canvas.getContext('2d').getImageData(Math.round(x * k), Math.round(y * k), 1, 1).data, c = d3.rgb(gwColor('station')); return Math.abs(d[0] - c.r) + Math.abs(d[1] - c.g) + Math.abs(d[2] - c.b) < 12; }"
    ev("(s) => gwMainMap.fit([s.x - 150, s.x + 150, s.y - 150, s.y + 150], 0.9, true, true)", s); pg.mouse.move(5, 5); pg.wait_for_timeout(600)
    check('Schild steht an der richtigen Stelle', ev(PIX, s)); pg.screenshot(path=OUT + '/bf_nah.png')
    xy = ev("(s) => { const [x, y] = gwMainMap.toScreen(s.x, s.y), r = gwMainMap.canvas.getBoundingClientRect(); return [r.left + x, r.top + y]; }", s); pg.mouse.move(xy[0] + 30, xy[1] + 30); pg.mouse.move(*xy); pg.wait_for_timeout(250)
    check('Tooltip nennt den Namen', s['label'] in pg.locator('#karte-svg').inner_text(), pg.locator('#karte-svg').inner_text()[:200]); pg.mouse.move(5, 5)
    pg.locator(CB).click(); pg.wait_for_timeout(500); check('ausgeschaltet: Schild weg', not ev(PIX, s) and not ev("() => gwMainMap.on.has('station')"))
    pg.reload(); pg.wait_for_function(LAUT, timeout=20000); pg.wait_for_timeout(500); check('aus bleibt aus nach Neuladen', not ev("() => gwMainMap.on.has('station')"))
    # Auge der Gruppe „Wege“ (alles aus, wieder an), Vorlage „Logistik“ zeigt sie
    ev("() => document.querySelector('#karte .gw-mv-lay[data-id=wege] .gw-mv-eye').click()"); ev("() => document.querySelector('#karte [data-preset=logistik]').click()"); pg.wait_for_timeout(300); check('Vorlage „Logistik“ zeigt Bahnhöfe', ev("() => gwMainMap.on.has('station') && document.querySelector('#karte [data-preset=logistik]').getAttribute('aria-pressed') === 'true'"))
    ev("() => document.querySelector('#karte [data-preset=erkunden]').click()"); check('Vorlage „Erkunden“ ohne Bahnhöfe', not ev("() => gwMainMap.on.has('station')"))
    # Logistik: kleine Karten mit gemeinsamem Schalter
    ev("() => gwNav.show('logistik')"); pg.wait_for_timeout(900); n = pg.locator('#logistik .gw-bhfan:visible').count(); check('beide kleinen Karten haben den Schalter', n == 2, n)
    pg.locator('#logistik .gw-bhfan').first.scroll_into_view_if_needed(); pg.screenshot(path=OUT + '/bf_klein.png')
    vorher = ev("() => document.querySelector('[data-draw=transmap] canvas').toDataURL()"); pg.locator('#logistik .gw-bhfan').first.click(); pg.wait_for_timeout(500)
    check('Schalter gilt für beide', ev("() => [...document.querySelectorAll('#logistik .gw-bhfan input')].every((c) => !c.checked)")); check('Karte ändert sich', ev("() => document.querySelector('[data-draw=transmap] canvas').toDataURL()") != vorher)
    pg.reload(); pg.wait_for_timeout(1500); check('gemerkt nach Neuladen', ev("() => JSON.parse(localStorage.getItem('gw-bahnhof-v1')).klein === false && !document.querySelector('#logistik .gw-bhfan input').checked"))
    start(pg, theme='dark', view='ueberblick'); pg.wait_for_function(LAUT, timeout=20000); pg.wait_for_timeout(900); pg.screenshot(path=OUT + '/bf_dunkel.png')
    check('keine JS-Fehler', not errs, errs[:3])
    # Daten ohne Bahnhöfe
    d = json.loads(open(os.path.join(os.path.dirname(__file__), '../../ui/dev-data.json'), encoding='utf8').read()); d['datasets']['mappoints'] = [x for x in d['datasets']['mappoints'] if x['cat'] != 'station']
    pg.route('**/dev-data.json', lambda r: r.fulfill(status=200, body=json.dumps(d))); start(pg, tab='logistik'); pg.wait_for_timeout(1500); check('ohne Bahnhöfe: kein Schalter, kein Fehler', pg.locator('#logistik .gw-bhfan:visible').count() == 0 and not errs, errs[:3])
    b.close()
print('FEHLER: ' + ', '.join(fails) if fails else 'alles ok'); raise SystemExit(1 if fails else 0)
