"""Zurück und Vorwärts über Tabs und Wiki-Seiten; Wiki öffnet neben der aktuellen Seite."""
import os, sys
BASE = os.environ.get('GW_TEST_URL', 'http://127.0.0.1:8765')
from playwright.sync_api import sync_playwright
fails, errs = [], []
def check(name, ok, info=''):
    print(('ok   ' if ok else 'FAIL ') + name, '' if ok else info)
    if not ok: fails.append(name)
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1600, 'height': 900}); ev = pg.evaluate
    pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: m.type == 'error' and errs.append(m.text))
    pg.goto(BASE + '/index.html#engpaesse'); ev("localStorage.clear(); localStorage.setItem('gw-tour-v1', '{\"done\":true}'); localStorage.setItem('gw-neu-v1', '99.0.0')"); pg.reload()
    pg.wait_for_function("() => window.gwNav && document.querySelectorAll('#engpaesse .gw-wl').length > 3", timeout=20000); pg.wait_for_timeout(500)
    st = lambda: ev("() => { const s = gwNav.split(); return [s.on ? [s.left, s.right] : [gwNav.current()], gwNav.current()]; }"); wt = lambda: pg.inner_text('#wiki .gw-wtitle'); W = lambda: pg.wait_for_timeout(250)
    off = lambda i: pg.get_attribute('#' + i, 'aria-disabled') == 'true'; wl = lambda t, i: pg.locator(f'#{t} .gw-wl:visible').nth(i)
    check('Start: nichts zurück oder vor', off('gw-hback') and off('gw-hfwd'))
    e = wl('engpaesse', 12); e.scroll_into_view_if_needed(); n1 = e.inner_text(); e.click(); W()
    check('eine Seite offen: Wiki geht rechts auf, Seite bleibt aktiv', st() == [['engpaesse', 'wiki'], 'engpaesse'] and wt() == n1, (st(), wt(), n1))
    r = e.bounding_box(); check('angeklickter Name bleibt sichtbar', r and 0 < r['y'] < 900, r)
    names = [n1]
    for i in range(0, 30):
        t = wl('engpaesse', i).inner_text()
        if t not in names: wl('engpaesse', i).click(); W(); names.append(t); check('offenes Wiki springt um: ' + t, st() == [['engpaesse', 'wiki'], 'engpaesse'] and wt() == t)
        if len(names) == 3: break
    pg.click('#gw-hback'); W(); check('Zurück: vorige Wiki-Seite', wt() == names[1] and st()[0] == ['engpaesse', 'wiki'], wt()); check('Hinweis nennt das Ziel', names[0] in pg.get_attribute('#gw-hback', 'title') and names[2] in pg.get_attribute('#gw-hfwd', 'title'))
    pg.click('#gw-hback'); W(); pg.click('#gw-hback'); W(); check('Zurück bis zum Anfang', st() == [['engpaesse'], 'engpaesse'] and off('gw-hback'), st())
    for _ in range(3): pg.keyboard.press('Alt+ArrowRight'); W()
    check('Alt+→ bis zum Ende', wt() == names[2] and off('gw-hfwd') and st()[0] == ['engpaesse', 'wiki']); pg.keyboard.press('Alt+ArrowLeft'); W(); check('Alt+←', wt() == names[1])
    btn = lambda n: ev("(n) => ['mousedown', 'mouseup'].map((t) => !window.dispatchEvent(new MouseEvent(t, {button: n, cancelable: true, bubbles: true})))", n)
    check('Seitentasten der Maus', btn(4) == [True, True] and (W() or wt() == names[2]) and btn(3) == [True, True] and (W() or wt() == names[1]))
    # neuer Schritt verwirft das Vorwärts
    pg.locator('#engpaesse h2').click(); pg.click('.gw-nav a[data-nav=logistik]'); W(); check('neuer Schritt verwirft das Vorwärts', off('gw-hfwd') and st()[0] == ['logistik', 'wiki'], st())
    # zwei Seiten ohne Wiki: nicht aktiver Platz
    for act, want in (('l', ['engpaesse', 'wiki']), ('r', ['wiki', 'logistik'])):
        ev("() => { gwNav.closeSplit(); gwNav.show('engpaesse'); gwNav.openSide('logistik', 'r'); }"); W(); wl('engpaesse' if act == 'l' else 'logistik', 3).click(); W(); check('zwei Seiten, Klick ' + ('links' if act == 'l' else 'rechts') + ': Wiki im anderen Platz', st()[0] == want, st())
        pg.click('#gw-hback'); W(); check('Zurück stellt beide Seiten her', st()[0] == ['engpaesse', 'logistik'], st())
    # im Wiki selbst bleibt es im Wiki; allein offen teilt nichts
    ev("() => { gwNav.closeSplit(); gwNav.show('wiki'); gwWiki.open('Desc_Rotor_C'); }"); W(); check('Wiki allein bleibt allein', st()[0] == ['wiki'] and wt() == 'Rotor', st()); ev("() => gwWiki.open('Desc_Motor_C')"); W(); pg.click('#gw-hback'); W(); check('Zurück im Wiki allein', wt() == 'Rotor')
    # Aktivieren und Fensterbreite sind keine Schritte
    ev("() => { gwNav.show('engpaesse'); gwNav.openSide('wiki', 'r'); }"); W(); t0 = pg.get_attribute('#gw-hback', 'title'); pg.locator('#engpaesse h2').click(); W(); pg.locator('#wiki .gw-wtitle').click(); W(); check('Hälfte wechseln ist kein Schritt', pg.get_attribute('#gw-hback', 'title') == t0, (t0, pg.get_attribute('#gw-hback', 'title')))
    pg.set_viewport_size({'width': 1000, 'height': 800}); pg.wait_for_timeout(600); check('schmaler werden ist kein Schritt', pg.get_attribute('#gw-hback', 'title') == t0); ev("() => { gwNav.show('engpaesse', {activate: true}); }"); W(); wl('engpaesse', 3).click(); W(); check('schmal: Wiki statt der Seite, Zurück führt zurück', st()[0] == ['wiki'] and not off('gw-hback'), st()); pg.click('#gw-hback'); W(); check('zurück in der Liste', st()[0] == ['engpaesse'], st())
    b.close()
check('keine JS-Fehler', not errs, errs[:3])
print('FEHLER:', fails) if fails else print('alles ok'); sys.exit(bool(fails))
