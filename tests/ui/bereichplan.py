"""Kartenbereich in den Planer: Überschuss der Auswahl als Eingänge übernehmen (alles, einzeln, ersetzen, entfernen), Ware ist schon Ziel,
Sprung zum Planer, geteilte Ansicht, Rechnung stimmt, leere Auswahl, dunkel. Bilder nach $GW_TEST_OUT bzw. Temp-Ordner (bp_*.png)."""
import os, sys, tempfile
BASE = os.environ.get('GW_TEST_URL', 'http://127.0.0.1:8765')
OUT = os.environ.get('GW_TEST_OUT') or tempfile.gettempdir()
from playwright.sync_api import sync_playwright
sys.stdout.reconfigure(encoding='utf-8')
fails, errs = [], []
def check(name, ok, info=''):
    print(('ok   ' if ok else 'FAIL ') + name, '' if ok else info)
    if not ok: fails.append(name)
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1600, 'height': 950}); ev = pg.evaluate; W = lambda t=350: pg.wait_for_timeout(t)
    pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: m.type == 'error' and errs.append(m.text))
    pg.goto(BASE + '/index.html#karte')
    ev("() => { localStorage.clear(); localStorage.setItem('gw-tour-v1', '{\"done\":true}'); localStorage.setItem('gw-neu-v1', '99.0.0'); localStorage.setItem('gw-karte-v1', JSON.stringify({v: 'ueberblick'})); }")
    pg.reload(); pg.wait_for_function("() => window.gwMainMap && gwMainMap.P && window.gwArea && dash.data('plan').status === 'ok'", timeout=20000); W(800)
    inp = lambda: dict((x.split('=')[0], float(x.split('=')[1])) for x in ev("() => dash.params().planInputs || []"))
    zeilen = lambda: ev("() => [...document.querySelectorAll('#bereich .gw-acol.out li')].map((l) => ({id: l.querySelector('.n').dataset.item, t: l.innerText, zu: l.querySelector('.gw-aplan').disabled, k: l.querySelector('.gw-aplan').textContent}))")
    # Insel mit dem größten Angebot verschiedener Waren wählen
    isl = ev("() => dash.data('islands').data.map((i) => i.id)"); best = (0, None)
    for i in isl[:12]:
        ev("(i) => gwArea.isle(i)", i); W(60); n = len(zeilen()); best = max(best, (n, i))
    ev("(i) => gwArea.isle(i)", best[1]); W(); Z = zeilen(); print('     ', best, [z['t'].replace('\n', ' ') for z in Z][:6]); check('Bereich hat Überschuss', len(Z) >= 2, Z)
    ev("() => dash.setParams({planItem: 'Desc_ComputerSuper_C', planMore: [], planInputs: []})"); W()
    # einzeln: +, danach ✓, wieder weg; kein Sprung
    kn = pg.locator('#bereich .gw-aplan'); a = Z[0]['id']; kn.nth(0).click(); W()
    check('+ trägt genau diese Ware ein', list(inp()) == [a] and kn.nth(0).inner_text() == '✓' and kn.nth(0).get_attribute('aria-pressed') == 'true', inp()); check('+ bleibt auf der Karte', ev("() => !document.getElementById('karte').hidden"))
    soll = inp()[a]; kn.nth(0).click(); W(); check('✓ nimmt sie wieder heraus', not inp() and kn.nth(0).inner_text() == '+', inp())
    # andere Menge im Planer: ersetzen statt addieren
    ev("(a) => dash.setParams({planInputs: [a + '=1.5', 'Desc_Cement_C=7']})", a); W(); check('andere Menge wird erkannt', kn.nth(0).inner_text() == '↻', kn.nth(0).inner_text())
    kn.nth(0).click(); W(); check('Menge ersetzt, anderer Eingang bleibt', inp() == {a: soll, 'Desc_Cement_C': 7.0} or (a == 'Desc_Cement_C'), inp())
    # Ware ist schon Ziel
    ev("(a) => dash.setParams({planItem: a, planInputs: []})", a); W(); check('Ziel des Plans ist gesperrt', kn.nth(0).is_disabled())
    pg.locator('#bereich').scroll_into_view_if_needed(); pg.screenshot(path=OUT + '/bp_karte.png')
    # alles übernehmen
    alle = pg.locator('#bereich .gw-acolh .gw-btn'); alle.click(); W(700); check('alles: ohne das Ziel, Sprung zum Planer', a not in inp() and set(z['id'] for z in Z[1:]) <= set(inp()) and ev("() => !document.getElementById('planer').hidden"), inp())
    m1 = inp(); ev("() => gwNav.show('karte')"); W(); alle.click(); W(); check('zweimal übernehmen verdoppelt nichts', inp() == m1)
    # Plan nutzt die Eingänge wirklich
    r = ev("""() => { const R = dash.data('recipes').data, z = [...dash.params().planInputs].map((s) => s.split('='));
        for (const [id, v] of z) { const rec = R.find((r) => r.std !== false && r.unlocked && r.ins.some((i) => i[0] === id) && r.outs[0][0] !== id && !z.some((q) => q[0] === r.outs[0][0]));
          if (!rec) continue; const rows = gwPlan(R, dash.data('items').data, Object.assign({}, dash.params(), {planItem: rec.outs[0][0], planMore: [], planRate: 1, planMode: 'target', planPick: [rec.outs[0][0] + '=' + rec.id]}));
          return rows.filter((x) => x.supplied).map((x) => x.itemId); } return null; }""")
    check('Planer rechnet mit den Eingängen', bool(r), r)
    # geteilt: Karte bleibt, Planer daneben ändert sich
    ev("() => { dash.setParams({planItem: 'Desc_ComputerSuper_C', planInputs: []}); gwNav.show('karte'); gwNav.openSide('planer', 'r'); }"); W(900)
    if not ev("() => { const e = document.querySelector('#bereich .gw-acolh .gw-btn'), r = e.getBoundingClientRect(); return e.contains(document.elementFromPoint(r.left + 5, r.top + 5)); }"): pg.screenshot(path=OUT + '/bp_geteilt0.png'); pg.locator('#karte .gw-mv-dh').click(); W(500)
    alle.click(); W(700); check('geteilt: beide Seiten bleiben', len(inp()) >= len(Z) - 1 and ev("() => !document.getElementById('karte').hidden && !document.getElementById('planer').hidden"), inp())
    check('Zeilen laufen nicht über', ev("() => [...document.querySelectorAll('#bereich .gw-acol.out li')].every((l) => l.scrollWidth <= l.clientWidth + 1)")); pg.screenshot(path=OUT + '/bp_geteilt.png')
    # Entfernen im Planer schlägt auf die Karte durch
    ev("() => dash.setParams({planInputs: []})"); W(); check('Planer geleert: Karte zeigt wieder +', all(z['k'] == '+' or z['zu'] for z in zeilen()), zeilen()[:3])
    ev("() => { gwNav.closeSplit(); document.documentElement.dataset.theme = 'dark'; gwNav.show('karte'); }"); W(600); kn.nth(1).click(); W(); pg.locator('#bereich').scroll_into_view_if_needed(); pg.screenshot(path=OUT + '/bp_dunkel.png')
    ev("() => gwArea.clear()"); W(); check('ohne Auswahl kein Knopf', pg.locator('#bereich .gw-acolh').count() == 0)
    check('keine JS-Fehler', not errs, errs[:3]); b.close()
print('FEHLER:', fails or 'keine'); sys.exit(1 if fails else 0)
