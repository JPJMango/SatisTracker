"""Ressourcenknoten auf der Karte: Panel, Filter, nur freie, Klick-Details, Suche nach dem nächsten freien Knoten,
einmal ohne (Rohstoff und Reinheit aus der festen Liste im Spielstand-Datensatz) und einmal zusätzlich mit nachgebautem FRM-Server (fakefrm/server.py). Bilder nach $GW_TEST_OUT bzw. Temp-Ordner (k*.png).
Aufruf: python3 knoten.py [light|dark] [Breite]"""
import json, os, subprocess, sys, tempfile, time
BASE = os.environ.get('GW_TEST_URL', 'http://127.0.0.1:8765')
OUT = os.environ.get('GW_TEST_OUT') or tempfile.gettempdir()
HERE = os.path.dirname(os.path.abspath(__file__))
from playwright.sync_api import sync_playwright

theme = sys.argv[1] if len(sys.argv) > 1 else 'dark'
W = int(sys.argv[2]) if len(sys.argv) > 2 else 1440
PORT = 8081
out = {}
fails = []


def check(name, ok, info=None):
    out[name] = info if info is not None else bool(ok)
    if not ok:
        fails.append(name)


def open_map(b, live):
    pg = b.new_page(viewport={'width': W, 'height': 1000}, color_scheme=theme)
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.on('console', lambda m: m.type == 'error' and errs.append(m.text))
    pg.goto(BASE + '/index.html#karte')
    pg.evaluate("localStorage.clear(); localStorage.setItem('gw-karte-v1', JSON.stringify({v: 'alt'})); localStorage.setItem('gw-tour-v1', JSON.stringify({done: true})); localStorage.setItem('gw-neu-v1', '99')")
    if live:
        pg.evaluate("localStorage.setItem('gw-live-v1', JSON.stringify({on: true, base: '127.0.0.1:%d', every: 1}))" % PORT)
    pg.goto(BASE + '/index.html#karte')
    pg.reload()
    pg.wait_for_function("() => window.gwMainMap && gwMainMap.P && gwMainMap.W && window.gwNodes && gwNodes.rows().length", timeout=20000)
    time.sleep(0.4)
    pg.click('#gw-kpbtn')  # Ebenen-Leiste ist standardmäßig zu
    pg.evaluate("document.getElementById('gw-kn').open = true")
    pg.wait_for_selector('.gw-kn-tab', timeout=5000)
    return pg, errs


def layer(pg, name, on=True):
    pg.evaluate("([n, on]) => { const c = document.querySelector('#karte .gw-layer[value=' + n + ']'); if (c.checked !== on) c.click(); }", [name, on])
    time.sleep(0.15)


def click_row(pg, r):
    """Klick auf die Bildschirmstelle eines Knotens"""
    pg.evaluate("() => gwMainMap.canvas.scrollIntoView({block: 'center'})")
    time.sleep(0.15)
    pt = pg.evaluate("(r) => { const st = gwMainMap; const [x, y] = st.toScreen(r.x, r.y); const b = st.canvas.getBoundingClientRect(); return [b.left + x, b.top + y]; }", r)
    pg.mouse.move(pt[0] + 40, pt[1] + 40)
    pg.mouse.move(pt[0], pt[1])
    time.sleep(0.15)
    tip = pg.evaluate("() => gwMainMap.tip.style.display !== 'none' ? gwMainMap.tip.innerText : ''")
    pg.mouse.click(pt[0], pt[1])
    time.sleep(0.3)
    return tip


def run(pg, live):
    tag = 'live_' if live else 'ohne_'
    errs_before = 0
    nodes = pg.evaluate("() => gwNodes.rows().map(r => ({i: r.i, k: r.k, x: r.x, y: r.y, z: r.z, o: r.o, pur: r.pur, res: r.res}))")
    check(tag + 'anzahl', len(nodes) == 625, len(nodes))
    check(tag + 'belegt', sum(1 for n in nodes if n['o']) > 0, sum(1 for n in nodes if n['o']))
    # Panel
    tab = pg.evaluate("() => [...document.querySelectorAll('.gw-kn-tab tbody tr')].map(tr => tr.innerText.replace(/\\s+/g, ' ').trim())")
    check(tag + 'zeilen', len(tab) >= 3, tab[:6])
    head = pg.evaluate("() => [...document.querySelectorAll('.gw-kn-tab thead th')].map(t => t.innerText.trim())")
    check(tag + 'kopf', len(head) >= 2, head)
    hint = pg.evaluate("() => !!document.querySelector('.gw-kn-note .gw-info')")
    check(tag + 'hinweis_info', hint)
    check(tag + 'summe', 'Knoten' in pg.text_content('.gw-kn-sum'), pg.text_content('.gw-kn-sum'))
    check(tag + 'rohstoffe', any('Iron Ore' in t for t in tab), tab[:4])
    check(tag + 'spalten', head[1:4] and 'rein' in ' '.join(head), head)
    check(tag + 'res_option', pg.evaluate("() => document.querySelector('.gw-kn-sres').options.length") > 3)
    check(tag + 'such_filter_aktiv', pg.evaluate("() => !document.querySelector('.gw-kn-sres').disabled && !document.querySelector('.gw-kn-smin').disabled"))
    if not live:
        known = pg.evaluate("() => gwNodes.rows().filter(r => r.k === 'n' && r.res && r.pur >= 0).length")
        check('ohne_alle_knoten_bekannt', known == sum(1 for n in nodes if n['k'] == 'n'), known)
        check('ohne_geysir_reinheit', pg.evaluate("() => gwNodes.rows().filter(r => r.k === 'g').every(r => r.pur >= 0)"))
    # Ebenen: Knoten an
    layer(pg, 'node')
    pg.evaluate("() => gwMainMap.fit([-3300, 4300, -3800, 3800], 0.95, true)")
    time.sleep(0.4)
    vis = pg.evaluate("() => gwMainMap.knVis.length")
    check(tag + 'sichtbar_knoten', vis > 300, vis)
    pg.screenshot(path=os.path.join(OUT, 'k_%swelt.png' % tag))
    layer(pg, 'well'); layer(pg, 'geyser')
    vis2 = pg.evaluate("() => gwMainMap.knVis.length")
    check(tag + 'sichtbar_alle', vis2 == 625 or vis2 > vis, vis2)
    # Reinheit ein-/ausblenden
    if True:
        pg.evaluate("document.querySelector('.gw-kn-pur[data-pur=\"2\"]').click()")
        time.sleep(0.2)
        left = pg.evaluate("() => gwMainMap.knVis.filter(r => r.pur === 2).length")
        check(tag + 'rein_ausgeblendet', left == 0, left)
        pg.evaluate("document.querySelector('.gw-kn-pur[data-pur=\"2\"]').click()")
        # Rohstoff abwählen
        pg.evaluate("document.querySelector('.gw-kn-res[data-key=\"n|Desc_OreIron_C\"]').click()")
        time.sleep(0.2)
        left = pg.evaluate("() => gwMainMap.knVis.filter(r => r.k === 'n' && r.res === 'Desc_OreIron_C').length")
        check(tag + 'eisen_ausgeblendet', left == 0, left)
        pg.evaluate("document.querySelector('.gw-kn-res[data-key=\"n|Desc_OreIron_C\"]').click()")
    # nur freie
    pg.evaluate("document.querySelector('.gw-kn-free').click()")
    time.sleep(0.2)
    occ = pg.evaluate("() => gwMainMap.knVis.filter(r => r.o).length")
    check(tag + 'nur_freie', occ == 0 and pg.evaluate("() => gwMainMap.knVis.length") < vis2, occ)
    pg.evaluate("document.querySelector('.gw-kn-free').click()")
    time.sleep(0.2)
    # Klick auf einen belegten Miner-Knoten: Details
    occ_node = next(n for n in nodes if n['o'] and n['k'] == 'n')
    pg.evaluate("(r) => gwMainMap.fit([r.x - 40, r.x + 40, r.y - 40, r.y + 40], 0.9, true)", occ_node)
    time.sleep(0.5)
    tip = click_row(pg, occ_node)
    card = pg.evaluate("() => { const c = document.querySelector('.gw-kn-card'); return c && !c.hidden ? c.innerText.replace(/\\s+/g, ' ') : ''; }")
    check(tag + 'tooltip', 'belegt' in tip, tip.replace('\n', ' | '))
    check(tag + 'karte_miner', 'Miner' in card or 'Ölpumpe' in card or 'Pump' in card, card)
    check(tag + 'karte_hoehe', 'Höhe' in card and 'Insel' in card, card)
    check(tag + 'karte_mk', 'Miner Mk.3' in card or 'Ölpumpe' in card, 'Mk.1-3 bei 100 % und 250 %')
    check(tag + 'karte_reinheit', any(p in card for p in ('unrein', 'normal', 'rein')), card[:80])
    pg.screenshot(path=os.path.join(OUT, 'k_%skarte.png' % tag))
    pg.keyboard.press('Escape')
    time.sleep(0.2)
    check(tag + 'esc_schliesst', pg.evaluate("() => { const c = document.querySelector('.gw-kn-card'); return !c || c.hidden; }"))
    # Brunnen-Gruppe
    core = next(n for n in nodes if n['k'] == 'c')
    pg.evaluate("(r) => gwMainMap.fit([r.x - 80, r.x + 80, r.y - 80, r.y + 80], 0.9, true)", core)
    time.sleep(0.4)
    click_row(pg, core)
    card = pg.evaluate("() => { const c = document.querySelector('.gw-kn-card'); return c && !c.hidden ? c.innerText.replace(/\\s+/g, ' ') : ''; }")
    check(tag + 'brunnen_gruppe', 'Satelliten' in card and 'Kern' in card, card)
    pg.screenshot(path=os.path.join(OUT, 'k_%sbrunnen.png' % tag))
    pg.keyboard.press('Escape')
    # Suche: nächster freier Knoten
    pg.evaluate("gwMainMap.fit(null, 0.88, true)")
    pg.select_option('.gw-kn-from', index=0)
    pg.select_option('.gw-kn-kind', 'n')
    time.sleep(0.2)
    res = pg.evaluate("() => [...document.querySelectorAll('.gw-kn-hit')].map(b => ({t: b.innerText.replace(/\\s+/g, ' '), d: parseFloat(b.querySelector('.gw-kn-hd').textContent.replace(/\\./g, '').replace(',', '.'))}))")
    check(tag + 'suche_treffer', len(res) >= 3, res[:3])
    check(tag + 'suche_sortiert', all(res[i]['d'] <= res[i + 1]['d'] for i in range(len(res) - 1)), [r['d'] for r in res])
    check(tag + 'suche_hoehe', any('↑' in r['t'] or '↓' in r['t'] for r in res), res[0]['t'] if res else '')
    if True:
        pg.select_option('.gw-kn-sres', 'Desc_OreIron_C')
        pg.select_option('.gw-kn-smin', '2')
        time.sleep(0.3)
        res2 = pg.evaluate("() => [...document.querySelectorAll('.gw-kn-hit .gw-kn-hn')].map(b => b.textContent)")
        check(tag + 'suche_eisen_rein', len(res2) >= 1 and all(t == 'Iron Ore · rein' for t in res2), res2)
        pg.screenshot(path=os.path.join(OUT, 'k_%ssuche.png' % tag))
    z0 = pg.evaluate("() => gwMainMap.ppm()")
    pg.click('.gw-kn-hit >> nth=0')
    time.sleep(0.9)
    z1 = pg.evaluate("() => gwMainMap.ppm()")
    check(tag + 'suche_zoomt', z1 > z0 * 2, [round(z0, 2), round(z1, 2)])
    check(tag + 'suche_karte_offen', pg.evaluate("() => { const c = document.querySelector('.gw-kn-card'); return !!c && !c.hidden; }"))
    pg.keyboard.press('Escape')
    # Brunnen und Geysir suchen
    for kind in ('s', 'g'):
        pg.select_option('.gw-kn-kind', kind)
        time.sleep(0.2)
        pg.select_option('.gw-kn-sres', '')
        pg.select_option('.gw-kn-smin', '0')
        n = pg.evaluate("() => document.querySelectorAll('.gw-kn-hit').length")
        check(tag + 'suche_' + kind, n >= 1, n)
    # Startpunkte
    opts = pg.evaluate("() => [...document.querySelectorAll('.gw-kn-from option')].map(o => o.value)")
    check(tag + 'start_insel_spieler', any(o.startswith('i:') for o in opts) and any(o.startswith('p:') for o in opts), opts[:3] + opts[-2:])


with sync_playwright() as p:
    b = p.chromium.launch()
    # 1. ohne Live-Daten
    pg, errs = open_map(b, False)
    run(pg, False)
    out['errs_ohne'] = errs
    # Messung: Auswahl als Startpunkt
    pg.evaluate("gwArea.commit({t: 'rect', b: [-2600, -2300, -1300, -1000]}, 'new')")
    time.sleep(0.3)
    pg.focus('.gw-kn-from')
    pg.evaluate("() => document.querySelector('.gw-kn-from').dispatchEvent(new Event('focus'))")
    check('ohne_start_auswahl', pg.evaluate("() => [...document.querySelectorAll('.gw-kn-from option')].some(o => o.value === 'sel')"))
    pg.close()
    # 2. mit nachgebautem FRM
    env = dict(os.environ, PYTHONUTF8='1')
    srv = subprocess.Popen([sys.executable, os.path.join(HERE, 'fakefrm', 'server.py'), os.path.join(HERE, '..', '..', 'ui', 'dev-data.json'), str(PORT)], env=env)
    try:
        time.sleep(1.2)
        pg, errs = open_map(b, True)
        pg.wait_for_function("() => gwNodes.live()", timeout=15000)
        time.sleep(0.5)
        run(pg, True)
        out['errs_live'] = errs
        # Auswertung tolerant gegenüber anderen Formaten
        out['parse'] = pg.evaluate("""() => {
          const a = gwNodes.parseFrm('n', {Nodes: [{Name: 'Iron Ore', Purity: 'RP_Inpure', location: {x: 100, y: 200, z: 300}, Occupied: true},
            {ClassName: '/Game/FactoryGame/Resource/RawResources/OreCopper/Desc_OreCopper.Desc_OreCopper_C', purity: 2, Location: {x: 0, y: 0, z: 0}},
            {Name: 'Limestone', Purity: {Name: 'Normal'}, x: 5, y: 6, z: 7, exploited: false}, {nothing: 1}]});
          return a.map(e => [e.res, e.pur, e.occ, e.x, e.y, e.z]);
        }""")
        check('parse_formate', out['parse'] == [['Desc_OreIron_C', 0, True, 1, 2, 3], ['Desc_OreCopper_C', 2, None, 0, 0, 0], ['Desc_Stone_C', 1, False, 0.05, 0.06, 0.07]], out['parse'])
        pg.close()
    finally:
        srv.terminate()
    b.close()
out['fehler'] = fails
print(json.dumps(out, ensure_ascii=False, indent=1))
sys.exit(1 if fails or out.get('errs_ohne') or out.get('errs_live') else 0)
