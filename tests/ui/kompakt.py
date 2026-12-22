"""Planer, Ansicht Kompakt: passt ins Fenster, Ein- und Ausgänge ergänzen, ändern, erweitern, entfernen, Rezept, fertige Pläne, Nebenprodukte; dazu der Rechenkern über alle Waren (Warenbilanz, Bandstufe, Rezeptsuche)."""
import os, sys
BASE = os.environ.get('GW_TEST_URL', 'http://127.0.0.1:8765')
from playwright.sync_api import sync_playwright
fails, errs = [], []
def check(name, ok, info=''):
    print(('ok   ' if ok else 'FAIL ') + name, '' if ok else info)
    if not ok: fails.append(name)

LOGIK = """() => {
  const R = dash.data('recipes').data, I = dash.data('items').data, raw = new Set(I.filter((i) => i.raw).map((i) => i.id)), P = (v) => typeof v === 'string' ? JSON.parse(v) : v;
  const goods = [...new Set(R.filter((r) => !/^Recipe_Unpackage/.test(r.id)).map((r) => P(r.outs)[0][0]))].filter((i) => !raw.has(i));
  let falsch = [], doppelt = 0, zurueck = 0;
  for (const planByp of [false, true]) for (const planLocked of [false, true]) for (const planItem of goods) {
    const r = gwPlan(R, I, {planItem, planRate: 10, planLocked, planByp}), a = new Map(), b = new Map(), add = (m, k, v) => m.set(k, (m.get(k) || 0) + v);
    r.forEach((x) => { if (x.kind === 'step') { x.outs.forEach((o) => add(a, o.id, o.rate)); x.ins.forEach((o) => add(b, o.id, o.rate)); } if (x.kind === 'raw') add(a, x.itemId, x.rate); if (x.kind === 'out' || x.kind === 'byp') add(b, x.itemId, x.rate); });
    new Set([...a.keys(), ...b.keys()]).forEach((k) => { const p = a.get(k) || 0, q = b.get(k) || 0; if (Math.abs(p - q) > 1e-4 * Math.max(1, p, q)) falsch.push([planItem, k, p, q]); });
    const t = r.find((x) => x.kind === 'total');
    if (planByp) { zurueck += t.reused.length ? 1 : 0; doppelt += r.filter((x) => x.kind === 'byp' && r.some((y) => (y.kind === 'step' || y.kind === 'raw') && y.itemId === x.itemId)).length; }
  }
  dash.setParams({planBelt: 2}); gwPlan(R, I, dash.params()); gwPlan(R, I, {planItem: goods[0]});
  const stufe = gwBeltTiers.list(false).length; dash.setParams({planBelt: null});
  let gratis = [], weniger = [];
  goods.forEach((planItem) => {
    const p = {planItem, planRate: 10, planLocked: true, planMode: 'target'}, f = gwPlanAlt.search('raw', p, []);
    if (f.best.hand > f.start.hand + 1e-6) gratis.push(planItem);
    const top = gwPlan(R, I, {planItem, planRate: 10}).filter((x) => x.kind === 'raw' && x.raw).sort((x, y) => y.rate - x.rate)[0];
    if (!top) return;
    const g = gwPlanAlt.search('machines', {planItem, planMode: 'input', planInputs: [top.itemId + '=' + top.rate]}, []);
    if (g.best.out > 0 && g.best.machines / g.best.out > g.start.machines / g.start.out + 1e-6) weniger.push(planItem);
  });
  return {goods: goods.length, falsch: falsch.slice(0, 3), nf: falsch.length, doppelt, zurueck, stufe, gratis, weniger};
}"""

with sync_playwright() as p:
    b = p.chromium.launch()
    def neu(w, h):
        pg = b.new_page(viewport={'width': w, 'height': h})
        pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.on('console', lambda m: m.type == 'error' and errs.append(m.text))
        pg.goto(BASE + '/index.html#planer')
        pg.evaluate("localStorage.clear(); localStorage.setItem('gw-tour-v1', '{\"done\":true}'); localStorage.setItem('gw-neu-v1', '99.0.0')")
        pg.reload()
        pg.wait_for_function("() => window.dash && dash.data('plan').status === 'ok' && document.querySelectorAll('.gw-pk-nd').length > 3", timeout=20000)
        pg.wait_for_timeout(500)
        return pg
    par = lambda pg: pg.evaluate("() => dash.params()")
    tot = lambda pg: pg.evaluate("() => dash.data('plan').data.find((r) => r.kind === 'total')")
    W = 350
    for w, h in [(1600, 900), (1280, 800), (900, 900)]:
        pg = neu(w, h)
        r = pg.evaluate("() => { const k = document.querySelector('#plan-kompakt').getBoundingClientRect(), f = document.querySelector('.gw-pk-foot').getBoundingClientRect(); return {u: k.bottom + scrollY, f: f.bottom + scrollY, x: document.documentElement.scrollWidth}; }")
        check(f'{w}×{h}: ganz im Fenster', r['u'] <= h and abs(r['f'] - r['u']) < 3 and r['x'] <= w, r)
        pg.close()

    pg = neu(1440, 900)
    check('Kompakt ist Standard, altes Ergebnis ausgeblendet', pg.is_visible('#plan-kompakt') and not pg.is_visible('#plan-ergebnis') and not pg.is_visible('.gw-planview'))
    check('Klappbereiche bleiben erreichbar', pg.is_visible('#plan-rezepte') and pg.is_visible('#plan-spielstand') and pg.is_visible('#plan-optbtn'))
    # Eingang: Überschuss
    m0 = tot(pg)['machines']
    pg.click('#gw-pk-add-in'); pg.wait_for_timeout(100)
    pg.locator('.gw-pk-opt').first.click(); pg.wait_for_timeout(W)
    check('Überschuss als Eingang mit einem Klick', len(par(pg)['planInputs']) == 1 and tot(pg)['machines'] < m0, par(pg))
    check('„Mehr Optionen“ springt nicht auf', not pg.is_visible('#plan-opts'))
    pg.click('#gw-pk-add-in'); pg.fill('.gw-pk-pop input', 'crude'); pg.keyboard.press('Enter'); pg.wait_for_timeout(W)
    check('Eingang über die Suche', any(x.startswith('Desc_LiquidOil_C=') for x in par(pg)['planInputs']), par(pg))
    n = pg.locator('#gw-pk-n-in-Desc_LiquidOil_C'); n.fill('10'); n.press('Enter'); pg.wait_for_timeout(W)
    check('zu wenig wird gezeigt', pg.locator('.gw-pk-io', has_text='Crude Oil').locator('.bad').count() == 1 or not any(r for r in pg.evaluate("() => dash.data('plan').data.filter((r) => r.itemId === 'Desc_LiquidOil_C' && r.left < 0)")))
    e = pg.locator('.gw-pk-io', has_text='Crude Oil').locator('.gw-linkbtn')
    if e.count():
        e.click(); pg.wait_for_timeout(W)
        check('auf Bedarf erhöhen', not pg.evaluate("() => dash.data('plan').data.some((r) => r.supplied && r.left < -1e-6)"))
    for x in range(len(par(pg)['planInputs'])): pg.locator('.gw-pk-strip').first.locator('.gw-x').first.click(); pg.wait_for_timeout(W)
    check('Eingänge entfernt', par(pg)['planInputs'] == [])
    # Endprodukte
    pg.click('#gw-pk-add-out'); pg.fill('.gw-pk-pop input', 'heavy mod'); pg.keyboard.press('Enter'); pg.wait_for_timeout(W)
    check('weiteres Endprodukt', par(pg)['planMore'] == ['Desc_ModularFrameHeavy_C=10'], par(pg)['planMore'])
    pg.click('#gw-pk-doppelt'); pg.wait_for_timeout(W)
    check('Verdoppeln erweitert alle Endprodukte', par(pg)['planMore'] == ['Desc_ModularFrameHeavy_C=20'] and par(pg)['planRate'] == 4 and pg.input_value('.gw-plan-rate') == '4', par(pg))
    pg.locator('.gw-pk-strip').nth(1).locator('.gw-x').click(); pg.wait_for_timeout(W); pg.click('#gw-pk-halb'); pg.wait_for_timeout(W)
    n = pg.locator('#gw-pk-n-out-Desc_ComputerSuper_C'); n.fill('0'); n.press('Enter'); pg.wait_for_timeout(100)
    check('Menge 0 wird abgelehnt und zurückgesetzt', n.input_value() == '2' and par(pg)['planRate'] == 2)
    pg.fill('.gw-plan-rate', ''); pg.press('.gw-plan-rate', 'Tab')
    check('leeres Mengenfeld zeigt wieder den Plan', pg.input_value('.gw-plan-rate') == '2')
    # Schritt: Rezept, eine Maschine mehr
    pg.click('#gw-pk-k-step-Desc_Wire_C'); pg.click('#gw-pk-r1'); pg.wait_for_timeout(W)
    check('Rezept gewechselt', any(x.startswith('Desc_Wire_C=') for x in par(pg)['planPick']))
    pg.click('#gw-pk-k-step-Desc_Plastic_C'); pg.click('#gw-pk-a2'); pg.wait_for_timeout(W)
    check('+1 Maschine macht das Zwischenprodukt zum Endprodukt', par(pg)['planMore'] == ['Desc_Plastic_C=20'], par(pg)['planMore'])
    pg.click('#gw-pk-mehr'); pg.wait_for_timeout(W)
    check('Alle Details zeigt die gewohnte Seitenleiste', pg.locator('.gw-pk-full .gw-cmpo').count() > 1)
    # fertige Pläne
    pg.evaluate("() => { dash.resetParams(); gwPU.syncCtl(true); }"); pg.wait_for_timeout(2500)
    k = pg.locator('.gw-pk-plan', has_text='Klein bauen'); m = tot(pg)['machines']; k.click(); pg.wait_for_timeout(600)
    check('fertiger Plan übernommen und markiert', tot(pg)['machines'] < m and pg.locator('.gw-pk-plan[aria-pressed=true]').inner_text().find('Klein bauen') >= 0)
    # Nebenprodukte
    pg.evaluate("() => dash.setParams({planItem: 'Desc_MotorLightweight_C', planRate: 4, planPick: []})"); pg.wait_for_timeout(900)
    pg.click('#gw-pk-byp'); pg.wait_for_timeout(900)
    t = tot(pg)
    check('Nebenprodukte laufen zurück', len(t['reused']) == 2 and t['reusable'] == [], t)
    code = pg.evaluate("() => { document.querySelector('#plan-optbtn').click(); return document.querySelector('.gw-plan-byp').checked; }")
    check('Schalter in „Mehr Optionen“ passt dazu', code is True)
    # zurück zum vorigen Plan
    pg.evaluate("() => gwPU.openPlan({planItem: 'Desc_IronPlate_C', planRate: 20})"); pg.wait_for_timeout(500)
    pg.click('#gw-pk-back'); pg.wait_for_timeout(500)
    check('„zurück“ führt zum vorigen Plan', par(pg)['planItem'] == 'Desc_MotorLightweight_C')
    # Umschalten und gesperrte Rezepte
    for v, s in [('alt', '.gw-planview'), ('karten', '#plan-pv'), ('kompakt', '#plan-kompakt')]:
        pg.locator('.gw-pv-radio[value=%s]' % v).evaluate('e => e.click()'); pg.wait_for_timeout(500)
        check('Ansicht ' + v, pg.is_visible(s) and pg.is_visible('#plan-ergebnis') == (v != 'kompakt'))
    pg.evaluate("() => dash.setParams({planItem: 'Desc_RocketFuel_C', planRate: 10, planMore: []})"); pg.wait_for_timeout(500)
    lk = pg.evaluate("() => dash.data('plan').data.some((r) => r.kind === 'step' && r.locked)")
    check('gesperrte Rezepte werden genannt', (pg.locator('.gw-pk .gw-res-lock').count() == 1) == lk)
    pg.evaluate("() => { dash.resetParams(); dash.setParams({planMode: 'input', planInputs: []}); gwPU.syncCtl(true); }"); pg.wait_for_timeout(500)
    check('Eingangsmodus ohne Eingänge', pg.is_visible('#gw-pk-add-in') and not errs, errs)
    r = pg.evaluate(LOGIK)
    check('Warenbilanz stimmt bei allen %d Waren' % r['goods'], r['nf'] == 0, r['falsch'])
    check('nichts bleibt übrig, was der Plan selbst braucht', r['doppelt'] == 0 and r['zurueck'] > 0, r)
    check('fremde Rechnung verstellt die Bandstufe nicht', r['stufe'] == 2, r['stufe'])
    check('Rezeptsuche nimmt keine Zulieferung als gratis', not r['gratis'], r['gratis'])
    check('Eingangsmodus: Klein bauen zählt je Stück', not r['weniger'], r['weniger'])
    check('keine JS-Fehler', not errs, errs)
    b.close()
print('ALLES OK' if not fails else 'FEHLER: ' + ', '.join(fails))
sys.exit(1 if fails else 0)
