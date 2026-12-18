#!/usr/bin/env python3
# Tab „Einstellungen“: Version oben, Themen einklappbar (Zustand gemerkt), Spalten je nach Breite, Update-Hinweis der Desktop-App.
# Start: python3 einstellungen.py   (Server mit ui/ und ui/dev-data.json muss laufen, siehe README)
import os, tempfile, time
from playwright.sync_api import sync_playwright
BASE = os.environ.get('GW_TEST_URL', 'http://127.0.0.1:8765')
OUT = os.environ.get('GW_TEST_OUT', tempfile.gettempdir())
bad = []
def check(name, ok, info=''):
    print('ok   ' if ok else 'FEHLT', name, info if not ok else '')
    if not ok: bad.append(name)

# gerade genug Tauri, damit die Oberfläche sich für die Desktop-App hält und ein Update findet
TAURI = """window.__TAURI__ = {core: {invoke: async (c) => ({app_info: {version: '0.1.5'}, overlay_status: {visible: true, interactive: false, shortcuts: true},
  update_check: {available: true, current: '0.1.5', version: '0.1.6', notes: 'Test'}, list_saves: []}[c] ?? (() => { throw 'nicht im Test: ' + c; })())},
  event: {listen: async () => () => {}}}"""

# alle Themen; der Dedicated Server ist in der Browser-Version ausgeblendet, zählt aber mit
ALL = 'hilfe,home,icons,look,nav,overlay,plan,server,spieldaten'

def start(b, w, h=900, **kw):
    pg = b.new_page(viewport={'width': w, 'height': h}, **kw)
    pg.errs = []
    pg.on('pageerror', lambda e: pg.errs.append(str(e)))
    return pg
def ready(pg, data=True):
    pg.goto(BASE + '/index.html')
    pg.evaluate("localStorage.setItem('gw-tour-v1', '{\"done\":true}')")
    pg.reload()
    pg.wait_for_function("() => window.gwNav && window.gwSet" + (" && dash.data('overview').status === 'ok'" if data else ''), timeout=20000)
    pg.evaluate("gwNav.show('einstellungen')"); time.sleep(0.5)

with sync_playwright() as p:
    b = p.chromium.launch()
    # ---------- Breiten ----------
    for w, want in ((1900, 4), (1440, 3), (1100, 2), (820, 2), (640, 1), (420, 1)):
        pg = start(b, w)
        ready(pg)
        ev = pg.evaluate
        g = ev("""(() => {
          const W = document.querySelector('.gw-settings').getBoundingClientRect();
          const cols = [...document.querySelectorAll('.gw-set-col')].map((c) => c.getBoundingClientRect());
          const up = document.querySelector('#updates').getBoundingClientRect();
          const first = Math.min(...[...document.querySelectorAll('.gw-set')].filter((d) => d.offsetParent).map((d) => d.getBoundingClientRect().top));
          const over = [...document.querySelectorAll('.gw-settings *')].filter((e) => e.offsetParent && e.getBoundingClientRect().right > W.right + 1).map((e) => e.className || e.tagName);
          return {n: cols.length, fill: (cols.at(-1).right - cols[0].left) / W.width, upFill: up.width / W.width, upTop: up.bottom <= first, over};
        })()""")
        check(f'{w} px: {want} Spalten', g['n'] == want, g['n'])
        check(f'{w} px: ganze Breite genutzt', g['fill'] > 0.99 and g['upFill'] > 0.99, g)
        check(f'{w} px: Version ganz oben', g['upTop'])
        check(f'{w} px: nichts ragt heraus', not g['over'], g['over'])
        check(f'{w} px: keine JS-Fehler', not pg.errs, pg.errs)
        pg.screenshot(path=f'{OUT}/einst_{w}.png', full_page=True)
        pg.close()

    # ---------- Auf und zu ----------
    pg = start(b, 1440)
    ready(pg)
    ev = pg.evaluate
    OPEN = "[...document.querySelectorAll('.gw-set[open]')].map((d) => d.dataset.topic).sort().join()"
    check('jedes Thema einklappbar, Version nicht', ev("document.querySelectorAll('.gw-set').length") == 10 and ev("!document.querySelector('#updates').closest('details') && !document.querySelector('#updates details')"))
    check('Standard: alle offen außer Tasten', ev(OPEN) == ALL, ev(OPEN))
    check('Browser-Version: Dedicated Server ausgeblendet', not pg.is_visible('#server-einst'))
    x = ev("document.getElementById('gw-pe-home').getBoundingClientRect().left")
    pg.click('#gw-pe-look > summary'); time.sleep(0.2)
    check('zugeklappt mit Kurzstand', ev("!document.getElementById('gw-pe-look').open && document.querySelector('#gw-pe-look .gw-set-sum').textContent") == 'System · Normal · 100 %')
    check('andere Themen bleiben in ihrer Spalte', ev("document.getElementById('gw-pe-home').getBoundingClientRect().left") == x)
    pg.click('#spieldaten-einst > summary'); time.sleep(0.2)
    check('Spieldaten: Kurzstand', ev("document.querySelector('#spieldaten-einst .gw-set-sum').textContent").startswith('eingebaut '), ev("document.querySelector('#spieldaten-einst .gw-set-sum').textContent"))
    pg.reload(); pg.wait_for_function("() => window.gwNav && window.gwSet"); ev("gwNav.show('einstellungen')"); time.sleep(0.5)
    check('Zustand gemerkt', ev(OPEN) == 'hilfe,home,icons,nav,overlay,plan,server', ev(OPEN))
    pg.click('.gw-set-all'); time.sleep(0.2)
    check('Alle zuklappen', ev(OPEN) == '' and ev("document.querySelector('.gw-set-all').textContent") == 'Alle aufklappen', ev(OPEN))
    check('Version bleibt sichtbar', pg.locator('#updates .gw-ver').is_visible() and pg.locator('#updates .gw-ver').inner_text().startswith('SatisTracker 0.'))
    pg.screenshot(path=f'{OUT}/einst_zu.png')
    ev("gwNav.show('einstellungen', {scrollTo: 'gw-pe-scale'})"); time.sleep(0.3)
    check('Sprung aus der Suche klappt auf', ev(OPEN) == 'look', ev(OPEN))
    pg.focus('#gw-pe-nav > summary'); pg.keyboard.press('Enter'); time.sleep(0.2)
    check('Tastatur', ev(OPEN) == 'look,nav', ev(OPEN))
    pg.click('.gw-set-all'); pg.click('.gw-set-all'); time.sleep(0.2)
    check('Alle aufklappen', ev("document.querySelectorAll('.gw-set[open]').length") == 10)
    pg.focus('#gw-pe-planview'); pg.set_viewport_size({'width': 1100, 'height': 900}); time.sleep(0.4)
    check('Umbruch behält Fokus und Zustand', ev("document.activeElement.id") == 'gw-pe-planview' and ev("gwSet.columns()") == 2 and ev("document.querySelectorAll('.gw-set[open]').length") == 10)
    check('keine JS-Fehler', not pg.errs, pg.errs)
    pg.close()

    # ---------- Desktop-App mit Update ----------
    pg = start(b, 1440)
    pg.add_init_script(TAURI)
    ready(pg, data=False)
    ev = pg.evaluate
    check('Desktop: Version aus der App', ev("document.querySelector('.gw-ver').textContent") == 'SatisTracker 0.1.5', ev("document.querySelector('.gw-ver').textContent"))
    check('Desktop: Dedicated Server sichtbar', pg.is_visible('#server-einst'))
    pg.click('#updates button:has-text("Nach Updates suchen")'); time.sleep(0.4)
    check('Desktop: Update steht oben', pg.locator('#updates .new').count() == 1 and pg.locator('#updates button:has-text("Version 0.1.6 installieren")').is_visible())
    ev("document.getElementById('overlay-einst').open = false"); time.sleep(0.1)
    check('Desktop: Kurzstand Overlay', ev("document.querySelector('#overlay-einst .gw-set-sum').textContent") == 'an')
    pg.screenshot(path=f'{OUT}/einst_desktop.png')
    pg.close()
    b.close()
print('\nFEHLER:', ', '.join(bad) if bad else 'keine')
raise SystemExit(1 if bad else 0)
