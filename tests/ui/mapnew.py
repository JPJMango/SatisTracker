"""Neue Karte: Detailstufen, Symbole, Detailkarte, Auswahlwerkzeuge. Druckt JSON, Bilder nach $GW_TEST_OUT bzw. Temp-Ordner (m*.png)"""
import json, sys, time
import os, tempfile
BASE = os.environ.get('GW_TEST_URL', 'http://127.0.0.1:8765')
OUT = os.environ.get('GW_TEST_OUT') or tempfile.gettempdir()
from playwright.sync_api import sync_playwright

theme = sys.argv[1] if len(sys.argv) > 1 else 'light'
W = int(sys.argv[2]) if len(sys.argv) > 2 else 1440
out = {}
with sync_playwright() as p:
    b = p.chromium.launch()
    pg = b.new_page(viewport={'width': W, 'height': 950}, color_scheme=theme)
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.on('console', lambda m: m.type == 'error' and errs.append(m.text))
    # alte Fassung der gemerkten Bereiche: muss weiter funktionieren
    pg.goto(BASE + '/index.html#karte')
    pg.evaluate("""localStorage.clear(); localStorage.setItem('gw-karte-v1', JSON.stringify({v: 'alt'})); localStorage.setItem('gw-tour-v1', JSON.stringify({done: true})); localStorage.setItem('gw-neu-v1', '9.9.9'); localStorage.setItem('gw-kpanel-v1', JSON.stringify({open: true})); localStorage.setItem('gw-area-v1', JSON.stringify({box: [-2600, -2300, -1300, -1000], saved: [{name: 'Alt', box: [-2600, -2300, -1300, -1000]}]}))""")
    pg.reload()
    pg.wait_for_function("() => window.gwMainMap && gwMainMap.P && gwMainMap.W && !document.getElementById('bereich').classList.contains('dash-skeleton')", timeout=20000)
    time.sleep(0.6)
    out['migriert'] = pg.evaluate("() => ({ops: gwArea.ops().length, t: gwArea.ops()[0] && gwArea.ops()[0].t, saved: [...document.querySelectorAll('.gw-areachip .gw-chip')].map(e => e.textContent)})")
    pg.evaluate("gwArea.clear()")
    pg.evaluate("document.getElementById('karte-svg').scrollIntoView({block: 'center'})")
    time.sleep(0.5)
    box = pg.locator('#karte-svg canvas').bounding_box()
    pg.screenshot(path=os.path.join(OUT, 'm1_fabrik.png'))
    out['fabrik'] = pg.evaluate("() => ({ppm: gwMainMap.ppm(), bubbles: gwMainMap.bubbles.length, groups: gwMainMap.groups.length, ms: Math.round(gwMainMap.ms * 10) / 10, sym: document.querySelectorAll('#karte .sw.sym svg').length})")
    # Zeigen auf die größte Insel
    b0 = pg.evaluate("() => { const b = gwMainMap.bubbles.slice().sort((a, c) => c.i.machines - a.i.machines)[0]; return [b.x, b.y, b.i.id]; }")
    pg.mouse.move(box['x'] + b0[0] + 3, box['y'] + b0[1] + 3)
    time.sleep(0.3)
    out['tipInsel'] = pg.text_content('#karte-svg .tip')
    # Doppelklick wählt die Insel
    pg.mouse.dblclick(box['x'] + b0[0] + 3, box['y'] + b0[1] + 3)
    time.sleep(0.6)
    out['inselWahl'] = pg.evaluate("() => ({ops: gwArea.ops().map(o => o.t + ':' + o.op), sum: gwArea.summary(), head: document.querySelector('.gw-areahead .gw-lbig') && document.querySelector('.gw-areahead .gw-lbig').textContent})")
    pg.screenshot(path=os.path.join(OUT, 'm2_insel.png'))
    # auf die Insel zoomen
    pg.evaluate("() => { const I = dash.data('islands').data[0]; gwMainMap.fit([I.x - I.r, I.x + I.r, I.y - I.r, I.y + I.r], 0.9, true); }")
    time.sleep(0.6)
    pg.screenshot(path=os.path.join(OUT, 'm3_inselnah.png'))
    out['inselnah'] = pg.evaluate("() => ({ppm: gwMainMap.ppm(), ms: Math.round(gwMainMap.ms * 10) / 10})")
    # ganz nah: Namen
    pg.evaluate("() => { const m = dash.data('machines').data.filter(m => m.i === 1 && m.k === 'prod')[5]; gwMainMap.fit([m.x - 45, m.x + 45, m.y - 45, m.y + 45], 0.9, true); }")
    time.sleep(0.7)
    pg.screenshot(path=os.path.join(OUT, 'm4_nah.png'))
    out['nah'] = pg.evaluate("() => ({ppm: gwMainMap.ppm(), ms: Math.round(gwMainMap.ms * 10) / 10})")
    # Klick auf eine Maschine: Detailkarte
    mpos = pg.evaluate("() => { const m = dash.data('machines').data.filter(m => m.i === 1 && m.k === 'prod')[5]; return gwMainMap.toScreen(m.x, m.y); }")
    pg.mouse.move(box['x'] + mpos[0], box['y'] + mpos[1])
    time.sleep(0.25)
    out['tipMaschine'] = pg.text_content('#karte-svg .tip')
    pg.mouse.click(box['x'] + mpos[0], box['y'] + mpos[1])
    time.sleep(0.4)
    out['karte'] = pg.evaluate("() => { const c = document.querySelector('.gw-mcard'); return {sichtbar: !c.hidden, text: c.innerText.replace(/\\s+/g, ' ').slice(0, 300)}; }")
    pg.screenshot(path=os.path.join(OUT, 'm5_details.png'))
    pg.click('.gw-mcard .acts button:has-text("zeigen")')
    time.sleep(0.2)
    out['gleiche'] = pg.evaluate("() => (gwArea.hl() || []).length")
    pg.keyboard.press('Escape')
    time.sleep(0.2)
    out['escSchliesst'] = pg.evaluate("() => document.querySelector('.gw-mcard').hidden")
    # zurück auf die Fabrik, Rechteck-Werkzeug
    pg.evaluate("() => gwMainMap.fit(null, 0.88, true)")
    time.sleep(0.5)
    pg.keyboard.press('r')
    cx, cy = box['x'] + box['width'] * 0.45, box['y'] + box['height'] * 0.45
    pg.mouse.move(cx - 80, cy - 60); pg.mouse.down(); pg.mouse.move(cx, cy, steps=4); pg.mouse.move(cx + 60, cy + 50, steps=4)
    pg.screenshot(path=os.path.join(OUT, 'm6_ziehen.png'))
    pg.mouse.up(); time.sleep(0.4)
    out['rechteck'] = pg.evaluate("() => ({tool: gwArea.tool(), ops: gwArea.ops().map(o => o.t + ':' + o.op), sum: gwArea.summary()})")
    # Lasso dazu (Umschalt)
    pg.keyboard.press('l')
    pg.keyboard.down('Shift')
    pts = [(cx + 120, cy - 40), (cx + 200, cy - 20), (cx + 220, cy + 60), (cx + 150, cy + 110), (cx + 100, cy + 50)]
    pg.mouse.move(*pts[0]); pg.mouse.down()
    for q in pts[1:]:
        pg.mouse.move(*q, steps=5)
    pg.mouse.up(); pg.keyboard.up('Shift'); time.sleep(0.3)
    # Rechteck abziehen (Alt)
    pg.keyboard.press('r')
    pg.keyboard.down('Alt')
    pg.mouse.move(cx - 40, cy - 30); pg.mouse.down(); pg.mouse.move(cx + 10, cy + 10, steps=4); pg.mouse.up()
    pg.keyboard.up('Alt'); time.sleep(0.4)
    out['kombi'] = pg.evaluate("() => ({ops: gwArea.ops().map(o => o.t + ':' + o.op), sum: gwArea.summary(), chips: [...document.querySelectorAll('.gw-opchip')].map(e => e.textContent)})")
    pg.screenshot(path=os.path.join(OUT, 'm7_kombi.png'))
    pg.keyboard.press('Control+z'); time.sleep(0.2)
    out['undo'] = pg.evaluate("() => gwArea.ops().length")
    # Tabellenzeile zeigen: markiert auf der Karte
    pg.evaluate("document.getElementById('bereich').scrollIntoView()"); time.sleep(0.3)
    row = pg.locator('#bereich table.gw-amach tbody tr').first
    out['zeilen'] = pg.locator('#bereich table.gw-amach tbody tr').count()
    if out['zeilen']:
        row.hover(); time.sleep(0.2)
        out['zeileMarkiert'] = pg.evaluate("() => (gwArea.hl() || []).length")
    pg.screenshot(path=os.path.join(OUT, 'm8_panel.png'))
    # merken
    pg.click('#bereich button:has-text("Merken")'); pg.keyboard.type('Testauswahl'); pg.keyboard.press('Enter'); time.sleep(0.3)
    out['gemerkt'] = pg.eval_on_selector_all('.gw-areachip .gw-chip', 'e => e.map(x => x.textContent)')
    # Erkunden-Vorlage, ganze Welt: Gruppen
    pg.keyboard.press('Escape')
    pg.evaluate("gwArea.clear()")
    pg.click('[data-preset=erkunden]'); pg.click('[data-view=welt]'); time.sleep(0.9)
    pg.evaluate("document.getElementById('karte-svg').scrollIntoView({block: 'center'})"); time.sleep(0.3)
    out['erkunden'] = pg.evaluate("() => ({groups: gwMainMap.groups.length, max: Math.max(0, ...gwMainMap.groups.map(g => g.n)), pressed: document.querySelector('[data-preset=erkunden]').getAttribute('aria-pressed'), ms: Math.round(gwMainMap.ms * 10) / 10})")
    pg.screenshot(path=os.path.join(OUT, 'm9_erkunden.png'))
    # Klick auf die größte Gruppe zoomt hinein
    g = pg.evaluate("() => { const g = gwMainMap.groups.slice().sort((a, c) => c.n - a.n)[0]; return [g.x, g.y, gwMainMap.ppm()]; }")
    pg.mouse.click(box['x'] + g[0], box['y'] + g[1]); time.sleep(0.9)
    out['gruppeKlick'] = {'vorher': round(g[2], 3), 'nachher': round(pg.evaluate("gwMainMap.ppm()"), 3)}
    # Insel-Werkzeug: Klick wählt eine Insel, Alles-Vorlage, gemerkte Auswahl laden, Entf leert
    pg.click('[data-preset=alles]'); pg.click('[data-view=fabrik]'); time.sleep(0.8)
    pg.keyboard.press('i')
    pg.evaluate("document.getElementById('karte-svg').scrollIntoView({block: 'center'})"); time.sleep(0.3)
    box = pg.locator('#karte-svg canvas').bounding_box()
    b1 = pg.evaluate("() => { const b = gwMainMap.bubbles.find(b => b.i.id === 2); return [b.x, b.y]; }")
    pg.mouse.click(box['x'] + b1[0], box['y'] + b1[1]); time.sleep(0.4)
    out['inselWerkzeug'] = pg.evaluate("() => gwArea.ops().map(o => o.name)")
    pg.keyboard.press('Delete'); time.sleep(0.2)
    out['entf'] = pg.evaluate("() => gwArea.ops().length")
    pg.click('.gw-areachip .gw-chip:has-text("Testauswahl")'); time.sleep(0.8)
    out['geladen'] = pg.evaluate("() => ({ops: gwArea.ops().length, on: document.querySelector('.gw-areachip .gw-chip.on') && document.querySelector('.gw-areachip .gw-chip.on').textContent})")
    pg.keyboard.press('Escape')
    out['escWerkzeug'] = pg.evaluate("() => gwArea.tool()")
    out['errs'] = errs
    b.close()
print(json.dumps(out, ensure_ascii=False, indent=1))
