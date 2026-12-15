"""Planer: Rezepte und Alternativen (Liste, Wirkung je Rezept, automatisch wählen, Standard, gesperrte zeigen, Eingangsmodus) und „im Planer“ aus dem Tab Alternativrezepte. Bilder nach $GW_TEST_OUT bzw. Temp-Ordner (pa*.png)"""
import json, os, sys, tempfile, time
BASE = os.environ.get('GW_TEST_URL', 'http://127.0.0.1:8765')
OUT = os.environ.get('GW_TEST_OUT') or tempfile.gettempdir()
from playwright.sync_api import sync_playwright
out = {}
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1440, 'height': 950})
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: m.type == 'error' and errs.append(m.text))
    pg.goto(BASE + '/index.html#planer')
    pg.evaluate("localStorage.clear(); localStorage.setItem('gw-tour-v1', '{\"done\":true}'); localStorage.setItem('gw-neu-v1', '9.9.9')"); pg.reload()
    pg.wait_for_selector('.gw-pa-row', timeout=20000); time.sleep(1.2)
    out['sum'] = pg.evaluate("document.querySelector('[data-draw=planaltsum]').textContent")
    out['rows'] = pg.evaluate("[...document.querySelectorAll('.gw-pa-row')].map(r => r.querySelector('.gw-pa-name').textContent + ': ' + [...r.querySelectorAll('.gw-pa-opt')].map(o => o.innerText.replace(/\\n/g, ' / ')).join(' | '))")
    out['plan'] = pg.evaluate("(() => { const t = dash.data('plan').data.find(k => k.kind === 'total'); return [t.machines, Math.round(t.mw)]; })()")
    pg.evaluate("document.getElementById('plan-rezepte').scrollIntoView()"); time.sleep(0.3)
    pg.screenshot(path=os.path.join(OUT, 'pa1.png'))
    t0 = time.time()
    pg.click('.gw-pa-bar button:has-text("Wenigste Rohstoffe")')
    pg.wait_for_function("() => !document.querySelector('.gw-pa-bar button[disabled]') || true"); time.sleep(1.5)
    out['autoSek'] = round(time.time() - t0, 2)
    out['toast'] = pg.evaluate("(document.getElementById('gw-toast') || {}).textContent")
    out['picks'] = pg.evaluate("dash.params().planPick")
    out['sum2'] = pg.evaluate("document.querySelector('[data-draw=planaltsum]').textContent")
    pg.screenshot(path=os.path.join(OUT, 'pa2.png'))
    # einzelne Wahl
    btn = pg.locator('.gw-pa-opt[aria-pressed=false]:not([disabled])').first
    nm = btn.inner_text().split('\n')[0]
    btn.click(); time.sleep(0.8)
    out['klick'] = [nm, pg.evaluate("dash.params().planPick")]
    pg.click('.gw-pa-bar button:has-text("Alle auf Standard")'); time.sleep(0.6)
    out['reset'] = pg.evaluate("dash.params().planPick")
    # gesperrte zeigen
    lk = pg.locator('#plan-rezepte .gw-linkbtn')
    if lk.count():
        lk.first.click(); time.sleep(1)
        out['gesperrt'] = pg.evaluate("[...document.querySelectorAll('.gw-pa-lockedlist .gw-pa-row')].slice(0,3).map(r => r.innerText.replace(/\\n/g, ' / '))")
    # Eingangsmodus
    pg.evaluate("dash.setParams({planMode: 'input', planInputs: ['Desc_OreIron_C=600', 'Desc_OreCopper_C=300'], planItem: 'Desc_ModularFrame_C'})"); time.sleep(1.2)
    out['input'] = pg.evaluate("[...document.querySelectorAll('.gw-pa-bar button')].map(b => b.textContent)")
    out['inputRows'] = pg.evaluate("[...document.querySelectorAll('.gw-pa-row')].map(r => r.innerText.replace(/\\n/g, ' / ')).slice(0, 4)")
    pg.click('.gw-pa-bar button:has-text("Meiste Ausgabe")'); time.sleep(1.5)
    out['inputToast'] = pg.evaluate("(document.getElementById('gw-toast') || {}).textContent")
    # aus dem Tab Alternativrezepte
    pg.evaluate("gwNav.show('alternativrezepte')"); time.sleep(0.8)
    pg.click('#alternativrezepte .gw-altname button >> nth=1'); time.sleep(1)
    out['ausTab'] = pg.evaluate("[gwNav.current(), dash.params().planItem, dash.params().planPick, dash.params().planRate, document.getElementById('plan-rezepte').open]")
    pg.evaluate("document.getElementById('plan-rezepte').scrollIntoView()"); time.sleep(0.3)
    pg.screenshot(path=os.path.join(OUT, 'pa3.png'))
    pg.set_viewport_size({'width': 620, 'height': 900}); time.sleep(0.6)
    pg.evaluate("document.getElementById('plan-rezepte').scrollIntoView()"); time.sleep(0.3)
    pg.screenshot(path=os.path.join(OUT, 'pa4.png'))
    out['errs'] = errs
    b.close()
print(json.dumps(out, ensure_ascii=False, indent=1))
