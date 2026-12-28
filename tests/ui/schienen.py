"""Schienen-Leitfaden: Gleisbilder aller Kreuzungsarten (jedes Gleisende schließt an, kein Radius unter 17 m, Signale auf der richtigen
Seite, Brücken nur beim Linksabbiegen), dann Bedienung mit der Maus: verbinden, Kreuzung setzen, Art wählen, zurücknehmen, Speichern."""
import json, os, sys
BASE = os.environ.get('GW_TEST_URL', 'http://127.0.0.1:8765')
OUT = os.environ.get('GW_TEST_OUT')
from playwright.sync_api import sync_playwright

BILDER = r"""() => {
  const G = gwGleis, bad = [];
  for (const seite of ['r', 'l']) for (const typ of Object.keys(G.TYP)) {
    const T = G.vorlage(typ, seite), E = [], arme = T.o.length; let lose = 0, r = 1e9;
    T.g.forEach((g) => { const p = g.p, n = p.length; E.push({q: p[0], h: G.dir(p[0], p[1]), t: 0}, {q: p[n - 1], h: G.dir(p[n - 2], p[n - 1]), t: 1});
      for (let j = 1; j < n - 1; j++) { const a = Math.abs(G.norm(G.dir(p[j], p[j + 1]) - G.dir(p[j - 1], p[j]))) * Math.PI / 180, l = (Math.hypot(p[j][0] - p[j - 1][0], p[j][1] - p[j - 1][1]) + Math.hypot(p[j + 1][0] - p[j][0], p[j + 1][1] - p[j][1])) / 2; if (a > 0.02) r = Math.min(r, l / a); } });
    E.forEach((e) => { if (!E.some((f) => f !== e && f.t !== e.t && Math.hypot(f.q[0] - e.q[0], f.q[1] - e.q[1]) < 0.6 && Math.abs(G.norm(f.h - e.h)) < 10)) lose++; });
    const offen = typ === 'bruecke' || typ === 'abzweig' ? 3 * 4 : typ === 'kreuzung' ? 4 * 6 : arme * 2;
    if (lose !== offen) bad.push(typ + seite + ' lose Enden ' + lose + ' statt ' + offen);
    if (r < 16.5) bad.push(typ + seite + ' Radius ' + r);
    T.s.forEach((s) => { if (!E.some((e) => Math.hypot(e.q[0] - s.x, e.q[1] - s.y) < 0.6)) bad.push(typ + seite + ' Signal ohne Gleis'); });
    T.o.forEach((o) => { const w = o.h * Math.PI / 180, S = T.s.filter((s) => Math.hypot(s.x - o.x, s.y - o.y) < 5); S.forEach((s) => { const v = s.h * Math.PI / 180, rechts = (s.x - o.x) * -Math.sin(v) + (s.y - o.y) * Math.cos(v); if ((rechts > 0) !== (seite === 'r')) bad.push(typ + seite + ' falsche Fahrseite'); if ((s.t === 'p') !== (Math.cos(v - w) < 0)) bad.push(typ + seite + ' falsches Signal'); }); if (S.length !== 2) bad.push(typ + seite + ' Signale am Arm ' + S.length); });
    if (T.g.filter((g) => g.hoch).length !== (typ === 'bruecke' ? 2 : 0)) bad.push(typ + seite + ' Brücken');
  }
  const V = G.vorschlag; if (V(0, true) !== 'schleife' || V(1, true) !== 'schleife' || V(2, true) !== 'bruecke' || V(3, true) !== 'kreuzung' || V(2, false) || V(3, false) !== 'bruecke' || V(4, false) !== 'kreuzung') bad.push('Vorschläge');
  return bad; }"""
fails, errs = [], []
def check(name, ok, info=''):
    print('ok  ' if ok else 'FEHL', name, info if not ok else '')
    if not ok: fails.append(name)

with sync_playwright() as p:
    b = p.chromium.launch()
    pg = b.new_page(viewport={'width': 1440, 'height': 1000}); pg.set_default_timeout(8000)
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.add_init_script("if (!localStorage.getItem('gw-tour-v1')) { localStorage.setItem('gw-tour-v1', '{\"done\":true}'); localStorage.setItem('gw-neu-v1', '99.0.0'); } sessionStorage.setItem('gw-start-v1', '1')")
    BEREIT = "() => window.gwMainMap && gwMainMap.P && gwMainMap.W && document.querySelector('.gw-gl-knopf')"
    def start(): pg.wait_for_function(BEREIT, timeout=20000); pg.wait_for_timeout(700)
    pg.goto(BASE + '/index.html#karte'); start()
    ev = pg.evaluate; pan = pg.locator('.gw-gl')
    r = ev(BILDER); check('Gleisbilder', r == [], r)
    stand = lambda: ev("() => gwSchienen.stand()")
    def pkt(i): return next((k for k in stand()['punkte'] if k['id'] == i), None)
    def bild(n):
        if OUT: os.makedirs(OUT, exist_ok=True); pg.wait_for_timeout(700); pg.screenshot(path=f'{OUT}/{n}.png')
    def xy(q): return ev("([x, y]) => { const r = gwMainMap.canvas.getBoundingClientRect(), s = gwMainMap.toScreen(x, y); return [r.left + s[0], r.top + s[1]]; }", [q['x'], q['y']])
    def klick(q): pg.mouse.move(*xy(q)); pg.mouse.click(*xy(q)); pg.wait_for_timeout(80)
    def zieh(a, z): pg.mouse.move(*xy(a)); pg.mouse.down(); pg.mouse.move(*xy(z), steps=6); pg.mouse.up(); pg.wait_for_timeout(100)
    P = lambda x, y: {'x': x, 'y': y}

    pg.click('.gw-gl-knopf')
    echt = [k for k in stand()['punkte'] if k.get('echt')]
    n = ev("() => dash.data('mappoints').data.filter(p => p.cat === 'station').length")
    check('Bahnhöfe aus dem Spielstand sind da', len(echt) == n == pan.locator('.gw-gl-liste button').count() and n > 3, [n, len(echt)])
    check('ohne Linien: Wendeschleife als Vorschlag', all(k['typ'] == 'schleife' for k in echt))
    pg.wait_for_timeout(700); check('beim Öffnen liegt kein Bahnhof hinter dem Bedienfeld', ev("() => { const b = document.querySelector('.gw-gl'); return gwSchienen.stand().punkte.every(k => { const [x, y] = gwMainMap.toScreen(k.x, k.y); return x > b.offsetLeft + b.offsetWidth && y > 0 && x < gwMainMap.W && y < gwMainMap.H; }); }"))
    pan.get_by_text('Linien vorschlagen').click(); s = stand()
    check('Linien vorschlagen verbindet alle', len(s['linien']) == n - 1 and pan.get_by_text('Linien vorschlagen').is_disabled(), s['linien'])
    grad = lambda i: sum(i in l for l in stand()['linien'])
    soll = lambda k: 'schleife' if grad(k['id']) < 2 else 'bruecke' if grad(k['id']) == 2 else 'kreuzung'
    check('Vorschlag passt zur Zahl der Linien', all(k['typ'] == soll(k) for k in stand()['punkte']), stand()['punkte'])
    bild('netz')
    pg.keyboard.press('Control+z'); check('Strg+Z nimmt die Linien zurück', stand()['linien'] == [])

    # freier Bereich im Osten der Karte: eigene Punkte
    ev("() => gwMainMap.fit([-3200, 4200, -3700, 3700], 0.9, true, true)"); pg.wait_for_timeout(300)
    t0 = ev("() => gwMainMap.t.toString()")
    pan.get_by_text('Bahnhof dazu').click(); klick(P(300, -200)); a = stand()['punkte'][-1]
    check('Bahnhof dazu', not a.get('echt') and abs(a['x'] - 300) < 30, a)
    zieh(a, P(3000, -200)); c = stand()['punkte'][-1]
    check('Ziehen ins Freie: neuer Bahnhof mit Linie, Karte bleibt stehen', c['id'] != a['id'] and [a['id'], c['id']] in stand()['linien'] and ev("() => gwMainMap.t.toString()") == t0, stand()['linien'])
    klick(P(1650, -200)); pan.get_by_text('Kreuzung hier').click(); x = stand()['punkte'][-1]
    check('Kreuzung auf der Linie', x['art'] == 'x' and len(stand()['linien']) == 2, x)
    zieh(x, P(1650, 1200)); check('dritter Arm: Abzweig mit Brücken vorgeschlagen', pkt(x['id'])['typ'] == 'bruecke', pkt(x['id']))
    zieh(x, P(1650, -1500)); check('vierter Arm: Kreuzung vorgeschlagen', pkt(x['id'])['typ'] == 'kreuzung', pkt(x['id']))
    anz = len(stand()['linien']); zieh(a, c); check('Ziehen auf einen Bahnhof verbindet', len(stand()['linien']) == anz + 1); zieh(a, c); check('doppelt geht nicht', len(stand()['linien']) == anz + 1)

    klick(a); check('Klick zeigt sechs Kreuzungsarten, eine ist der Vorschlag', pan.locator('.gw-gl-typ').count() == 6 and pan.locator('.gw-gl-typ em').count() == 1)
    pan.locator('[data-typ=kreisel]').click(); check('Kreisel gewählt', pkt(a['id'])['typ'] == 'kreisel' and pan.locator('[data-typ=kreisel]').get_attribute('aria-pressed') == 'true')
    bild('wahl')
    for t in ('bruecke', 'durch', 'schleife', 'kreuzung'): pan.locator(f'[data-typ={t}]').click(); bild('typ-' + t)
    pan.locator('[data-typ=kreisel]').click()
    pan.get_by_label('Name', exact=True).fill('Hafen'); pan.get_by_label('Name', exact=True).press('Enter'); check('Umbenennen', pkt(a['id'])['name'] == 'Hafen')
    pan.get_by_text('← Alle').click(); e = echt[0]; pan.locator('.gw-gl-liste button').first.click(); pg.wait_for_timeout(700); pan.locator('[data-typ=abzweig]').click()
    check('Wahl auch für einen Bahnhof aus dem Spielstand', stand()['wahl'].get(e['id']) == 'abzweig'); check('der lässt sich nicht löschen', pan.get_by_text('Löschen').count() == 0)
    # weit hineingezoomt: der Name steht einmal da, bei geschlossenem Bedienfeld wieder der von der Karte
    ZAEHL = """async (e) => { const m = gwMainMap, P = CanvasRenderingContext2D.prototype, alt = P.fillText; m.fit([e.x - 150, e.x + 150, e.y - 150, e.y + 150], 0.9, true, true); await new Promise(r => setTimeout(r, 900));
      let n = 0; P.fillText = function (t) { if (t === e.name) n++; return alt.apply(this, arguments); }; const vor = performance.now(); m.request(); while (!n && performance.now() - vor < 1500) await new Promise(r => setTimeout(r, 50)); await new Promise(r => setTimeout(r, 30)); P.fillText = alt; return n; }"""
    offen = ev(ZAEHL, e); pg.click('.gw-gl-knopf'); zu = ev(ZAEHL, e); pg.click('.gw-gl-knopf'); pg.wait_for_timeout(700)
    check('Name steht nur einmal auf der Karte', offen >= 1 and offen == zu, [offen, zu])
    pan.locator('.gw-gl-liste button').first.click(); pg.wait_for_timeout(300)
    pan.locator('[data-f=seite]').click(); check('Linksverkehr', stand()['seite'] == 'l')
    w = ev("() => [Object.keys(JSON.parse(localStorage.getItem('gw-schienen-v2')).welten), dash.data('__save').data[0].session]"); check('gespeichert unter dem Namen der Welt', w[0] == [w[1]] and w[1], w)
    vor = stand(); pg.reload(); start(); check('alles bleibt nach Neustart', stand() == vor)
    pg.keyboard.press('Control+k'); pg.fill('.gw-sx-in', 'schienen'); pg.keyboard.press('Enter'); pg.wait_for_timeout(500); check('Strg+K öffnet die Schienen', pan.is_visible())
    ev("() => gwMainMap.fit([-3200, 4200, -3700, 3700], 0.9, true, true)"); pg.wait_for_timeout(300)
    klick(x); pg.keyboard.press('Delete'); check('Entf löscht die Kreuzung samt Linien', pkt(x['id']) is None and not any(x['id'] in l for l in stand()['linien']))
    pg.keyboard.press('Control+z'); check('und Strg+Z holt sie zurück', pkt(x['id']) is not None)
    ev("() => localStorage.setItem('gw-schienen-v2', JSON.stringify({welten: {X: {k: [null, {id: 5}, {id: 'a', x: null, y: 1}], s: [1, ['a']], w: {a: 'constructor'}}}}))"); pg.reload(); start()
    check('kaputter Speicher stört nicht', len(stand()['punkte']) == n)
    pg.set_viewport_size({'width': 390, 'height': 844}); pg.wait_for_timeout(400); pg.click('.gw-gl-knopf'); pg.wait_for_timeout(300)
    check('schmales Fenster ohne seitliches Scrollen', ev("() => document.documentElement.scrollWidth <= innerWidth && document.querySelector('.gw-gl').scrollWidth <= document.querySelector('.gw-gl').clientWidth")); bild('schmal')
    pan.locator('.gw-gl-zu').click(); check('Schließen', not pan.is_visible())
    check('keine JS-Fehler', not errs, errs)
    b.close()
print(json.dumps({'fails': fails}, ensure_ascii=False)); sys.exit(1 if fails else 0)
