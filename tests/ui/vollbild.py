"""Vollbild: Tore, Layout, Kennzahlen, Tafeln, Leiste als Dock, Karte und Planer passen, Esc gehört zuerst offenen Fenstern, Rundlauf, still bei „Bewegung reduzieren“, Desktop-App (nachgestellt) schaltet das Fenster. Bilder vb_*.png nach $GW_TEST_OUT."""
import json, os, sys, tempfile
BASE = os.environ.get('GW_TEST_URL', 'http://127.0.0.1:8765'); OUT = os.environ.get('GW_TEST_OUT') or tempfile.gettempdir()
from playwright.sync_api import sync_playwright
fails, errs = [], []
def check(name, ok, info=''):
    print(('ok   ' if ok else 'FAIL ') + name, '' if ok else info)
    if not ok: fails.append(name)
READY = "() => window.gwNav && window.gwVollbild && dash.data('balance').status === 'ok' && !document.documentElement.classList.contains('gw-startet')"
INIT = "if (!localStorage.getItem('gw-tour-v1')) { localStorage.setItem('gw-tour-v1', '{\"done\":true}'); localStorage.setItem('gw-neu-v1', '99.0.0'); } sessionStorage.setItem('gw-start-v1', '1'); if (!localStorage.getItem('gw-vollbild-v1')) localStorage.setItem('gw-vollbild-v1', '{\"brett\":false}');"
with sync_playwright() as p:
    b = p.chromium.launch()
    def seite(extra='', **kw):
        c = b.new_context(viewport={'width': 1600, 'height': 900}, **kw); pg = c.new_page(); pg.add_init_script(INIT + extra)
        pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: m.type == 'error' and errs.append(m.text)); pg.goto(BASE + '/index.html'); pg.wait_for_function(READY, timeout=20000); pg.wait_for_timeout(400); return pg
    pg = seite(); ev = pg.evaluate; W = pg.wait_for_timeout; an = lambda: pg.evaluate("() => gwVollbild.an()"); fertig = lambda: (pg.wait_for_function("() => !document.querySelector('.gw-tor')", timeout=6000), pg.wait_for_timeout(700))
    R = lambda s: ev("(s) => { const r = document.querySelector(s).getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map(Math.round); }", s)
    pg.click('#gw-vbbtn'); W(250); check('Tore schließen sich', pg.locator('.gw-tor-h').count() == 2); fertig(); check('Vollbild an', an() and pg.is_visible('.gw-vbkopf') and not pg.is_visible('.gw-appbar')); check('Browser im Vollbild', ev("() => !!document.fullscreenElement"))
    o = {x['key']: x['value'] for x in ev("() => dash.data('overview').data")}; check('Netzlast stimmt', f"{round(100 * o['consSnap'] / o['gridGW'])} %" == pg.inner_text('.gw-vbwert b >> nth=0'), pg.inner_text('.gw-vbwerte'))
    check('Tafeln rechts neben der Seite', pg.locator('.gw-vbkarte').count() >= 2 and R('.gw-vbtafel')[0] >= R('.gw-main')[2]); check('kein Querlauf', ev("() => document.documentElement.scrollWidth <= innerWidth")); pg.screenshot(path=f'{OUT}/vb_uebersicht.png')
    for t, s in (('karte', '#karte-svg'), ('planer', '.gw-pk')):
        pg.click(f'.gw-nav a[data-nav={t}]'); W(700); ev("() => window.scrollTo(0, 0)"); W(200); x, n = R(s), R('.gw-nav'); check(t + ' passt über die Leiste', x[3] <= n[1] + 2 and x[1] >= 60, [x, n]); pg.screenshot(path=f'{OUT}/vb_{t}.png')
    # Kennzahl öffnet den Tab, Tafeln aus und gemerkt
    pg.click('.gw-vbwert >> nth=0'); W(400); check('Kennzahl öffnet Strom', ev("() => gwNav.current()") == 'strom'); w0 = R('.gw-main')[2]; pg.click('.gw-vbtbtn'); W(400); check('Tafeln aus: mehr Platz', R('.gw-main')[2] > w0 + 200 and not pg.is_visible('.gw-vbtafel'))
    # Esc: erst das offene Menü, dann das Vollbild (im Browser beendet Esc das Vollbild selbst; hier zählt der Tastendruck der Seite)
    pg.locator('.gw-nav a[data-nav=karte]').click(button='right'); W(200); pg.keyboard.press('Escape'); W(400); check('Esc schließt zuerst das Menü', an()); pg.keyboard.press('Escape'); W(200); fertig(); check('Esc beendet', not an() and pg.is_visible('.gw-appbar') and not ev("() => !!document.fullscreenElement") and not pg.is_visible('.gw-vbkopf'))
    check('Leiste wieder links', R('.gw-nav')[2] <= R('.gw-main')[0]); pg.keyboard.press('F11'); fertig(); check('F11, Tafeln noch aus', an() and not pg.is_visible('.gw-vbtafel'))
    ev("() => document.exitFullscreen()"); W(200); fertig(); check('Browser verlässt das Vollbild: Layout folgt', not an())
    ev("() => { gwVollbild.schalten(true); gwVollbild.schalten(true); }"); W(300); pg.mouse.click(300, 300); fertig(); check('Doppelt gedrückt, einmal an', an()); pg.keyboard.press('F11'); W(200); fertig()
    # Förderband und Seitenleiste „Rechner“ im Vollbild
    ev("() => { const s = JSON.parse(localStorage.getItem('gw-personal-v1') || '{}'); s.look = {...(s.look || {}), navart: 'band', nav: 'rechts', theme: 'dark', accent: '#2f8f5b'}; localStorage.setItem('gw-personal-v1', JSON.stringify(s)); localStorage.setItem('gw-vollbild-v1', '{\"tafel\":true,\"brett\":false}'); }"); pg.reload(); pg.wait_for_function(READY); W(400); pg.keyboard.press('F11'); fertig()
    check('Band unten, eigene Farbe', R('.gw-nav')[3] >= 895 and ev("() => getComputedStyle(document.querySelector('.gw-vbkopf')).getPropertyValue('--gw-accent').trim()") == '#2f8f5b', R('.gw-nav')); pg.screenshot(path=f'{OUT}/vb_band.png'); pg.keyboard.press('Alt+r'); W(500); check('Rechner statt Tafeln', pg.is_visible('.gw-side') and not pg.is_visible('.gw-vbtafel') and R('.gw-main')[2] <= R('.gw-side')[0]); pg.keyboard.press('Alt+r'); W(300)
    pg = seite("Element.prototype.requestFullscreen = () => Promise.reject(new Error('nein'));"); ev = pg.evaluate; pg.keyboard.press('F11'); fertig(); check('Browser erlaubt kein Vollbild: Layout gilt trotzdem', an())
    for br in (1100, 820, 600): pg.set_viewport_size({'width': br, 'height': 800}); pg.wait_for_timeout(400); check(f'{br} px: nichts ragt hinaus', ev("() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('.gw-vbkopf > *')].every((e) => e.getBoundingClientRect().right <= innerWidth + 1)")); pg.screenshot(path=f'{OUT}/vb_{br}.png')
    # Rundlauf mit gestellter Uhr
    c = b.new_context(viewport={'width': 1600, 'height': 900}, reduced_motion='reduce'); q = c.new_page(); q.clock.install(); q.add_init_script(INIT); q.on('pageerror', lambda e: errs.append(str(e))); q.goto(BASE + '/index.html'); q.wait_for_function(READY, timeout=20000); q.wait_for_timeout(300)
    q.keyboard.press('F11'); q.wait_for_timeout(400); check('„Bewegung reduzieren“: ohne Tore', q.evaluate("() => gwVollbild.an()") and q.locator('.gw-tor').count() == 0)
    q.click('#gw-vbrund'); s = []; [(q.clock.run_for(20100), q.wait_for_timeout(100), s.append(q.evaluate("() => gwNav.current()"))) for _ in range(3)]; check('Rundlauf blättert', s == q.evaluate("() => gwVollbild.seiten()")[1:4], s)
    q.locator('.gw-main').click(position={'x': 5, 'y': 5}); q.clock.run_for(20100); q.wait_for_timeout(100); check('Klick hält den Rundlauf an', q.evaluate("() => gwNav.current()") == s[-1] and q.get_attribute('#gw-vbrund', 'aria-pressed') == 'false')
    # Desktop-App nachgestellt: das Fenster wird über Tauri geschaltet
    d = seite("document.addEventListener('DOMContentLoaded', () => { window.__rufe = []; });"
              "let echt; Object.defineProperty(window, '__TAURI__', {configurable: true, get: () => (document.currentScript && /vollbild/.test(document.currentScript.src) ? {window: {getCurrentWindow: () => ({setFullscreen: async (v) => { window.__rufe.push(v); }})}} : echt), set: (v) => { echt = v; }});")
    zu = lambda: (d.wait_for_function("() => !document.querySelector('.gw-tor')", timeout=6000), d.wait_for_timeout(300)); d.keyboard.press('F11'); d.wait_for_timeout(200); zu(); d.keyboard.press('Escape'); d.wait_for_timeout(200); zu()
    check('Desktop-App: Fenster an und aus', d.evaluate("() => window.__rufe") == [True, False] and not d.evaluate("() => gwVollbild.an()"), d.evaluate("() => window.__rufe"))
    check('keine JS-Fehler', not errs, errs); b.close()
print(json.dumps({'fails': fails}, ensure_ascii=False)); sys.exit(1 if fails else 0)
