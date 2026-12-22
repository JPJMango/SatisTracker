"""Planer, Takt je Schritt: eigener Takt, feste Maschinenzahl, Shards, teilweise Somersloops, Verteilen und Rückgängig; Kapazität, Taktgrenzen und Strom über alle Waren und Einstellungen."""
import os, sys
BASE = os.environ.get('GW_TEST_URL', 'http://127.0.0.1:8765')
from playwright.sync_api import sync_playwright
fails, errs = [], []
def check(name, ok, info=''):
    print(('ok   ' if ok else 'FAIL ') + name, '' if ok else info)
    if not ok: fails.append(name)
ALLE = """() => {
  const R = dash.data('recipes').data, I = dash.data('items').data, raw = new Set(I.filter((i) => i.raw).map((i) => i.id)), P = (v) => typeof v === 'string' ? JSON.parse(v) : v, bad = []; let n = 0;
  const goods = [...new Set(R.filter((r) => !/^Recipe_Unpackage/.test(r.id)).map((r) => P(r.outs)[0][0]))].filter((i) => !raw.has(i)), E = (ok, ...a) => { n++; if (!ok && bad.length < 5) bad.push(a); };
  for (const g of goods) for (const own of ['c50', 'c250', 'n1', 'n3', 'n40', 'k0', 'k5', 'k60', 's1', 'c200s1', 'n4s2', 'k3s4']) for (const glob of [{}, {planOC: true, planClock: 180}, {planEven: true, planSloop: 'all'}]) {
    const p = Object.assign({planItem: g, planRate: 37}, glob), ids = gwPlan(R, I, p).filter((r) => r.kind === 'step').map((r) => r.itemId);
    const r = gwPlan(R, I, Object.assign(p, {planStep: ids.map((i) => i + '=' + own)})); let mw = 0;
    r.filter((x) => x.kind === 'step').forEach((s) => { const c = s.groups.reduce((a, x) => a + x.n * x.clock, 0) * s.perMachine; E(Math.abs(c - s.rate) < 1e-3 * Math.max(1, s.rate), 'Kapazität', s.item, own); E(s.groups.every((x) => x.clock <= 2.5 + 1e-6 && x.clock > 0), 'Takt', s.item, own);
      const k = /^k(\\d+)/.exec(own); if (k) E(s.shards <= Number(k[1]), 'Shards', s.item, own, s.shards); const m = /^n(\\d+)/.exec(own); if (m) E(s.machines === Number(m[1]) || s.fix, 'Anzahl', s.item, own);
      mw += s.groups.reduce((a, x) => a + x.n * s.mw100 * Math.pow(x.clock, s.exp), 0) * s.boost ** 2; });
    E(Math.abs(mw - r.find((x) => x.kind === 'total').mw) < 0.2, 'Strom', g, own);
  }
  const budget = [];
  for (const planItem of goods) for (const planMode of ['target', 'input']) { const p = {planItem, planRate: 10, planMode, planInputs: planMode === 'input' ? ['Desc_OreIron_C=600', 'Desc_LiquidOil_C=600'] : []}; const a = gwPlan(R, I, p).find((x) => x.kind === 'total'), d = gwTakt.distribute({shards: 38, sloops: 9}, p).rows.find((x) => x.kind === 'total'); if (d.shards > 38 || d.sloops > 9 || (planMode === 'target' ? d.machines > a.machines : d.rate < a.rate - 1e-6)) budget.push([planItem, planMode, a.machines, d.machines, d.shards, d.sloops]); }
  return {n, bad, budget};
}"""
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1440, 'height': 900})
    pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: m.type == 'error' and errs.append(m.text))
    pg.goto(BASE + '/index.html#planer'); pg.evaluate("localStorage.clear(); localStorage.setItem('gw-tour-v1', '{\"done\":true}'); localStorage.setItem('gw-neu-v1', '99.0.0')"); pg.reload()
    pg.wait_for_function("() => window.dash && dash.data('plan').status === 'ok' && document.querySelectorAll('.gw-pk-nd').length > 3", timeout=20000); pg.wait_for_timeout(500)
    st = lambda: pg.evaluate("() => { const s = dash.data('plan').data.find((r) => r.key === 'step:Desc_Plastic_C'); return {m: s.machines, g: s.groups, sh: s.shards, sl: s.sloops, fix: s.fix}; }"); W = 350
    pg.click('#gw-pk-k-step-Desc_Plastic_C')
    pg.select_option('#gw-tk-k-m', 'c'); pg.wait_for_timeout(W); pg.click('#gw-tk-k-q200'); pg.wait_for_timeout(W); check('eigener Takt 200 %', st()['g'][0]['clock'] == 2 and st()['m'] == 9, st())
    pg.select_option('#gw-tk-k-m', 'n'); pg.wait_for_timeout(W); pg.fill('#gw-tk-k-v', '10'); pg.press('#gw-tk-k-v', 'Enter'); pg.wait_for_timeout(W); check('feste Zahl 10', st()['m'] == 10 and abs(st()['g'][0]['clock'] - 1.68) < 1e-6, st())
    pg.fill('#gw-tk-k-v', '2'); pg.press('#gw-tk-k-v', 'Enter'); pg.wait_for_timeout(W); check('zu wenige Maschinen: Hinweis und kleinste mögliche Zahl', st()['m'] == 7 and '250 %' in pg.inner_text('.gw-pk-det .gw-tk'), st())
    pg.select_option('#gw-tk-k-m', 'k'); pg.wait_for_timeout(W); pg.fill('#gw-tk-k-v', '4'); pg.press('#gw-tk-k-v', 'Enter'); pg.wait_for_timeout(W); check('4 Shards sparen 2 Maschinen', st()['m'] == 15 and st()['sh'] <= 4, st())
    pg.select_option('#gw-tk-k-s', '1'); pg.wait_for_timeout(W); check('1 von 2 Somersloops', st()['sl'] == st()['m'], st())
    code = pg.evaluate("() => dash.params().planStep"); pg.evaluate("() => gwPU.openPlan({planItem: 'Desc_IronPlate_C', planStep: []})"); pg.wait_for_timeout(W); pg.click('#gw-pk-back'); pg.wait_for_timeout(W); check('„zurück“ bringt die Einstellungen mit', pg.evaluate("() => dash.params().planStep") == code)
    pg.reload(); pg.wait_for_timeout(2000); check('gemerkt über Neuladen', pg.evaluate("() => dash.params().planStep") == code)
    pg.evaluate("() => dash.setParams({planStep: []})"); pg.wait_for_timeout(W); pg.click('#plan-optbtn'); pg.wait_for_timeout(400); m0 = pg.inner_text('.gw-posum')
    pg.click('#gw-tk-go'); pg.wait_for_timeout(800); check('Verteilen spart Maschinen', pg.inner_text('.gw-posum') != m0 and pg.locator('.gw-tkc').count() > 0)
    pg.click('#gw-tk-undo'); pg.wait_for_timeout(600); check('Rückgängig', pg.inner_text('.gw-posum') == m0 and pg.locator('.gw-tkc').count() == 0)
    pg.click('.gw-clockq button:has-text("200")'); pg.wait_for_timeout(600); check('Schnellwahl 200 % für den Plan', pg.evaluate("() => dash.params().planOC && dash.params().planClock === 200") and pg.is_checked('.gw-plan-oc'))
    pg.click('.gw-plan-optx'); pg.evaluate("() => { gwPersonal.setPlanView('alt'); dash.resetParams(); }"); pg.wait_for_timeout(700); g0 = pg.inner_text('#plan-grafik'); pg.evaluate("() => dash.setParams({planStep: ['Desc_Plastic_C=n8']})"); pg.wait_for_timeout(900); check('bisherige Grafik zieht mit', pg.inner_text('#plan-grafik') != g0)
    r = pg.evaluate(ALLE); check('Kapazität, Takt, Shards, Strom: %d Prüfungen' % r['n'], not r['bad'], r['bad']); check('Verteilen hält das Budget und verschlechtert nichts', not r['budget'], r['budget'][:5])
    check('keine JS-Fehler', not errs, errs); b.close()
print('ALLES OK' if not fails else 'FEHLER: ' + ', '.join(fails)); sys.exit(1 if fails else 0)
