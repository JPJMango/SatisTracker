"""Ausbau, „Produkt wählen“: Rohstoffe gegen eine unabhängige Rechnung, nur freie Knoten im Umkreis, Fehlendes, Weglassen, Ort per Klick,
Module, Sprung in Planer und Karte, geteilte Ansicht, Leiste unten, ohne Spielstand. Bilder nach $GW_TEST_OUT bzw. Temp-Ordner (so_*.png)."""
import json, os, tempfile
BASE = os.environ.get('GW_TEST_URL', 'http://127.0.0.1:8765')
OUT = os.environ.get('GW_TEST_OUT') or tempfile.gettempdir()
from playwright.sync_api import sync_playwright
fails, errs = [], []
def check(name, ok, info=''):
    print(('ok   ' if ok else 'FAIL ') + name, '' if ok else info)
    if not ok: fails.append(name)
READY = "() => window.gwStandort && document.querySelectorAll('.gw-somod').length > 0 && document.querySelectorAll('.gw-sores').length > 0"
def start(pg, st=None, extra='', theme='light', tab='ausbau'):
    pg.goto(BASE + '/index.html#' + tab)
    pg.evaluate("([s, t]) => { localStorage.clear(); localStorage.setItem('gw-tour-v1', '{\"done\":true}'); localStorage.setItem('gw-neu-v1', '99.0.0'); localStorage.setItem('gw-personal-v1', JSON.stringify({look: {theme: t}})); if (s) localStorage.setItem('gw-standort-v1', JSON.stringify(s)); }", [st, theme])
    if extra: pg.evaluate(extra)
    pg.reload()
def fertig(pg): pg.wait_for_function(READY, timeout=20000); pg.wait_for_timeout(700)
def breit(pg): return pg.evaluate("() => { const s = document.getElementById('gw-so'), r = s.getBoundingClientRect(); return [...s.querySelectorAll('*')].filter((e) => !e.closest('.gw-combo-pop, .gw-info-pop, .map') && e.getBoundingClientRect().width && e.getBoundingClientRect().right > r.right + 1).map((e) => e.className || e.tagName).slice(0, 5); }")

# Liest den Vorschlag aus der Seite und rechnet unabhängig nach (Knoten direkt aus dem Datensatz, nicht über gwNodes)
PROBE = """([item, rate, ort, R]) => {
  const N = dash.data('nodes').data, rows = gwPlan(dash.data('recipes').data, dash.data('items').data, {planItem: item, planRate: rate, planMode: 'target'});
  const need = new Map(rows.filter((r) => r.kind === 'raw' && r.raw && r.itemId !== 'Desc_Water_C').map((r) => [r.itemId, r.rate]));
  const src = gwStandort.quellen(gwNodes.rows(), {mk: 3, clock: 1, belt: 1200, pipe: 600}), t0 = performance.now(), L = gwStandort.orte(src, need, ort, R, null), ms = performance.now() - t0, bad = [];
  L.forEach((o, i) => need.forEach((v, id) => {
    const P = o.picks.filter((p) => p.s.res === id), sum = P.reduce((a, p) => a + p.use, 0), miss = o.miss.get(id) || 0;
    if (Math.abs(sum + miss - v) > 1e-3) bad.push([i, id, 'Summe', sum, miss, v]);
    if (new Set(P.map((p) => p.s.key)).size !== P.length) bad.push([i, id, 'doppelt']);
    P.forEach((p) => {
      const n = N.find((q) => q.x === p.s.x && q.y === p.s.y && (p.s.art === 'n' ? q.k === 'n' : q.k === 'c'));
      if (!n || (p.s.art === 'n' && (n.o || n.r !== id))) bad.push([i, id, 'belegt oder falsch', n]);
      if (p.s.art === 'n' && id !== 'Desc_LiquidOil_C' && Math.abs(p.s.cap - [120, 240, 480][n.p]) > 1e-6) bad.push([i, id, 'Menge', p.s.cap, n.p]);
      if (p.use > p.s.cap + 1e-6) bad.push([i, id, 'zu viel']);
      const mid = ort || o.ort; if (Math.hypot(p.s.x - mid.x, p.s.y - mid.y) > R + 1) bad.push([i, id, 'zu weit']);
      if (miss <= 0 && P.reduce((a, q) => a + (q === p ? 0 : q.s.cap), 0) >= v - 1e-6) bad.push([i, id, 'unnötig']);
    });
    // fehlt etwas, dann darf in der Umgebung keine freie Stelle übrig sein
    if (miss > 1e-6 && P.length < src.filter((s) => s.res === id && !s.occ && Math.hypot(s.x - (ort || o.ort).x, s.y - (ort || o.ort).y, ort ? 0 : s.z - o.ort.z) <= R).length) bad.push([i, id, 'übersehen']);
  }));
  return {n: L.length, bad: bad.slice(0, 5), ms: Math.round(ms), need: [...need], miss: L[0] ? [...L[0].miss] : null, len: L.map((o) => Math.round(o.wert)), pos: L.map((o) => [o.ort.x, o.ort.y])};
}"""
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1440, 'height': 900})
    pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: m.type == 'error' and errs.append(m.text))
    ev = pg.evaluate
    start(pg); fertig(pg)
    check('Ausbau öffnet mit „Produkt wählen“', ev("() => gwStandort.mode() === 'ziel' && !document.getElementById('gw-so').hidden && document.querySelector('.gw-ausbau').hidden"))
    pg.screenshot(path=OUT + '/so_hell.png', full_page=True)
    for item, rate, ort, R in [('Desc_ModularFrame_C', 10, None, 1000), ('Desc_Motor_C', 20, None, 1000), ('Desc_ModularFrameHeavy_C', 10, None, 2000), ('Desc_ComputerSuper_C', 2, None, 2000), ('Desc_Plastic_C', 200, None, 2000), ('Desc_Computer_C', 5, {'x': -466, 'y': -1531, 'z': 111}, 1000), ('Desc_AluminumPlate_C', 60, None, 500), ('Desc_IronPlate_C', 5000, None, 500)]:
        r = ev(PROBE, [item, rate, ort, R]); print('    ', item, r['n'], 'Orte', r['ms'], 'ms, fehlt', r['miss'], r['len'])
        check('Vorschlag stimmt: ' + item, not r['bad'] and (r['n'] or not r['need']), r)
        check('schnell genug: ' + item, r['ms'] < 1500, r['ms'])
        check('bester Standort zuerst: ' + item, all(a <= c for a, c in zip(r['len'], r['len'][1:])), r['len'])
    # Bedienung: Ware, Menge, Umkreis
    inp = pg.locator('#gw-so .gw-combo-in'); inp.click(); inp.fill('heavy modular'); pg.keyboard.press('Enter'); pg.wait_for_timeout(700)
    pg.locator('#gw-so-rate').fill('5'); pg.wait_for_timeout(600)
    t = ev("() => document.querySelector('[data-draw=somod]').innerText"); check('Module zum Heavy Modular Frame', 'Heavy Modular Frame' in t and 'Endprodukt' in t and 'für Modul' in t, t[:200])
    res = ev("() => [...document.querySelectorAll('.gw-soreskopf b')].map((x) => x.textContent)"); check('je Rohstoff ein Block', 'Iron Ore' in res and 'Limestone' in res and 'Coal' in res, res)
    n = pg.locator('.gw-soliste li.an').count(); first = pg.locator('.gw-soliste li.an').first.inner_text(); check('genutzte Knoten mit Reinheit und Entfernung', n > 0 and 'genutzt' in first, first)
    check('jede Knotenzeile steht in einer Zeile', ev("() => [...document.querySelectorAll('.gw-soliste li')].every((l) => l.offsetHeight < 34 && l.scrollWidth <= l.clientWidth + 1)"))
    pg.screenshot(path=OUT + '/so_heavy.png', full_page=True)
    # Weglassen und wieder nehmen
    keys = "() => JSON.parse(localStorage.getItem('gw-standort-v1')).skip"
    pg.locator('.gw-soliste li.an .gw-x').first.click(); pg.wait_for_timeout(400)
    check('Knoten weglassen', len(ev(keys)) == 1 and pg.locator('.gw-soliste li', has_text='weggelassen').count() == 1, ev(keys))
    pg.locator('.gw-soliste li', has_text='weggelassen').locator('.gw-x').click(); pg.wait_for_timeout(400); check('… und wieder nehmen', ev(keys) == [])
    # aufklappen: frei und belegt
    pg.locator('.gw-somehr').first.click(); pg.wait_for_timeout(200); s = pg.locator('.gw-soliste').first.inner_text(); check('Umgebung aufklappen zeigt weitere Knoten', 'frei' in s or 'belegt' in s, s); pg.locator('.gw-somehr').first.click()
    # zu viel verlangt: Fehlendes steht da, Vorschlag für die machbare Menge
    pg.locator('#gw-so-rate').fill('400'); pg.wait_for_timeout(900)
    s = pg.locator('.gw-sostand').inner_text(); check('Fehlendes steht klar da', s.startswith('Es fehlt'), s); z = lambda: ev("() => Math.max(...[...document.querySelectorAll('.gw-soliste')].map((u) => u.children.length))"); k = z(); pg.locator('.gw-somehr', has_text='weitere genutzt').first.click(); check('Lange Listen sind gekürzt und klappen auf', k <= 8 < z(), [k, z()]); pg.screenshot(path=OUT + '/so_fehlt.png', full_page=True)
    if pg.locator('.gw-so-max').count():
        pg.locator('.gw-so-max').click(); pg.wait_for_timeout(700); s = pg.locator('.gw-sostand').inner_text(); check('machbare Menge übernehmen: nichts fehlt mehr', 'Alle Rohstoffe da' in s, s)
    else: check('machbare Menge angeboten', False)
    # Klick auf die Karte setzt den Ort
    pg.locator('[data-draw=somap] canvas').click(position={'x': 40, 'y': 60}); pg.wait_for_timeout(700)
    check('Klick auf die Karte setzt den Ort', ev("() => { const o = JSON.parse(localStorage.getItem('gw-standort-v1')); return o.ort === 'pt' && !!o.pt && document.querySelector('#gw-so select').value === 'pt'; }"))
    # Bahnhof-Schalter auf der kleinen Karte
    check('Bahnhof-Schalter auf der kleinen Karte', pg.locator('[data-draw=somap] .gw-bhfan:visible').count() == 1)
    # Planer
    start(pg, {'item': 'Desc_Motor_C', 'rate': 12, 'rz': 'raw'}); fertig(pg); want = ev("() => document.querySelector('[data-draw=somod] .gw-auresh .lbl').textContent.split(' ')[0]")
    pg.get_by_text('Im Planer öffnen').locator('visible=true').click(); pg.wait_for_timeout(900)
    got = ev("() => [gwNav.current(), dash.params().planItem, dash.params().planRate, String(dash.data('plan').data.find((r) => r.kind === 'total').machines)]"); check('Im Planer: gleicher Plan', got == ['planer', 'Desc_Motor_C', 12, want], [got, want])
    # Karte: markiert
    start(pg, {'item': 'Desc_Motor_C', 'rate': 12}); fertig(pg); n = pg.locator('.gw-soliste li.an').count(); pg.get_by_text('Auf der großen Karte markieren').click(); pg.wait_for_timeout(1500)
    check('Knoten auf der großen Karte markiert', ev("() => [gwNav.current(), gwNodes.marked().length, document.querySelector('#karte .gw-layer[value=node]').checked]") == ['karte', n, True], ev("() => [gwNav.current(), gwNodes.marked().length]")); pg.screenshot(path=OUT + '/so_karte.png')
    # „In den Ausbau“ von der Karte aus landet bei den Vorkommen
    pg.evaluate("() => gwNodes.take(false)"); pg.wait_for_timeout(500); check('„In den Ausbau“ zeigt die Vorkommen', ev("() => gwNav.current() === 'ausbau' && gwStandort.mode() === 'vorkommen' && !document.querySelector('.gw-ausbau').hidden && document.querySelectorAll('.gw-aurow').length > 0"))
    pg.reload(); pg.wait_for_timeout(1500); check('Ansicht gemerkt', ev("() => gwStandort.mode()") == 'vorkommen')
    # wer schon Vorkommen hat, landet dort; kaputter Speicher schadet nicht
    start(pg, None, "localStorage.setItem('gw-ausbau-v1', JSON.stringify({rows: [{res: 'Desc_OreIron_C', pur: 'pure', miner: 2, n: 1}]}))"); pg.wait_for_timeout(1500); check('eingetragene Vorkommen bleiben vorn', ev("() => gwStandort.mode()") == 'vorkommen')
    start(pg, None, "localStorage.setItem('gw-standort-v1', '{\"rate\":-3,\"r\":\"x\",\"skip\":5,\"pt\":{\"x\":null},\"ort\":\"i:999\",\"mode\":7}')"); fertig(pg); check('kaputter Speicher: Standardwerte', ev("() => document.getElementById('gw-so-rate').value") == '10')
    start(pg, {'item': 'Desc_GibtEsNicht_C', 'rate': 5}); pg.wait_for_timeout(1500); check('unbekannte Ware: Hinweis statt Fehler', pg.locator('[data-draw=somod]').inner_text() != '')
    # dunkel, schmal, geteilt, Leiste unten
    start(pg, {'item': 'Desc_ModularFrameHeavy_C', 'rate': 5}, theme='dark'); fertig(pg); pg.screenshot(path=OUT + '/so_dunkel.png', full_page=True)
    for w in (1600, 1024, 820, 420):
        pg.set_viewport_size({'width': w, 'height': 900}); pg.wait_for_timeout(500); check(f'nichts ragt hinaus bei {w} px', not breit(pg), breit(pg))
    pg.screenshot(path=OUT + '/so_schmal.png', full_page=True); pg.set_viewport_size({'width': 1440, 'height': 900}); pg.wait_for_timeout(400)
    ev("() => gwNav.openSide('karte', 'r')"); pg.wait_for_timeout(1200); check('geteilte Ansicht: nichts ragt hinaus', ev("() => gwNav.split().on") and not breit(pg), [breit(pg), ev("() => gwNav.split()")]); pg.screenshot(path=OUT + '/so_geteilt.png')
    start(pg, {'item': 'Desc_Motor_C', 'rate': 12}, "localStorage.setItem('gw-personal-v1', JSON.stringify({look: {nav: 'unten', theme: 'dark'}}))"); fertig(pg); pg.screenshot(path=OUT + '/so_leiste.png')
    check('keine JS-Fehler', not errs, errs[:3])
    # ohne Spielstand (Datei fehlt) und ohne Knoten/Bahnhöfe
    e2 = []; c = b.new_context(viewport={'width': 1280, 'height': 800}); q = c.new_page(); q.on('pageerror', lambda e: e2.append(str(e)))
    q.route('**/dev-data.json', lambda r: r.fulfill(status=200, body='{kaputt')); start(q); q.wait_for_timeout(1200); check('ohne Spielstand: Hinweis statt Fehler', not e2 and 'nicht geladen' in q.locator('#gw-so').inner_text() and not q.locator('#gw-sogrid').is_visible(), [e2, q.locator('#gw-so').inner_text()]); q.screenshot(path=OUT + '/so_leer.png')
    q.unroute('**/dev-data.json'); d = json.loads(open(os.path.join(os.path.dirname(__file__), '../../ui/dev-data.json'), encoding='utf8').read()); d['datasets']['nodes'] = []; d['datasets']['islands'] = []; d['datasets']['players'] = []; d['datasets']['mappoints'] = [x for x in d['datasets']['mappoints'] if x['cat'] != 'station']
    q.route('**/dev-data.json', lambda r: r.fulfill(status=200, body=json.dumps(d))); start(q); fertig(q); s = q.locator('#gw-so').inner_text(); check('Welt ohne Knoten: alles fehlt, kein Fehler', not e2 and 'Es fehlt' in s and 'nennt keine Knoten' in s and not q.locator('[data-draw=somap] .gw-bhfan').is_visible(), [e2, s[:300]])
    b.close()
print('FEHLER: ' + ', '.join(fails) if fails else 'alles ok'); raise SystemExit(1 if fails else 0)
