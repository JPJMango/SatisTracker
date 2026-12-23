"""Tab Strom: Stand des Netzes (Verbrauch, möglich, frei, Volllast), fehlende Anschlüsse, mehrere Netze, ältere Daten. Werte passen zu den Daten und zur Reserve in Übersicht, Projekten und Stromplaner. Bilder nz_*.png nach $GW_TEST_OUT."""
import json, os, sys, tempfile, urllib.request
BASE = os.environ.get('GW_TEST_URL', 'http://127.0.0.1:8765'); OUT = os.environ.get('GW_TEST_OUT') or tempfile.gettempdir()
from playwright.sync_api import sync_playwright
fails, errs = [], []
def check(name, ok, info=''):
    print(('ok   ' if ok else 'FAIL ') + name, '' if ok else info)
    if not ok: fails.append(name)
D = json.load(urllib.request.urlopen(BASE + '/dev-data.json'))
def mw(v): import math; return f'{math.floor(v / 100 + .5) / 10:.1f}'.replace('.', ',') + ' GW' if v >= 1000 else f'{math.floor(v + .5)} MW'
with sync_playwright() as p:
    b = p.chromium.launch()
    def page(change=None, scheme='light', w=1440):
        d = json.loads(json.dumps(D)); change and change(d['datasets']); c = b.new_context(viewport={'width': w, 'height': 900}, reduced_motion='reduce', color_scheme=scheme); pg = c.new_page()
        pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: m.type == 'error' and errs.append(m.text)); pg.route('**/dev-data.json', lambda r: r.fulfill(body=json.dumps(d), content_type='application/json'))
        pg.add_init_script("localStorage.setItem('gw-tour-v1', '{\"done\":true}'); localStorage.setItem('gw-neu-v1', '99.0.0')"); pg.goto(BASE + '/index.html#strom'); pg.wait_for_function("() => window.dash && dash.data('overview').status === 'ok' && document.querySelector('#stromnetz').childElementCount", timeout=20000); pg.wait_for_timeout(300); return pg
    tiles = lambda pg: dict(pg.evaluate("() => [...document.querySelectorAll('.gw-nz-t')].map((t) => [t.querySelector('.lbl').textContent, t.querySelector('b').textContent])"))
    N = D['datasets']['grids']['nets']; s = lambda k: sum(n[k] for n in N); pg = page(); t = tiles(pg)
    check('Kacheln passen zu den Daten', t['Verbrauch'] == mw(s('usedMW')) and t['Möglich'] == mw(s('readyMW')) and t['Frei'] == mw(s('readyMW') - s('usedMW')) and t['Wenn alles läuft'] == mw(s('maxMW')), (t, N)); check('Zeitpunkt steht da', 'Uhr' in pg.inner_text('.gw-nz-when')); check('ohne Live-Daten kein Live-Block', not pg.is_visible('.gw-nz-live')); pg.screenshot(path=os.path.join(OUT, 'nz_hell.png'))
    off = sum(x.get('off', 0) for x in D['datasets']['power'])
    if off:
        a = pg.locator('.gw-nz-a.warn'); check('Kraftwerke ohne Anschluss', str(off) in a.inner_text(), a.inner_text()); a.locator('button').click(); pg.wait_for_timeout(900); check('zeigt sie auf der Karte', pg.evaluate("() => { const g = dash.data('machines').data.filter((m) => m.ng && m.gen), P = gwMainMap; return gwNav.current() === 'karte' && g.every((m) => { const [x, y] = P.toScreen(m.x, m.y); return x >= 0 && y >= 0 && x <= P.W && y <= P.H; }); }")); pg.screenshot(path=os.path.join(OUT, 'nz_karte.png'))
    r = pg.evaluate("() => { gwNav.show('uebersicht'); }"); pg.wait_for_timeout(900); r = pg.evaluate("() => document.querySelector('#uebersicht').innerText"); check('Übersicht rechnet mit dem Netz', ('Strom wird knapp' in r) == (s('maxMW') > .9 * s('capMW')), r[:300])
    for w in (800, 1920): q = page(w=w); check(f'{w} px ohne seitliches Scrollen', q.evaluate("() => document.documentElement.scrollWidth <= innerWidth")); q.context.close()
    def zwei(d): d['grids']['nets'] = [dict(id=1, gens=4, users=9, capMW=1000, readyMW=700, usedMW=650, maxMW=900, bats=2, batMWh=120.5), dict(id=2, gens=1, users=3, capMW=75, readyMW=75, usedMW=10, maxMW=200, bats=0, batMWh=0)]; d['grids']['offUsers'] = []; [x.update(off=0, offMW=0) for x in d['power']]
    q = page(zwei, 'dark'); t = tiles(q); check('zwei Netze: Summe und Tabelle', t['Verbrauch'] == '660 MW' and t['Möglich'] == '775 MW' and q.locator('.gw-nz-tab tbody tr').count() == 2 and '120,5 MWh' in t.get('Stromspeicher', ''), t); check('fehlender Brennstoff wird genannt', '300 MW fallen wegen' in q.inner_text('#stromnetz')); check('zweites Netz: Volllast rot', q.locator('.gw-nz-tab td.bad').count() == 1); q.screenshot(path=os.path.join(OUT, 'nz_zwei.png'))
    def alt(d): d.pop('grids'); d['overview'] = [x for x in d['overview'] if not x['key'].startswith('grid')]; [(x.pop('off', 0), x.pop('offMW', 0)) for x in d['power']]
    q = page(alt); t = tiles(q); check('ältere Daten: Kennzahlen statt Netze', t['Möglich'] == mw(1000 * next(x['value'] for x in D['datasets']['overview'] if x['key'] == 'capGW')) and q.locator('.gw-nz-a.warn').count() == 0, t)
    b.close()
check('keine JS-Fehler', not errs, errs[:3])
print('FEHLER:', fails) if fails else print('alles ok'); sys.exit(bool(fails))
