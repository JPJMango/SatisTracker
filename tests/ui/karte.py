"""Karte: Ansichten (Nur Karte, Überblick, Bisher) und Steuerung mit Maus und Tastatur. Bilder kv_*.png nach $GW_TEST_OUT."""
import os, sys, tempfile
BASE = os.environ.get('GW_TEST_URL', 'http://127.0.0.1:8765'); OUT = os.environ.get('GW_TEST_OUT') or tempfile.gettempdir()
from playwright.sync_api import sync_playwright
fails, errs = [], []
def check(name, ok, info=''):
    print(('ok   ' if ok else 'FAIL ') + name, '' if ok else info)
    if not ok: fails.append(name)
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1440, 'height': 900}); ev, W = pg.evaluate, 350
    pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: m.type == 'error' and errs.append(m.text))
    pg.goto(BASE + '/index.html#karte'); ev("localStorage.clear(); localStorage.setItem('gw-tour-v1', '{\"done\":true}'); localStorage.setItem('gw-neu-v1', '99.0.0')"); pg.reload()
    pg.wait_for_function("() => window.gwMainMap && gwMainMap.P && gwMainMap.W && dash.data('islands').status === 'ok'", timeout=20000); pg.wait_for_timeout(900)
    T = lambda: ev("() => { const t = d3.zoomTransform(gwMainMap.canvas); return [t.x, t.y, t.k]; }"); ops = lambda: ev("() => gwArea.ops().map((o) => [o.t, o.op])"); scroll = lambda: ev("() => document.documentElement.scrollHeight - innerHeight")
    box = pg.locator('#karte-svg canvas').bounding_box(); cx, cy = box['x'] + 420, box['y'] + 420
    def drag(btn='left', keys=(), dx=140, dy=90, mid=None):
        pg.mouse.move(cx, cy); [pg.keyboard.down(k) for k in keys]; pg.mouse.down(button=btn); pg.mouse.move(cx + dx / 2, cy + dy / 2, steps=4); r = mid() if mid else None
        pg.mouse.move(cx + dx, cy + dy, steps=4); pg.mouse.up(button=btn); [pg.keyboard.up(k) for k in keys]; pg.wait_for_timeout(120); return r
    def moved(a, b, dx=140, dy=90): return abs(b[0] - a[0] - dx) < 2 and abs(b[1] - a[1] - dy) < 2 and a[2] == b[2]
    check('Start: Nur Karte, Seite scrollt nicht', ev("() => gwKarte.view()") == 'karte' and scroll() <= 0, scroll())
    for tool in ('pan', 'rect', 'lasso', 'island'):
        ev("(t) => { gwArea.clear(); gwArea.setTool(t); }", tool)
        for btn, keys in (('middle', ()), ('right', ()), ('left', ('Space',))):
            a = T(); g = drag(btn, keys, mid=lambda: ev("() => document.querySelector('#karte-svg').classList.contains('gw-greift')")); check(f'{tool}: {btn} {keys} verschiebt', moved(a, T()) and g and not ops(), (a, T(), g, ops())); drag(btn, keys, -140, -90)
        a = T(); drag('left', ('Control',)); check(f'{tool}: Strg+Ziehen = ein Rechteck', T() == a and ops() == [['rect', 'add']], (ops(), T()))
        drag('left', ('Control', 'Shift'), 60, -60); check(f'{tool}: mit Umschalt dazu', [o[1] for o in ops()] == ['add', 'add'], ops()); drag('left', ('Control', 'Alt'), 30, 30); check(f'{tool}: mit Alt weg', [o[1] for o in ops()] == ['add', 'add', 'sub'], ops())
    ev("() => { gwArea.clear(); gwArea.setTool('pan'); }"); a = T(); drag(); check('links ziehen verschiebt wie bisher', moved(a, T()) and not ops()); drag('left', (), -140, -90)
    drag('left', ('Shift',)); check('Umschalt+Ziehen wählt wie bisher', len(ops()) == 1); ev("() => gwArea.clear()")
    ev("() => gwArea.setTool('rect')"); drag(mid=lambda: pg.keyboard.press('Escape')); check('Esc bricht das Rechteck ab', not ops() and ev("() => gwArea.tool()") == 'rect', ops()); drag(); check('danach geht das nächste', len(ops()) == 1, ops())
    ev("() => { gwArea.clear(); gwArea.setTool('pan'); }"); check('kein Browser-Menü', ev("() => !gwMainMap.canvas.dispatchEvent(new MouseEvent('contextmenu', {cancelable: true}))")); check('kein Autoscroll', ev("() => !gwMainMap.canvas.dispatchEvent(new MouseEvent('mousedown', {view: window, button: 1, cancelable: true, bubbles: true}))")); ev("() => window.dispatchEvent(new MouseEvent('mouseup', {view: window, button: 1}))")
    # Strg+Klick auf Inseln
    ev("() => gwMainMap.fit(null, null, true)"); pg.wait_for_timeout(W); isl = ev("() => { const r = gwMainMap.canvas.getBoundingClientRect(), e = document.querySelector('.gw-mv-acc').getBoundingClientRect().left - 10; return gwMainMap.bubbles.filter((b) => b.r > 14 && b.x + r.left < e).slice(0, 3).map((b) => [b.x + r.left, b.y + r.top + b.r * 0.8]); }"); a = T()
    pg.keyboard.down('Control'); pg.mouse.click(*isl[0]); pg.wait_for_timeout(400); pg.mouse.click(*isl[1]); pg.wait_for_timeout(400); n2 = ops(); pg.mouse.click(*isl[0]); pg.wait_for_timeout(400); pg.keyboard.up('Control')
    check('Strg+Klick: zwei Inseln, dann eine wieder weg', n2 == [['island', 'add']] * 2 and len(ops()) == 1 and T() == a, (n2, ops())); ev("() => gwArea.clear()")
    # Tasten
    pg.mouse.move(cx, cy); a = T(); pg.keyboard.press('ArrowRight'); c = T(); check('Pfeil schiebt', abs(a[0] - c[0] - 90) < 1 and a[1] == c[1], (a, c)); pg.keyboard.press('+'); check('+ zoomt', T()[2] > c[2]); pg.keyboard.press('-'); check('− zurück', abs(T()[2] - c[2]) < 1e-6); pg.keyboard.press('f'); pg.wait_for_timeout(800); check('F zeigt die Fabrik', abs(T()[0] - a[0]) < 2, (T(), a))
    # Nur Karte: Leiste
    cnt = lambda i: pg.inner_text(f'.gw-mv-lay[data-id={i}] .gw-mv-count'); was = cnt('wege'); pg.click('.gw-mv-lay[data-id=wege] .gw-mv-eye'); check('Auge blendet aus', cnt('wege') == '0/6' and not ev("() => gwMainMap.on.has('belt')")); pg.click('.gw-mv-lay[data-id=wege] .gw-mv-eye'); check('und mit derselben Auswahl ein', cnt('wege') == was)
    for i in ('ansicht', 'gebäude', 'wege', 'welt', 'farbe', 'knoten'):
        i = 'geb' if i == 'gebäude' else i
        if 'auf' not in pg.get_attribute(f'.gw-mv-lay[data-id={i}]', 'class').split(): pg.click(f'.gw-mv-lay[data-id={i}] .gw-mv-t')
        pg.wait_for_timeout(300); check(f'{i}: nur diese offen', pg.locator('.gw-mv-lay.auf').count() == 1 and pg.locator(f'.gw-mv-lay[data-id={i}] .gw-mv-c').bounding_box()['height'] > 30)
    ev("() => gwArea.isle(dash.data('islands').data[0].id)"); pg.wait_for_timeout(500); check('Auswahl unten', pg.is_visible('.gw-mv-drawer.da') and 'Maschinen' in pg.inner_text('.gw-mv-dh')); pg.click('.gw-mv-dh'); pg.wait_for_timeout(500); check('klappt hoch', pg.locator('.gw-mv-dw').bounding_box()['height'] > 200); pg.screenshot(path=os.path.join(OUT, 'kv_karte.png')); ev("() => gwArea.clear()")
    pg.click('.gw-mtools .gw-info-btn'); pg.wait_for_timeout(200); r = pg.locator('.gw-info-pop:visible').first.bounding_box(); check('Steuerung erklärt', r and r['x'] >= 0 and r['y'] + r['height'] < 900 and r['height'] > 60, r); pg.screenshot(path=os.path.join(OUT, 'kv_hilfe.png')); pg.keyboard.press('Escape'); pg.mouse.click(5, 890)
    # Überblick
    pg.click('.gw-mv-sw [data-v=ueberblick]'); pg.wait_for_timeout(600); n = ev("() => dash.data('islands').data.length"); check('Überblick: alle Inseln, kein Scrollen', pg.locator('.gw-mv-isle').count() == n and scroll() <= 0, (n, scroll())); pg.screenshot(path=os.path.join(OUT, 'kv_ueberblick.png'))
    pg.locator('.gw-mv-isle').nth(1).click(); pg.wait_for_timeout(900); check('Insel anklicken wählt sie', ops() == [['island', 'add']] and pg.is_visible('#bereich') and not pg.is_visible('.gw-mv-ov')); ev("() => gwArea.clear()"); check('ohne Auswahl wieder die Liste', pg.is_visible('.gw-mv-ov'))
    ev("() => dash.draw('kartinseln')"); check('neuer Spielstand zeichnet die Liste neu', pg.locator('.gw-mv-isle').count() == n)
    # Bisher, merken, schmal
    pg.click('.gw-mv-sw [data-v=alt]'); pg.wait_for_timeout(400); check('Bisher unverändert', pg.is_visible('.gw-kbar') and pg.locator('#gw-kpanel .gw-lgrp').count() == 3 and pg.locator('#gw-kpanel #gw-kn').count() == 1 and pg.locator('.gw-kbar #gw-kfind').count() == 1)
    pg.click('.gw-mv-sw [data-v=ueberblick]'); pg.reload(); pg.wait_for_function("() => window.gwMainMap && gwMainMap.P && gwMainMap.W", timeout=20000); pg.wait_for_timeout(600); check('gemerkt', ev("() => gwKarte.view()") == 'ueberblick')
    ev("() => gwNav.openSide('planer', 'r')"); pg.wait_for_timeout(800); check('geteilt: zu schmal für den Überblick', ev("() => gwKarte.view()") == 'karte'); pg.screenshot(path=os.path.join(OUT, 'kv_geteilt.png')); ev("() => gwNav.closeSplit()"); pg.wait_for_timeout(300); ev("() => gwNav.show('karte')"); pg.wait_for_timeout(700); check('danach wieder Überblick', ev("() => gwKarte.view()") == 'ueberblick')
    for w, h in ((1280, 800), (1000, 800), (1920, 1080)):
        pg.set_viewport_size({'width': w, 'height': h}); pg.wait_for_timeout(500)
        for v in ('ueberblick', 'karte'): pg.click(f'.gw-mv-sw [data-v={v}]'); pg.wait_for_timeout(400); check(f'{w}: {v} passt', scroll() <= 0 and ev("() => document.documentElement.scrollWidth <= innerWidth && gwMainMap.W > 300"), (scroll(), ev("() => gwMainMap.W")))
    b.close()
check('keine JS-Fehler', not errs, errs[:3])
print('FEHLER:', fails) if fails else print('alles ok'); sys.exit(bool(fails))
