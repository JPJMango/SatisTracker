"""Projekte (Status, Gesamtbedarf, Überschüsse nicht doppelt, Lieferung untereinander), echte Förderung (Miner-Stufe, Takt, freie Knoten) und Bewegung in der Kette."""
import os, sys
BASE = os.environ.get('GW_TEST_URL', 'http://127.0.0.1:8765')
from playwright.sync_api import sync_playwright
fails, errs = [], []
def check(name, ok, info=''):
    print(('ok   ' if ok else 'FAIL ') + name, '' if ok else info)
    if not ok: fails.append(name)
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1440, 'height': 900})
    pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: m.type == 'error' and errs.append(m.text))
    pg.goto(BASE + '/index.html#planer'); pg.evaluate("localStorage.clear(); localStorage.setItem('gw-tour-v1', '{\"done\":true}'); localStorage.setItem('gw-neu-v1', '99.0.0'); localStorage.setItem('gw-plans-v1', JSON.stringify([{id: 'alt1', name: 'Alter Plan', t: 1, params: {planItem: 'Desc_IronPlate_C', planRate: 20}}]))"); pg.reload()
    pg.wait_for_function("() => window.dash && dash.data('plan').status === 'ok' && document.querySelectorAll('.gw-pk-nd').length > 3", timeout=20000); pg.wait_for_timeout(900); W = 400
    ev = pg.evaluate
    check('alte Pläne bleiben und zählen erst einmal nicht', ev("() => { const l = gwProjekte.list(); return l.length === 1 && l[0].name === 'Alter Plan' && l[0].st === 'idee'; }"))
    # Förderung
    F = lambda i, r, o='{}': ev("([i, r, o]) => gwFoerder.need(i, r, o)", [i, r, __import__('json').loads(o)])
    top = ev("() => gwFoerder.built()"); check('höchster gebauter Miner', top == 3, top)
    # Kapazität gegen eine unabhängige Rechnung: freie Knoten von rein nach unrein füllen
    r = ev("""() => { const T = {1: 60, 2: 120, 3: 240}, bad = [], belt = gwBeltTiers.list(false).slice(-1)[0][0], N = dash.data('nodes').data;
      for (const id of ['Desc_OreIron_C', 'Desc_OreCopper_C', 'Desc_OreGold_C', 'Desc_Coal_C', 'Desc_Sulfur_C']) for (const mk of [1, 2, 3]) for (const c of [50, 100, 175, 250]) for (const rate of [1, 60, 333, 2400, 9000]) {
        const free = [0, 1, 2].map((q) => N.filter((n) => n.k === 'n' && n.r === id && n.p === q && !n.o).length), per = [0.5, 1, 2].map((f) => Math.min(belt, T[mk] * f * c / 100)); let left = rate, n = 0;
        for (let q = 2; q >= 0; q--) for (let k = 0; k < free[q] && left > 1e-9; k++) { left -= per[q]; n++; } let lack = 0; while (left > 1e-9) { left -= per[1]; n++; lack++; }
        const x = gwFoerder.need(id, rate, {planMiner: mk, planMinerClock: c}); if (x.n !== n || x.lack !== lack) bad.push([id, mk, c, rate, x.n, n, x.lack, lack]); } return bad.slice(0, 4); }""")
    check('Minerzahl stimmt mit freien Knoten, Stufe, Takt und Band', not r, r)
    check('600 Wasser = 5 Pumpen, 100 MW', F('Desc_Water_C', 600)['n'] == 5 and abs(F('Desc_Water_C', 600)['mw'] - 100) < 0.01)
    check('240 Erz auf normalem Knoten = 1 Mk.3, 45 MW', F('Desc_OreIron_C', 240, '{"planNode":1}')['n'] == 1 and abs(F('Desc_OreIron_C', 240, '{"planNode":1}')['mw'] - 45) < 0.01)
    ex = lambda: ev("() => dash.data('plan').data.find((r) => r.itemId === 'Desc_OreCopper_C' && r.kind === 'raw').extractor")
    check('Plan nennt eure Miner', 'Mk.3' in ex(), ex()); pg.click('#plan-optbtn'); pg.wait_for_timeout(W); pg.select_option('.gw-plan-miner', '1'); pg.wait_for_timeout(W); check('Miner-Stufe wählbar', 'Mk.1' in ex(), ex())
    pg.fill('.gw-plan-minerclock', '150'); pg.press('.gw-plan-minerclock', 'Tab'); pg.wait_for_timeout(W); check('Takt der Miner', '150 %' in ex(), ex()); pg.select_option('.gw-plan-node', '0'); pg.wait_for_timeout(W); check('Knoten wählbar', 'unrein' in ex(), ex())
    pg.click('.gw-plan-optx'); pg.wait_for_timeout(W); pg.click('.gw-plan-reset'); pg.wait_for_timeout(900)
    # Projekt 1 nutzt Plastic-Überschuss
    net = ev("() => gwPU.byItem('balance').get('Desc_Plastic_C').net"); ev("(n) => dash.setParams({planInputs: ['Desc_Plastic_C=' + n]})", round(net, 1)); pg.wait_for_timeout(W)
    pg.click('#gw-pj-neu'); pg.wait_for_timeout(W); check('als Projekt gespeichert', pg.inner_text('#gw-pj-zeig') == 'Supercomputer' and pg.locator('#gw-pj-speichern').count() == 0)
    check('eigene Nutzung sperrt den offenen Plan nicht', abs(ev("() => gwPU.freeOf('Desc_Plastic_C')") - net) < 0.01)
    used = ev("() => dash.data('plan').data.find((r) => r.kind === 'raw' && r.itemId === 'Desc_Plastic_C').rate"); used = min(used, round(net, 1))
    ev("() => gwPU.openPlan({planItem: 'Desc_CircuitBoard_C', planRate: 200, planInputs: [], planPick: []})"); pg.wait_for_timeout(W)
    check('neuer Plan: Überschuss ist um Projekt 1 kleiner', abs(ev("() => gwPU.freeOf('Desc_Plastic_C')") - (net - used)) < 0.01, (net, used, ev("() => gwPU.freeOf('Desc_Plastic_C')")))
    ev("(n) => dash.setParams({planInputs: ['Desc_Plastic_C=' + n]})", round(net, 1)); pg.wait_for_timeout(W); check('zu viel wird angezeigt', 'andere' in pg.locator('.gw-pk-io', has_text='Plastic').inner_text(), pg.locator('.gw-pk-io', has_text='Plastic').inner_text())
    pg.click('#gw-pj-neu'); pg.wait_for_timeout(W)
    # Projekt 3 braucht Circuit Boards: kommen aus Projekt 2
    ev("() => gwPU.openPlan({planItem: 'Desc_Computer_C', planRate: 10, planInputs: [], planPick: []})"); pg.wait_for_timeout(W); check('Lieferung aus anderem Projekt', ev("() => gwPlanung.offers().some((o) => o.id === 'Desc_CircuitBoard_C' && o.rate === 200)"), ev("() => gwPlanung.offers()"))
    pg.click('#gw-pk-add-in'); pg.wait_for_timeout(200); check('steht im Menü', 'Aus euren anderen Projekten' in pg.inner_text('.gw-pk-pop')); pg.locator('.gw-pk-opt', has_text='aus „Circuit Board“').click(); pg.wait_for_timeout(W); pg.click('#gw-pj-neu'); pg.wait_for_timeout(W)
    pg.fill('#gw-pk-n-out-Desc_Computer_C', '12'); pg.press('#gw-pk-n-out-Desc_Computer_C', 'Enter'); pg.wait_for_timeout(W); pg.click('#gw-pj-speichern'); pg.wait_for_timeout(W); check('Änderung ins Projekt gespeichert', ev("() => gwProjekte.list().find((p) => p.name === 'Computer').params.planRate") == 12 and not ev("() => gwProjekte.dirty()"))
    pg.click('#gw-pj-zeig'); pg.wait_for_timeout(700); det = lambda: pg.inner_text('.gw-pj .gw-st-det')
    check('Tab zeigt alle Projekte', pg.locator('.gw-pj-card').count() == 4 and pg.locator('.gw-pj-card.geplant').count() == 3); check('doppelt Verplantes steht rot da', 'es fehlen' in det().split('Neu zu fördern')[0], det()[:400])
    s = ev("() => { const l = gwPlanung.plans().filter((p) => p.st === 'geplant'); return l.reduce((a, p) => a + p.rows.find((r) => r.kind === 'total').machines, 0); }"); check('Maschinen aller Projekte zusammengezählt', det().split('Maschinen')[0].split()[-1].replace('.', '') == str(s), s)
    cid = ev("() => gwProjekte.list().find((p) => p.name === 'Circuit Board').id"); pg.locator('#gw-pj-%s-gebaut' % cid).click(force=True); pg.wait_for_timeout(500); check('„Gebaut“ zählt nicht mehr mit', pg.locator('.gw-pj-card.geplant').count() == 2)
    pg.locator('.gw-pj-card', has_text='Alter Plan').get_by_text('Umbenennen').click(); pg.fill('#gw-pj-ren', 'Platten'); pg.keyboard.press('Enter'); pg.wait_for_timeout(W); check('umbenannt', ev("() => gwProjekte.list().some((p) => p.name === 'Platten')"))
    pg.click('#gw-pj-l-alt1'); pg.wait_for_timeout(150); pg.click('#gw-pj-l-alt1'); pg.wait_for_timeout(W); check('löschen mit Rückfrage', pg.locator('.gw-pj-card').count() == 3)
    pg.reload(); pg.wait_for_timeout(2500); check('über Neuladen gemerkt', pg.locator('.gw-pj-card.gebaut').count() == 1 and ev("() => !!gwProjekte.openId()"))
    pg.locator('.gw-pj-card', has_text='Supercomputer').get_by_text('Im Planer öffnen').click(); pg.wait_for_timeout(800); check('Projekt im Planer geöffnet', ev("() => gwNav.current()") == 'planer' and pg.inner_text('#gw-pj-zeig') == 'Supercomputer')
    # viele Eingänge
    ev("() => dash.setParams({planItem: 'Desc_MotorLightweight_C', planRate: 4, planInputs: gwPU.surplusList().slice(0, 12).map((x) => x.join('='))})"); pg.wait_for_timeout(700); check('viele Eingänge klappen ein', pg.locator('.gw-pk-strip').first.locator('.gw-pk-io').count() == 4 and pg.evaluate("() => document.querySelector('.gw-pk-g').clientHeight") > 250); pg.click('#gw-pk-inmehr'); pg.wait_for_timeout(200); check('und wieder auf', pg.locator('.gw-pk-strip').first.locator('.gw-pk-io').count() == 12)
    # Bewegung
    lauf = "() => [...document.querySelectorAll('.gw-pk-g')].flatMap((g) => g.getAnimations({subtree: true})).filter((a) => !a.animationName).length"
    ev("() => dash.setParams({planItem: 'Desc_ModularFrameHeavy_C', planRate: 5, planInputs: []})"); pg.wait_for_timeout(120); check('Kette baut sich auf', ev(lauf) > 3); pg.wait_for_timeout(1500); check('und kommt zur Ruhe', ev(lauf) == 0, ev(lauf))
    b0 = ev("() => document.querySelectorAll('.gw-pk-g path.lauf.an').length"); check('Waren laufen auf den Bändern der Auswahl', b0 > 0 and ev("() => getComputedStyle(document.querySelector('.gw-pk-g path.lauf.an')).animationName") == 'gw-lauf')
    ev("() => document.documentElement.classList.add('gw-calm')"); check('bei „wenig“ steht alles still', ev("() => getComputedStyle(document.querySelector('.gw-pk-g path.lauf.an')).animationName") == 'none'); ev("() => dash.setParams({planItem: 'Desc_ComputerSuper_C', planRate: 2})"); pg.wait_for_timeout(120); check('auch der Aufbau', ev(lauf) == 0)
    ev("() => document.documentElement.classList.remove('gw-calm')"); pg.emulate_media(reduced_motion='reduce'); check('„Bewegung reduzieren“ im System gilt', ev("() => getComputedStyle(document.querySelector('.gw-pk-g path.lauf.an')).animationName") == 'none')
    check('keine JS-Fehler', not errs, errs); b.close()
print('ALLES OK' if not fails else 'FEHLER: ' + ', '.join(fails)); sys.exit(1 if fails else 0)
