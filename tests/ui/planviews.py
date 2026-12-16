"""Planer-Prototyp: Ansichten Bisher, Karten, Fluss, Bauliste; rechnet Pläne, prüft JS-Fehler, Merken der Auswahl, Bilder hell/dunkel bei 1440 und 820 px nach GW_TEST_OUT."""
import os, sys, time, tempfile
BASE = os.environ.get('GW_TEST_URL', 'http://127.0.0.1:8765')
OUT = os.environ.get('GW_TEST_OUT', os.path.join(tempfile.gettempdir(), 'planviews'))
os.makedirs(OUT, exist_ok=True)
from playwright.sync_api import sync_playwright

PLANS = [('hmf', {'planItem': 'Desc_ModularFrameHeavy_C', 'planRate': 5, 'planMode': 'target'}),
         ('fuel', {'planItem': 'Desc_LiquidTurboFuel_C', 'planRate': 120, 'planMode': 'target'})]
VIEWS = ['alt', 'karten', 'fluss', 'bau']
fails = []
def check(name, ok, info=''):
    print(('ok   ' if ok else 'FAIL ') + name, info if not ok else '')
    if not ok: fails.append(name)

with sync_playwright() as p:
    b = p.chromium.launch()
    for theme in ['light', 'dark']:
        for width in [1440, 820]:
            ctx = b.new_context(viewport={'width': width, 'height': 1000}, color_scheme=theme)
            pg = ctx.new_page()
            errs = []
            pg.on('pageerror', lambda e: errs.append(str(e)))
            pg.on('console', lambda m: m.type == 'error' and errs.append(m.text))
            pg.goto(BASE + '/index.html#planer')
            pg.evaluate("() => { localStorage.clear(); localStorage.setItem('gw-tour-v1', '{\"done\":true}'); localStorage.setItem('gw-neu-v1', '99.0.0'); document.documentElement.dataset.theme = '%s'; }" % theme)
            pg.reload()
            pg.wait_for_function("() => window.dash && dash.data('recipes').status === 'ok' && document.querySelector('#plan-pv')", timeout=20000)
            time.sleep(0.8)
            tag = '%s_%d' % (theme, width)
            check(tag + ' Standard Bisher', pg.evaluate("() => localStorage.getItem('gw-planview-proto')") is None and pg.is_visible('.gw-planview') and not pg.is_visible('#plan-pv'))
            for pname, par in PLANS:
                pg.evaluate("(d) => dash.setParams(d)", par); time.sleep(0.6)
                for v in VIEWS:
                    pg.locator('.gw-pv-radio[value=%s]' % v).evaluate("e => e.click()"); time.sleep(0.7)
                    saved = pg.evaluate("() => localStorage.getItem('gw-planview-proto')")
                    check('%s %s %s gemerkt' % (tag, pname, v), saved == v or (v == 'alt' and saved is None), saved)
                    if v == 'alt':
                        check('%s %s alt sichtbar' % (tag, pname), pg.is_visible('.gw-planview') and not pg.is_visible('#plan-pv'))
                    else:
                        n = {'karten': '.gw-pv-card', 'fluss': '.gw-pv-node', 'bau': '.gw-pv-grp'}[v]
                        check('%s %s %s Inhalt' % (tag, pname, v), pg.locator('#plan-pv ' + n).count() > 0 and not pg.is_visible('.gw-planview'))
                    if pname == 'hmf' or v == 'fluss':
                        pg.locator('#planer').evaluate("e => e.scrollIntoView()")
                        pg.locator('.gw-pv-switch').scroll_into_view_if_needed()
                        pg.screenshot(path=os.path.join(OUT, '%s_%s_%s.png' % (pname, v, tag)), full_page=True)
            # Fluss: Zoom und Vollbild-Knopf
            pg.locator('.gw-pv-radio[value=fluss]').evaluate("e => e.click()"); time.sleep(0.5)
            vb0 = pg.get_attribute('.gw-pv-svg', 'viewBox')
            pg.click('.gw-pv-tools button:nth-child(2)'); time.sleep(0.2)
            vb1 = pg.get_attribute('.gw-pv-svg', 'viewBox')
            check(tag + ' Zoom', vb0 != vb1, (vb0, vb1))
            # Auswahl überlebt Neuladen
            pg.reload(); pg.wait_for_function("() => document.querySelector('#plan-pv') && dash.data('plan').status === 'ok'", timeout=20000); time.sleep(0.8)
            check(tag + ' Auswahl nach Neuladen', pg.is_checked('.gw-pv-radio[value=fluss]') and pg.is_visible('#plan-pv'))
            check(tag + ' keine JS-Fehler', not errs, errs[:3])
            ctx.close()
    b.close()
print('Bilder:', OUT)
print('FEHLER' if fails else 'ALLES OK')
sys.exit(1 if fails else 0)
