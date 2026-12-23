"""Leiste: Lage (links, rechts, oben, unten) mit Karte, Planer und geteilter Ansicht, Breite, Fläche, Symbole, Gruppen, Favoriten, Ausblenden und Umordnen per Maus, Förderband mit Bandi (fährt mit, spricht, still bei „wenig“). Bilder le_*.png nach $GW_TEST_OUT."""
import json, os, sys, tempfile
BASE = os.environ.get('GW_TEST_URL', 'http://127.0.0.1:8765'); OUT = os.environ.get('GW_TEST_OUT') or tempfile.gettempdir()
from playwright.sync_api import sync_playwright
fails, errs = [], []
def check(name, ok, info=''):
    print(('ok   ' if ok else 'FAIL ') + name, '' if ok else info)
    if not ok: fails.append(name)
READY = "() => window.gwNav && window.gwVollbild && dash.data('balance').status === 'ok' && !document.documentElement.classList.contains('gw-startet')"
with sync_playwright() as p:
    b = p.chromium.launch(); c = b.new_context(viewport={'width': 1440, 'height': 900}, color_scheme='light'); pg = c.new_page(); ev = pg.evaluate; W = lambda ms=250: pg.wait_for_timeout(ms)
    pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: m.type == 'error' and errs.append(m.text))
    pg.goto(BASE + '/index.html#einstellungen'); ev("localStorage.clear(); localStorage.setItem('gw-tour-v1', '{\"done\":true}'); localStorage.setItem('gw-neu-v1', '99.0.0'); localStorage.setItem('gw-einst-v1', '{}')")
    def neu(): pg.reload(); pg.wait_for_function(READY, timeout=20000); W(400)
    neu(); ev("() => gwNav.show('gw-pe-nav')"); W(400)
    if not pg.is_visible('#gw-pe-navside'): ev("() => { document.getElementById('gw-pe-navside').closest('details').open = true; }"); W(200)
    def setze(k, v): ev("() => gwNav.show('einstellungen')"); W(150); pg.click(f'#gw-pe-{k} [data-v={v}]'); W(350)
    R = lambda s: ev("(s) => { const r = document.querySelector(s).getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom, r.width, r.height].map(Math.round); }", s)
    quer = lambda: ev("() => document.documentElement.scrollWidth <= innerWidth")
    # Lage, je schlicht und als Band
    for art in ('schlicht', 'band'):
        setze('navart', art)
        for lage in ('rechts', 'oben', 'unten', 'links'):
            setze('navside', lage); ev("() => window.scrollTo(0, 0)"); W(100); n, m = R('.gw-nav'), R('.gw-main')
            check(f'{art}, {lage}: Leiste liegt richtig', {'links': n[2] <= m[0], 'rechts': n[0] >= m[2], 'oben': n[3] <= m[1] + 1 and n[4] > 1000, 'unten': n[3] >= 899 and n[4] > 1000}[lage] and quer(), [n, m]); pg.screenshot(path=f'{OUT}/le_{art}_{lage}.png')
            for t, s in (('karte', '#karte-svg'), ('planer', '.gw-pk')):
                ev("(t) => { gwNav.show(t); window.scrollTo(0, 0); }", t); W(600); x, n = R(s), R('.gw-nav')
                check(f'{art}, {lage}: {t} neben der Leiste', x[4] > 500 and quer() and (lage != 'unten' or x[3] <= n[1] + 2) and (lage != 'oben' or x[1] >= n[3] - 2), [x, n])
    # Quer: gewählter Tab in Sicht, Mausrad blättert, unten bleibt die Leiste beim Scrollen
    setze('navart', 'schlicht'); setze('navside', 'unten'); pg.set_viewport_size({'width': 1000, 'height': 800}); W(400); ev("() => gwNav.mini(false)")
    for t in ('uebersicht', 'einstellungen', 'live', 'wiki'):
        ev("(t) => gwNav.show(t, {activate: true})", t); W(700); check('gewählter Tab in Sicht: ' + t, ev("() => { const a = document.querySelector('.gw-nav a.on').getBoundingClientRect(), n = document.querySelector('.gw-nav').getBoundingClientRect(); return a.left >= n.left - 1 && a.right <= n.right + 1; }"))
    ev("() => gwNav.show('uebersicht')"); W(500); ev("() => window.scrollTo(0, 99999)"); W(300); check('unten bleibt unten', R('.gw-nav')[3] in (799, 800, 801), R('.gw-nav'))
    x0 = ev("() => document.querySelector('.gw-nav').scrollLeft"); pg.mouse.move(500, 780); pg.mouse.wheel(0, 300); W(300); check('Mausrad blättert quer', ev("() => document.querySelector('.gw-nav').scrollLeft") > x0)
    pg.set_viewport_size({'width': 700, 'height': 800}); W(400); check('schmal, unten', R('.gw-nav')[3] >= 799 and quer()); setze('navside', 'links'); ev("() => window.scrollTo(0, 0)"); W(100); check('schmal: links wird oben', R('.gw-nav')[3] <= R('.gw-main')[1] + 1)
    pg.set_viewport_size({'width': 1600, 'height': 900}); W(400)
    # Geteilte Ansicht unter der Leiste oben und über der Leiste unten
    pg.wait_for_function("() => !document.documentElement.classList.contains('gw-navh') && document.querySelector('.gw-main').clientWidth > 1200"); W()
    ev("() => { gwNav.show('strom'); gwNav.openSide('bilanz', 'r'); }"); W(500)
    for lage in ('oben', 'unten'):
        # Die Leiste gleitet zum gewählten Tab: erst zur Ruhe kommen lassen, sonst trifft der Klick einen Tab statt der freien Fläche
        ev("() => new Promise((ok) => { const n = document.querySelector('.gw-nav'); let v = -1, g = 0; const t = setInterval(() => { const x = n.scrollTop + n.scrollLeft; g = x === v ? g + 1 : 0; v = x; if (g >= 5) { clearInterval(t); n.scrollTo({top: 0, left: 0, behavior: 'instant'}); ok(); } }, 50); })")
        pg.locator('.gw-nav').click(button='right', position={'x': 3, 'y': 3}); W(150); pg.get_by_role('menuitemradio', name='Leiste ' + lage).click(); W(500)
        s, n = R('#strom'), R('.gw-nav'); check('geteilt, Leiste ' + lage, (s[1] >= n[3] - 1) if lage == 'oben' else (s[3] <= n[1] + 1), [s, n])
    ev("() => gwNav.closeSplit()"); W(300); setze('navside', 'links')
    # Breite, Fläche, Symbole, Gruppen
    g = []; [(setze('navbr', d), g.append(R('.gw-nav')[4])) for d in ('schmal', 'normal', 'breit')]; check('drei Breiten', g[0] < g[1] < g[2], g); setze('navbr', 'normal')
    for f in ('kasten', 'akzent'): setze('navfl', f); check('Hintergrund ' + f, ev("() => getComputedStyle(document.querySelector('.gw-nav')).backgroundColor") != 'rgba(0, 0, 0, 0)')
    setze('navfl', 'ohne'); pg.uncheck('#gw-pe-navico'); W(); check('ohne Symbole', not pg.locator('.gw-nav a .gw-tabico').first.is_visible()); pg.check('#gw-pe-navico')
    pg.uncheck('#gw-pe-navgrp'); W(); check('ohne Gruppen', pg.locator('.gw-nav .gw-navlbl >> visible=true').count() == 0); pg.check('#gw-pe-navgrp'); pg.check('#gw-pe-navmini'); W(); check('nur Symbole', R('.gw-nav')[4] < 60); pg.uncheck('#gw-pe-navmini'); W()
    # Favoriten und Ausblenden über das Menü
    def menu(tab, name): pg.locator(f'.gw-nav a[data-nav={tab}]').click(button='right'); W(150); pg.get_by_role('menuitem', name=name).click(); W(250)
    order = lambda: ev("() => gwNav.list()")
    menu('planer', 'Zu Favoriten'); menu('karte', 'Zu Favoriten'); check('Favoriten stehen oben', order()[:2] == ['planer', 'karte'] and pg.get_by_text('Favoriten', exact=True).first.is_visible(), order()[:3])
    menu('live', 'Ausblenden'); check('Tab ausgeblendet', 'live' not in order())
    def zieh(a, z, y): pg.locator(f'.gw-nav a[data-nav={a}]').drag_to(pg.locator(f'.gw-nav a[data-nav={z}]'), target_position={'x': 40, 'y': y}); W(300)
    zieh('karte', 'planer', 3); check('Favoriten umgeordnet', order()[:2] == ['karte', 'planer'], order()[:3])
    zieh('bilanz', 'engpaesse', 3); o = order(); check('in der Gruppe umgeordnet', o.index('bilanz') < o.index('engpaesse'), o); zieh('strom', 'lager', 3); check('andere Gruppe nimmt nichts an', order() == o)
    neu(); check('gemerkt', order() == o); menu('karte', 'Aus Favoriten'); check('Favorit entfernt', order()[0] == 'planer')
    # Förderband
    setze('navart', 'band'); pos = lambda: ev("() => { const r = document.querySelector('.gw-bandi').getBoundingClientRect(), a = document.querySelector('.gw-nav a.on').getBoundingClientRect(); return [Math.round(r.top + r.height / 2 - a.top - a.height / 2), getComputedStyle(document.querySelector('.gw-bandi')).display]; }")
    lauf = lambda: ev("() => document.querySelector('.gw-band i').getAnimations().length"); check('Band läuft', lauf() == 1); ev("() => { const b = document.querySelector('.gw-bandi'); window.__fuhr = 0; new MutationObserver(() => { if (b.classList.contains('faehrt')) window.__fuhr++; }).observe(b, {attributes: true}); }"); pg.click('.gw-nav a[data-nav=strom]'); W(1500); fa = ev('() => window.__fuhr > 0'); check('Bandi fährt mit', fa and abs(pos()[0]) < 8 and pos()[1] == 'block', [fa, pos()])
    ev("() => { window.__n = 0; new MutationObserver((l) => { window.__n += l.length; }).observe(document.querySelector('.gw-nav'), {childList: true, subtree: true, attributes: true}); }"); W(600); check('in Ruhe ändert sich nichts', ev('() => window.__n') == 0, ev('() => window.__n'))
    pg.click('.gw-bandi'); W(200); check('Bandi spricht', bool(pg.inner_text('.gw-bandi-sagt'))); pg.screenshot(path=f'{OUT}/le_bandi.png'); [pg.click('.gw-bandi') for _ in range(4)]; W(100); check('beim fünften Mal fliegen Schrauben', pg.locator('.gw-schraube').count() == 12); W(1500); check('Schrauben räumen auf', pg.locator('.gw-schraube').count() == 0)
    ev("() => { gwNav.show('einstellungen'); }"); W(300); ev("() => { const s = document.getElementById('gw-pe-motion'); s.value = 'calm'; s.dispatchEvent(new Event('change')); }"); W(300); check('„wenig“: Band steht', lauf() == 0); pg.click('.gw-nav a[data-nav=strom]'); W(80); check('„wenig“: Bandi springt', abs(pos()[0]) < 8, pos())
    # Zurücksetzen: Aussehen lässt die Leiste stehen, Navigation räumt sie auf
    setze('navside', 'rechts'); pg.click('#gw-pe-look .gw-pe-reset'); W(300); check('Aussehen zurücksetzen lässt die Leiste stehen', ev("() => { const l = gwPersonal.get().look; return l.nav === 'rechts' && l.navart === 'band'; }"))
    pg.click('#gw-pe-nav .gw-pe-reset'); W(300); check('Navigation zurücksetzen', ev("() => !/gw-(nbd|navr|navo|navu|navh)/.test(document.documentElement.className) && gwNav.list()[0] === 'uebersicht' && gwNav.list().includes('live')"), ev("() => document.documentElement.className"))
    ev("() => localStorage.setItem('gw-personal-v1', JSON.stringify({look: {nav: 'quer', navart: 5, navbr: null}, nav: {fav: ['x', 3, 'karte', 'karte']}}))"); neu(); check('kaputter Speicher', order()[0] == 'karte' and R('.gw-nav')[4] == 200, order()[:2])
    check('keine JS-Fehler', not errs, errs); b.close()
print(json.dumps({'fails': fails}, ensure_ascii=False)); sys.exit(1 if fails else 0)
