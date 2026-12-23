"""Zahlen passen über alle Tabs zusammen: Strom, Brennstoff, Warnungen, Lager-Suche, Listen, Sammel-Route. Prüft auch Spielstände aus älteren Versionen ohne die neuen Datensätze."""
import json, os, sys
BASE = os.environ.get('GW_TEST_URL', 'http://127.0.0.1:8765')
from playwright.sync_api import sync_playwright
fails, errs = [], []
def check(name, ok, info=''):
    print(('ok   ' if ok else 'FAIL ') + name, '' if ok else info)
    if not ok: fails.append(name)
with sync_playwright() as p:
    b = p.chromium.launch(); c = b.new_context(viewport={'width': 1440, 'height': 900}, reduced_motion='reduce', timezone_id='Europe/Vienna'); pg = c.new_page(); ev = pg.evaluate
    pg.on('pageerror', lambda e: errs.append(str(e))); pg.add_init_script("localStorage.setItem('gw-tour-v1', '{\"done\":true}'); localStorage.setItem('gw-neu-v1', '99.0.0')")
    READY = "() => window.gwNav && !document.documentElement.classList.contains('gw-startet') && document.querySelector('.gw-risk')"
    show = lambda i: (ev("(i) => gwNav.show(i)", i), pg.wait_for_timeout(700)); txt = lambda s: pg.inner_text(s)
    pg.goto(BASE + '/index.html'); pg.wait_for_function(READY, timeout=20000)
    D = lambda k: ev("(k) => dash.data(k).data", k); ov = {r['key']: r['value'] for r in D('overview')}; de = lambda v: f'{v:,.1f}'.replace(',', '_').replace('.', ',').replace('_', '.').removesuffix(',0')
    check('Übersicht zeigt Leistung am Netz', de(ov['gridGW']) in txt('#k-kap .val') and de(ov['gridMax']) in txt('#k-verbr .ctx'), txt('#k-kap')); check('Speicherzeit in Ortszeit', 'UTC' not in txt('#uebersicht'))
    risk = ev("() => gwRisks()"); short = [f for f in D('fuels') if f['net'] < f['need'] * .02]; check('Brennstoff ohne Reserve wird gemeldet, sonst nicht', all(any(r['title'].startswith(f['item'] + ' ') and 'Kraftwerke' in r['title'] for r in risk) for f in short) and sum('für die Kraftwerke' in r['title'] for r in risk) == len(short), risk)
    late = [x['item'] for x in D('balance') if not x['raw'] and x['net'] <= -.5 and ev("(i) => gwGeradeGenug(i)", x['itemId'])]; check('nur bei Volllast knapp ist nie kritisch', all(r['lvl'] == 'info' for r in risk for n in late if r['title'].startswith(n + ' reicht') or r['title'].startswith(n + ':')), risk)
    wait = {i for x in D('production') if x['idle'] for i in x['missingIds'].split(',') if i}; check('wartet eine Maschine darauf, gilt es nicht als genug', not any(ev("(i) => gwGeradeGenug(i)", i) for i in wait))
    show('logistik'); h = ev("() => [...document.querySelectorAll('.gw-stops li')].map((e) => e.offsetHeight)"); check('Sammel-Route: alle Stopps lesbar', len(h) == 10 and max(h) < 90, h)
    show('lager'); n = pg.locator('[data-draw=storage] svg text.bv').count(); pg.click('#gw-more-storage'); pg.wait_for_timeout(200); check('Lager: alle zeigen', n == 20 and pg.locator('[data-draw=storage] svg text.bv').count() == len(D('storage'))); pg.fill('#gw-stock-q', 'iron'); pg.wait_for_timeout(200); check('Lager: Suche', pg.locator('[data-draw=storage] svg text.bv').count() == sum('iron' in s['item'].lower() for s in D('storage')) and ev("() => document.activeElement.id") == 'gw-stock-q'); pg.fill('#gw-stock-q', 'xyzq'); pg.wait_for_timeout(200); check('Lager: nichts gefunden', 'nichts im Lager' in txt('[data-draw=storage]')); pg.fill('#gw-stock-q', '')
    show('bilanz'); q = '[data-draw=net][data-sign=pos]'; q = q if pg.locator(q).count() else '#bilanz [data-draw=net]:not([data-sign=neg])'; pg.click('#gw-more-net'); pg.wait_for_timeout(300); check('Überschüsse: alle zeigen', pg.locator(q + ' svg text.bv').count() == sum(not x['raw'] and x['net'] >= .5 for x in D('balance')))
    show('fortschritt'); check('Meilensteine und Festplatten als Tabelle', pg.is_visible('#fortschritt [data-source=milestones] thead') and pg.is_visible('#fortschritt [data-source=harddrives] thead'))
    # älterer Datenstand ohne fuels/grids/gridGW
    def alt(route):
        r = route.fetch(); d = r.json(); x = d['datasets']; x.pop('fuels', None); x.pop('grids', None); x['overview'] = [o for o in x['overview'] if o['key'] not in ('gridGW', 'gridMax')]
        for q in x['power']: q.pop('off', None); q.pop('offMW', None)
        route.fulfill(response=r, body=json.dumps(d))
    for f in ('dev-data.json', 'spielstand.json'): pg.route('**/' + f + '*', alt)
    pg.goto(BASE + '/index.html?alt=1#uebersicht'); pg.wait_for_function(READY, timeout=20000); check('ältere Daten: Kapazität statt Strich', de(ov['capGW']) in txt('#k-kap .val'), txt('#k-kap'))
    for i in ev("() => [...document.querySelectorAll('a[data-nav]')].map((a) => a.dataset.nav)"): show(i)
    check('ältere Daten: kein NaN', ev("() => !/NaN|undefined/.test(document.querySelector('main').textContent)")); b.close()
check('keine JS-Fehler', not errs, errs[:3])
print('FEHLER:', fails) if fails else print('alles ok'); sys.exit(bool(fails))
