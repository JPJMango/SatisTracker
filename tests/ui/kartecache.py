#!/usr/bin/env python3
# Karte: Zwischenbild für Fundamente und Linien. Nach Ziehen, Zoomen, Ebenen, Farbmodus, Etage und Thema muss das Bild
# genau dem direkt gezeichneten entsprechen; beim Verschieben einer großen Fabrik bleibt ein Bild schnell.
# Start: python3 kartecache.py   (Server mit ui/ und ui/dev-data.json muss laufen, siehe README)
# GW_TEST_SCALE (Standard 4): Fabrik so oft versetzt kopieren, damit das Zwischenbild sicher greift
import json, os, tempfile, time
from playwright.sync_api import sync_playwright
BASE = os.environ.get('GW_TEST_URL', 'http://127.0.0.1:8765')
OUT = os.environ.get('GW_TEST_OUT', tempfile.gettempdir())
SCALE = int(os.environ.get('GW_TEST_SCALE', '4'))
OFFS = [(0, 0), (700, 0), (-700, 0), (0, 700), (0, -700), (700, 700), (-700, -700), (700, -700)]
bad = []


def check(name, ok, info=''):
    print('ok   ' if ok else 'FEHLT', name, info if not ok else '')
    if not ok:
        bad.append(name)


def scaled(route):
    d = json.loads(route.fetch().text())
    D = d['datasets']
    def shift(r, dx, dy):
        r = dict(r)
        for k, v in (('x', dx), ('y', dy), ('x1', dx), ('y1', dy), ('x2', dx), ('y2', dy)):
            if isinstance(r.get(k), (int, float)):
                r[k] += v
        return r
    for k in ('machines', 'mappoints', 'maplines'):
        D[k] = [shift(r, dx, dy) for dx, dy in OFFS[:SCALE] for r in D[k]]
    route.fulfill(body=json.dumps(d), content_type='application/json')


# Bild nach dem Zur-Ruhe-Kommen gegen direkt gezeichnetes Bild. Kantenpixel dürfen sich durch Rundung leicht unterscheiden
# (Zwischenbild wird erst gezeichnet, dann aufgelegt); fehlt etwas oder ist veraltet, weichen Tausende Pixel stark ab.
SAME = """() => {
  const st = window.gwMainMap, ctx = st.canvas.getContext('2d');
  st.busy = false; st.drawNow();
  const cached = !!st.sc;
  const a = ctx.getImageData(0, 0, st.canvas.width, st.canvas.height).data;
  const n = st.statN; st.statN = 0; st.drawNow();
  const b = ctx.getImageData(0, 0, st.canvas.width, st.canvas.height).data;
  st.statN = n; st.drawNow();
  let big = 0, mid = 0;
  for (let i = 0; i < a.length; i += 4) {
    const d = Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2]), Math.abs(a[i + 3] - b[i + 3]));
    if (d > 48) big++; else if (d > 8) mid++;
  }
  return {cached, big, mid, px: a.length / 4, share: Math.round(1e6 * (big + mid) / (a.length / 4)) / 1e4};
}"""

def same(r):
    # gemessen: bei 150 % Skalierung bis etwa 0,01 % stark und 0,1 % leicht abweichende Einzelpixel an Kanten.
    # Eine fehlende oder veraltete Ebene betrifft ganze Linien und Flächen, also weit mehr.
    return 1e4 * r['big'] / r['px'] < 3 and r['share'] < 0.3

with sync_playwright() as p:
    b = p.chromium.launch()
    for dpr in (1, 1.5):
        pg = b.new_page(viewport={'width': 1280, 'height': 900}, device_scale_factor=dpr)
        errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        if SCALE > 1:
            pg.route('**/dev-data.json', scaled)
        pg.add_init_script("localStorage.setItem('gw-tour-v1', '{\"done\":true}'); localStorage.setItem('gw-neu-v1', '9.9.9')")
        pg.goto(BASE + '/index.html#karte')
        pg.wait_for_function("() => window.gwMainMap && gwMainMap.P && gwMainMap.W", timeout=30000)
        time.sleep(0.5)
        ev = pg.evaluate
        tag = f'{dpr}x:'
        r = ev(SAME)
        check(f'{tag} Zwischenbild aktiv', r['cached'] and ev("gwMainMap.statN") >= 10000, r)
        check(f'{tag} Start gleich wie direkt', same(r), r)

        box = pg.locator('#karte canvas').first.bounding_box()
        cx, cy = box['x'] + box['width'] / 2, box['y'] + box['height'] / 2
        # Ziehen mit der Maus, auch über den Rand des Zwischenbilds hinaus
        pg.mouse.move(cx, cy); pg.mouse.down()
        for i in range(1, 31):
            pg.mouse.move(cx + i * 17.3, cy + i * 6.7)
        pg.mouse.up(); time.sleep(0.4)
        r = ev(SAME)
        check(f'{tag} nach Ziehen gleich wie direkt', same(r), r)

        # Zoomen und sofort weiterziehen (ohne Pause)
        pg.mouse.move(cx, cy)
        for _ in range(3):
            pg.mouse.wheel(0, -240)
        pg.mouse.down()
        for i in range(1, 16):
            pg.mouse.move(cx - i * 9, cy + i * 4)
        pg.mouse.up(); time.sleep(0.4)
        r = ev(SAME)
        check(f'{tag} nach Zoomen und Ziehen gleich wie direkt', same(r), r)

        # Ebene aus: Bänder
        ev("""() => { const c = [...document.querySelectorAll('#karte .gw-layer')].find((x) => x.value === 'belt'); if (c) c.click(); }""")
        time.sleep(0.3)
        r = ev(SAME)
        check(f'{tag} Bänder aus gleich wie direkt', same(r) and not ev("gwMainMap.on.has('belt')"), r)
        ev("""() => { const c = [...document.querySelectorAll('#karte .gw-layer')].find((x) => x.value === 'belt'); if (c) c.click(); }""")

        # Farbmodus Höhe
        if pg.query_selector('[data-cmode=hoehe]'):
            ev("document.querySelector('[data-cmode=hoehe]').click()"); time.sleep(0.4)
            r = ev(SAME)
            check(f'{tag} Farbe nach Höhe gleich wie direkt', same(r), r)
            ev("document.querySelector('[data-cmode=art]') && document.querySelector('[data-cmode=art]').click()"); time.sleep(0.3)

        # Etage
        if ev("!!(gwMainMap.setFloor && gwMainMap.floors && gwMainMap.floors.length)"):
            ev("(() => { const f = gwMainMap.floors[0]; gwMainMap.setFloor([f.lo - 1.5, f.hi + 1.5]); })()"); time.sleep(0.3)
            r = ev(SAME)
            check(f'{tag} Etage gleich wie direkt', same(r), r)
            ev("gwMainMap.setFloor(null)"); time.sleep(0.3)

        # Thema wechseln
        ev("document.documentElement.dataset.theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'"); time.sleep(0.2)
        r = ev(SAME)
        check(f'{tag} anderes Thema gleich wie direkt', same(r), r)

        # Verschieben einer großen Fabrik: Bildzeit mit Rastern, Maßstab fest
        t = ev("""() => {
          const st = window.gwMainMap, ctx = st.canvas.getContext('2d');
          st.t = d3.zoomIdentity; st.busy = false; st.drawNow();
          const a = []; st.busy = true;
          for (let i = 1; i <= 30; i++) { st.t = d3.zoomIdentity.translate(i * 7, i * 3); const t0 = performance.now(); st.drawNow(); ctx.getImageData(0, 0, 1, 1); a.push(performance.now() - t0); }
          st.busy = false; a.sort((x, y) => x - y); return Math.round(a[15] * 10) / 10;
        }""")
        print('     Verschieben (Median je Bild):', t, 'ms')
        check(f'{tag} Verschieben unter 16 ms je Bild', t < 16, t)
        check(f'{tag} keine JS-Fehler', not errs, errs)
        pg.screenshot(path=f'{OUT}/kartecache_{dpr}.png')
        pg.close()
    b.close()
print('\nFEHLER:', ', '.join(bad) if bad else 'keine')
raise SystemExit(1 if bad else 0)
