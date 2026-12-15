"""Statistik: Verlauf (Diagramme, Zeitraum, Tastatur, Waren) und Vergleich zweier Stände, plus Etagen-Filter und Inselnamen auf der Karte.
Der Verlauf wird aus dem Datensatz `history` der dev-data.json zu 14 Ständen hochgerechnet (nur im Test). Bilder nach $GW_TEST_OUT bzw. Temp-Ordner (st*.png)"""
import copy, json, os, random, sys, tempfile, time
BASE = os.environ.get('GW_TEST_URL', 'http://127.0.0.1:8765')
OUT = os.environ.get('GW_TEST_OUT') or tempfile.gettempdir()
from playwright.sync_api import sync_playwright

theme = sys.argv[1] if len(sys.argv) > 1 else 'light'
here = os.path.dirname(os.path.abspath(__file__))
d = json.load(open(os.path.join(here, '..', '..', 'ui', 'dev-data.json'), encoding='utf-8'))
hist = d['datasets'].get('history') or []
if len(hist) >= 2:
    h1, h2 = hist[0], hist[-1]
    random.seed(3)
    N, many = 14, []
    for k in range(N):
        t = k / (N - 1)
        s = copy.deepcopy(h2 if k == N - 1 else h1)
        s['playSeconds'] = int(h1['playSeconds'] * 0.7 + (h2['playSeconds'] - h1['playSeconds'] * 0.7) * t)
        s['savedMs'] = h2['savedMs'] - (N - 1 - k) * 3600_000 * 7
        if k != N - 1:
            for m, b in h2['metrics'].items():
                a = h1['metrics'].get(m)
                if a is not None:
                    s['metrics'][m] = round((a * 0.6 + (b - a * 0.6) * t ** 1.3) * (1 + random.uniform(-.03, .03)), 1)
        many.append(s)
    d['datasets']['history'] = many
body = json.dumps(d)
out = {}
with sync_playwright() as p:
    b = p.chromium.launch()
    pg = b.new_page(viewport={'width': 1440, 'height': 950}, color_scheme=theme)
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.on('console', lambda m: m.type == 'error' and errs.append(m.text))
    pg.route('**/dev-data.json', lambda r: r.fulfill(status=200, content_type='application/json', body=body))
    pg.goto(BASE + '/index.html#verlauf')
    pg.evaluate("localStorage.clear(); localStorage.setItem('gw-tour-v1', '{\"done\":true}'); localStorage.setItem('gw-neu-v1', '9.9.9')"); pg.reload()
    pg.wait_for_selector('.gw-vl-card svg', timeout=20000); time.sleep(0.5)
    out['diagramme'] = pg.evaluate("[...document.querySelectorAll('.gw-vl-card h4')].map(h => h.textContent)")
    out['zeitraum'] = pg.evaluate("[...document.querySelectorAll('.gw-vl-seg button')].map(b => b.textContent)")
    pg.screenshot(path=os.path.join(OUT, 'st1_verlauf.png'))
    bb = pg.locator('.gw-vl-card svg').nth(0).bounding_box()
    pg.mouse.move(bb['x'] + bb['width'] * 0.5, bb['y'] + 60); time.sleep(0.2)
    out['tooltip'] = pg.evaluate("[...document.querySelectorAll('.gw-vl-plot .tip')].filter(t => !t.hidden).map(t => t.innerText.split('\\n')[0])")
    out['fadenkreuzAlle'] = pg.evaluate("[...document.querySelectorAll('.gw-vl-hov')].filter(g => g.style.display !== 'none').length")
    pg.mouse.move(5, 5)
    pg.focus('.gw-vl-card svg'); pg.keyboard.press('ArrowLeft'); time.sleep(0.2)
    out['tastatur'] = pg.evaluate("[...document.querySelectorAll('.gw-vl-plot .tip')].filter(t => !t.hidden).length")
    if out['zeitraum']:
        pg.click('.gw-vl-seg button >> nth=1'); time.sleep(0.4)
        out['kopf'] = pg.evaluate("document.querySelector('.gw-vl-top .note').textContent")
    pg.select_option('.gw-vl-pick select', index=1); time.sleep(0.4)
    out['waren'] = pg.evaluate("[...document.querySelectorAll('.gw-vl-chip')].length")
    pg.evaluate("gwNav.show('vergleich')"); time.sleep(0.6)
    out['vergleich'] = pg.evaluate("[...document.querySelectorAll('#vergleich table')].map(t => t.tBodies[0].rows.length)")
    pg.click('#vergleich button:has-text("tauschen")'); time.sleep(0.3)
    out['getauscht'] = pg.evaluate("document.querySelector('#vergleich .gw-vg-bar + .note').textContent")
    pg.screenshot(path=os.path.join(OUT, 'st2_vergleich.png'))
    # Karte: Etagen und Inselnamen
    pg.evaluate("gwNav.show('karte')")
    pg.wait_for_function("() => window.gwMainMap && gwMainMap.W", timeout=20000); time.sleep(0.4)
    pg.evaluate("document.getElementById('karte-svg').scrollIntoView({block: 'center'})")
    pg.evaluate("() => { const I = dash.data('islands').data[0]; gwMainMap.fit([I.x - I.r * 0.5, I.x + I.r * 0.5, I.y - I.r * 0.5, I.y + I.r * 0.5], 0.9, true); }"); time.sleep(0.8)
    out['etagen'] = pg.evaluate("(gwMainMap.floors || []).length")
    if out['etagen'] >= 2:
        pg.click('.gw-floors button.f >> nth=0'); time.sleep(0.4)
        out['etageGewaehlt'] = pg.evaluate("gwMainMap.zf")
        pg.screenshot(path=os.path.join(OUT, 'st3_etage.png'))
        pg.keyboard.press('PageDown'); time.sleep(0.3)
        out['bildAb'] = pg.evaluate("gwMainMap.zf")
        pg.click('.gw-floors .all'); time.sleep(0.3)
        out['alle'] = pg.evaluate("gwMainMap.zf")
    pg.evaluate("() => { const I = dash.data('islands').data[0]; gwIsles.set(I, 'Testwerk'); }"); time.sleep(0.3)
    out['inselname'] = pg.evaluate("gwIsles.label(dash.data('islands').data[0])")
    out['errs'] = errs
    b.close()
print(json.dumps(out, ensure_ascii=False, indent=1))
