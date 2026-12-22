"""Planer-Ansichten Bisher, Karten, Fluss, Bauliste: rechnet Pläne, prüft JS-Fehler, dauerhafte Einstellung (gw-personal-v1 plan.view), Übernahme des alten Schlüssels, Zielfeld = gerechneter Wert, Karten ohne Abschneiden, Fluss-Beschriftungen ohne Überdeckung, Bilder hell/dunkel bei 1440 und 820 px nach GW_TEST_OUT."""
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
            PV = "() => { try { return JSON.parse(localStorage.getItem('gw-personal-v1')).plan.view } catch (e) { return null } }"
            check(tag + ' Standard Kompakt', pg.evaluate(PV) in (None, 'kompakt') and pg.evaluate("() => localStorage.getItem('gw-planview-proto')") is None and pg.is_visible('#plan-kompakt') and not pg.is_visible('.gw-planview') and not pg.is_visible('#plan-pv'))
            for pname, par in PLANS:
                pg.evaluate("(d) => gwPU.openPlan(d)", par); time.sleep(0.6)
                check('%s %s Zielfeld zeigt Wert' % (tag, pname), pg.evaluate("() => Number(document.querySelector('.gw-plan-rate').value)") == par['planRate'])
                for v in VIEWS:
                    pg.locator('.gw-pv-radio[value=%s]' % v).evaluate("e => e.click()"); time.sleep(0.7)
                    saved = pg.evaluate(PV)
                    check('%s %s %s gemerkt' % (tag, pname, v), saved == v, saved)
                    check('%s %s %s keine Vorschau-Markierung' % (tag, pname, v), pg.locator('.gw-pv-tag').count() == 0)
                    if v == 'alt':
                        check('%s %s alt sichtbar' % (tag, pname), pg.is_visible('.gw-planview') and not pg.is_visible('#plan-pv'))
                    else:
                        n = {'karten': '.gw-pv-card', 'fluss': '.gw-pv-node', 'bau': '.gw-pv-grp'}[v]
                        check('%s %s %s Inhalt' % (tag, pname, v), pg.locator('#plan-pv ' + n).count() > 0 and not pg.is_visible('.gw-planview'))
                    if v == 'karten':
                        r = pg.evaluate("""() => { const c = document.querySelector('.gw-pv-cols'), b = c.getBoundingClientRect();
                          const bad = Array.from(c.querySelectorAll('.gw-pv-card')).filter((e) => { const r = e.getBoundingClientRect(); return r.right > b.right + 1 || r.left < b.left - 1 || e.scrollWidth > e.clientWidth + 1; }).length;
                          return {sw: c.scrollWidth, cw: c.clientWidth, bad, cols: document.querySelectorAll('.gw-pv-col').length}; }""")
                        check('%s %s Karten nichts abgeschnitten' % (tag, pname), r['sw'] <= r['cw'] + 1 and r['bad'] == 0, r)
                    if v == 'fluss':
                        r = pg.evaluate("""() => { const L = Array.from(document.querySelectorAll('.gw-pv-lbl > rect')).map((e) => e.getBoundingClientRect());
                          const N = Array.from(document.querySelectorAll('.gw-pv-nr')).map((e) => e.getBoundingClientRect());
                          const hit = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
                          let ln = 0, ll = 0;
                          L.forEach((a, i) => { N.forEach((n) => { if (hit(a, n)) ln++; }); L.forEach((b, j) => { if (j > i && hit(a, b)) ll++; }); });
                          return {labels: L.length, ln, ll}; }""")
                        check('%s %s Fluss Beschriftungen frei' % (tag, pname), r['ln'] == 0 and r['ll'] == 0, r)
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
            check(tag + ' Standard in Anpassen', pg.evaluate("() => gwPersonal.get().plan.view") == 'fluss')
            # Einstellung ändern wirkt sofort, Leiste zieht mit
            pg.evaluate("() => { const s = document.getElementById('gw-pe-planview'); s.value = 'bau'; s.dispatchEvent(new Event('change')); }"); time.sleep(0.6)
            check(tag + ' Einstellung wirkt sofort', pg.is_checked('.gw-pv-radio[value=bau]') and pg.locator('#plan-pv .gw-pv-grp').count() > 0 and pg.evaluate(PV) == 'bau')
            pg.evaluate("() => { const s = document.getElementById('gw-pe-planview'); s.value = 'fluss'; s.dispatchEvent(new Event('change')); }"); time.sleep(0.4)
            pg.evaluate("() => document.querySelector('#gw-pe-plan .gw-pe-reset').click()"); time.sleep(0.5)
            check(tag + ' Zurücksetzen', pg.evaluate(PV) == 'kompakt' and pg.is_checked('.gw-pv-radio[value=kompakt]') and pg.is_visible('#plan-kompakt'))
            pg.locator('.gw-pv-radio[value=fluss]').evaluate("e => e.click()"); time.sleep(0.5)
            pg.reload(); pg.wait_for_function("() => document.querySelector('#plan-pv') && dash.data('plan').status === 'ok'", timeout=20000); time.sleep(0.8)
            check(tag + ' Auswahl nach Neuladen', pg.is_checked('.gw-pv-radio[value=fluss]') and pg.is_visible('#plan-pv'))
            # alter Prototyp-Schlüssel wird einmal übernommen und gelöscht
            pg.evaluate("() => { localStorage.removeItem('gw-personal-v1'); localStorage.setItem('gw-planview-proto', 'karten'); }")
            pg.reload(); pg.wait_for_function("() => document.querySelector('#plan-pv') && dash.data('plan').status === 'ok'", timeout=20000); time.sleep(0.8)
            check(tag + ' Migration alter Schlüssel', pg.is_checked('.gw-pv-radio[value=karten]') and pg.evaluate("() => localStorage.getItem('gw-planview-proto')") is None and pg.evaluate("() => gwPersonal.get().plan.view") == 'karten')
            check(tag + ' keine JS-Fehler', not errs, errs[:3])
            ctx.close()
    b.close()
print('Bilder:', OUT)
print('FEHLER' if fails else 'ALLES OK')
sys.exit(1 if fails else 0)
