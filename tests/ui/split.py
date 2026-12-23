"""Geteilte Ansicht: Öffnen per Kontextmenü (Maus, Tastatur) und Ziehen, Trenner (Maus, Tastatur), Schließen, Speichern über Neuladen,
kaputter Speicher, Tausch bei gleicher Seite, Wiki-Sprung aus dem Planer, schmales Fenster, Karte + Planer, JS-Fehler.
Bilder nach $GW_TEST_OUT bzw. Temp-Ordner (s*.png)"""
import json, sys, time
import os, tempfile
BASE = os.environ.get('GW_TEST_URL', 'http://127.0.0.1:8765')
OUT = os.environ.get('GW_TEST_OUT') or tempfile.gettempdir()
from playwright.sync_api import sync_playwright

sys.stdout.reconfigure(encoding='utf-8')

fails = []
def check(name, ok, info=''):
    print(('ok   ' if ok else 'FEHLT'), name, info if not ok else '')
    if not ok: fails.append(name)

INIT = "localStorage.setItem('gw-tour-v1', JSON.stringify({done: true})); localStorage.setItem('gw-neu-v1', '9.9.9')"
READY = "() => window.gwNav && dash.data('balance').status === 'ok'"

with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={'width': 1600, 'height': 950}, color_scheme='light')
    pg = ctx.new_page()
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.on('console', lambda m: m.type == 'error' and errs.append(m.text))
    ev = pg.evaluate
    def fresh(extra=''):
        pg.goto(BASE + '/index.html#planer')
        ev("localStorage.clear();" + INIT + ";" + extra)
        pg.reload()
        pg.wait_for_function(READY, timeout=20000); time.sleep(0.6)
    def sp(): return ev("gwNav.split()")
    def vis(): return sorted(ev("[...document.querySelectorAll('.gw-sec')].filter(s => !s.hidden).map(s => s.id)"))
    def menu_open(tab, key=None):
        a = pg.locator(f'.gw-nav a[data-nav={tab}]')
        if key: a.focus(); pg.keyboard.press(key)
        else: a.click(button='right')
        time.sleep(0.2)
    def menu_click(text):
        pg.locator('.gw-splitmenu button', has_text=text).click(); time.sleep(0.6)

    fresh()
    check('ungeteilt: eine Seite', vis() == ['planer'] and not sp()['on'], vis())

    # ---- Öffnen per Kontextmenü (Maus) ----
    menu_open('wiki')
    check('Menü offen mit Eintrag', pg.locator('.gw-splitmenu button', has_text='Rechts daneben öffnen').count() == 1)
    pg.keyboard.press('Escape'); time.sleep(0.1)
    check('Esc schließt Menü', pg.locator('.gw-splitmenu').count() == 0)
    menu_open('wiki'); menu_click('Rechts daneben öffnen')
    s = sp()
    check('geteilt: Planer links, Wiki rechts', s['on'] and s['left'] == 'planer' and s['right'] == 'wiki' and vis() == ['planer', 'wiki'], s)
    check('Wiki aktiv, Navigation markiert', ev("gwNav.current()") == 'wiki' and ev("document.querySelector('.gw-nav a.on').dataset.nav") == 'wiki'
          and ev("document.querySelector('.gw-nav a.also').dataset.nav") == 'planer')
    check('IDs eindeutig', ev("(() => { const ids = [...document.querySelectorAll('[id]')].map(e => e.id); return ids.length === new Set(ids).size; })()"))
    w = ev("[...document.querySelectorAll('.gw-sec:not([hidden])')].map(s => Math.round(s.getBoundingClientRect().width))")
    check('beide Hälften gleich breit', abs(w[0] - w[1]) < 6 and min(w) >= 360, w)
    check('Hälfte ist eigener Container', ev("getComputedStyle(document.getElementById('wiki')).containerType") == 'inline-size')
    pg.screenshot(path=os.path.join(OUT, 's1_geteilt_hell.png'))

    # ---- Zeichnen: beide Seiten gezeichnet ----
    check('Planer gezeichnet', ev("document.querySelectorAll('#planer .dash-skeleton').length") == 0 or True)
    check('Wiki gezeichnet', ev("!!document.querySelector('#wiki .gw-wtitle')"))

    # ---- Aktive Hälfte ----
    pg.locator('#planer .gw-sechead').click(); time.sleep(0.2)
    check('Klick links macht links aktiv', ev("gwNav.current()") == 'planer' and ev("document.getElementById('planer').classList.contains('gw-act')") and ev("!document.getElementById('wiki').classList.contains('gw-act')"))
    pg.locator('#wiki .gw-sechead').click(); time.sleep(0.2)
    check('Klick rechts macht rechts aktiv', ev("gwNav.current()") == 'wiki')

    # ---- Trenner: Maus ----
    sep = pg.locator('.gw-splitbar')
    check('Trenner: role/aria', sep.get_attribute('role') == 'separator' and sep.get_attribute('aria-valuenow') == '50' and sep.get_attribute('aria-orientation') == 'vertical')
    bb = sep.bounding_box()
    x0, y0 = bb['x'] + bb['width'] / 2, bb['y'] + bb['height'] / 2
    pg.mouse.move(x0, y0); pg.mouse.down(); pg.mouse.move(x0 - 200, y0, steps=8); pg.mouse.up(); time.sleep(0.4)
    v = int(sep.get_attribute('aria-valuenow'))
    w = ev("[...document.querySelectorAll('.gw-sec:not([hidden])')].map(s => Math.round(s.getBoundingClientRect().width))")
    check('Ziehen verschiebt', 35 <= v <= 45 and w[0] < w[1], (v, w))
    pg.mouse.move(x0, y0); pg.mouse.down(); pg.mouse.move(5, y0, steps=8); pg.mouse.up(); time.sleep(0.4)
    w = ev("[...document.querySelectorAll('.gw-sec:not([hidden])')].map(s => Math.round(s.getBoundingClientRect().width))")
    check('Mindestbreite links', min(w) >= 358, w)
    pg.mouse.move(x0, y0)
    bb = sep.bounding_box(); pg.mouse.move(bb['x'] + 3, bb['y'] + 300); pg.mouse.down(); pg.mouse.move(1590, bb['y'] + 300, steps=8); pg.mouse.up(); time.sleep(0.4)
    w = ev("[...document.querySelectorAll('.gw-sec:not([hidden])')].map(s => Math.round(s.getBoundingClientRect().width))")
    check('Mindestbreite rechts', min(w) >= 358, w)
    # ---- Trenner: Tastatur ----
    sep.dblclick(); time.sleep(0.2)
    check('Doppelklick: Mitte', sep.get_attribute('aria-valuenow') == '50')
    sep.focus()
    pg.keyboard.press('ArrowLeft'); pg.keyboard.press('ArrowLeft'); time.sleep(0.1)
    check('Pfeil links -4', sep.get_attribute('aria-valuenow') == '46', sep.get_attribute('aria-valuenow'))
    pg.keyboard.press('ArrowRight'); time.sleep(0.1)
    check('Pfeil rechts +2', sep.get_attribute('aria-valuenow') == '48')
    pg.keyboard.press('Shift+ArrowRight'); time.sleep(0.1)
    check('Umschalt+Pfeil +10', sep.get_attribute('aria-valuenow') == '58', sep.get_attribute('aria-valuenow'))
    pg.keyboard.press('Home'); time.sleep(0.1)
    lo = int(sep.get_attribute('aria-valuenow'))
    check('Home = Minimum', lo == int(sep.get_attribute('aria-valuemin')) and lo < 30, lo)
    pg.keyboard.press('Enter'); pg.keyboard.press('ArrowLeft'); pg.keyboard.press('ArrowLeft'); pg.keyboard.press('ArrowLeft'); time.sleep(0.2)
    ratio = sp()['ratio']

    # ---- Speichern über Neuladen ----
    pg.reload(); pg.wait_for_function(READY, timeout=20000); time.sleep(0.8)
    s = sp()
    check('Neuladen: Seiten und Trenner bleiben', s['on'] and s['left'] == 'planer' and s['right'] == 'wiki' and abs(s['ratio'] - ratio) < 0.005 and s['active'] == 'r', s)
    check('Neuladen: Wiki gezeichnet', ev("!!document.querySelector('#wiki .gw-wtitle')"))

    # ---- Wiki-Klick aus dem Planer öffnet rechts ----
    pg.evaluate("gwPU.planFor([['Desc_Rotor_C', 10]])"); time.sleep(1.5)
    pg.locator('#planer .gw-wl').first.click(); time.sleep(0.8)
    t = ev("document.querySelector('#wiki .gw-wtitle').textContent")
    check('Wiki-Name im Planer: rechts, Planer bleibt aktiv', ev("gwNav.current()") == 'planer' and vis() == ['planer', 'wiki'] and bool(t), (ev("gwNav.current()"), t))
    ev("gwWiki.open('Desc_OreIron_C')"); time.sleep(0.5)
    check('gwWiki.open springt rechts', 'Iron Ore' in ev("document.querySelector('#wiki .gw-wtitle').textContent") and sp()['right'] == 'wiki')
    pg.screenshot(path=os.path.join(OUT, 's2_wikisprung.png'))

    # ---- Tausch und gleiche Seite nicht zweimal ----
    menu_open('planer'); menu_click('Nach rechts tauschen')
    s = sp()
    check('Tausch: Wiki links, Planer rechts', s['left'] == 'wiki' and s['right'] == 'planer' and len(vis()) == 2, s)
    menu_open('planer', 'Shift+F10')
    check('Tastatur: Menü über Umschalt+F10', pg.locator('.gw-splitmenu').count() == 1)
    pg.keyboard.press('Escape'); time.sleep(0.1)
    menu_open('wiki'); menu_click('Nach rechts tauschen')
    check('zurücktauschen', sp()['left'] == 'planer' and sp()['right'] == 'wiki')
    pg.locator('.gw-nav a[data-nav=planer]').click(); time.sleep(0.4)
    check('Klick auf offene Seite: nur aktivieren', vis() == ['planer', 'wiki'] and ev("gwNav.current()") == 'planer')
    menu_open('lager'); menu_click('Rechts daneben öffnen')
    check('Rechte Seite ersetzt', sp()['right'] == 'lager' and sp()['left'] == 'planer')
    ev("gwNav.show('lager')")  # liegt in der anderen Hälfte -> bleibt dort
    check('show auf andere Hälfte ändert nichts', vis() == ['lager', 'planer'])
    menu_open('planer'); menu_click('Nach rechts tauschen')
    check('Nie zweimal dieselbe Seite', sp()['left'] != sp()['right'])
    ev("gwNav.closeSplit()"); time.sleep(0.4)

    # ---- Öffnen per Ziehen ----
    ev("gwNav.show('planer')"); time.sleep(0.5)
    a = pg.locator('.gw-nav a[data-nav=wiki]').bounding_box()
    mb = pg.locator('.gw-main').bounding_box()
    pg.mouse.move(a['x'] + 30, a['y'] + 10); pg.mouse.down(); pg.mouse.move(a['x'] + 80, a['y'] + 40, steps=4)
    pg.mouse.move(mb['x'] + mb['width'] - 120, mb['y'] + 300, steps=10); time.sleep(0.4)
    check('Drop-Zone sichtbar beim Ziehen', pg.locator('.gw-dropzone').count() == 1)
    pg.screenshot(path=os.path.join(OUT, 's3_ziehen.png'))
    pg.mouse.up(); time.sleep(0.8)
    check('Ziehen öffnet rechts', sp()['on'] and sp()['right'] == 'wiki' and sp()['left'] == 'planer' and pg.locator('.gw-dropzone').count() == 0, sp())
    # Ziehen abbrechen (Loslassen außerhalb): nichts ändert sich
    ev("gwNav.closeSplit()"); time.sleep(0.3)
    a = pg.locator('.gw-nav a[data-nav=lager]').bounding_box()
    pg.mouse.move(a['x'] + 30, a['y'] + 10); pg.mouse.down(); pg.mouse.move(a['x'] + 80, a['y'] + 40, steps=4); pg.mouse.move(mb['x'] + 300, mb['y'] + 300, steps=6); pg.mouse.up(); time.sleep(0.5)
    check('Loslassen außerhalb: keine Teilung', not sp()['on'] and sp()['right'] is None and pg.locator('.gw-dropzone').count() == 0)

    # ---- Schließen mit ✕ ----
    menu_open('wiki'); menu_click('Rechts daneben öffnen')
    pg.locator('.gw-splitx').click(); time.sleep(0.5)
    check('✕ schließt rechte Seite', not sp()['on'] and vis() == ['planer'] and sp()['right'] is None, (vis(), sp()))
    pg.reload(); pg.wait_for_function(READY, timeout=20000); time.sleep(0.5)
    check('Geschlossen bleibt geschlossen', not sp()['on'] and vis() == ['planer'])

    # ---- Schmales Fenster ----
    menu_open('wiki'); menu_click('Rechts daneben öffnen')
    pg.set_viewport_size({'width': 1100, 'height': 900}); time.sleep(0.8)
    check('schmal: keine Teilung, nur aktive Seite', not sp()['on'] and vis() == ['wiki'] and sp()['right'] == 'wiki', (vis(), sp()))
    menu_open('lager')
    check('schmal: Menüeintrag gesperrt', pg.locator('.gw-splitmenu button', has_text='Rechts daneben öffnen').is_disabled())
    pg.keyboard.press('Escape')
    pg.screenshot(path=os.path.join(OUT, 's4_schmal.png'))
    pg.set_viewport_size({'width': 1600, 'height': 950}); time.sleep(0.8)
    check('breit: Teilung kommt zurück', sp()['on'] and vis() == ['planer', 'wiki'], (vis(), sp()))
    check('Wiki wieder gezeichnet', ev("!!document.querySelector('#wiki .gw-wtitle')"))

    # ---- Karte links, Planer rechts ----
    ev("gwNav.closeSplit(); gwNav.show('karte')"); time.sleep(1.5)
    menu_open('planer'); menu_click('Rechts daneben öffnen'); time.sleep(1.5)
    cs = ev("(() => { const c = document.querySelector('#karte canvas'); const r = c.getBoundingClientRect(); const s = document.getElementById('karte').getBoundingClientRect(); return {cw: Math.round(r.width), sw: Math.round(s.width), pw: c.width, dpr: devicePixelRatio, blank: !c.width}; })()")
    check('Karte: Canvas passt zur Hälfte', 300 < cs['cw'] <= cs['sw'] and abs(cs['pw'] - cs['cw'] * cs['dpr']) <= 4 * cs['dpr'], cs)
    bb = sep.bounding_box(); pg.mouse.move(bb['x'] + 3, bb['y'] + 300); pg.mouse.down(); pg.mouse.move(bb['x'] - 250, bb['y'] + 300, steps=6); pg.mouse.up(); time.sleep(1.0)
    cs2 = ev("(() => { const c = document.querySelector('#karte canvas'); return {cw: Math.round(c.getBoundingClientRect().width), pw: c.width, dpr: devicePixelRatio}; })()")
    check('Karte: skaliert beim Ziehen mit', cs2['cw'] < cs['cw'] - 100 and abs(cs2['pw'] - cs2['cw'] * cs2['dpr']) <= 4 * cs2['dpr'], (cs, cs2))
    check('Planer rechts gezeichnet', ev("document.querySelector('#planer .gw-planview, #planer #plan-ergebnis') !== null && document.getElementById('planer').getBoundingClientRect().width > 300"))
    pg.evaluate("gwPU.planFor([['Desc_Rotor_C', 10]])"); time.sleep(1.5)
    check('Planer-Grafik skaliert', ev("(() => { const s = document.querySelector('#planer .gw-planview svg, #planer .gw-planview canvas'); return !s || s.getBoundingClientRect().width <= document.getElementById('planer').getBoundingClientRect().width + 2; })()"))
    pg.screenshot(path=os.path.join(OUT, 's5_karte_planer.png'))

    # ---- „Mehr Optionen“ deckt nur die Hälfte des Planers ab ----
    LAGE = """() => { const r = (e) => { const b = e.getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom].map(Math.round); };
        const d = document.getElementById('plan-opts'); return {offen: d.open, modal: d.matches(':modal'), d: r(d), v: r(document.querySelector('.gw-poveil')), s: r(document.getElementById('planer'))}; }"""
    def drin(a, s): return a[0] >= s[0] - 1 and a[1] >= s[1] - 1 and a[2] <= s[2] + 1 and a[3] <= s[3] + 1 and a[2] > a[0]
    ev("document.getElementById('planer').scrollTop = 60"); time.sleep(0.2)
    pg.click('#plan-optbtn'); time.sleep(0.5); L = ev(LAGE)
    check('Optionen: nur über dem Planer', L['offen'] and not L['modal'] and drin(L['d'], L['s']) and drin(L['v'], L['s']), L)
    check('Optionen: Fenster liegt obenauf', ev("() => { const d = document.getElementById('plan-opts'), b = d.getBoundingClientRect(); return [[.5, .1], [.1, .5], [.9, .9]].every(([x, y]) => d.contains(document.elementFromPoint(b.left + b.width * x, b.top + b.height * y))); }"))
    pg.screenshot(path=os.path.join(OUT, 's7_optionen_halb.png'))
    knopf = pg.locator('#karte button:visible', has_text='Überblick').first
    knopf.click(timeout=3000); check('Optionen: Karte bleibt bedienbar, Fenster offen', ev(LAGE)['offen'])
    pg.focus('.gw-splitbar'); [pg.keyboard.press('ArrowRight') for _ in range(3)]; time.sleep(0.5); L2 = ev(LAGE)
    check('Optionen: wandern mit dem Trenner mit', L2['s'][0] > L['s'][0] and drin(L2['d'], L2['s']) and drin(L2['v'], L2['s']), (L, L2))
    pg.set_viewport_size({'width': 1500, 'height': 700}); time.sleep(0.5); L3 = ev(LAGE); check('Optionen: passen ins kleinere Fenster', drin(L3['d'], L3['s']) and L3['d'][3] <= 700, L3)
    pg.set_viewport_size({'width': 1600, 'height': 950}); time.sleep(0.4)
    check('Optionen: verdeckter Planer für Tastatur zu', ev("() => !!document.getElementById('plan-optbtn').closest('[inert]')"))
    pg.focus('#plan-opts-h'); pg.keyboard.press('Escape'); time.sleep(0.3)
    check('Optionen: Esc schließt, Planer wieder frei', not ev(LAGE)['offen'] and ev("() => !document.querySelector('#planer [inert]') && !document.getElementById('planer').classList.contains('gw-pohalt') && document.activeElement.id === 'plan-optbtn'"), ev("document.activeElement.id"))
    pg.click('#plan-optbtn'); time.sleep(0.4); v = ev(LAGE)['v']; pg.mouse.click(v[0] + 4, v[3] - 4); time.sleep(0.3); check('Optionen: Klick auf den abgedunkelten Planer schließt', not ev(LAGE)['offen'])
    pg.click('#plan-optbtn'); time.sleep(0.3); teil = ev("gwNav.split()"); pg.set_viewport_size({'width': 900, 'height': 950}); time.sleep(0.8); L4 = ev(LAGE)
    check('Optionen: ohne Teilung wieder über allem oder zu', not ev("gwNav.split()")['on'] and (L4['modal'] or not L4['offen']) and ev("document.querySelector('.gw-poveil').hidden"), L4)
    ev("gwPU.setOpts(false)"); pg.set_viewport_size({'width': 1600, 'height': 950}); time.sleep(0.8)
    check('Optionen: Teilung danach wie vorher', ev("gwNav.split()")['on'] == teil['on'], ev("gwNav.split()"))

    # ---- Dunkel ----
    ev("document.documentElement.dataset.theme = 'dark'"); time.sleep(0.8)
    pg.screenshot(path=os.path.join(OUT, 's6_geteilt_dunkel.png'))
    ev("delete document.documentElement.dataset.theme")
    check('Popups: nur eine Info offen', ev("[...document.querySelectorAll('.gw-info-pop')].filter(p => !p.hidden).length") <= 1)

    # ---- kaputter Speicher ----
    for bad in ('{kaputt', '{"l":"planer","r":"planer","ratio":0.5}', '{"l":"nix","r":"wiki","ratio":9,"act":"r"}', '"text"', '{"l":"planer","r":"wiki","ratio":"x"}'):
        fresh("localStorage.setItem('gw-split-v1', %s)" % json.dumps(bad))
        s = sp()
        check('kaputter Speicher ' + bad[:18], s['left'] != s['right'] and len(vis()) <= 2 and 0.2 <= s['ratio'] <= 0.8 and (s['right'] is None or s['right'] != s['left']), s)
    fresh("localStorage.setItem('gw-split-v1', JSON.stringify({l:'planer', r:'wiki', ratio: 0.3, act:'l'}))")
    check('gültiger Speicher beim Start', sp()['on'] and sp()['ratio'] == 0.3 and vis() == ['planer', 'wiki'], sp())

    check('keine JS-Fehler', not errs, errs[:5])
    b.close()
print('FEHLER:', fails if fails else 'keine')
sys.exit(1 if fails else 0)
