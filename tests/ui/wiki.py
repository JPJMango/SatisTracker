"""Wiki: Seiten, Suche, Kategorien, Links, Zurück, Warennamen anderswo, Karte markieren. Bilder nach $GW_TEST_OUT bzw. Temp-Ordner (w*.png)"""
import json, sys, time
import os, tempfile
BASE = os.environ.get('GW_TEST_URL', 'http://127.0.0.1:8765')
OUT = os.environ.get('GW_TEST_OUT') or tempfile.gettempdir()
from playwright.sync_api import sync_playwright

theme = sys.argv[1] if len(sys.argv) > 1 else 'dark'
W = int(sys.argv[2]) if len(sys.argv) > 2 else 1440
out = {}
with sync_playwright() as p:
    b = p.chromium.launch()
    pg = b.new_page(viewport={'width': W, 'height': 950}, color_scheme=theme)
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.on('console', lambda m: m.type == 'error' and errs.append(m.text))
    pg.goto(BASE + '/index.html#wiki'); pg.evaluate("localStorage.clear(); localStorage.setItem('gw-tour-v1', JSON.stringify({done: true})); localStorage.setItem('gw-neu-v1', '9.9.9')"); pg.reload()
    pg.wait_for_function("() => document.querySelector('#wiki .gw-wpage h3')", timeout=20000)
    time.sleep(0.5)
    pg.screenshot(path=os.path.join(OUT, 'w1_ore.png'))
    out['ore'] = pg.evaluate("() => ({title: document.querySelector('.gw-wtitle').textContent, secs: [...document.querySelectorAll('.gw-wsec h3')].map(h => h.textContent), lead: document.querySelector('.gw-wlead') && document.querySelector('.gw-wlead').textContent, list: document.querySelectorAll('.gw-wli').length})")
    pg.fill('.gw-wsearch', 'steel'); time.sleep(0.2)
    out['suche'] = pg.evaluate("() => [...document.querySelectorAll('.gw-wli')].map(e => e.textContent)")
    pg.keyboard.press('Enter'); time.sleep(0.3)
    out['enter'] = pg.text_content('.gw-wtitle')
    pg.click('.gw-wsec .gw-wlink >> nth=0'); time.sleep(0.3)
    out['link'] = pg.text_content('.gw-wtitle')
    pg.click('.gw-wback'); time.sleep(0.3)
    out['zurueck'] = pg.text_content('.gw-wtitle')
    pg.screenshot(path=os.path.join(OUT, 'w2_steel.png'))
    pg.fill('.gw-wsearch', '')
    pg.click('.gw-wcats .gw-chip:has-text("Strom")'); time.sleep(0.2)
    pg.click('.gw-wli:has-text("Coal-Powered")'); time.sleep(0.3)
    out['kraftwerk'] = pg.evaluate("() => ({title: document.querySelector('.gw-wtitle').textContent, pills: [...document.querySelectorAll('.gw-wpills .pill')].map(e => e.textContent), lead: (document.querySelector('.gw-wlead') || {}).textContent})")
    pg.screenshot(path=os.path.join(OUT, 'w3_coal.png'))
    pg.click('.gw-wcats .gw-chip:has-text("Förderung")'); time.sleep(0.2)
    pg.click('.gw-wli:has-text("Miner Mk.2")'); time.sleep(0.3)
    out['miner'] = pg.evaluate("() => [...document.querySelectorAll('.gw-wsec table tbody tr')].map(tr => tr.innerText.replace(/\\s+/g, ' '))")
    pg.click('.gw-wcats .gw-chip:has-text("Maschinen")'); time.sleep(0.2)
    pg.click('.gw-wli:has-text("Constructor")'); time.sleep(0.3)
    out['constructor'] = pg.evaluate("() => ({rez: document.querySelectorAll('.gw-wsec table tbody tr').length, fab: (document.querySelector('.gw-wfab') || {}).innerText})")
    # Auf der Karte
    pg.click('.gw-wfab button:has-text("Auf der Karte")'); time.sleep(1.2)
    out['karte'] = pg.evaluate("() => ({tab: gwNav.current(), markiert: (gwArea.hl() || []).length, hint: document.querySelector('.gw-mhint').textContent})")
    pg.screenshot(path=os.path.join(OUT, 'w4_map.png'))
    pg.keyboard.press('Escape'); time.sleep(0.2)
    out['escMark'] = pg.evaluate("() => gwArea.hl()")
    # Warenname anderswo: Lager-Tab hat Waren mit data-item?
    found = None
    for t in ['engpaesse', 'lager', 'bilanz', 'uebersicht', 'planer']:
        pg.evaluate(f"gwNav.show('{t}')"); time.sleep(0.8)
        n = pg.evaluate("document.querySelectorAll('.gw-sec:not([hidden]) .gw-wl').length")
        if n:
            found = t
            name = pg.evaluate("(() => { const e = document.querySelector('.gw-sec:not([hidden]) .gw-wl'); e.scrollIntoView({block: 'center'}); return e.textContent; })()")
            time.sleep(0.2)
            pg.click('.gw-sec:not([hidden]) .gw-wl >> nth=0'); time.sleep(0.6)
            out['anderswo'] = {'tab': t, 'anzahl': n, 'name': name, 'jetzt': pg.evaluate("gwNav.current()"), 'seite': pg.text_content('.gw-wtitle')}
            break
    out['anderswoGefunden'] = found
    out['errs'] = errs
    b.close()
print(json.dumps(out, ensure_ascii=False, indent=1))
