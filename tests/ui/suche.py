"""Suche auf Deutsch und Englisch (Strg+K, Warenauswahl im Planer, Alternativrezepte), „Im Planer öffnen“ mit Zurück und die
Größe der Rezeptkarten (Klein, Mittel, Groß). Benennt dafür einige Waren und Rezepte in den Testdaten deutsch um."""
import json, os, sys
BASE = os.environ.get('GW_TEST_URL', 'http://127.0.0.1:8765')
OUT = os.environ.get('GW_TEST_OUT')
from playwright.sync_api import sync_playwright

DE = {'Desc_IronPlate_C': 'Eisenplatte', 'Desc_IronPlateReinforced_C': 'Verstärkte Eisenplatte', 'Desc_IronIngot_C': 'Eisenbarren', 'Desc_OreIron_C': 'Eisenerz',
      'Desc_SteelPlate_C': 'Stahlträger', 'Desc_ConstructorMk1_C': 'Konstruktor', 'Recipe_Alternate_PureIronIngot_C': 'Reiner Eisenbarren'}
fails, errs = [], []
def check(name, ok, info=''):
    print('ok  ' if ok else 'FEHL', name, info if not ok else '')
    if not ok: fails.append(name)

def deutsch(route):
    r = route.fetch(); d = r.json(); s = d['datasets']; w = s['wiki'][0]
    for x in w['items'] + w['buildings'] + w['recipes'] + s['items'] + s['recipes'] + s['alternates']:
        if x.get('id') in DE:
            if 'en' in x: x['en'] = x['en'] or x['name']
            x['name'] = DE[x['id']]
    en = sorted(((x['en'], x['name']) for x in w['items'] if x['id'] in DE), key=lambda x: -len(x[0]))
    for a in s['alternates']:   # Zutaten und Ergebnis stehen dort als fertiger Text
        for k in ('makes', 'inputs'):
            for e, n in en: a[k] = (a.get(k) or '').replace(e, n)
    route.fulfill(response=r, body=json.dumps(d), headers={'content-type': 'application/json'})

with sync_playwright() as p:
    b = p.chromium.launch()
    cx = b.new_context(viewport={'width': 1440, 'height': 1000})
    pg = cx.new_page(); pg.set_default_timeout(10000)
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.route('**/dev-data.json*', deutsch)
    pg.add_init_script("localStorage.setItem('gw-tour-v1', '{\"done\":true}'); localStorage.setItem('gw-neu-v1', '99.0.0'); sessionStorage.setItem('gw-start-v1', '1')")
    pg.goto(BASE + '/index.html#planer')
    pg.wait_for_function("() => window.gwPU && gwPU.itemList() && gwPU.planRows('step').length > 0", timeout=20000)
    ev = pg.evaluate

    # ---- Strg+K
    def suche(q):
        if not pg.query_selector('.gw-sx-in'): pg.keyboard.press('Control+k')
        pg.fill('.gw-sx-in', q)
        return ev("""() => [...document.querySelectorAll('.gw-sx-row')].map(r => { const t = r.querySelector('.gw-sx-t'), e = t.querySelector('.gw-en');
          return {n: t.firstChild.textContent, en: e ? e.textContent : '', acts: [...r.querySelectorAll('.gw-sx-act')].map(b => b.textContent)}; })""")
    erste = lambda q: (suche(q) or [{'n': None, 'en': None, 'acts': []}])[0]
    d, e = erste('Eisenplatte'), erste('Iron Plate')
    check('Deutsch findet die Ware, ohne englischen Zusatz', d['n'] == 'Eisenplatte' and d['en'] == '', d)
    check('Englisch findet dieselbe Ware, Englisch steht daneben', e['n'] == 'Eisenplatte' and e['en'] == 'Iron Plate', e)
    check('Tippfehler auf Englisch', erste('iron plte')['n'] == 'Eisenplatte')
    check('Tippfehler auf Deutsch', erste('eisenplate')['n'] == 'Eisenplatte')
    check('Wortanfang auf Englisch', erste('reinf')['n'] == 'Verstärkte Eisenplatte')
    check('Gebäude in beiden Sprachen', erste('Constructor')['n'] == erste('Konstruktor')['n'] == 'Konstruktor')
    r = erste('Pure Iron')
    check('Rezept auf Englisch', r['n'] == 'Reiner Eisenbarren' and r['en'] == 'Pure Iron Ingot', r)
    check('Ware und Rezept haben „Im Planer öffnen“', e['acts'][:1] == ['Im Planer öffnen'] and r['acts'][:1] == ['Im Planer öffnen'], [e, r])
    check('Rohstoff hat keinen Planer-Knopf', 'Im Planer öffnen' not in erste('Eisenerz')['acts'])

    # ---- Öffnen und Zurück über zwei Pläne
    plan = lambda: ev("() => { const p = dash.params(); return [p.planItem, p.planRate, p.planPick || [], p.planInputs || [], p.planMode]; }")
    ev("() => { gwNav.show('uebersicht'); dash.setParams({planItem: 'Desc_Motor_C', planRate: 7}); }")
    start = plan()
    suche('Iron Plate'); pg.keyboard.press('Control+Enter'); pg.wait_for_timeout(400)
    eins = plan()
    check('Strg+Enter öffnet den Planer mit der Ware', eins[0] == 'Desc_IronPlate_C' and ev('location.hash') == '#planer', eins)
    suche('Pure Iron'); pg.click('.gw-sx-act.plan'); pg.wait_for_timeout(400)
    zwei = plan()
    check('Alternativrezept: Plan mit genau diesem Rezept', zwei[2] == ['Desc_IronIngot_C=Recipe_Alternate_PureIronIngot_C']
          and ev("() => gwPU.planRows('step').some(s => s.recipeId === 'Recipe_Alternate_PureIronIngot_C')"), zwei)
    pg.click('#planer .gw-back:visible'); pg.wait_for_timeout(300); z1 = plan()
    pg.click('#planer .gw-back:visible'); pg.wait_for_timeout(300); z2 = plan()
    check('Zurück führt über beide Pläne zum ersten', z1 == eins and z2 == start, [z1, z2])
    check('Danach kein Zurück mehr', pg.locator('#planer .gw-back:visible').count() == 0)

    # ---- Warenauswahl im Planer
    ev("() => { gwPersonal.setPlanView('alt'); }"); pg.wait_for_timeout(400)
    combo = pg.locator('#planer .gw-pick .gw-combo-in').first
    combo.click(); combo.fill('iron plate')
    o = ev("() => { const e = document.querySelector('.gw-combo-pop:not([hidden]) .gw-combo-opt.on'); return e && e.firstChild.textContent; }")
    check('Auswahl findet Englisch, bester Treffer ist markiert', o == 'Eisenplatte Iron Plate', o)
    combo.press('Enter'); pg.wait_for_timeout(300)
    check('Enter wählt ihn', plan()[0] == 'Desc_IronPlate_C')

    # ---- Größe der Rezeptkarten
    ev("() => { gwPersonal.setPlanView('kompakt'); dash.setParams({planItem: 'Desc_Motor_C', planRate: 10, planLocked: true}); document.getElementById('plan-rezepte').open = true; }")
    pg.wait_for_function("() => document.querySelectorAll('.gw-pa-opt').length > 3 && [...document.querySelectorAll('.gw-pa-opt:not([aria-pressed=true])')].every(b => b.title.includes('Ganzer Plan'))")
    mass = lambda: ev("""() => { const b = [...document.querySelectorAll('.gw-pa-opt')].find(x => x.getAttribute('aria-pressed') !== 'true'), s = (q) => { const e = b.querySelector(q); return !!e && e.getClientRects().length > 0; };
      return {w: b.offsetWidth, h: b.offsetHeight, fluss: s('.gw-rz-fluss'), daten: s('.gw-rz-daten'), name: s('.gw-pa-on'), wirk: s('.gw-rz-wirk'), tip: b.title, quer: document.documentElement.scrollWidth > innerWidth}; }""")
    M = {}
    for t, v in (('Mittel', 'mittel'), ('Klein', 'klein'), ('Groß', 'gross')):
        pg.click(f'.gw-pa-size button[data-v={v}]'); M[v] = mass()
        if OUT: os.makedirs(OUT, exist_ok=True); pg.locator('#plan-rezepte').screenshot(path=f'{OUT}/karten-{v}.png')
    k, m, g = M['klein'], M['mittel'], M['gross']
    check('Klein < Mittel < Groß', k['w'] < m['w'] < g['w'] and k['h'] < m['h'] < g['h'], M)
    check('Klein zeigt Name und Wirkung, Rest im Tooltip', k['name'] and k['wirk'] and not k['fluss'] and not k['daten'] and all(x in k['tip'] for x in ('Zutaten/min', 'Maschine:', 'Ganzer Plan')), k)
    check('Mittel und Groß zeigen alles', all(x['fluss'] and x['daten'] and x['wirk'] for x in (m, g)))
    check('kein seitliches Scrollen', not any(x['quer'] for x in M.values()))
    pg.click('.gw-pa-size button[data-v=klein]')
    vor = plan()[2]; pg.locator('.gw-pa-opt:not([aria-pressed=true]):not(:disabled)').first.click(); pg.wait_for_timeout(300)
    check('Klein: Rezept lässt sich wählen', plan()[2] != vor)
    pg.reload(); pg.wait_for_function("() => document.querySelectorAll('.gw-pa-size button').length === 3", timeout=20000)
    check('Größe bleibt nach Neustart', ev("() => document.documentElement.dataset.altsize + document.querySelector('.gw-pa-size [aria-pressed=true]').dataset.v") == 'kleinklein')
    ev("() => gwPersonal.setPlanView('karten')")
    check('Ansicht wechseln lässt die Größe stehen', ev("() => gwPersonal.get().plan.alt") == 'klein')
    ev("() => { gwNav.show('einstellungen'); document.querySelectorAll('#einstellungen details').forEach(d => { d.open = true; }); }"); pg.wait_for_timeout(300)
    pg.click('#gw-pe-altsize button[data-v=gross]')
    check('Einstellungen → Anpassen wirkt sofort', ev("() => document.documentElement.dataset.altsize + document.querySelector('.gw-pa-size [aria-pressed=true]').dataset.v") == 'grossgross')

    # ---- Tab Alternativrezepte
    ev("() => gwNav.show('alternativrezepte')"); pg.wait_for_timeout(300)
    def alt(q):
        pg.fill('.gw-altq', q); pg.wait_for_timeout(150)
        return ev("() => [...document.querySelectorAll('.gw-alt-row')].map(r => [r.dataset.key, [...r.querySelectorAll('.gw-en')].map(e => e.textContent).join('|')])")
    a = alt('Pure Iron')
    check('Alternativrezepte: Englisch findet, nur der Name steht dabei', ['Recipe_Alternate_PureIronIngot_C', 'Pure Iron Ingot'] in a, a)
    check('Alternativrezepte: Deutsch', ['Recipe_Alternate_PureIronIngot_C', ''] in alt('reiner eisen'))
    check('Alternativrezepte: Tippfehler', 'Recipe_Alternate_PureIronIngot_C' in [x[0] for x in alt('pure irom')])
    check('Alternativrezepte: Zutat auf Englisch nennt den Grund', any('Steel Beam' in x[1] for x in alt('steel beam')))
    check('keine JS-Fehler', not errs, errs)
    b.close()
print(json.dumps({'fails': fails}, ensure_ascii=False)); sys.exit(1 if fails else 0)
