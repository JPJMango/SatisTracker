"""Karte, neue Ansichten: Farbe nach Höhe und Spieler, Dichte (Maschinen, Strom, zu langsam), Absturzstellen offen/geleert.
Prüft: keine JS-Fehler, Legende da, Zeichenzeit. Bilder nach $GW_TEST_OUT bzw. Temp-Ordner (e*.png)"""
import json, sys, time
import os, tempfile
BASE = os.environ.get('GW_TEST_URL', 'http://127.0.0.1:8765')
OUT = os.environ.get('GW_TEST_OUT') or tempfile.gettempdir()
from playwright.sync_api import sync_playwright

theme = sys.argv[1] if len(sys.argv) > 1 else 'dark'
W = int(sys.argv[2]) if len(sys.argv) > 2 else 1440
out = {}
ok = True

def check(name, cond, extra=None):
    global ok
    out[name] = extra if extra is not None else bool(cond)
    if not cond:
        ok = False
        out[name + ' FEHLER'] = True

with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={'width': W, 'height': 950}, color_scheme=theme)
    pg = ctx.new_page()
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.on('console', lambda m: m.type == 'error' and errs.append(m.text))
    pg.goto(BASE + '/index.html#karte')
    pg.evaluate("localStorage.clear(); localStorage.setItem('gw-karte-v1', JSON.stringify({v: 'alt'})); localStorage.setItem('gw-tour-v1', JSON.stringify({done: true})); localStorage.setItem('gw-neu-v1', '99'); localStorage.setItem('gw-kpanel-v1', JSON.stringify({open: true}))")
    pg.reload()
    pg.wait_for_function("() => window.gwMainMap && gwMainMap.P && gwMainMap.W", timeout=20000)
    time.sleep(0.6)
    ms = lambda: pg.evaluate("() => { const s = gwMainMap, t = []; for (let i = 0; i < 15; i++) { const a = performance.now(); s.drawNow(); s.ctx.getImageData(0, 0, 1, 1); t.push(performance.now() - a); } t.sort((x, y) => x - y); return Math.round(t[7] * 10) / 10; }")
    leg = lambda sel: pg.evaluate("(s) => (document.querySelector(s) || {}).textContent || ''", sel)
    pg.screenshot(path=os.path.join(OUT, 'e0_art.png'))
    out['art ms'] = ms()
    out['punkte'] = pg.evaluate("() => ({z: gwMainMap.P.filter(d => d.z != null).length, u: gwMainMap.P.filter(d => d.u != null).length, pod: gwMainMap.P.filter(d => d.cat === 'pod').length, podx: gwMainMap.P.filter(d => d.cat === 'podx').length})")
    check('Höhen da', out['punkte']['z'] > 100)
    check('Spieler-Handles da', out['punkte']['u'] > 100)
    check('Absturzstellen da', out['punkte']['pod'] > 0)

    # Höhe
    pg.click('[data-cmode=hoehe]'); time.sleep(0.4)
    out['hoehe ms'] = ms()
    t = leg('.gw-farbleg-m')
    check('Höhe: Legende', 'Höhe' in t and ' m' in t, t)
    pg.evaluate("() => gwMainMap.fit(null, 0.88, true)"); time.sleep(0.4)
    pg.screenshot(path=os.path.join(OUT, 'e1_hoehe.png'))

    # Spieler
    pg.click('[data-cmode=spieler]'); time.sleep(0.4)
    out['spieler ms'] = ms()
    t = leg('.gw-farbleg-m')
    # Namen aus dem eigenen Spielstand, nicht fest im Test
    names = pg.evaluate("dash.data('players').data.map((p) => p.name)")
    check('Spieler: Legende', any(n and n in t for n in names), [t, names])
    pg.screenshot(path=os.path.join(OUT, 'e2_spieler.png'))
    # Tooltip nennt den Bauenden
    tip = pg.evaluate("""() => { const s = gwMainMap, d = s.P.find(d => d.cat === 'prod' && d.u != null); if (!d) return ''; const [x, y] = s.toScreen(d.x, d.y); return JSON.stringify([x, y, d.u]); }""")
    out['tooltip-Ziel'] = bool(tip)

    # Dichte
    for val, name in (('mach', 'Maschinen'), ('strom', 'Strom'), ('langsam', 'langsam')):
        pg.click('[data-cmode=art]')
        if not pg.is_checked('.gw-dichte-an'):
            pg.check('.gw-dichte-an')
        pg.select_option('.gw-dichte-wahl', val); time.sleep(0.4)
        pg.evaluate("() => gwMainMap.fit(null, 0.88, true)"); time.sleep(0.4)
        t = leg('.gw-farbleg-d')
        check('Dichte ' + name + ': Legende', '50 × 50 m' in t, t)
        out['dichte ' + val + ' ms'] = ms()
        pg.screenshot(path=os.path.join(OUT, 'e3_dichte_%s.png' % val))
    # Kombination: Höhe + Dichte
    pg.click('[data-cmode=hoehe]'); time.sleep(0.3)
    out['hoehe+dichte ms'] = ms()
    # Erkunden mit Absturzstellen
    pg.click('[data-preset=erkunden]'); pg.click('[data-cmode=art]'); pg.uncheck('.gw-dichte-an'); time.sleep(0.3)
    pg.evaluate("() => gwMainMap.fit(null, 0.9, true)"); pg.evaluate("() => d3.select(gwMainMap.canvas).call(gwMainMap.zoom.transform, d3.zoomIdentity)"); time.sleep(0.4)
    pg.screenshot(path=os.path.join(OUT, 'e4_erkunden.png'))
    check('Erkunden zeigt Absturzstellen', pg.evaluate("() => gwMainMap.on.has('pod') && gwMainMap.on.has('podx')"))
    # Auswahl bleibt nach Neuladen
    pg.click('[data-cmode=spieler]'); pg.reload(); pg.wait_for_function("() => window.gwMainMap && gwMainMap.P && gwMainMap.W", timeout=20000); time.sleep(0.5)
    check('Modus gemerkt', pg.evaluate("() => gwMainMap.mode") == 'spieler')
    # Thema wechseln zeichnet neu
    pg.emulate_media(color_scheme='light' if theme == 'dark' else 'dark'); time.sleep(0.5)
    out['Thema-Wechsel Legende'] = bool(leg('.gw-farbleg-m'))
    pg.screenshot(path=os.path.join(OUT, 'e5_thema.png'))
    # Etage gewählt + Farbmodus Höhe/Spieler (beide Funktionen kombiniert)
    pg.evaluate("() => { const d = gwMainMap.P.find(d => d.cat === 'prod' && d.z != null); gwMainMap.fit(null, 0.9, true); gwMainMap.setFloor([d.z - 1.5, d.z + 1.5]); }")
    time.sleep(0.4)
    check('Etage gesetzt', pg.evaluate("() => !!gwMainMap.zf"))
    for md in ('hoehe', 'spieler', 'art'):
        pg.click('[data-cmode=%s]' % md); time.sleep(0.4)
        out['etage+%s ms' % md] = ms()
        pg.screenshot(path=os.path.join(OUT, 'e6_etage_%s.png' % md))
    pg.evaluate("() => gwMainMap.setFloor(null)")
    check('keine JS-Fehler', not errs, errs)
    b.close()
print(json.dumps(out, ensure_ascii=False, indent=1))
sys.exit(0 if ok else 1)
