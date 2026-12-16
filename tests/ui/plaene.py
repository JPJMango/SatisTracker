"""Planer: Pläne speichern, umbenennen, kopieren, löschen, öffnen; Plan-Code, Link, Export/Import, Text."""
import json, sys, time, os, tempfile
BASE = os.environ.get('GW_TEST_URL', 'http://127.0.0.1:8765')
from playwright.sync_api import sync_playwright

res, fails = {}, []
def check(name, ok, info=''):
    res[name] = ok
    if not ok: fails.append(name + ' ' + str(info))

with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, permissions=['clipboard-read', 'clipboard-write'], accept_downloads=True)
    pg = ctx.new_page()
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.on('console', lambda m: m.type == 'error' and errs.append(m.text))
    pg.goto(BASE + '/index.html#planer'); pg.evaluate("localStorage.clear(); localStorage.setItem('gw-tour-v1', '{\"done\":true}'); localStorage.setItem('gw-neu-v1', '99.0.0')"); pg.reload()
    pg.wait_for_function("() => window.dash && dash.data('recipes').status === 'ok' && document.querySelector('#plan-plaene')", timeout=20000)
    time.sleep(0.8)
    pg.evaluate("(document.querySelector('#plan-opts').hidden = false, document.querySelector('#plan-plaene').open = true)")
    params = lambda: pg.evaluate("() => dash.params()")
    status = lambda: pg.text_content('.gw-pm-status')
    def setp(d):
        pg.evaluate("(d) => { dash.setParams(d); }", d); time.sleep(0.4)
    # Speichern
    setp({'planItem': 'Desc_ModularFrameHeavy_C', 'planRate': 7, 'planMode': 'target'})
    pg.fill('.gw-pm-name', 'Rahmen A'); pg.click('.gw-pm-save'); time.sleep(0.2)
    check('speichern', pg.locator('.gw-pm-item').count() == 1 and 'Rahmen A' in pg.text_content('.gw-pm-list'))
    info = pg.text_content('.gw-pm-info')
    check('kurzinfo', 'Maschinen' in info and '/min' in info, info)
    # Umbenennen
    pg.click('.gw-pm-ren'); pg.fill('.gw-pm-list input.gw-pm-name', 'Rahmen B'); pg.keyboard.press('Enter'); time.sleep(0.2)
    check('umbenennen', 'Rahmen B' in pg.text_content('.gw-pm-list'))
    # Kopieren
    pg.click('.gw-pm-dup'); time.sleep(0.2)
    check('kopieren', pg.locator('.gw-pm-item').count() == 2 and 'Rahmen B (Kopie)' in pg.text_content('.gw-pm-list'))
    # Löschen (zweistufig)
    pg.locator('.gw-pm-del').first.click(); pg.locator('.gw-pm-del').first.click(); time.sleep(0.2)
    check('loeschen', pg.locator('.gw-pm-item').count() == 1)
    # Persistenz + Öffnen
    pg.reload(); pg.wait_for_function("() => document.querySelector('.gw-pm-item')", timeout=20000)
    check('persistent', pg.locator('.gw-pm-item').count() == 1)
    pg.evaluate("(document.querySelector('#plan-opts').hidden = false, document.querySelector('#plan-plaene').open = true)")
    saved = params()
    setp({'planItem': 'Desc_IronPlate_C', 'planRate': 30, 'planOC': True, 'planClock': 150})
    pg.click('.gw-pm-open'); time.sleep(0.5)
    q = params()
    check('oeffnen', q['planItem'] == 'Desc_ModularFrameHeavy_C' and q['planRate'] == 7 and q['planOC'] is False, q)
    # Code
    pg.evaluate("(document.querySelector('#plan-opts').hidden = false, document.querySelector('#plan-plaene').open = true)")
    setp({'planItem': 'Desc_Computer_C', 'planRate': 5, 'planSloop': 'last', 'planMore': ['Desc_IronPlate_C=10']})
    before = {k: v for k, v in params().items() if k.startswith('plan')}
    pg.click('.gw-pm-code'); time.sleep(0.3)
    code = pg.evaluate("navigator.clipboard.readText()")
    check('code_prefix', code.startswith('ST1:') and len(code) < 2000, code[:30])
    setp({'planItem': 'Desc_IronPlate_C', 'planRate': 99, 'planSloop': 'none', 'planMore': []})
    pg.fill('.gw-pm-paste', code); pg.click('.gw-pm-openbtn'); time.sleep(0.5)
    after = {k: v for k, v in params().items() if k.startswith('plan')}
    check('code_roundtrip', all(after[k] == before[k] for k in ['planItem', 'planRate', 'planSloop', 'planMore']), (before, after))
    # Kaputte Codes
    n0 = len(errs)
    for bad in ['ST1:!!!', 'ST1:abcd', 'hallo', 'ST1:' + 'A' * 30000, 'ST1:' + 'e30']:
        pg.fill('.gw-pm-paste', bad); pg.click('.gw-pm-openbtn'); time.sleep(0.15)
        check('kaputt_' + bad[:8], 'Plan' in status() or 'Code' in status() or 'lang' in status() or 'enth' in status(), status())
    check('kein_jsfehler_kaputt', len(errs) == n0, errs[n0:])
    # Unbekannte Parameter werden verworfen
    ev = pg.evaluate("""() => { const c = gwPlans.encode('x', {planItem:'Desc_IronPlate_C', evil:'<script>', planRate:-5, planSloop:'zzz'});
       const d = gwPlans.decode(c); return d.params; }""")
    check('validierung', 'evil' not in ev and ev['planRate'] == 2 and ev['planSloop'] == 'none', ev)
    # Link
    pg.click('.gw-pm-link'); time.sleep(0.3)
    link = pg.evaluate("navigator.clipboard.readText()")
    check('link_form', '#plan=ST1:' in link, link[:60])
    setp({'planItem': 'Desc_IronPlate_C', 'planRate': 99})
    pg2 = ctx.new_page(); pg2.on('pageerror', lambda e: errs.append(str(e)))
    pg2.goto(link); pg2.wait_for_function("() => window.dash && dash.data('recipes').status === 'ok'", timeout=20000)
    pg2.wait_for_function("() => dash.params().planItem === 'Desc_Computer_C'", timeout=10000)
    check('link_oeffnet', pg2.evaluate("() => dash.params().planRate") == 5 and pg2.evaluate("() => gwNav.current()") == 'planer')
    pg2.close()
    # Gesperrtes Alternativrezept
    lock = pg.evaluate("() => dash.data('recipes').data.find(r => r.alt && !r.unlocked)")
    main = lock['outs'][0][0] if lock else None
    pg.evaluate("(a) => { const c = gwPlans.encode('Gesperrt', {planItem: a[0], planRate: 5, planPick: [a[0] + '=' + a[1]]}); document.querySelector('.gw-pm-paste').value = c; }", [main, lock['id']])
    pg.click('.gw-pm-openbtn'); time.sleep(0.6)
    check('gesperrt_warnung', pg.locator('.gw-pm-warn:not([hidden])').count() == 1 and lock['name'] in pg.text_content('.gw-pm-warn'), pg.text_content('.gw-pm-warn'))
    pg.screenshot(path=os.path.join(os.environ.get('GW_TEST_OUT') or tempfile.gettempdir(), 'plaene.png'))
    # Text
    pg.click('.gw-pm-text'); time.sleep(0.3)
    txt = pg.evaluate("navigator.clipboard.readText()")
    check('text', 'Bauliste' in txt and 'Maschinen' in txt and 'Eingänge' in txt, txt[:100])
    # Export / Import
    pg.evaluate("localStorage.removeItem('x')")
    pg.fill('.gw-pm-name', 'Zwei'); pg.click('.gw-pm-save'); time.sleep(0.2)
    n = pg.locator('.gw-pm-item').count()
    with pg.expect_download() as dl:
        pg.click('.gw-pm-export')
    path = os.path.join(tempfile.gettempdir(), 'satis_plaene_test.json'); dl.value.save_as(path)
    data = json.load(open(path, encoding='utf-8'))
    check('export', data['kind'] == 'satistracker-plaene' and len(data['plans']) == n, data.get('kind'))
    pg.evaluate("localStorage.removeItem('gw-plans-v1')"); pg.reload()
    pg.wait_for_function("() => document.querySelector('#plan-plaene')", timeout=20000); time.sleep(0.5)
    pg.evaluate("(document.querySelector('#plan-opts').hidden = false, document.querySelector('#plan-plaene').open = true)")
    check('leer', pg.locator('.gw-pm-item').count() == 0)
    pg.set_input_files('#plan-plaene input[type=file]', path); time.sleep(0.5)
    check('import', pg.locator('.gw-pm-item').count() == n, status())
    bad = os.path.join(tempfile.gettempdir(), 'satis_bad.json'); open(bad, 'w').write('{"kind":"x"}')
    pg.set_input_files('#plan-plaene input[type=file]', bad); time.sleep(0.3)
    check('import_kaputt', 'keine Plan-Datei' in status(), status())
    check('keine_fehler', not errs, errs)
    b.close()
print(json.dumps(res, indent=1, ensure_ascii=False))
print('FAIL' if fails else 'OK', fails)
sys.exit(1 if fails else 0)
