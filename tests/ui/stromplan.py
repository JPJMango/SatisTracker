"""Stromplaner: Rechnung gegen bekannte Werte (Brennwerte, Wasser, Abfall, Augmenter, Ziel nach Eigenbedarf), Bedienung in beiden Richtungen, Merken, Sprung in den Produktionsplaner."""
import os, sys
BASE = os.environ.get('GW_TEST_URL', 'http://127.0.0.1:8765')
from playwright.sync_api import sync_playwright
fails, errs = [], []
def check(name, ok, info=''):
    print(('ok   ' if ok else 'FAIL ') + name, '' if ok else info)
    if not ok: fails.append(name)
RECHNEN = """() => {
  const G = gwStrom, C = G.setup(dash.data('recipes').data, dash.data('items').data, dash.data('wiki').data[0]), F = (id) => C.fuels.find((f) => f.id === id);
  const o = {clock: 1, locked: false, geo: [0, 0, 0], apa: 0, apaFed: 0, exist: 0}, out = {};
  const inp = (l, oo) => (id) => { const r = G.fromInputs(C, F(id), new Map(l), Object.assign({}, o, oo)); return r && {rate: r.rate, gross: r.gross, n: r.n, water: r.water, waste: r.waste && r.waste.rate, net: r.net, shards: r.shards, limit: r.limit}; };
  out.coal = inp([['Desc_Coal_C', 150]])('Desc_Coal_C'); out.fuel = inp([['Desc_LiquidFuel_C', 200]])('Desc_LiquidFuel_C');
  out.turbo = inp([['Desc_LiquidTurboFuel_C', 75]])('Desc_LiquidTurboFuel_C'); out.rocket = inp([['Desc_RocketFuel_C', 25]])('Desc_RocketFuel_C');
  out.uran = inp([['Desc_NuclearFuelRod_C', 0.2]])('Desc_NuclearFuelRod_C'); out.oc = inp([['Desc_RocketFuel_C', 25]], {clock: 2.5})('Desc_RocketFuel_C');
  out.oel = inp([['Desc_LiquidOil_C', 600]])('Desc_LiquidFuel_C'); out.wasser = inp([['Desc_Coal_C', 150], ['Desc_Water_C', 225]])('Desc_Coal_C');
  const X = G.extras(C, Object.assign({}, o, {apa: 1, exist: 0})); out.apa = G.total(5000, 0, X).net;
  out.apa3 = G.total(5000, 0, Object.assign(G.extras(C, Object.assign({}, o, {apa: 3})), {need: 0})).net;
  out.ziel = C.fuels.map((f) => { const pk = f.made ? G.choose(C, Object.assign(G.base(f, o), {planRate: 100}), false).pick : []; return [2000, 50000].map((t) => { const E = G.extras(C, Object.assign({}, o, {apa: 1, geo: [0, 0, 1], exist: 1000})), r = G.forTarget(C, f, t, o, E, pk); return r ? Math.abs(G.total(r.gross, r.factory + r.extract, E).net - t) / t : null; }); });
  // Alles zusammen darf keinen Eingang überziehen
  const m = new Map([['Desc_LiquidOil_C', 600], ['Desc_Coal_C', 480], ['Desc_Sulfur_C', 240], ['Desc_NitrogenGas_C', 300], ['Desc_Water_C', 3000]]);
  const P = C.fuels.map((f) => G.fromInputs(C, f, m, o)).filter(Boolean), M = G.mix(C, m, P, o), u = new Map(); M.forEach((r) => r.used.forEach((v, k) => u.set(k, (u.get(k) || 0) + v)));
  out.ueber = [...u].filter(([k, v]) => v > m.get(k) * (1 + 1e-6)); out.mix = M.reduce((a, r) => a + r.net, 0); out.best = Math.max(...P.filter((r) => !r.extra.length && !r.locked.length && !r.hand.length).map((r) => r.net)); out.einzeln = P.every((r) => [...r.used].every(([k, v]) => v <= m.get(k) * (1 + 1e-6)));
  return out;
}"""
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1440, 'height': 900})
    pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: m.type == 'error' and errs.append(m.text))
    pg.goto(BASE + '/index.html#stromplaner')
    pg.evaluate("localStorage.clear(); localStorage.setItem('gw-tour-v1', '{\"done\":true}'); localStorage.setItem('gw-neu-v1', '99.0.0')"); pg.reload()
    def fertig(): pg.wait_for_timeout(300); pg.wait_for_function("() => document.querySelector('.gw-st-list') && !document.querySelector('.gw-st-list').innerText.includes('rechnet')", timeout=30000); pg.wait_for_timeout(100)
    fertig(); check('erster Besuch zeigt einen Weg', pg.locator('.gw-st-way').count() > 0)
    r = pg.evaluate(RECHNEN); near = lambda a, c: abs(a - c) < 1e-3 * max(1, abs(c))
    check('150 Coal = 10 Generatoren, 750 MW, 450 m³ Wasser', r['coal']['n'] == 10 and near(r['coal']['gross'], 750) and near(r['coal']['water'], 450), r['coal'])
    check('200 Fuel = 10 Generatoren, 2,5 GW', r['fuel']['n'] == 10 and near(r['fuel']['gross'], 2500), r['fuel'])
    check('75 Turbofuel = 2,5 GW', near(r['turbo']['gross'], 2500), r['turbo']); check('25 Rocket Fuel = 1,5 GW', near(r['rocket']['gross'], 1500) and r['rocket']['n'] == 6, r['rocket'])
    check('0,2 Uranium Rods = 1 Kraftwerk, 240 m³ Wasser, 10 Müll', r['uran']['n'] == 1 and near(r['uran']['water'], 240) and near(r['uran']['waste'], 10), r['uran'])
    check('250 %: weniger Generatoren, gleicher Strom, 3 Shards je Stück', r['oc']['n'] == 3 and near(r['oc']['gross'], 1500) and r['oc']['shards'] == 9, r['oc'])
    check('aus Crude Oil bleibt nach Eigenbedarf Strom übrig', 0 < r['oel']['net'] < r['oel']['gross'], r['oel'])
    check('eigenes Wasser begrenzt', near(r['wasser']['rate'], 75) and r['wasser']['limit'] == 'Water', r['wasser'])
    check('5 GW + 1 Augmenter = 6,05 GW', near(r['apa'], 1050 + 5000), r['apa']); check('Augmenter addieren sich (3 × 10 %)', near(r['apa3'], 6500 * 1.3), r['apa3'])
    z = [x for t in r['ziel'] for x in t if x is not None]; check('Ziel wird nach Eigenbedarf genau getroffen (%d Fälle)' % len(z), len(z) > 20 and max(z) < 2e-3, z)
    check('Alles zusammen überzieht nichts und ist mindestens so gut wie der beste Weg', not r['ueber'] and r['einzeln'] and r['mix'] >= r['best'] - 1, r)
    # Bedienung
    pg.locator('.gw-st-head .gw-x').first.click(); pg.wait_for_timeout(200); check('leer erklärt, was zu tun ist', 'Tragt oben ein' in pg.inner_text('.gw-st-list'))
    pg.click('#gw-st-add'); pg.fill('.gw-pk-pop input', 'crude'); pg.keyboard.press('Enter'); fertig()
    check('Eingang über Suche', pg.locator('.gw-st-way').count() > 2 and pg.locator('#gw-st-n-Desc_LiquidOil_C').count() == 1)
    check('bester Weg ist vorausgewählt', pg.locator('.gw-st-way').first.get_attribute('aria-pressed') == 'true')
    v0 = pg.inner_text('.gw-st-big b'); pg.fill('#gw-st-n-Desc_LiquidOil_C', '1200'); pg.press('#gw-st-n-Desc_LiquidOil_C', 'Enter'); fertig(); check('mehr Öl, mehr Strom', pg.inner_text('.gw-st-big b') != v0)
    pg.click('.gw-st-way:has-text("Turbofuel")') if pg.locator('.gw-st-way:has-text("Turbofuel")').count() else pg.locator('.gw-st-way').nth(1).click(); pg.wait_for_timeout(100)
    pg.click('#gw-st-m-ziel', force=True); fertig(); pg.click('#gw-st-q25'); fertig(); check('Ziel 25 GW', pg.inner_text('.gw-st-big b').startswith('25'), pg.inner_text('.gw-st-big b'))
    pg.fill('#gw-st-a0', '2'); pg.press('#gw-st-a0', 'Enter'); fertig(); check('Augmenter in der Rechnung, Ziel bleibt', 'Verstärkung' in pg.inner_text('.gw-st-det') and pg.inner_text('.gw-st-big b').startswith('25') and '20 Somersloops' in pg.inner_text('.gw-st-det'))
    pg.click('#gw-st-k-atom'); pg.wait_for_timeout(200); check('Filter Atomkraft', all('Rod' in t for t in pg.locator('.gw-st-way').all_inner_texts()) and pg.locator('.gw-st-way').count() > 0)
    pg.reload(); fertig(); check('Einstellungen gemerkt', pg.is_checked('#gw-st-m-ziel') and pg.input_value('#gw-st-a0') == '2' and pg.input_value('#gw-st-target') == '25')
    check('passt ins Fenster', pg.evaluate("() => { const r = document.querySelector('.gw-st').getBoundingClientRect(); return r.bottom + scrollY <= innerHeight && document.documentElement.scrollWidth <= innerWidth; }"))
    pg.click('#gw-st-k-treib'); pg.wait_for_timeout(200); pg.click('.gw-st-way:has-text("Fuel-Powered") >> nth=0'); pg.click('#gw-st-open'); pg.wait_for_timeout(800)
    check('Sprung in den Produktionsplaner', pg.evaluate("() => gwNav.current()") == 'planer' and 'Fuel' in pg.input_value('.gw-pick .gw-combo-in'), pg.input_value('.gw-pick .gw-combo-in'))
    pg.evaluate("localStorage.setItem('gw-strom-v1', '{\"inputs\":5,\"geo\":\"x\",\"clock\":\"abc\",\"mode\":7}')"); pg.goto(BASE + '/index.html#stromplaner'); pg.reload(); fertig(); check('kaputter Speicher', pg.is_checked('#gw-st-m-in'))
    check('keine JS-Fehler', not errs, errs); b.close()
print('ALLES OK' if not fails else 'FEHLER: ' + ', '.join(fails)); sys.exit(1 if fails else 0)
