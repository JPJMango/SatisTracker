"""Startanimation: läuft einmal je Fenster, überdeckt das Einlesen, landet auf dem Logo der Kopfleiste, überspringbar und abschaltbar. Bilder st_*.png nach $GW_TEST_OUT."""
import json, os, sys, tempfile, time
BASE = os.environ.get('GW_TEST_URL', 'http://127.0.0.1:8765'); OUT = os.environ.get('GW_TEST_OUT') or tempfile.gettempdir()
from playwright.sync_api import sync_playwright
fails, errs = [], []
def check(name, ok, info=''):
    print(('ok   ' if ok else 'FAIL ') + name, '' if ok else info)
    if not ok: fails.append(name)
ON = "() => document.documentElement.classList.contains('gw-startet')"
LOG = """window.__t = {}; const t0 = performance.now(); new MutationObserver(() => { const c = document.documentElement.classList; if (c.contains('gw-startet') && !__t.an) __t.an = performance.now() - t0; if (c.contains('gw-startet-weg') && !__t.weg) __t.weg = performance.now() - t0; if (__t.an && !c.contains('gw-startet') && !__t.aus) __t.aus = performance.now() - t0; }).observe(document, {subtree: true, attributes: true, attributeFilter: ['class']});"""
with sync_playwright() as p:
    b = p.chromium.launch()
    def ctx(look=None, scheme='light', extra=None, **k):
        c = b.new_context(viewport={'width': 1440, 'height': 900}, color_scheme=scheme, **k); pg = c.new_page(); pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: m.type == 'error' and errs.append(m.text))
        s = {'gw-tour-v1': '{"done":true}', 'gw-neu-v1': '99.0.0'}
        if look is not None: s['gw-personal-v1'] = json.dumps({'look': look})
        s.update(extra or {}); pg.add_init_script("const S = %s; if (!sessionStorage.x) { sessionStorage.x = 1; Object.keys(S).forEach((k) => localStorage.setItem(k, S[k])); } %s" % (json.dumps(s), LOG)); return pg
    pg = ctx(); pg.goto(BASE + '/index.html', wait_until='commit'); pg.wait_for_function(ON); pg.wait_for_function("() => window.__t.weg", timeout=8000); pg.wait_for_function("() => !document.getElementById('gw-startbild')", timeout=3000)
    t = pg.evaluate('() => __t'); print('     ', {k: round(v) for k, v in t.items()}); check('ist nach höchstens 2,5 s weg', t['aus'] < 2500, t); check('App ist fertig', pg.evaluate("() => dash.data('machines').status") == 'ok' and pg.is_visible('.gw-brand img') and pg.evaluate("() => getComputedStyle(document.querySelector('.gw-brand img')).opacity") == '1')
    pg.reload(); pg.wait_for_timeout(300); check('beim Neuladen nicht noch einmal', not pg.evaluate(ON) and not pg.is_visible('#gw-startbild'))
    # Flug endet genau auf dem Logo
    pg = ctx(); pg.goto(BASE + '/index.html', wait_until='commit'); pg.wait_for_function("() => window.__t && __t.weg", timeout=8000)
    d = pg.evaluate("""() => { const l = document.querySelector('.gw-sb-logo'), z = document.querySelector('.gw-brand img').getBoundingClientRect(); l.getAnimations().forEach((a) => { a.pause(); a.currentTime = 460; }); const r = l.getBoundingClientRect(); return [r.left - z.left, r.top - z.top, r.width - z.width]; }"""); check('Logo landet auf der Kopfleiste', all(abs(x) < 0.6 for x in d), d)
    # Überspringen
    pg = ctx(); pg.goto(BASE + '/index.html', wait_until='commit'); pg.wait_for_function("() => document.body && window.dash"); a = time.time(); pg.keyboard.press('Shift'); pg.wait_for_function("() => !document.getElementById('gw-startbild')", timeout=3000); check('Taste überspringt', time.time() - a < 1.2, time.time() - a)
    # aus: Einstellung, wenig Bewegung, System
    for name, look, k in (('Schalter aus', {'intro': False}, {}), ('Bewegung wenig', {'motion': 'calm'}, {}), ('System reduziert', None, {'reduced_motion': 'reduce'})):
        pg = ctx(look, **k); pg.goto(BASE + '/index.html'); check(name + ': keine Animation', not pg.evaluate(ON) and not pg.is_visible('#gw-startbild') and pg.is_visible('.gw-brand img'))
    pg.evaluate("() => gwNav.show('einstellungen')"); pg.wait_for_timeout(300); pg.evaluate("() => { const e = document.getElementById('gw-pe-intro'); for (let d = e.closest('details'); d; d = d.parentElement.closest('details')) d.open = true; e.click(); }"); check('Schalter wird gemerkt', pg.evaluate("() => JSON.parse(localStorage.getItem('gw-personal-v1')).look.intro") is False)
    # eigenes dunkles Design schon im ersten Bild; danach auf „System“ zurück
    pg = ctx({'theme': 'dark'}); pg.goto(BASE + '/index.html', wait_until='commit'); pg.wait_for_function(ON); pg.wait_for_function("() => document.querySelector('.gw-sb-bg')"); check('dunkles Design sofort', pg.evaluate("() => getComputedStyle(document.querySelector('.gw-sb-bg')).backgroundColor") != 'rgb(238, 237, 232)' and pg.evaluate("() => document.documentElement.dataset.theme") == 'dark')
    pg.wait_for_function("() => !document.getElementById('gw-startbild')", timeout=8000); pg.evaluate("() => { gwNav.show('einstellungen'); const s = document.getElementById('gw-pe-theme'); s.value = 'system'; s.dispatchEvent(new Event('change')); }"); check('„System“ nimmt das eigene Design zurück', pg.evaluate("() => document.documentElement.dataset.theme") is None, pg.evaluate("() => document.documentElement.dataset.theme"))
    # langsames Einlesen: Hinweis, dann App mit Platzhaltern
    pg = ctx(extra={}); pg.add_init_script("const f = window.fetch; window.fetch = (u, ...a) => String(u).endsWith('.json') ? new Promise((r) => setTimeout(r, 6500)).then(() => f(u, ...a)) : f(u, ...a);")
    pg.goto(BASE + '/index.html', wait_until='commit'); pg.wait_for_function(ON); pg.wait_for_timeout(2600); check('langsam: Hinweis steht da', pg.evaluate("() => !!document.getElementById('gw-startbild') && getComputedStyle(document.querySelector('.gw-sb-lade')).opacity") == '1')
    pg.wait_for_function("() => !document.getElementById('gw-startbild')", timeout=4000); check('langsam: App kommt trotzdem', pg.evaluate("() => document.body.classList.contains('gw-loading')")); pg.wait_for_function("() => dash.data('machines').status === 'ok'", timeout=8000)
    # Bildrate beim Flug
    pg = ctx(); pg.add_init_script("window.__f = []; (function r(t) { if (document.documentElement && document.documentElement.classList.contains('gw-startet-weg')) __f.push(t); requestAnimationFrame(r); })();"); pg.goto(BASE + '/index.html'); pg.wait_for_function("() => window.__t.aus", timeout=8000); f = pg.evaluate("() => __f.slice(1).map((t, i) => Math.round(t - __f[i]))"); print('      Bilder beim Flug (ms):', f); check('Flug ohne Hänger', f and max(f) <= 50, f)
    b.close()
    # Bilderfolge: Uhr der Animationen von Hand stellen
    b = p.chromium.launch()
    for sch in ('light', 'dark'):
        pg = ctx(scheme=sch); pg.add_init_script("performance.now = ((f) => () => window.__steh ? 0 : f())(performance.now.bind(performance)); window.__steh = true;"); pg.goto(BASE + '/index.html'); pg.wait_for_timeout(500)
        for ms in (120, 330, 520, 700, 1100, 2200): pg.evaluate("(ms) => document.getAnimations().filter((a) => /^gw-sb/.test(a.animationName)).forEach((a) => { a.pause(); a.currentTime = ms; })", ms); pg.screenshot(path=os.path.join(OUT, f'st_{sch}_{ms}.png'), clip={'x': 520, 'y': 280, 'width': 400, 'height': 300})
        pg.evaluate("() => { window.__steh = false; }"); pg.wait_for_timeout(60); pg.wait_for_function("() => document.documentElement.classList.contains('gw-startet-weg')", timeout=9000)
        for ms in (150, 260, 380): pg.evaluate("(ms) => document.getAnimations().filter((a) => !a.animationName && a.effect.target.closest('.gw-startbild, .gw-shell')).forEach((a) => { a.pause(); a.currentTime = ms; })", ms); pg.screenshot(path=os.path.join(OUT, f'st_{sch}_weg{ms}.png')) if pg.evaluate("() => !!document.getElementById('gw-startbild')") else print('      weg', ms, 'schon vorbei')
    b.close()
check('keine JS-Fehler', not errs, errs[:3])
print('FEHLER:', fails) if fails else print('alles ok'); sys.exit(bool(fails))
