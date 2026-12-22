"""Knoten markieren und in den Ausbau übernehmen (#30): Knopf in der Knotenkarte, ganzer Brunnen, Ring auf der Karte,
Markieren per Auswahl (Rechteck), Liste mit Entfernen, Merken über Neuladen, kaputter gespeicherter Wert, belegte Knoten,
In den Ausbau (anhängen, zusammenzählen, ersetzen, höchstens 30 Zeilen). Bilder nach $GW_TEST_OUT bzw. Temp-Ordner (km*.png).
Aufruf: python3 knotenmarke.py [light|dark] [Breite]"""
import json, os, sys, tempfile, time
BASE = os.environ.get('GW_TEST_URL', 'http://127.0.0.1:8765')
OUT = os.environ.get('GW_TEST_OUT') or tempfile.gettempdir()
from playwright.sync_api import sync_playwright

theme = sys.argv[1] if len(sys.argv) > 1 else 'light'
W = int(sys.argv[2]) if len(sys.argv) > 2 else 1440
out = {}
fails = []
MULT = [0.5, 1, 2]
PK = ['impure', 'normal', 'pure']
ORES = ['Desc_OreIron_C', 'Desc_OreCopper_C', 'Desc_Stone_C', 'Desc_Coal_C', 'Desc_RawQuartz_C', 'Desc_Sulfur_C',
        'Desc_OreBauxite_C', 'Desc_OreGold_C', 'Desc_OreUranium_C', 'Desc_SAM_C']
FIXED = ['Desc_LiquidOil_C', 'Desc_NitrogenGas_C']


def check(name, ok, info=None):
    out[name] = info if info is not None else bool(ok)
    if not ok:
        fails.append(name)


def expected(rows):
    """Ausbau-Zeilen, wie sie aus den markierten Knoten entstehen sollen"""
    exp = {}
    for r in rows:
        if r['res'] in FIXED:
            amt = (60 if r['k'] == 's' else 120) * MULT[r['pur']]
            exp[r['res']] = exp.get(r['res'], 0) + amt
        elif r['res'] in ORES and r['k'] == 'n':
            key = r['res'] + '|' + PK[r['pur']]
            exp[key] = exp.get(key, 0) + 1
    return exp


def got(rows):
    g = {}
    for r in rows:
        if r['res'] in FIXED:
            g[r['res']] = r['amt']
        else:
            assert r['miner'] == 2 and r['clock'] == 100, r
            g[r['res'] + '|' + r['pur']] = r['n']
    return g


def ausbau_rows(pg):
    return pg.evaluate("() => (JSON.parse(localStorage.getItem('gw-ausbau-v1') || '{}').rows || [])")


def open_map(pg, keep=False):
    pg.goto(BASE + '/index.html#karte')
    if not keep:
        pg.evaluate("localStorage.clear(); localStorage.setItem('gw-karte-v1', JSON.stringify({v: 'alt'})); localStorage.setItem('gw-tour-v1', JSON.stringify({done: true})); localStorage.setItem('gw-neu-v1', '99')")
    pg.reload()
    pg.wait_for_function("() => window.gwMainMap && gwMainMap.P && gwMainMap.W && window.gwNodes && gwNodes.rows().length && !document.getElementById('bereich').classList.contains('dash-skeleton')", timeout=20000)
    time.sleep(0.4)


def layer(pg, name, on=True):
    pg.evaluate("([n, on]) => { const c = document.querySelector('#karte .gw-layer[value=' + n + ']'); if (c.checked !== on) c.click(); }", [name, on])
    time.sleep(0.15)


def screen(pg, r):
    pg.evaluate("() => gwMainMap.canvas.scrollIntoView({block: 'center'})")
    time.sleep(0.15)
    return pg.evaluate("(r) => { const st = gwMainMap; const [x, y] = st.toScreen(r.x, r.y); const b = st.canvas.getBoundingClientRect(); return [b.left + x, b.top + y]; }", r)


def click_row(pg, r):
    pt = screen(pg, r)
    pg.mouse.move(pt[0] + 40, pt[1] + 40)
    pg.mouse.move(pt[0], pt[1])
    time.sleep(0.15)
    pg.mouse.click(pt[0], pt[1])
    time.sleep(0.3)


def patch(pg, r, d=22):
    """Pixel rund um einen Knoten (Zeiger weg, damit kein Hover-Ring stört)"""
    return pg.evaluate("""([r, d]) => { const st = gwMainMap; const [x, y] = st.toScreen(r.x, r.y); const k = st.dpr || 1;
      const c = st.canvas.getContext('2d'); return Array.from(c.getImageData(Math.round((x - d) * k), Math.round((y - d) * k), Math.round(2 * d * k), Math.round(2 * d * k)).data); }""", [r, d])


def diff(a, b):
    return sum(1 for i in range(0, min(len(a), len(b)), 4) if abs(a[i] - b[i]) + abs(a[i + 1] - b[i + 1]) + abs(a[i + 2] - b[i + 2]) > 60)


def marks(pg):
    return pg.evaluate("() => JSON.parse(localStorage.getItem('gw-knmark-v1') || '[]')")


def bar(pg):
    return pg.evaluate("() => { const e = document.querySelector('.gw-knm'); return e && !e.hidden ? e.innerText.replace(/\\s+/g, ' ').trim() : ''; }")


with sync_playwright() as p:
    b = p.chromium.launch()
    pg = b.new_page(viewport={'width': W, 'height': 1000}, color_scheme=theme)
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.on('console', lambda m: m.type == 'error' and errs.append(m.text))
    open_map(pg)
    layer(pg, 'node')
    layer(pg, 'well')
    check('leiste_leer_versteckt', bar(pg) == '')

    # 1) Knotenkarte: Markieren
    iron = pg.evaluate("() => gwNodes.rows().filter(r => r.k === 'n' && r.res === 'Desc_OreIron_C' && r.pur >= 0 && !r.o).map(r => ({i: r.i, k: r.k, x: r.x, y: r.y, pur: r.pur, res: r.res}))")
    n0 = iron[0]
    pg.evaluate("(r) => gwMainMap.fit([r.x - 300, r.x + 300, r.y - 300, r.y + 300], 0.9, true)", n0)
    time.sleep(0.5)
    pg.mouse.move(5, 5)
    time.sleep(0.2)
    before = patch(pg, n0)
    click_row(pg, n0)
    btn = pg.locator('.gw-kn-card .gw-kn-markbtn')
    check('karte_knopf', btn.count() == 1 and btn.inner_text() == 'Markieren', btn.inner_text() if btn.count() else None)
    btn.click()
    time.sleep(0.3)
    check('karte_knopf_umgeschaltet', btn.inner_text() == 'Markierung entfernen' and btn.get_attribute('aria-pressed') == 'true', btn.inner_text())
    m1 = marks(pg)
    check('gespeichert_eins', len(m1) == 1 and m1[0] == 'n:%d:%d' % (round(n0['x']), round(n0['y'])), m1)
    check('leiste_eins', '1 Knoten markiert' in bar(pg), bar(pg))
    pg.keyboard.press('Escape')
    pg.evaluate("() => gwNodes.close()")
    pg.mouse.move(5, 5)
    time.sleep(0.4)
    after = patch(pg, n0)
    check('ring_gezeichnet', diff(before, after) > 20, diff(before, after))
    pg.screenshot(path=os.path.join(OUT, 'km1_ring.png'))
    # zweimal Klick: wieder weg, noch einmal: wieder da
    click_row(pg, n0)
    pg.locator('.gw-kn-card .gw-kn-markbtn').click()
    time.sleep(0.2)
    check('karte_entfernen', marks(pg) == [] and bar(pg) == '', marks(pg))
    pg.locator('.gw-kn-card .gw-kn-markbtn').click()
    time.sleep(0.2)
    pg.evaluate("() => gwNodes.close()")

    # 2) Brunnen: ein Klick markiert alle Satelliten des Kerns
    well = pg.evaluate("""() => { const R = gwNodes.rows(); const c = R.find(r => r.k === 'c' && r.sats.length >= 3 && r.sats.every(s => s.res === 'Desc_NitrogenGas_C' && s.pur >= 0));
      return c ? {core: {i: c.i, k: c.k, x: c.x, y: c.y}, sats: c.sats.map(s => ({i: s.i, k: s.k, x: s.x, y: s.y, pur: s.pur, res: s.res}))} : null; }""")
    check('brunnen_gefunden', well is not None)
    pg.evaluate("(r) => gwMainMap.fit([r.x - 250, r.x + 250, r.y - 250, r.y + 250], 0.9, true)", well['core'])
    time.sleep(0.5)
    click_row(pg, well['core'])
    wb = pg.locator('.gw-kn-card .gw-kn-markbtn')
    check('brunnen_knopf', wb.count() == 1 and wb.inner_text() == 'Brunnen markieren', wb.inner_text() if wb.count() else None)
    wb.click()
    time.sleep(0.2)
    pg.evaluate("() => gwNodes.close()")
    check('brunnen_alle_satelliten', len(marks(pg)) == 1 + len(well['sats']), len(marks(pg)))
    pg.screenshot(path=os.path.join(OUT, 'km2_brunnen.png'))

    # 3) Auswahl per Rechteck: sichtbare Knoten darin markieren
    pg.evaluate("() => gwMainMap.fit([-3300, 4300, -3800, 3800], 0.95, true)")
    time.sleep(0.4)
    box = [-2600, -1300, -1400, -100]
    inbox = pg.evaluate("(b) => gwNodes.rows().filter(r => (r.k === 'n' || r.k === 's') && r.x >= b[0] && r.x <= b[1] && r.y >= b[2] && r.y <= b[3] && gwNodes.visible(r, gwMainMap.on)).length", box)
    pg.evaluate("(b) => gwArea.commit({t: 'rect', b}, 'new')", box)
    time.sleep(0.4)
    abtn = pg.locator('.gw-areahead button:has-text("Knoten markieren")')
    check('auswahl_knopf', abtn.count() == 1 and abtn.inner_text() == '%d Knoten markieren' % inbox, abtn.inner_text() if abtn.count() else inbox)
    have = len(marks(pg))
    abtn.click()
    time.sleep(0.3)
    check('auswahl_markiert', len(marks(pg)) == have + inbox, [have, inbox, len(marks(pg))])
    rm = pg.locator('.gw-areahead button:has-text("Markierungen entfernen")')
    check('auswahl_umkehr', rm.count() == 1, pg.evaluate("() => document.querySelector('.gw-areahead').innerText"))
    # Ebene aus: Auswahl zeigt keinen Knoten-Knopf mehr
    layer(pg, 'node', False)
    layer(pg, 'well', False)
    time.sleep(0.3)
    check('auswahl_ebene_aus', pg.locator('.gw-areahead button:has-text("Knoten")').count() + pg.locator('.gw-areahead button:has-text("Markierungen")').count() == 0)
    layer(pg, 'node')
    layer(pg, 'well')
    time.sleep(0.3)
    check('auswahl_ebene_an', pg.locator('.gw-areahead button:has-text("Markierungen entfernen")').count() == 1)
    pg.evaluate("() => gwArea.clear()")
    pg.screenshot(path=os.path.join(OUT, 'km3_auswahl.png'))

    # 4) Merken über Neuladen
    keep = marks(pg)
    open_map(pg, keep=True)
    check('neuladen_gemerkt', len(pg.evaluate("() => gwNodes.marked()")) == len(keep) and ('%d Knoten markiert' % len(keep)) in bar(pg), bar(pg))

    # 5) Liste je Rohstoff mit Entfernen
    pg.evaluate("() => { document.getElementById('gw-kpbtn').click(); }") if pg.evaluate("() => document.getElementById('gw-kpbtn').getAttribute('aria-expanded') !== 'true'") else None
    pg.evaluate("() => { const d = document.querySelector('.gw-knm-list'); d.open = true; d.scrollIntoView({block: 'center'}); }")
    time.sleep(0.2)
    items = pg.evaluate("() => [...document.querySelectorAll('.gw-knm-list li')].map(l => l.innerText.replace(/\\s+/g, ' ').trim())")
    check('liste_gruppen', len(items) >= 2 and any('(Brunnen)' in t for t in items), items)
    pg.screenshot(path=os.path.join(OUT, 'km4_liste.png'))
    first = pg.evaluate("() => parseInt(document.querySelector('.gw-knm-list li .gw-knm-name').textContent)")
    n_before = len(marks(pg))
    pg.locator('.gw-knm-list li .gw-x').first.click()
    time.sleep(0.2)
    check('liste_entfernen', len(marks(pg)) == n_before - first, [n_before, first, len(marks(pg))])

    # 6) belegter Knoten: Hinweis; Wasser-Satellit: zählt für den Ausbau nicht
    busy = pg.evaluate("() => { const r = gwNodes.rows().find(r => r.k === 'n' && r.o && r.res && r.pur >= 0); gwNodes.mark([r], true); return !!r; }")
    time.sleep(0.2)
    check('belegt_hinweis', busy and 'davon inzwischen belegt' in bar(pg), bar(pg))
    pg.evaluate("() => gwNodes.mark([gwNodes.rows().find(r => r.k === 's' && r.res === 'Desc_Water_C')], true)")

    # 7) In den Ausbau: anhängen
    sel = pg.evaluate("() => gwNodes.marked().map(r => ({k: r.k, res: r.res, pur: r.pur}))")
    exp = expected(sel)
    pg.evaluate("() => localStorage.setItem('gw-ausbau-v1', JSON.stringify({rows: [{res: 'Desc_OreIron_C', pur: 'normal', miner: 1, clock: 100, n: 4}]}))")
    open_map(pg, keep=True)
    pg.locator('.gw-knm-go').click()
    time.sleep(0.5)
    check('ausbau_tab', pg.evaluate("() => gwNav.current()") == 'ausbau', pg.evaluate("() => gwNav.current()"))
    toast = pg.evaluate("() => { const t = document.getElementById('gw-toast'); return t && !t.hidden ? t.innerText : ''; }")
    check('ausbau_meldung', 'zum Ausbau hinzugefügt' in toast and '1 nicht übernommen' in toast, toast)
    rows = ausbau_rows(pg)
    check('ausbau_alte_zeile_bleibt', rows[0] == {'res': 'Desc_OreIron_C', 'pur': 'normal', 'miner': 1, 'clock': 100, 'n': 4}, rows[:1])
    check('ausbau_zeilen', got(rows[1:]) == exp, {'erwartet': exp, 'ist': got(rows[1:])})
    shown = pg.evaluate("() => document.querySelectorAll('#ausbau .gw-aurow').length")
    check('ausbau_oberflaeche', shown >= len(rows), [shown, len(rows)])
    pg.screenshot(path=os.path.join(OUT, 'km5_ausbau.png'))
    # noch einmal anhängen: gleiche Zeilen werden zusammengezählt
    pg.evaluate("() => gwNav.show('karte')")
    time.sleep(0.3)
    pg.locator('.gw-knm-go').click()
    time.sleep(0.4)
    rows2 = ausbau_rows(pg)
    check('ausbau_zusammengezaehlt', len(rows2) == len(rows) and got(rows2[1:]) == {k: v * 2 for k, v in exp.items()}, got(rows2[1:]))
    # ersetzen
    pg.evaluate("() => gwNav.show('karte')")
    time.sleep(0.3)
    pg.locator('.gw-knm button:has-text("Ausbau ersetzen")').click()
    time.sleep(0.4)
    rows3 = ausbau_rows(pg)
    check('ausbau_ersetzt', got(rows3) == exp, got(rows3))

    # 8) höchstens 30 Zeilen
    lim = pg.evaluate("""() => { const rows = []; ['Desc_OreIron_C', 'Desc_OreCopper_C', 'Desc_Stone_C'].forEach(res => ['impure', 'normal', 'pure'].forEach(pur => [1, 2, 3].forEach(miner => rows.push({res, pur, miner, clock: 100, n: 1}))));
      ['Desc_Coal_C'].forEach(res => ['impure', 'normal', 'pure'].forEach(pur => rows.push({res, pur, miner: 1, clock: 100, n: 1})));
      const a = gwAusbau.take(rows, true); const b = gwAusbau.take([{res: 'Desc_SAM_C', pur: 'pure', miner: 2, clock: 100, n: 1}, {res: 'Desc_OreIron_C', pur: 'pure', miner: 2, clock: 100, n: 3}], false);
      return {a, b, len: JSON.parse(localStorage.getItem('gw-ausbau-v1')).rows.length}; }""")
    check('grenze_30', lim['a'] == {'added': 30, 'dropped': 0} and lim['b'] == {'added': 1, 'dropped': 1} and lim['len'] == 30, lim)

    # 8b) mehr als 99 gleiche Miner: der Rest kommt in eine weitere Zeile
    big = pg.evaluate("""() => { const a = gwAusbau.take([{res: 'Desc_OreIron_C', pur: 'normal', miner: 2, clock: 100, n: 60}], true);
      const b = gwAusbau.take([{res: 'Desc_OreIron_C', pur: 'normal', miner: 2, clock: 100, n: 150}], false);
      return {a, b, n: JSON.parse(localStorage.getItem('gw-ausbau-v1')).rows.map(r => r.n)}; }""")
    check('ueber_99_aufgeteilt', big['n'] == [99, 99, 12] and big['b'] == {'added': 1, 'dropped': 0}, big)

    # 8c) geteilte Ansicht: der Ausbau geht in die andere Hälfte, die Karte bleibt
    if pg.evaluate("() => { gwNav.show('karte', {activate: true}); return gwNav.openSide('wiki', 'r'); }"):
        pg.evaluate("() => gwNav.show('karte', {activate: true})")
        time.sleep(0.4)
        pg.evaluate("() => gwNodes.mark([gwNodes.rows().find(r => r.k === 'n' && r.res === 'Desc_Coal_C' && r.pur >= 0)], true)")
        time.sleep(0.2)
        pg.locator('.gw-knm-go').click()
        time.sleep(0.5)
        sp = pg.evaluate("gwNav.split()")
        check('geteilt_karte_bleibt', sp['on'] and sp['left'] == 'karte' and sp['right'] == 'ausbau', sp)
        pg.evaluate("() => gwNav.closeSplit()")
        time.sleep(0.3)
    else:
        check('geteilt_karte_bleibt', W < 1300, 'Fenster zu schmal für die geteilte Ansicht')

    # 9) Alle entfernen
    pg.evaluate("() => gwNav.show('karte')")
    time.sleep(0.3)
    pg.locator('.gw-knm button:has-text("Alle entfernen")').click()
    time.sleep(0.2)
    check('alle_entfernt', marks(pg) == [] and bar(pg) == '', marks(pg))
    # nur Wasser markiert: „Ausbau ersetzen“ leert den Ausbau nicht
    pg.evaluate("() => gwNodes.mark([gwNodes.rows().find(r => r.k === 's' && r.res === 'Desc_Water_C')], true)")
    time.sleep(0.2)
    keep_rows = ausbau_rows(pg)
    pg.locator('.gw-knm button:has-text("Ausbau ersetzen")').click()
    time.sleep(0.3)
    check('nur_wasser_bleibt', len(keep_rows) > 0 and ausbau_rows(pg) == keep_rows and pg.evaluate("() => gwNav.current()") == 'karte', len(ausbau_rows(pg)))
    pg.locator('.gw-knm button:has-text("Alle entfernen")').click()
    time.sleep(0.2)

    # 10) kaputter gespeicherter Wert
    # viele Markierungen: alle markierbaren Knoten der Welt überstehen das Neuladen
    nall = pg.evaluate("() => { const all = gwNodes.rows().filter(r => r.k === 'n' || r.k === 's'); gwNodes.mark(all, true); return all.length; }")
    open_map(pg, keep=True)
    check('alle_knoten_gemerkt', nall > 500 and pg.evaluate("() => gwNodes.marked().length") == nall, [nall, pg.evaluate("() => gwNodes.marked().length")])
    pg.evaluate("() => localStorage.setItem('gw-knmark-v1', '{kaputt')")
    open_map(pg, keep=True)
    check('kaputt_ohne_fehler', pg.evaluate("() => gwNodes.marked().length") == 0 and bar(pg) == '')
    pg.evaluate("() => localStorage.setItem('gw-knmark-v1', JSON.stringify(['n:1:2', 5, null, {}]))")
    open_map(pg, keep=True)
    check('fremde_werte_ohne_fehler', pg.evaluate("() => gwNodes.marked().length") == 0)

    check('keine_fehler', not errs, errs[:5])
    b.close()

print(json.dumps(out, ensure_ascii=False, indent=1))
if fails:
    print('FEHLT:', ', '.join(fails))
    sys.exit(1)
