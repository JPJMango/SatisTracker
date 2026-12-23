"""Umschalter je Seite: jede Ansicht zeigt dieselben Daten, bleibt gemerkt, läuft schmal und dunkel, Sprünge finden ihr Ziel. Bilder an_*.png nach $GW_TEST_OUT."""
import json, os, sys, tempfile
BASE = os.environ.get('GW_TEST_URL', 'http://127.0.0.1:8765'); OUT = os.environ.get('GW_TEST_OUT') or tempfile.gettempdir()
from playwright.sync_api import sync_playwright
fails, errs = [], []
def check(name, ok, info=''):
    print(('ok   ' if ok else 'FAIL ') + name, '' if ok else info)
    if not ok: fails.append(name)
ALLE = [('uebersicht', 'uebersicht', 'cockpit'), ('engpaesse', 'engpaesse', 'grund'), ('bilanz', 'bilanz', 'tabelle'), ('verlauf', 'verlauf', 'klein'), ('verlauf', 'verlauf', 'gross'), ('vergleich', 'vergleich', 'neu'), ('lager', 'lager', 'kacheln'), ('vorhaben', 'vorhaben', 'liste'), ('alternativrezepte', 'alternativrezepte', 'karten'), ('fortschritt', 'festplatten', 'duell'), ('sammeln', 'sammeln', 'ringe'), ('strom', 'strom', 'fluss')]
ABSTRAKT = [('engpaesse', 'mosaik'), ('bilanz', 'blasen'), ('bilanz', 'kreis'), ('lager', 'flaechen')]
VH = json.dumps({'items': [{'id': 'a1', 't': 'Rocket Fuel', 'st': 'jetzt', 'blocks': [{'k': 'text', 'v': 'Masten setzen'}]}, {'id': 'b2', 't': 'Atomkraft', 'st': 'spaeter'}]})
gw = lambda mw: f'{mw / 1000:.1f}'.replace('.', ',') + ' GW'
with sync_playwright() as p:
    b = p.chromium.launch(); c = b.new_context(viewport={'width': 1440, 'height': 900}, reduced_motion='reduce'); pg = c.new_page(); ev = pg.evaluate; W = pg.wait_for_timeout
    pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: m.type == 'error' and errs.append(m.text))
    pg.add_init_script("localStorage.setItem('gw-tour-v1', '{\"done\":true}'); localStorage.setItem('gw-neu-v1', '99.0.0'); if (!localStorage.getItem('gw-vorhaben-v1')) localStorage.setItem('gw-vorhaben-v1', " + json.dumps(VH) + ")")
    READY = "() => window.gwNav && !document.documentElement.classList.contains('gw-startet') && dash.data('overview').status === 'ok'"
    pg.goto(BASE + '/index.html'); pg.wait_for_function(READY, timeout=20000); W(400); D = lambda k: ev("(k) => dash.data(k).data", k); show = lambda t: (ev("(t) => gwNav.show(t)", t), W(500)); cnt = lambda s: pg.locator(s + ' >> visible=true').count()
    pick = lambda k, v: (pg.click(f'#gw-an-sw-{k} [data-v={v}]'), W(350))
    check('Standard ist die bisherige Ansicht', all(ev("(k) => gwAnsicht.get(k)", k) == 'std' for _, k, _ in ALLE) and ev("() => [...document.querySelectorAll('.gw-an')].every((e) => e.hidden)"))
    for t, k, v in ALLE: show(t); pick(k, v); pg.screenshot(path=f'{OUT}/an_{k}_{v}.png'); check(f'{k}: {v}', ev("([k, v]) => gwAnsicht.get(k) === v && document.querySelector('#gw-an-sw-' + k + ' [aria-pressed=true]').dataset.v === v", [k, v]))
    show('uebersicht'); check('Leitstand: vier Anzeigen, Kacheln daneben', cnt('.gw-an-uhr') == 4 and ev("() => document.getElementById('kennzahlen').getBoundingClientRect().left > document.getElementById('radar').getBoundingClientRect().right - 2")); pg.locator('.gw-an-uhr').first.click(); W(400); check('Anzeige öffnet den Tab', ev("() => gwNav.current()") == 'strom')
    show('engpaesse'); check('Nach Grund: jedes Rezept genau einmal', pg.locator('.gw-an-rz').count() == len(D('production')))
    show('bilanz'); bal = [x for x in D('balance') if x['itemId']]; R = '#gw-an-bilanz tbody tr'; check('Bilanz: alle Waren', cnt(R) == len(bal)); pg.get_by_role('button', name='Fehlt', exact=True).click(); check('Bilanz: Filter', cnt(R) == sum(x['net'] <= -.5 for x in bal)); pg.get_by_role('button', name='Alle', exact=True).click(); pg.click('#gw-an-bilanz th[data-field=produced]'); pg.fill('#gw-an-bq', 'iron'); W(200); check('Bilanz: Suche behält Sortierung', cnt(R) > 1 and pg.get_attribute('#gw-an-bilanz th[data-field=produced]', 'data-sort') == 'desc'); pg.fill('#gw-an-bq', '')
    show('lager'); check('Kacheln: alle Waren', cnt('.gw-an-kachel') == len(D('storage'))); pg.fill('#gw-an-lq', 'wire'); check('Kacheln: Suche', cnt('.gw-an-kachel') == sum('wire' in s['item'].lower() for s in D('storage'))); pg.locator('.gw-an-kachel >> visible=true').first.click(); W(600); check('Kachel öffnet das Wiki', pg.is_visible('#wiki')); ev("() => { gwNav.closeSide && gwNav.closeSide(); }")
    pg.reload(); pg.wait_for_function(READY, timeout=20000); W(500); check('Auswahl bleibt nach Neuladen', all(ev("(k) => gwAnsicht.get(k)", k) != 'std' for _, k, _ in ALLE))
    show('alternativrezepte'); n = len(D('alternates')); check('Karten: alle Rezepte', cnt('.gw-an-karte') == n); pg.select_option('.gw-altfilter', 'Jetzt wählbar'); W(300); m = sum(a['status'] == 'Jetzt wählbar' for a in D('alternates')); check('Karten folgen dem Filter', cnt('.gw-an-karte') == m); pick('alternativrezepte', 'std'); check('zurück zur Tabelle mit gleichem Filter', cnt('.gw-alt-row') == m); pg.select_option('.gw-altfilter', '')
    show('fortschritt'); check('Festplatten: je eine Empfehlung', cnt('.gw-an-duell') == len(D('harddrives')) and cnt('.gw-an-opt.best') == len(D('harddrives')), cnt('.gw-an-opt.best')); show('sammeln'); check('Ringe', cnt('.gw-an-ring') == 6)
    show('vergleich'); check('Vergleich: nur Änderungen', cnt('#vergleich td.zero') == 0 and cnt('#vergleich tbody tr') > 5); show('vorhaben'); check('Vorhaben als Liste', cnt('.gw-vh-card') == 2)
    # abstrakte Bilder
    for t, v in ABSTRAKT: show(t); pick(t, v); pg.screenshot(path=f'{OUT}/an_{t}_{v}.png')
    show('engpaesse'); check('Mosaik: jede Maschine ein Feld', pg.locator('.gw-ab-felder i').count() == sum(x['machines'] for x in D('production')), pg.locator('.gw-ab-felder i').count())
    show('bilanz'); pick('bilanz', 'blasen'); check('Blasen: jede Ware', pg.locator('.gw-ab-blasen g').count() == sum(max(x['produced'], x['consumed']) > 0 for x in bal)); pick('bilanz', 'kreis'); pg.locator('.gw-ab-kreis g', has_text='Motor').first.click(); W(200); check('Kreis: Klick zeigt die Kette', 'Stator' in pg.inner_text('.gw-ab-kreis aside') and pg.locator('.gw-ab-kreis path.nah').count() >= 2); pg.locator('.gw-ab-wahl button', has_text='Stator').first.click(); check('Kreis: weiter zur Vorstufe', pg.inner_text('.gw-ab-kreis aside h3').strip() == 'Stator')
    show('strom'); on = sum(x['capacityMW'] - x.get('offMW', 0) for x in D('power') if x['kind'] == 'Erzeugung'); check('Fluss: Frei passt zur Rechnung', gw(on - sum(x['runningMW'] for x in D('power') if x['kind'] != 'Erzeugung')) in pg.text_content('.gw-ab-fluss .frei'), pg.text_content('.gw-ab-fluss .frei')); pg.locator('.gw-an-sw').first.wait_for(state='attached')
    show('lager'); F = ev("() => [...document.querySelectorAll('.gw-ab-f')].reduce((a, e) => a + e.offsetWidth * e.offsetHeight, 0) / (document.querySelector('.gw-ab-fl').clientWidth * document.querySelector('.gw-ab-fl').clientHeight)"); check('Flächen füllen den Platz ohne Überlappen', .9 < F <= 1.001, F)
    ev("() => gwNav.show('ueberschuss')"); W(500); check('Sprung zu Balken schaltet zurück', ev("() => gwAnsicht.get('bilanz')") == 'std' and pg.is_visible('#ueberschuss svg'))
    ev("() => gwNav.show('lager')"); W(300); pick('lager', 'std'); check('Balken nach Rückkehr gezeichnet', cnt('[data-draw=storage] svg text.bv') == 20 and ev("() => document.querySelector('[data-draw=storage] svg').clientWidth > 300")); ev("() => { gwAnsicht.set('lager', 'kacheln'); gwAnsicht.set('bilanz', 'tabelle'); gwAnsicht.set('alternativrezepte', 'karten'); }")
    for w in (1920, 1024, 820):
        pg.set_viewport_size({'width': w, 'height': 900}); bad = []
        for t in dict.fromkeys(x[0] for x in ALLE):
            show(t); r = ev("(t) => { const s = document.getElementById(t), R = s.getBoundingClientRect().right + 1; return [document.documentElement.scrollWidth > innerWidth, [...s.querySelectorAll('.gw-an *, .gw-an-sw')].filter((e) => e.offsetWidth && !e.closest('.tw') && e.getBoundingClientRect().right > R).length]; }", t)
            if r[0] or r[1]: bad.append((t, r))
        for t, v in ABSTRAKT:
            show(t); ev("([t, v]) => gwAnsicht.set(t, v)", [t, v]); W(250)
            if ev("(t) => document.documentElement.scrollWidth > innerWidth || [...document.querySelectorAll('#' + t + ' .gw-an > *')].some((e) => e.getBoundingClientRect().right > document.getElementById(t).getBoundingClientRect().right + 1)", t): bad.append((t, v))
        check(f'{w} px passt', not bad, bad)
    ev("() => localStorage.setItem('gw-ansicht-v1', '{\"lager\":\"quatsch\",\"x\":5}')"); pg.reload(); pg.wait_for_function(READY, timeout=20000); check('kaputter Speicher: bisherige Ansicht', ev("() => gwAnsicht.get('lager')") == 'std')
    b.close()
check('keine JS-Fehler', not errs, errs[:3])
print('FEHLER:', fails) if fails else print('alles ok'); sys.exit(bool(fails))
