"""Eigenes Dashboard im Vollbild: Rasterrechnung (Zufallsprobe ohne Überschneidung), Verschieben, Größe an Rand und Ecke, Nachbarn weichen aus, Optionen, Pläne, alle Arten von Fenstern, Groß zeigen, Tasten, Rückgängig, Sperren, Merken, kaputter Speicher, Bildrate. Bilder fe_*.png nach $GW_TEST_OUT.
Ohne Angabe laufen alle Teile. Einzeln (auch gleichzeitig) mit fenster.py ziehen | optionen | arten | bildschirme; bildrate allein laufen lassen, sonst misst es die anderen mit."""
import json, os, sys, tempfile
BASE = os.environ.get('GW_TEST_URL', 'http://127.0.0.1:8765'); OUT = os.environ.get('GW_TEST_OUT') or tempfile.gettempdir()
from playwright.sync_api import sync_playwright
fails, errs = [], []
TEILE = sys.argv[1:] or ['ziehen', 'optionen', 'arten', 'bildschirme', 'bildrate']
def check(name, ok, info=''):
    print(('ok   ' if ok else 'FAIL ') + name, '' if ok else info)
    if not ok: fails.append(name)
READY = "() => window.gwNav && window.gwVollbild && window.gwFenster && dash.data('balance').status === 'ok' && !document.documentElement.classList.contains('gw-startet')"
INIT = "if (!localStorage.getItem('gw-tour-v1')) { localStorage.setItem('gw-tour-v1', '{\"done\":true}'); localStorage.setItem('gw-neu-v1', '99.0.0'); } sessionStorage.setItem('gw-start-v1', '1');"
SAUBER = "() => { const l = gwFenster.liste(); return l.every((f) => f.x >= 0 && f.y >= 0 && f.x + f.w <= 24 && !l.some((o) => gwRaster.trifft(f, o))); }"
with sync_playwright() as p:
    b = p.chromium.launch()
    def seite(extra='', br=1600, ho=900, **kw):
        pg = b.new_context(viewport={'width': br, 'height': ho}, **kw).new_page(); pg.add_init_script(INIT + extra)
        pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: m.type == 'error' and errs.append(m.text)); pg.goto(BASE + '/index.html'); pg.wait_for_function(READY, timeout=20000); pg.wait_for_timeout(300); return pg
    def voll(pg): pg.keyboard.press('F11'); pg.wait_for_timeout(200); pg.wait_for_function("() => !document.querySelector('.gw-tor')", timeout=8000); pg.wait_for_timeout(700)
    ev = lambda *a: pg.evaluate(*a); W = lambda ms: pg.wait_for_timeout(ms)
    L = lambda: {f['t']: f for f in ev("() => gwFenster.liste()")}
    R = lambda s: ev("(s) => { const r = document.querySelector(s).getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map(Math.round); }", s)
    def zieh(s, dx, dy, ort=None, los=True, schritte=14):
        r = R(s); x, y = ort or ((r[0] + r[2]) // 2, (r[1] + r[3]) // 2)
        pg.mouse.move(x, y); pg.mouse.down(); pg.mouse.move(x + dx, y + dy, steps=schritte); W(60)
        if los: pg.mouse.up(); W(400)
    sauber = lambda: ev(SAUBER)

    if 'ziehen' in TEILE:
        pg = seite()
        # Rechnung: tausend zufällige Züge
        check('Raster: 1000 Zufallszüge ohne Überschneidung, nichts geht verloren', ev("""() => { let z = 7; const rnd = (n) => { z = (z * 16807) % 2147483647; return z % n; }; let l = []; for (let i = 0; i < 9; i++) { const w = 3 + rnd(9), h = 2 + rnd(6); l.push({id: 'f' + i, w, h, ...gwRaster.platz(l, w, h)}); }
          for (let i = 0; i < 1000; i++) { const f = l[rnd(9)]; l = rnd(2) ? gwRaster.schieben(l, f.id, rnd(26) - 1, rnd(20)) : gwRaster.groesse(l, f.id, {x: f.x, w: 3 + rnd(12), h: 2 + rnd(8)}, () => 3);
            if (l.length !== 9 || l.some((a) => a.x < 0 || a.y < 0 || a.w < 3 || a.x + a.w > 24 || l.some((o) => gwRaster.trifft(a, o)))) return false; } return true; }"""))
        check('Raster: gleich große tauschen', ev("() => { const l = gwRaster.schieben([{id: 'a', x: 0, y: 0, w: 6, h: 4}, {id: 'b', x: 6, y: 0, w: 6, h: 4}], 'a', 5, 1); return l[0].x === 6 && l[1].x === 0 && l[0].y === 0 && l[1].y === 0; }"))

        voll(pg); check('F11 zeigt das Dashboard', ev("() => gwVollbild.an() && gwFenster.an()") and pg.is_visible('.gw-fe') and pg.locator('.gw-main > .gw-sec:visible').count() == 0)
        check('Standard-Anordnung', pg.locator('.gw-fe-f').count() == 6 and sauber()); check('passt ohne Rollen, über der Leiste', ev("() => document.documentElement.scrollHeight <= innerHeight + 1 && document.documentElement.scrollWidth <= innerWidth") and max(R(f'.gw-fe-t-{t}')[3] for t in L()) <= R('.gw-nav')[1], [ev("() => [document.documentElement.scrollHeight, innerHeight]"), R('.gw-nav')])
        check('Planer-Kette ist gezeichnet', pg.locator('.gw-fe-t-plan .gw-pk-nd').count() > 5 and pg.locator('.gw-fe-t-plan svg path').count() > 5); pg.screenshot(path=f'{OUT}/fe_start.png')

        # Größe: rechter Rand nach links, nach rechts drückt den Nachbarn schmaler, Inhalt läuft mit
        a = L(); g0 = ev("() => document.querySelector('.gw-fe-t-plan .gw-pk-g>svg').getAttribute('width')"); zieh('.gw-fe-t-plan > .gw-fe-g-o', -200, 0, los=False); r = R('.gw-fe-t-plan'); g1 = ev("() => document.querySelector('.gw-fe-t-plan .gw-pk-g>svg').getAttribute('width')")
        check('Rand folgt der Maus, Kette passt sich schon beim Ziehen an', float(g1) < float(g0) - 100, [g0, g1]); check('Zielrahmen sichtbar', pg.is_visible('.gw-fe-ziel')); pg.screenshot(path=f'{OUT}/fe_ziehen.png'); pg.mouse.up(); W(400); n = L(); check('Plan schmaler', n['plan']['w'] == a['plan']['w'] - 3 and sauber(), n['plan'])
        zieh('.gw-fe-t-plan > .gw-fe-g-o', 330, 0); n = L(); check('Plan breiter, Karte gibt Platz ab und bleibt daneben', n['plan']['w'] == 16 and n['karte']['x'] == 16 and n['karte']['w'] == 8 and n['karte']['y'] == 0 and sauber(), n)
        check('eingerastet', abs(R('.gw-fe-t-plan')[2] + 10 - R('.gw-fe-t-karte')[0]) <= 1); zieh('.gw-fe-t-plan > .gw-fe-g-so', -260, 90, ort=(R('.gw-fe-t-plan')[2] - 4, R('.gw-fe-t-plan')[3] - 4)); n = L(); check('Ecke ändert beides', n['plan']['w'] == 12 and n['plan']['h'] == 11 and sauber(), n['plan'])
        zieh('.gw-fe-t-karte > .gw-fe-g-w', -260, 0); n = L(); check('Linker Rand', n['karte']['x'] == 12 and n['karte']['x'] + n['karte']['w'] == 24 and sauber(), n['karte'])
        zieh('.gw-fe-t-strom > .gw-fe-g-o', -900, 0); check('nicht kleiner als die Mindestbreite', L()['strom']['w'] == 3)
        # Verschieben am Titel
        a = L(); zieh('.gw-fe-t-karte > .gw-fe-k', -900, 30, ort=(R('.gw-fe-t-karte')[0] + 200, R('.gw-fe-t-karte')[1] + 14), los=False); check('Fenster folgt der Maus', R('.gw-fe-t-karte')[0] <= 30); pg.mouse.up(); W(400); n = L(); check('Karte links, Plan weicht aus', n['karte']['x'] == 0 and n['plan'] != a['plan'] and sauber(), n)
        for _ in range(12): pg.keyboard.press('Control+z')
        W(500); n = L(); check('Strg+Z bis zum Anfang', [n['plan'][k] for k in 'xywh'] == [0, 0, 14, 9] and [n['karte'][k] for k in 'xywh'] == [14, 0, 10, 9] and pg.is_disabled('#gw-fe-undo'), n)
        zieh('.gw-fe-t-karte > .gw-fe-k', -300, 200, ort=(R('.gw-fe-t-karte')[0] + 200, R('.gw-fe-t-karte')[1] + 14), los=False); pg.keyboard.press('Escape'); W(400); pg.mouse.up(); check('Esc bricht das Ziehen ab, Vollbild bleibt', L() == n and ev("() => gwVollbild.an()"))

    if 'optionen' in TEILE:
        pg = seite(); voll(pg)
        # Optionen: Ansicht und gespeicherter Plan
        ev("() => { gwProjekte.saveNew('Testplan'); dash.setParams({planItem: 'Desc_IronPlateReinforced_C', planRate: 5, planPick: [], planStep: []}); }"); W(500); check('offener Plan im Titel', 'Reinforced' in pg.inner_text('.gw-fe-t-plan .gw-fe-k'), pg.inner_text('.gw-fe-t-plan .gw-fe-k'))
        def option(art, feld, wert):
            if not pg.locator('.gw-fe-opt').count(): pg.hover(f'.gw-fe-t-{art}'); pg.click(f'.gw-fe-t-{art} [aria-label=Optionen]')
            s = pg.locator('.gw-fe-opt select').nth(feld); s.select_option(wert) if feld or art != 'plan' else s.select_option(label=wert); W(350)
        option('plan', 0, 'Testplan'); check('gespeicherter Plan', pg.inner_text('.gw-fe-t-plan .gw-fe-k b') == 'Testplan' and pg.locator('.gw-fe-t-plan .gw-pk-nd').count() > 10)
        for s, sel in (('fluss', '.gw-pv-svg'), ('karten', '.gw-pv-card'), ('bau', '.gw-pv-tbl')):
            option('plan', 1, s); check('Ansicht ' + s, pg.locator('.gw-fe-t-plan ' + sel).count() > 0); pg.screenshot(path=f'{OUT}/fe_plan_{s}.png')
        option('plan', 1, 'fluss'); pg.mouse.click(800, 30); W(200); check('Klick daneben schließt die Optionen', pg.locator('.gw-fe-opt').count() == 0); vb = lambda: [float(x) for x in pg.get_attribute('.gw-fe-t-plan .gw-pv-svg', 'viewBox').split()]
        zieh('.gw-fe-t-plan > .gw-fe-g-s', 0, 90); v, q = vb(), R('.gw-fe-t-plan .gw-pv-svg'); check('Fluss füllt das Fenster', abs(v[2] / v[3] - (q[2] - q[0]) / (q[3] - q[1])) < 0.05, [v, q])
        z0 = vb()[2]; pg.mouse.move((q[0] + q[2]) // 2, (q[1] + q[3]) // 2); pg.mouse.wheel(0, -300); W(200); check('Mausrad zoomt im Fenster', vb()[2] < z0)

        # Groß zeigen, Esc
        pg.dblclick('.gw-fe-t-plan .gw-fe-k b'); W(450); r = R('.gw-fe-t-plan'); check('Doppelklick zeigt groß', r[2] - r[0] > 1500 and r[3] <= R('.gw-nav')[1] + 2, r); pg.keyboard.press('Escape'); W(400); check('Esc: wieder klein, Vollbild bleibt', R('.gw-fe-t-plan')[2] - R('.gw-fe-t-plan')[0] < 1000 and ev("() => gwVollbild.an()"))
        # Tasten am Titel
        a = L()['strom']; pg.focus('.gw-fe-t-strom .gw-fe-k'); pg.keyboard.press('Shift+ArrowRight'); W(100); pg.keyboard.press('Shift+ArrowDown'); W(300); n = L()['strom']; check('Umschalt+Pfeile: Größe', n['w'] == a['w'] + 1 and n['h'] == a['h'] + 1 and sauber(), n); pg.keyboard.press('ArrowRight'); W(300); check('Pfeil verschiebt', L()['strom']['x'] == a['x'] + 1 and sauber(), L()['strom']); pg.keyboard.press('Delete'); W(400); check('Entf entfernt', 'strom' not in L() and pg.locator('.gw-fe-t-strom').count() == 0)
        # Sperren
        pg.click('#gw-fe-fest'); a = L(); zieh('.gw-fe-t-karte > .gw-fe-k', -300, 100, ort=(R('.gw-fe-t-karte')[0] + 200, R('.gw-fe-t-karte')[1] + 14)); check('Gesperrt', L() == a and not pg.is_visible('.gw-fe-t-karte > .gw-fe-g-o')); pg.click('#gw-fe-fest')
        # Seiten bleiben erreichbar
        pg.click('.gw-nav a[data-nav=karte]'); W(600); check('Leiste führt zur Seite', not ev("() => gwFenster.an()") and pg.is_visible('#karte') and pg.is_visible('.gw-vbtafel')); pg.click('#gw-vbbrett'); W(600); check('Knopf führt zurück', ev("() => gwFenster.an()") and not pg.is_visible('#karte') and not pg.is_visible('.gw-vbtafel'))
        pg.click('.gw-nav a[data-nav=karte]'); W(400); check('auch zum schon gewählten Tab', pg.is_visible('#karte')); pg.click('#gw-vbbrett'); W(400)
        pg.hover('.gw-fe-t-plan'); pg.click('.gw-fe-t-plan [aria-label="Als Seite öffnen"]'); W(600); check('Als Seite öffnen lädt den Plan', pg.is_visible('#planer') and ev("() => gwProjekte.list().find((p) => p.id === gwProjekte.openId()).name") == 'Testplan'); pg.click('#gw-vbbrett'); W(400)
        # Merken
        a = L(); pg.reload(); pg.wait_for_function(READY, timeout=20000); W(400); check('außerhalb des Vollbilds unsichtbar', not pg.is_visible('.gw-fe') and pg.locator('.gw-fe-f').count() == 0); voll(pg); check('gemerkt nach Neuladen', L() == a and pg.inner_text('.gw-fe-t-plan .gw-fe-k b') == 'Testplan' and pg.locator('.gw-fe-t-plan .gw-pv-svg').count() == 1)
        pg.keyboard.press('Escape'); W(200); pg.wait_for_function("() => !document.querySelector('.gw-tor')"); W(500); check('Esc beendet, Seiten wieder da', not ev("() => gwVollbild.an()") and pg.locator('.gw-main > .gw-sec:visible').count() >= 1 and not pg.is_visible('.gw-fe')); voll(pg)

    if 'arten' in TEILE:
        pg = seite(); voll(pg)
        # Jede Art hinzufügen: hat Inhalt, nichts ragt quer hinaus
        ev("() => gwFenster.setze([])"); W(300); check('leeres Dashboard lädt ein', pg.is_visible('.gw-fe-leer')); pg.click('.gw-fe-leer button'); W(200); check('Auswahl offen', pg.is_visible('.gw-fe-kat')); pg.screenshot(path=f'{OUT}/fe_auswahl.png')
        arten = ev("() => gwFenster.arten()")
        for t in arten: pg.click(f'.gw-fe-ka[data-art={t}]'); W(60)
        W(700); pg.keyboard.press('Escape'); W(200); check('Esc schließt zuerst die Auswahl', not pg.is_visible('.gw-fe-kat') and ev("() => gwVollbild.an()")); check(f'alle {len(arten)} Arten, ohne Überschneidung', len(L()) == len(arten) and sauber())
        lee = ev("() => [...document.querySelectorAll('.gw-fe-f')].filter((f) => !f.querySelector('.gw-fe-l').textContent.trim() && !f.querySelector('canvas, textarea, svg.gw-pv-svg')).map((f) => f.className)"); check('jedes hat Inhalt', not lee, lee)
        quer = ev("() => [...document.querySelectorAll('.gw-fe-l:not(.voll)')].filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.parentNode.className + ' ' + e.scrollWidth + '>' + e.clientWidth)"); check('kein Querlauf in den Fenstern', not quer, quer); ev("() => window.scrollTo(0, 0)"); W(200); pg.screenshot(path=f'{OUT}/fe_alle.png', full_page=True)
        ev("() => gwFenster.setze(gwFenster.liste().map((f) => ({...f, w: 1, h: 1})))"); W(700); quer = ev("() => [...document.querySelectorAll('.gw-fe-l:not(.voll)')].filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.parentNode.className + ' ' + e.scrollWidth + '>' + e.clientWidth)"); check('auch in Mindestgröße nicht', not quer, quer); pg.screenshot(path=f'{OUT}/fe_klein.png', full_page=True); pg.click('#gw-fe-undo'); W(400)
        # To-dos und Notiz
        pg.fill('.gw-fe-neu', 'Eisen holen'); pg.press('.gw-fe-neu', 'Enter'); W(200); check('Aufgabe eintragen', 'Eisen holen' in pg.inner_text('.gw-fe-t-todo') and ev("() => gwTodo.list().length") == 1 and pg.evaluate("() => document.activeElement.className").find('gw-fe-neu') >= 0); pg.click('.gw-fe-todo input'); W(200); check('abhaken', ev("() => gwTodo.list()[0].done"))
        pg.fill('.gw-fe-notiz', 'Hallo Fabrik'); pg.click('.gw-vbuhr'); pg.keyboard.press('Control+z'); W(300); check('Zurück lässt den Notiztext stehen', 'Hallo Fabrik' in ev("() => localStorage.getItem('gw-fenster-v1')") or 'notiz' not in L())

    if 'bildrate' in TEILE:
        pg = seite(); voll(pg)
        # Bildrate beim Ziehen mit Karte, Fluss und Diagrammen
        pg.click('#gw-fe-plus'); pg.click('.gw-fe-kat header .gw-btn'); pg.keyboard.press('Escape'); W(500); check('Standard-Anordnung wiederhergestellt', len(L()) == 6)
        for was, s, dx in (('Größe', '.gw-fe-t-plan > .gw-fe-g-o', 260), ('Verschieben', '.gw-fe-t-mangel > .gw-fe-k', 500)):
            ev("() => { window.__t = []; let n = performance.now(); const f = () => { const j = performance.now(); __t.push(j - n); n = j; window.__r = requestAnimationFrame(f); }; f(); }"); r = R(s); x, y = (r[0] + r[2]) // 2 if 'g-o' in s else r[0] + 60, (r[1] + r[3]) // 2; pg.mouse.move(x, y); pg.mouse.down()
            for i in range(60): pg.mouse.move(x + dx * (i if i < 30 else 60 - i) / 30, y); W(12)
            pg.mouse.up(); t = sorted(ev("() => { cancelAnimationFrame(__r); return __t; }")); m, p95 = t[len(t) // 2], t[int(len(t) * .95)]; print(f'     {was}: Median {m:.1f} ms, 95 % {p95:.1f} ms'); check(f'{was} flüssig', m < 20 and p95 < 50, [m, p95]); W(400)

    if 'bildschirme' in TEILE:
        # Dunkel, andere Bildschirme, schmal, kaputter Speicher, ohne Bewegung
        for br, ho in ((2560, 1440), (1280, 720)):
            q = seite("localStorage.setItem('gw-personal-v1', '{\"look\":{\"theme\":\"dark\"}}'); Element.prototype.requestFullscreen = () => Promise.reject(new Error('nein'));", br, ho); voll(q); check(f'{br}×{ho}: füllt den Bildschirm genau', q.evaluate("() => { const u = Math.max(...[...document.querySelectorAll('.gw-fe-f')].map((e) => e.getBoundingClientRect().bottom)), n = document.querySelector('.gw-nav').getBoundingClientRect().top; return n - u >= 0 && n - u < 40 && document.documentElement.scrollHeight <= innerHeight + 1; }")); check(f'{br}: in der Kopfleiste überdeckt sich nichts', q.evaluate("() => { const l = [...document.querySelectorAll('.gw-vbkopf > *, .gw-vbwert')].filter((e) => e.getClientRects().length && !e.matches('.gw-vbwerte')).map((e) => e.getBoundingClientRect()).sort((a, b) => a.left - b.left); return l.every((r, i) => r.right <= (i + 1 < l.length ? l[i + 1].left : innerWidth) + 1); }")); q.screenshot(path=f'{OUT}/fe_{br}.png')
        q.set_viewport_size({'width': 700, 'height': 800}); q.wait_for_timeout(500); check('700 px: untereinander', q.evaluate("() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('.gw-fe-f')].every((e) => e.getBoundingClientRect().width > 600)")); q.screenshot(path=f'{OUT}/fe_700.png'); q.close()
        q = seite("localStorage.setItem('gw-fenster-v1', JSON.stringify({v: 1, l: [{id: 'a', t: 'karte', x: -5, y: 'x', w: 99, h: 0}, {id: 'a', t: 'uhr'}, {id: 'b', t: 'gibtsnicht'}, {id: 'c', t: 'constructor'}, null, {id: 'd', t: 'plan', x: 3, y: 0, w: 8, h: 6, o: {plan: 'weg', sicht: 'quatsch'}}]}));", reduced_motion='reduce'); voll(q); check('kaputter Speicher wird geradegerückt', q.evaluate(SAUBER) and q.evaluate("() => gwFenster.liste().map((f) => f.t)") == ['karte', 'plan'] and 'gibt es nicht mehr' in q.inner_text('.gw-fe-t-plan'))
    check('keine JS-Fehler', not errs, errs[:5]); b.close()
print(json.dumps({'fails': fails}, ensure_ascii=False)); sys.exit(1 if fails else 0)
