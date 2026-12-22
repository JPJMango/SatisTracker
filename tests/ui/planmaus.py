"""Planer: Verschieben mit Mausrad-Klick, rechter und linker Taste in allen Ansichten. Wiki: jeder Eintrag hat ein eigenes Piktogramm. Bilder pm_*.png nach $GW_TEST_OUT."""
import os, sys, tempfile
BASE = os.environ.get('GW_TEST_URL', 'http://127.0.0.1:8765'); OUT = os.environ.get('GW_TEST_OUT') or tempfile.gettempdir()
from playwright.sync_api import sync_playwright
fails, errs = [], []
def check(name, ok, info=''):
    print(('ok   ' if ok else 'FAIL ') + name, '' if ok else info)
    if not ok: fails.append(name)
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1440, 'height': 1000}); ev = pg.evaluate
    pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: m.type == 'error' and errs.append(m.text))
    pg.goto(BASE + '/index.html#planer'); ev("localStorage.clear(); localStorage.setItem('gw-tour-v1', '{\"done\":true}'); localStorage.setItem('gw-neu-v1', '99.0.0')"); pg.reload()
    pg.wait_for_function("() => window.dash && dash.data('plan').status === 'ok' && document.querySelectorAll('.gw-pk-nd').length > 3", timeout=20000); pg.wait_for_timeout(700)
    ev("() => { window.__menu = []; window.addEventListener('contextmenu', (e) => __menu.push(e.defaultPrevented)); }")
    def drag(x, y, btn, dx=-90, dy=-40):
        pg.mouse.move(x, y); pg.mouse.down(button=btn); pg.mouse.move(x + dx / 2, y + dy / 2, steps=3); g = ev("() => !!document.querySelector('.gw-greift, svg.drag')"); pg.mouse.move(x + dx, y + dy, steps=3); pg.mouse.up(button=btn); pg.wait_for_timeout(160); return g
    def view(name): pg.locator('.gw-pv-radio[value=%s]' % {'Bisher': 'alt'}.get(name, {'Bauliste': 'bau'}.get(name, name.lower()))).evaluate('e => e.click()'); pg.wait_for_timeout(900)
    # Bisher: d3-Grafik
    view('Bisher'); T = lambda: ev("() => { const t = d3.zoomTransform([...document.querySelectorAll('.gw-planview svg')].find((s) => s.__zoom)); return [t.x, t.y, t.k]; }")
    box = pg.locator('.gw-planview svg').first; ev("() => [...document.querySelectorAll('.gw-planview svg')].find((s) => s.__zoom).scrollIntoView({block: 'center'})"); r = ev("() => { const s = [...document.querySelectorAll('.gw-planview svg')].find((s) => s.__zoom), r = s.getBoundingClientRect(), n = [...s.querySelectorAll('g rect')].map((e) => e.getBoundingClientRect()).find((q) => q.width > 30 && q.left > r.left + 150 && q.top > r.top + 60); return {leer: [r.left + r.width / 2, r.bottom - 60], karte: [n.left + n.width / 2, n.top + n.height / 2]}; }")
    for where in ('leer', 'karte'):
        for btn in ('left', 'middle', 'right'):
            a = T(); g = drag(*r[where], btn); c = T(); check(f'Bisher: {btn} auf {where}', abs(c[0] - a[0] + 90) < 2 and abs(c[1] - a[1] + 40) < 2 and c[2] == a[2] and g, (a, c, g)); drag(r[where][0] - 90, r[where][1] - 40, btn, 90, 40)
    # Fluss
    view('Fluss'); ev("() => document.querySelector('.gw-pv-lbl').ownerSVGElement.scrollIntoView({block: 'center'})"); pg.wait_for_timeout(200); vb = lambda: ev("() => document.querySelector('.gw-pv-lbl').ownerSVGElement.getAttribute('viewBox') || document.querySelector('.gw-pv-lbl').ownerSVGElement.innerHTML.slice(0, 200)"); q = ev("() => { const r = document.querySelector('.gw-pv-lbl').ownerSVGElement.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }")
    for btn in ('left', 'middle', 'right'): a = vb(); drag(*q, btn); check('Fluss: ' + btn, vb() != a); drag(*q, btn, 90, 40)
    check('kein Browser-Menü beim Ziehen', len(ev("() => __menu")) >= 6 and all(ev("() => __menu")), ev("() => __menu"))
    # Kompakt und Bauliste: Bereiche mit Rollbalken (hier künstlich eng)
    for name, sel in (('Kompakt', '.gw-pk-g'), ('Bauliste', '.gw-pv-scroll')):
        view(name); ev("(s) => { const e = document.querySelector(s); e.style.width = '360px'; e.scrollLeft = 0; e.scrollIntoView({block: 'center'}); }", sel); pg.wait_for_timeout(150)
        ov = ev("(s) => { const e = document.querySelector(s); return e.scrollWidth - e.clientWidth; }", sel); q = ev("(s) => { const r = document.querySelector(s).getBoundingClientRect(); return [r.left + 250, r.top + r.height / 2]; }", sel)
        if ov < 100: print('     ', name, 'passt ganz hinein, nichts zu rollen'); continue
        for btn in ('middle', 'right'): ev("(s) => { document.querySelector(s).scrollLeft = 0; }", sel); drag(*q, btn); x = ev("(s) => document.querySelector(s).scrollLeft", sel); check(f'{name}: {btn} rollt', abs(x - 90) < 3, x)
    ev("() => { __menu.length = 0; }"); pg.locator('#planer h2').click(button='right'); check('einfacher Rechtsklick außerhalb bleibt', ev("() => __menu") == [False], ev("() => __menu")); pg.keyboard.press('Escape')
    # Wiki
    ev("() => gwNav.show('wiki')"); pg.wait_for_timeout(500); n = ev("() => [document.querySelectorAll('.gw-wli').length, document.querySelectorAll('.gw-wli > .gw-wic svg').length]"); check('Wiki-Liste: jeder Eintrag mit Icon', n[0] > 200 and n[0] == n[1], n)
    bad = ev("() => { const w = dash.data('wiki').data[0]; return w.items.concat(w.buildings).filter((x) => { const e = gwSym.el(x.id); return !e || !e.childElementCount || /NaN|undefined/.test(e.outerHTML); }).map((x) => x.name); }"); check('alle Formen gültig', not bad, bad)
    for i in ('Desc_Motor_C', 'Desc_ManufacturerMk1_C'): ev("(i) => gwWiki.open(i)", i); pg.wait_for_timeout(200); check('Titel und Links mit Icon: ' + i, pg.locator('.gw-wtitle .gw-wic').count() == 1 and pg.locator('.gw-wlink').count() == pg.locator('.gw-wlink > .gw-wic').count() > 3); pg.screenshot(path=os.path.join(OUT, f'pm_{i[5:10]}.png'))
    check('Spiel-Icon ersetzt das eigene', ev("() => { const h = document.querySelector('.gw-wtitle'), i = new Image(); i.className = 'gw-ico'; h.prepend(i); const d = getComputedStyle(h.querySelector('.gw-wic')).display; i.remove(); return d; }") == 'none')
    pg.emulate_media(color_scheme='dark'); ev("() => gwWiki.open('Desc_Motor_C')"); pg.wait_for_timeout(300); pg.screenshot(path=os.path.join(OUT, 'pm_dunkel.png'))
    b.close()
check('keine JS-Fehler', not errs, errs[:3])
print('FEHLER:', fails) if fails else print('alles ok'); sys.exit(bool(fails))
