#!/usr/bin/env python3
# Bewegung (bewegung.js): Aufklappen gleitet, Werte zählen nach neuem Spielstand und im Planer hoch und leuchten kurz auf,
# Balken wachsen vom alten Wert aus; nichts davon beim ersten Zeigen; alles aus bei „Bewegung reduzieren“ und bei „Bewegung: wenig“.
# Start: python3 bewegung.py   (Server mit ui/ und ui/dev-data.json muss laufen, siehe README)
import json, os, tempfile, time
from playwright.sync_api import sync_playwright
BASE = os.environ.get('GW_TEST_URL', 'http://127.0.0.1:8765')
OUT = os.environ.get('GW_TEST_OUT', tempfile.gettempdir())
bad = []


def check(name, ok, info=''):
    print('ok   ' if ok else 'FEHLT', name, info if not ok else '')
    if not ok:
        bad.append(name)


def run(b, mode):
    """mode: normal | system (prefers-reduced-motion) | wenig (Einstellung)"""
    pg = b.new_page(viewport={'width': 1440, 'height': 900}, reduced_motion='reduce' if mode == 'system' else 'no-preference')
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    calls = {'n': 0}

    # zweiter Abruf von dev-data.json: „neuer Spielstand“ mit einer Stunde mehr Spielzeit und mehr Eisenerz-Bedarf
    def data(route):
        calls['n'] += 1
        d = json.loads(route.fetch().text())
        if calls['n'] > 1:
            D = d['datasets']
            for r in D['overview']:
                if r['key'] == 'playHours':
                    r['value'] = round(r['value'] + 1, 1)
            for r in D['balance']:
                if r['itemId'] == 'Desc_OreIron_C':
                    r['consumed'] = r['consumed'] * 1.5
        route.fulfill(body=json.dumps(d), content_type='application/json')
    pg.route('**/dev-data.json', data)
    look = '{"v":1,"look":{"motion":"calm"}}' if mode == 'wenig' else '{}'
    pg.add_init_script("localStorage.setItem('gw-tour-v1', '{\"done\":true}'); localStorage.setItem('gw-neu-v1', '9.9.9');"
                       f"localStorage.setItem('gw-personal-v1', '{look}')")
    pg.goto(BASE + '/index.html')
    pg.wait_for_function("() => window.gwNav && dash.data('overview').status === 'ok'", timeout=20000)
    time.sleep(0.5)
    ev = pg.evaluate
    still = mode != 'normal'
    tag = mode + ':'
    check(tag + ' beim ersten Zeigen leuchtet nichts', ev("document.querySelectorAll('.gw-chg').length") == 0)

    # ---- Aufklappen ----
    ev("gwNav.show('einstellungen')"); time.sleep(0.4)
    ev("document.querySelectorAll('.gw-set').forEach((d) => { d.open = false; })"); time.sleep(0.3)
    h0 = ev("document.getElementById('gw-pe-look').getBoundingClientRect().height")
    pg.click('#gw-pe-look > summary')
    time.sleep(0.09)
    hm = ev("document.getElementById('gw-pe-look').getBoundingClientRect().height")
    time.sleep(0.5)
    h1 = ev("document.getElementById('gw-pe-look').getBoundingClientRect().height")
    check(tag + ' Thema offen', ev("document.getElementById('gw-pe-look').open") and h1 > h0 + 40, [h0, h1])
    if still:
        check(tag + ' Aufklappen sofort', abs(hm - h1) < 2, [h0, hm, h1])
    else:
        check(tag + ' Aufklappen gleitet', h0 + 2 < hm < h1 - 2, [h0, hm, h1])
    pg.click('#gw-pe-look > summary')
    time.sleep(0.09)
    hc = ev("document.getElementById('gw-pe-look').getBoundingClientRect().height")
    still_open = ev("document.getElementById('gw-pe-look').open")
    time.sleep(0.5)
    check(tag + ' Thema zu und gemerkt', not ev("document.getElementById('gw-pe-look').open")
          and ev("JSON.parse(localStorage.getItem('gw-einst-v1') || '{}').look") is False, ev("localStorage.getItem('gw-einst-v1')"))
    if not still:
        check(tag + ' Zuklappen gleitet', still_open and h0 + 2 < hc < h1 - 2, [h0, hc, h1])
    pg.keyboard.press('Tab'); pg.focus('#gw-pe-look > summary'); pg.keyboard.press('Enter'); time.sleep(0.5)
    check(tag + ' Tastatur klappt auf', ev("document.getElementById('gw-pe-look').open"))

    # ---- neuer Spielstand: Werte zählen, Balken wachsen ----
    ev("gwNav.show('bilanz')"); time.sleep(0.5)
    ev("gwNav.show('uebersicht')"); time.sleep(0.4)
    before = pg.text_content('#k-zeit .val [data-draw=cell]')
    w_before = ev("(() => { const r = [...document.querySelectorAll('#rohstoffe svg g text.bl')].find((t) => t.textContent === 'Iron Ore'); return r ? +r.parentNode.querySelectorAll(':scope > rect')[1].getAttribute('width') : null; })()")
    ev("gwApp.reload()")
    pg.wait_for_function("() => document.querySelector('#k-zeit .val [data-draw=cell]').textContent !== " + json.dumps(before) + " || document.querySelector('#k-zeit .gw-chg')", timeout=5000) if not still else time.sleep(0.6)
    time.sleep(0.05)
    lit = ev("!!document.querySelector('#k-zeit .gw-chg')")
    mid = pg.text_content('#k-zeit .val [data-draw=cell]')
    time.sleep(0.7)
    after = pg.text_content('#k-zeit .val [data-draw=cell]')
    check(tag + ' neuer Wert steht da', after != before, [before, after])
    if still:
        check(tag + ' kein Aufleuchten', not lit and ev("document.querySelectorAll('.gw-chg').length") == 0)
    else:
        check(tag + ' Spielzeit leuchtet auf', lit, [before, mid, after])
    # Balken: Bilanz ist versteckt und wird beim Zeigen nachgeholt, dann wächst Iron Ore vom alten Wert aus
    ev("gwNav.show('bilanz')")
    time.sleep(0.12)
    w_mid = ev("(() => { const r = [...document.querySelectorAll('#rohstoffe svg g text.bl')].find((t) => t.textContent === 'Iron Ore'); return r ? +r.parentNode.querySelectorAll(':scope > rect')[1].getAttribute('width') : null; })()")
    time.sleep(0.6)
    w_end = ev("(() => { const r = [...document.querySelectorAll('#rohstoffe svg g text.bl')].find((t) => t.textContent === 'Iron Ore'); return r ? +r.parentNode.querySelectorAll(':scope > rect')[1].getAttribute('width') : null; })()")
    if still:
        check(tag + ' Balken sofort am Ziel', w_mid is not None and abs(w_mid - w_end) < 0.5, [w_before, w_mid, w_end])
    else:
        check(tag + ' Balken wächst', w_mid is not None and w_end is not None and w_mid < w_end - 1, [w_before, w_mid, w_end])

    # ---- Planer: Menge ändern, Kennzahl zählt ----
    ev("gwNav.show('planer')"); time.sleep(0.8)
    v0 = pg.text_content('.gw-kpis .gw-kpi-v')
    pg.fill('#planer .gw-plan-rate', '4')
    pg.dispatch_event('#planer .gw-plan-rate', 'change'); time.sleep(0.08)
    lit_p = ev("!!document.querySelector('.gw-kpis .gw-chg')")
    time.sleep(0.8)
    v1 = pg.text_content('.gw-kpis .gw-kpi-v')
    check(tag + ' Planer neue Zahl', v1 != v0, [v0, v1])
    check(tag + (' Planer ruhig' if still else ' Planer zählt hoch'), lit_p != still, lit_p)
    check(tag + ' keine JS-Fehler', not errs, errs)
    pg.screenshot(path=f'{OUT}/bewegung_{mode}.png')
    pg.close()


with sync_playwright() as p:
    b = p.chromium.launch()
    for m in ('normal', 'system', 'wenig'):
        run(b, m)
    b.close()
print('\nFEHLER:', ', '.join(bad) if bad else 'keine')
raise SystemExit(1 if bad else 0)
