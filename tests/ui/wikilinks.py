"""Waren- und Rezeptnamen in Rezeptvorschlägen führen ins Wiki. Bilder nach $GW_TEST_OUT bzw. Temp-Ordner (k*.png)"""
import json, time
import os, tempfile
BASE = os.environ.get('GW_TEST_URL', 'http://127.0.0.1:8765')
OUT = os.environ.get('GW_TEST_OUT') or tempfile.gettempdir()
from playwright.sync_api import sync_playwright

out = {}
with sync_playwright() as p:
    b = p.chromium.launch()
    pg = b.new_page(viewport={'width': 1440, 'height': 950})
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.on('console', lambda m: m.type == 'error' and errs.append(m.text))
    pg.add_init_script("window.__lt=[];new PerformanceObserver((l)=>l.getEntries().forEach(e=>window.__lt.push(Math.round(e.duration)))).observe({type:'longtask',buffered:true});")
    pg.goto(BASE + '/index.html#uebersicht'); pg.evaluate("localStorage.clear(); localStorage.setItem('gw-tour-v1', JSON.stringify({done: true})); localStorage.setItem('gw-neu-v1', '9.9.9')"); pg.reload()
    pg.wait_for_function("() => dash.data('wiki').status === 'ok' && !document.querySelector('#uebersicht .dash-skeleton')", timeout=20000)
    time.sleep(0.4)
    # Alternativrezepte
    pg.evaluate("window.__lt.length = 0; gwNav.show('alternativrezepte')"); time.sleep(1.2)
    out['alt'] = pg.evaluate("""() => ({links: document.querySelectorAll('#alternativrezepte .gw-wl').length,
      lange: window.__lt.slice(),
      rotor: [...document.querySelectorAll('#alternativrezepte .gw-wl')].filter(e => /Rotor/.test(e.textContent)).slice(0, 4).map(e => e.textContent + ' → ' + e.dataset.item + (e.dataset.rec ? ' (' + e.dataset.rec + ')' : ''))})""")
    el = pg.locator('#alternativrezepte .gw-wl', has_text='Steel Rotor').first
    el.scroll_into_view_if_needed(); time.sleep(0.2)
    pg.screenshot(path=os.path.join(OUT, 'k1_alt.png'))
    el.click(); time.sleep(0.9)
    out['klickRezept'] = pg.evaluate("() => ({tab: gwNav.current(), seite: document.querySelector('.gw-wtitle').textContent, markiert: !!document.querySelector('tr.gw-wflash'), zeile: (document.querySelector('tr.gw-wflash') || {}).innerText})")
    pg.screenshot(path=os.path.join(OUT, 'k2_rotor.png'))
    # Festplatten-Berater
    pg.evaluate("gwNav.show('fortschritt')"); time.sleep(1)
    out['festplatten'] = pg.evaluate("() => [...document.querySelectorAll('[data-draw=hdtable] .gw-wl')].slice(0, 6).map(e => e.textContent)")
    # Planer: Plan für Rotor, Block-Details
    pg.evaluate("gwPersonal.setPlanView('alt'); gwPU.planFor([['Desc_Rotor_C', 10]])"); time.sleep(1.5)
    step = pg.evaluate("() => { const s = gwPU.planRows('step').find(s => s.options && s.options.length > 1); if (s) gwPU.select(s.key); return s && s.item; }")
    time.sleep(1)
    out['planer'] = pg.evaluate("""() => ({block: %s, links: [...document.querySelectorAll('[data-draw=plandetail] .gw-wl')].map(e => e.textContent).slice(0, 12),
      schritte: document.querySelectorAll('[data-draw=plansteps] .gw-wl').length})""" % json.dumps(step))
    pg.screenshot(path=os.path.join(OUT, 'k3_plan.png'))
    lk = pg.locator('[data-draw=plandetail] .gw-cmpn .gw-wl').first
    if lk.count():
        t = lk.text_content(); lk.click(); time.sleep(0.8)
        out['klickVorschlag'] = {'name': t, 'tab': pg.evaluate("gwNav.current()"), 'seite': pg.text_content('.gw-wtitle'), 'markiert': pg.evaluate("!!document.querySelector('tr.gw-wflash')")}
    out['errs'] = errs
    b.close()
print(json.dumps(out, ensure_ascii=False, indent=1))
