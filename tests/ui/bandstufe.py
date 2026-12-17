"""Planer: höchste Band- und Rohrstufe (freigeschaltet laut Spielstand oder von Hand), Aufteilung großer Ströme, keine JS-Fehler"""
import json, os, re, sys, time
BASE = os.environ.get('GW_TEST_URL', 'http://127.0.0.1:8765')
from playwright.sync_api import sync_playwright

CAP = {1: 60, 2: 120, 3: 270, 4: 480, 5: 780, 6: 1200}
PCAP = {1: 300, 2: 600}
out, errs, ok = {}, [], []
with sync_playwright() as p:
    b = p.chromium.launch()
    pg = b.new_page(viewport={'width': 1440, 'height': 950})
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.on('console', lambda m: m.type == 'error' and errs.append(m.text))
    pg.goto(BASE + '/index.html#planer'); pg.evaluate("localStorage.clear(); localStorage.setItem('gw-tour-v1', '{\"done\":true}'); localStorage.setItem('gw-neu-v1', '99.0.0')"); pg.reload()
    pg.wait_for_function("() => window.dash && dash.data('plan').status === 'ok'", timeout=20000)
    time.sleep(1)
    if pg.query_selector('[role=dialog]'): pg.keyboard.press('Escape'); time.sleep(0.4)
    tr = pg.evaluate("() => dash.data('transport').data")
    out['freigeschaltet'] = tr
    have_b, have_p = tr.get('belt') or 6, tr.get('pipe') or 2

    def lines(params):
        pg.evaluate("(p) => dash.setParams(p)", params); time.sleep(0.6)
        return pg.evaluate("""() => {
          const r = dash.data('plan').data || [];
          return r.filter((x) => x.kind === 'edge' || x.kind === 'step' || x.kind === 'raw')
            .flatMap((x) => [x].concat(x.ins || [], x.outs || []))
            .filter((x) => x.lines && x.lines.length).map((x) => ({liquid: !!x.liquid, rate: x.rate, lines: x.lines.map((l) => l.rate), belt: x.belt || ''}));
        }""")

    def check(name, ls, bmax, pmax):
        bad = [l for l in ls for r in l['lines'] if r > (PCAP[pmax] if l['liquid'] else CAP[bmax]) + 1e-6]
        out[name] = {'leitungen': len(ls), 'zuViel': bad[:3], 'geteilt': sum(1 for l in ls if len(l['lines']) > 1), 'summe': sum(len(l['lines']) for l in ls)}
        ok.append((name + ': keine Leitung über der Stufe', not bad and len(ls) > 0))

    # Eisenplatten 3000/min: viele Ströme über Mk.5 → müssen auf Leitungen ≤ freigeschaltete Stufe verteilt werden
    ls = lines({'planItem': 'Desc_IronPlate_C', 'planRate': 3000, 'planMode': 'target'})
    check('auto', ls, have_b, have_p)
    txt = pg.text_content('#planer')
    ok.append(('auto: kein „Mk.%d“ oberhalb der Stufe im Planer' % (have_b + 1), have_b == 6 or not re.search(r'Band Mk\.[%d-6]' % (have_b + 1), txt)))
    # von Hand Mk.2 → alles ≤ 120/min, mehr Leitungen
    ls2 = lines({'planBelt': 2})
    check('mk2', ls2, 2, have_p)
    ok.append(('mk2: mehr Leitungen als bei auto', out['mk2']['summe'] > out['auto']['summe']))
    # Auswahl zeigt den Wert
    ok.append(('Auswahl Band zeigt Mk.2', pg.eval_on_selector('.gw-plan-belt', 'e => e.value') == '2'))
    ok.append(('Auswahl Band: erste Option „freigeschaltet“', 'freigeschaltet' in pg.eval_on_selector('.gw-plan-belt', 'e => e.options[0].text')))
    # Mk.6 von Hand → Mk.6 erlaubt
    ls3 = lines({'planBelt': 6})
    check('mk6', ls3, 6, have_p)
    ok.append(('mk6: weniger Leitungen als bei auto (Mk.%d)' % have_b, have_b == 6 or out['mk6']['summe'] < out['auto']['summe']))
    # Flüssigkeit: Rohr Mk.1 → ≤ 300 m³/min
    ls4 = lines({'planItem': 'Desc_Plastic_C', 'planRate': 2000, 'planBelt': None, 'planPipe': 1})
    check('rohr1', ls4, have_b, 1)
    ok.append(('rohr1: es gibt Rohre', any(l['liquid'] for l in ls4)))
    # über die Oberfläche zurück auf „freigeschaltet“
    pg.evaluate("() => { const d = document.getElementById('plan-takt'); if (d) d.open = true; document.getElementById('plan-opts').hidden = false; }")
    pg.select_option('.gw-plan-pipe', value=''); time.sleep(0.5)
    ok.append(('Rohr per Auswahl zurück auf freigeschaltet', pg.evaluate("() => dash.params().planPipe") in (None, 0)))
    ok.append(('Zusammenfassung nennt Stufen', 'Band bis' in (pg.text_content('[data-draw=planadvsum]') or '')))
    # Zurücksetzen
    pg.evaluate("() => dash.resetParams()"); time.sleep(0.3)
    ok.append(('Zurücksetzen löscht Wahl', not pg.evaluate("() => dash.params().planBelt")))
    b.close()

print(json.dumps(out, ensure_ascii=False, indent=1))
for n, v in ok: print('ok  ' if v else 'FEHLER', n)
print('JS-Fehler:', errs)
sys.exit(0 if all(v for _, v in ok) and not errs else 1)
