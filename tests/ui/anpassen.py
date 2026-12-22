"""Anpassen (Einstellungen): Aussehen, Navigation, Übersicht. Setzen, sofort wirksam, übersteht Neuladen, Zurücksetzen, Ziehen und Tastatur, Start-Tab, angeheftete Kennzahl, Hell/Dunkel, JS-Fehler. Bilder nach $GW_TEST_OUT bzw. Temp-Ordner (p*.png)"""
import json, sys, time
import os, tempfile
BASE = os.environ.get('GW_TEST_URL', 'http://127.0.0.1:8765')
OUT = os.environ.get('GW_TEST_OUT') or tempfile.gettempdir()
from playwright.sync_api import sync_playwright

W = int(sys.argv[1]) if len(sys.argv) > 1 else 1440
fails = []
def check(name, ok, info=''):
    print(('ok   ' if ok else 'FEHLT'), name, info if not ok else '')
    if not ok: fails.append(name)

with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={'width': W, 'height': 950}, color_scheme='light')   # frischer Kontext, kein Cache
    pg = ctx.new_page()
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.on('console', lambda m: m.type == 'error' and errs.append(m.text))
    pg.goto(BASE + '/index.html#einstellungen')
    pg.evaluate("localStorage.clear(); localStorage.setItem('gw-tour-v1', JSON.stringify({done: true})); localStorage.setItem('gw-neu-v1', '9.9.9')")
    pg.reload()
    pg.wait_for_function("() => window.gwNav && dash.data('balance').status === 'ok'", timeout=20000)
    time.sleep(0.5)
    ev = pg.evaluate
    root = "document.documentElement"

    # ---- Aussehen ----
    check('Standard: kein data-theme', ev(f"!{root}.dataset.theme"))
    pg.select_option('#gw-pe-theme', 'dark'); time.sleep(0.2)
    check('Dunkel sofort', ev(f"{root}.dataset.theme") == 'dark' and ev("getComputedStyle(document.documentElement).getPropertyValue('--color-bg').trim()") == '#1c1b19')
    pg.select_option('#gw-pe-theme', 'light'); time.sleep(0.2)
    check('Hell sofort', ev(f"{root}.dataset.theme") == 'light' and ev("getComputedStyle(document.documentElement).getPropertyValue('--color-bg').trim()") == '#ffffff')
    pg.select_option('#gw-pe-theme', 'system'); time.sleep(0.2)
    check('System entfernt data-theme', ev(f"!{root}.dataset.theme"))
    pg.select_option('#gw-pe-theme', 'dark')
    pg.click('.gw-pe-swb[title=Orange]'); time.sleep(0.2)
    acc = ev("getComputedStyle(document.querySelector('.gw')).getPropertyValue('--gw-accent').trim()")
    check('Akzent Orange', acc == '#d0782f', acc)
    # Kontrast: helle Eigenfarbe -> dunkle Schrift, dunkle -> weiße
    pg.evaluate("(() => { const i = document.getElementById('gw-pe-accent'); i.value = '#f5e050'; i.dispatchEvent(new Event('input', {bubbles: true})); })()"); time.sleep(0.2)
    on1 = ev("getComputedStyle(document.querySelector('.gw')).getPropertyValue('--gw-on-accent').trim()")
    pg.evaluate("(() => { const i = document.getElementById('gw-pe-accent'); i.value = '#1a4f8a'; i.dispatchEvent(new Event('input', {bubbles: true})); })()"); time.sleep(0.2)
    on2 = ev("getComputedStyle(document.querySelector('.gw')).getPropertyValue('--gw-on-accent').trim()")
    check('Kontrastschrift auf Akzent', on1 == '#1c1b19' and on2 == '#ffffff', f'{on1} {on2}')
    pg.evaluate("(() => { const i = document.getElementById('gw-pe-accent'); i.value = '#a1b2c3'; i.dispatchEvent(new Event('input', {bubbles: true})); })()")
    pg.evaluate("(() => { const i = document.getElementById('gw-pe-scale'); i.value = '130'; i.dispatchEvent(new Event('input', {bubbles: true})); })()"); time.sleep(0.2)
    fs = ev("getComputedStyle(document.querySelector('.gw .lbl, .gw .note')).fontSize")
    check('Schrift 130 %', ev("document.body.style.fontSize") == '18.2px' and ev("document.documentElement.style.getPropertyValue('--cds-font-size-body')") == '18.2px', fs)
    pg.click('#gw-pe-density [data-v=airy]'); time.sleep(0.2)
    check('Dichte luftig', ev("getComputedStyle(document.documentElement).getPropertyValue('--cds-gap-md').trim()") == '16.2px')
    pg.select_option('#gw-pe-motion', 'calm'); time.sleep(0.2)
    check('Bewegung wenig', ev("document.documentElement.classList.contains('gw-calm') && getComputedStyle(document.querySelector('.gw-sec:not([hidden])')).animationName === 'none'"))
    pg.screenshot(path=os.path.join(OUT, 'p1_settings.png'))
    st = ev("JSON.parse(localStorage.getItem('gw-personal-v1')).look")
    check('gespeichert', {'theme': 'dark', 'accent': '#a1b2c3', 'scale': 130, 'density': 'airy', 'motion': 'calm', 'intro': True}.items() <= st.items(), st)
    pg.reload(); pg.wait_for_function("() => window.gwNav && dash.data('balance').status === 'ok'", timeout=20000); time.sleep(0.4)
    check('übersteht Neuladen', ev(f"{root}.dataset.theme") == 'dark' and ev("getComputedStyle(document.querySelector('.gw')).getPropertyValue('--gw-accent').trim()") == '#a1b2c3'
          and ev("document.body.style.fontSize") == '18.2px' and ev("document.getElementById('gw-pe-scale').value") == '130' and ev("document.querySelector('#gw-pe-density [aria-pressed=true]').dataset.v") == 'airy' and ev("document.documentElement.classList.contains('gw-calm')"))
    # Karte bleibt scharf: Canvas-Pixel entsprechen CSS-Größe mal Pixeldichte
    pg.evaluate("gwNav.show('karte')"); time.sleep(1.2)
    sharp = ev("(() => { const c = document.querySelector('#karte canvas'); if (!c) return null; const r = c.getBoundingClientRect(); return Math.abs(c.width - r.width * devicePixelRatio) <= 2 * devicePixelRatio + 1; })()")
    check('Karte scharf bei 130 %', sharp is True, sharp)
    pg.screenshot(path=os.path.join(OUT, 'p2_map130.png'))
    pg.evaluate("gwNav.show('einstellungen')"); time.sleep(0.3)
    pg.click('#gw-pe-look .gw-pe-reset'); time.sleep(0.2)
    check('Zurücksetzen Aussehen', {'theme': 'system', 'accent': '', 'scale': 100, 'density': 'normal', 'motion': 'system', 'intro': True, 'font': 'standard', 'tone': 'standard'}.items() <= ev("JSON.parse(localStorage.getItem('gw-personal-v1')).look").items()
          and ev(f"!{root}.dataset.theme && !document.body.style.fontSize && !document.querySelector('.gw').style.getPropertyValue('--gw-accent') && !document.documentElement.classList.contains('gw-calm')"))

    # ---- Navigation ----
    folds = ev("[...document.querySelectorAll('.gw-pe-fold')].map(d => [d.dataset.fold, d.open, d.querySelector('summary').textContent])")
    check('Tab-Liste und Kacheln standardmäßig zugeklappt', len(folds) == 2 and all(not f[1] for f in folds) and 'sichtbar' in folds[0][2], folds)
    pg.click('.gw-pe-fold[data-fold=nav] > summary'); pg.click('.gw-pe-fold[data-fold=cards] > summary'); time.sleep(0.2)
    check('Aufklappen merkt Zustand', ev("JSON.parse(localStorage.getItem('gw-personal-ui-v1'))") == {'nav': True, 'cards': True})
    names = lambda: ev("[...document.querySelectorAll('.gw-nav a[data-nav]')].filter(a => !a.hidden).map(a => a.dataset.nav)")
    before = names()
    # Tastatur: Strg+K-frei, ▲ bei Strom (Gruppe Fabrik: Engpässe, Strom, Warenbilanz)
    pg.click('#gw-pe-nav [data-id=strom] .gw-pe-up'); time.sleep(0.2)
    now = names()
    check('Tab per Knopf nach oben', now.index('strom') < now.index('engpaesse') and now.index('strom') == before.index('engpaesse'), now)
    check('Fokus bleibt in der Zeile', ev("document.activeElement.closest('[data-id]') && document.activeElement.closest('[data-id]').dataset.id") == 'strom')
    pg.keyboard.press('Enter'); time.sleep(0.2)   # Fokus liegt auf ▼: Tastatur verschiebt wieder nach unten
    check('Tab per Tastatur nach unten', names().index('strom') == before.index('strom'), names())
    pg.click('#gw-pe-nav [data-id=strom] .gw-pe-up'); time.sleep(0.2)
    # Ziehen: Warenbilanz vor Strom
    h = pg.locator('#gw-pe-nav [data-id=bilanz] .gw-pe-handle').bounding_box()
    t = pg.locator('#gw-pe-nav [data-id=strom]').bounding_box()
    pg.mouse.move(h['x'] + 5, h['y'] + 5); pg.mouse.down(); pg.mouse.move(h['x'] + 5, t['y'] + 2, steps=8); pg.mouse.up(); time.sleep(0.3)
    now = names()
    check('Tab per Ziehen', now.index('bilanz') < now.index('strom'), now)
    # Ausblenden
    pg.uncheck('#gw-pe-nav [data-id=wiki] input'); time.sleep(0.2)
    check('Tab ausgeblendet', 'wiki' not in names() and ev("document.querySelector('.gw-nav a[data-nav=einstellungen]').hidden") is False)
    check('Feedback und Einstellungen sichtbar', ev("!document.getElementById('gw-navfb').hidden && document.querySelector('#gw-pe-nav [data-id=einstellungen]') === null"))
    check('ausgeblendet per Suche erreichbar', ev("gwNav.all().includes('wiki') && !gwNav.list().includes('wiki')"))
    pg.keyboard.press('Control+k'); time.sleep(0.4)
    pg.keyboard.type('wiki'); time.sleep(0.5)
    hits = ev("[...document.querySelectorAll('[role=dialog] [role=option], .gw-sx-list li, .gw-sx li')].map(e => e.textContent).slice(0, 5)")
    pg.keyboard.press('Enter'); time.sleep(0.6)
    check('Suche öffnet ausgeblendeten Tab', ev("gwNav.current()") == 'wiki', hits)
    # Start-Tab
    pg.evaluate("gwNav.show('einstellungen')"); time.sleep(0.3)
    pg.select_option('#gw-pe-start', 'strom')
    pg.goto(BASE + '/index.html'); pg.wait_for_function("() => window.gwNav", timeout=20000); time.sleep(0.6)
    check('Start-Tab', ev("gwNav.current()") == 'strom')
    after = names()
    check('Reihenfolge übersteht Neuladen', after.index('bilanz') < after.index('strom') and 'wiki' not in after)
    pg.evaluate("gwNav.show('einstellungen')"); time.sleep(0.3)
    pg.click('#gw-pe-nav .gw-pe-reset'); time.sleep(0.2)
    check('Zurücksetzen Navigation', names() == before and ev("JSON.parse(localStorage.getItem('gw-personal-v1')).nav.start") == 'last')
    pg.evaluate("gwNav.show('uebersicht')"); pg.goto(BASE + '/index.html'); pg.wait_for_function("() => window.gwNav", timeout=20000); time.sleep(0.4)
    check('Standard-Start: zuletzt offen', ev("gwNav.current()") in ('uebersicht', 'einstellungen'), ev("gwNav.current()"))

    # ---- Übersicht ----
    pg.evaluate("gwNav.show('einstellungen')"); time.sleep(0.4)
    order = lambda: ev("[...document.querySelectorAll('#uebersicht > .sec > [id]')].map(e => e.id + (e.classList.contains('gw-poff') ? '!' : ''))")
    check('Abschnitte vorher', order() == ['radar', 'seit', 'kennzahlen'], order())
    pg.click('#gw-pe-home .gw-pe-sub:nth-of-type(1) [data-id=kennzahlen] .gw-pe-up'); time.sleep(0.1)
    pg.click('#gw-pe-home .gw-pe-sub:nth-of-type(1) [data-id=kennzahlen] .gw-pe-up'); time.sleep(0.2)
    check('Abschnitt verschoben', order() == ['kennzahlen', 'radar', 'seit'], order())
    pg.uncheck('#gw-pe-home [data-id=seit] input'); time.sleep(0.2)
    check('Abschnitt aus', order()[-1] == 'seit!' and ev("getComputedStyle(document.getElementById('seit')).display") == 'none', order())
    pg.uncheck('#gw-pe-home [data-id=k-zeit] input'); time.sleep(0.2)
    check('Kachel aus', ev("getComputedStyle(document.getElementById('k-zeit')).display") == 'none')
    pg.click('#gw-pe-home [data-id=k-bau] .gw-pe-up'); time.sleep(0.2)
    cards = ev("[...document.querySelectorAll('#kennzahlen > .card')].map(c => c.id)")
    check('Kachel verschoben', cards.index('k-bau') < cards.index('k-band'), cards)
    # anheften
    opt = ev("[...document.querySelectorAll('#gw-pe-pin option')].map(o => [o.value, o.textContent]).slice(0, 6)")
    pg.select_option('#gw-pe-pin', index=3); item = ev("document.getElementById('gw-pe-pin').value")
    pg.click('#gw-pe-pinadd'); time.sleep(0.4)
    pin = ev("(() => { const c = document.querySelector('#kennzahlen .gw-kpin'); return c ? {id: c.dataset.pin, lbl: c.querySelector('.lbl').textContent, val: c.querySelector('.val').textContent, ctx: c.querySelector('.ctx').textContent, last: c === c.parentNode.lastElementChild || c.parentNode.lastElementChild.classList.contains('gw-pin')} : null; })()")
    bal = ev(f"dash.data('balance').data.find(b => b.itemId === '{item}')")
    check('Kennzahl angeheftet', pin and pin['id'] == item and pin['lbl'] == bal['item'] and str(abs(round(bal['net'], 1))).replace('.', ',').rstrip('0').rstrip(',')[:2] in pin['val'].replace('.', ''), (pin, bal and bal['net']))
    check('Anheften zeigt Produktion und Verbrauch', pin and 'Produktion' in pin['ctx'] and 'Verbrauch' in pin['ctx'], pin)
    check('Ware nicht doppelt wählbar', ev(f"![...document.querySelectorAll('#gw-pe-pin option')].some(o => o.value === '{item}')"))
    pg.screenshot(path=os.path.join(OUT, 'p3_home_settings.png'))
    pg.reload(); pg.wait_for_function("() => window.gwNav && dash.data('balance').status === 'ok'", timeout=20000); time.sleep(0.5)
    st = ev("(() => ({pin: !!document.querySelector('#kennzahlen .gw-kpin'), zeit: document.getElementById('k-zeit').classList.contains('gw-poff'), seit: document.getElementById('seit').classList.contains('gw-poff'), first: document.querySelector('#uebersicht > .sec > [id]').id}))()")
    check('Übersicht übersteht Neuladen', st == {'pin': True, 'zeit': True, 'seit': True, 'first': 'kennzahlen'}, st)
    pg.evaluate("gwNav.show('uebersicht')"); time.sleep(0.8)
    pg.screenshot(path=os.path.join(OUT, 'p4_uebersicht.png'))
    # Pin per Karte lösen
    pg.hover('#kennzahlen .gw-kpin'); pg.click('#kennzahlen .gw-kpin .gw-kpin-x'); time.sleep(0.3)
    check('Kennzahl lösen', ev("document.querySelector('#kennzahlen .gw-kpin')") is None)
    pg.evaluate("gwNav.show('einstellungen')"); time.sleep(0.3)
    pg.click('#gw-pe-home .gw-pe-reset'); time.sleep(0.3)
    check('Zurücksetzen Übersicht', order() == ['radar', 'seit', 'kennzahlen'] and ev("[...document.querySelectorAll('#kennzahlen > .card')].every(c => !c.classList.contains('gw-poff'))"), order())

    # ---- Hell/Dunkel mit allem ----
    for th in ('light', 'dark'):
        pg.select_option('#gw-pe-theme', th); time.sleep(0.2)
        pg.evaluate("gwNav.show('uebersicht')"); time.sleep(0.5)
        pg.screenshot(path=os.path.join(OUT, f'p5_{th}.png'))
        pg.evaluate("gwNav.show('einstellungen')"); time.sleep(0.2)
    # kaputter Speicher: Standard, kein Fehler
    pg.evaluate("localStorage.setItem('gw-personal-v1', '{\"look\":{\"theme\":\"x\",\"accent\":\"rot\",\"scale\":9000},\"nav\":{\"order\":[\"gibtsnicht\"],\"start\":\"nix\"},\"home\":{\"cards\":[{\"id\":\"pin:\"}]}}')")
    pg.reload(); pg.wait_for_function("() => window.gwNav", timeout=20000); time.sleep(0.5)
    check('kaputter Speicher -> Standard', {'theme': 'system', 'accent': '', 'scale': 150, 'density': 'normal', 'motion': 'system', 'intro': True}.items() <= ev("gwPersonal.get().look").items() and ev("gwNav.list().length") == 20, ev("JSON.stringify(gwPersonal.get().look)"))
    check('keine JS-Fehler', not errs, errs)
    b.close()
print('FEHLER:', fails if fails else 'keine')
sys.exit(1 if fails else 0)
