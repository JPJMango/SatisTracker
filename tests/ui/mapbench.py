"""Zeichenzeit der Hauptkarte messen: Median ms pro Bild (Aufzeichnen + Rastern erzwungen) in mehreren Ansichten.
Aufruf: python3 mapbench.py [label]  -> druckt JSON"""
import json, sys, time
import os
BASE = os.environ.get('GW_TEST_URL', 'http://127.0.0.1:8765')
from playwright.sync_api import sync_playwright

JS = r"""
async () => {
  const st = window.gwMainMap;
  const ctx = st.canvas.getContext('2d');
  const views = {
    welt: () => st.fit && d3.select(st.canvas).call(st.zoom.transform, d3.zoomIdentity),
    fabrik: () => st.fit(null, 0.88, true),
    insel: () => { const I = dash.data('islands').data.slice().sort((a, b) => b.machines - a.machines)[0];
      st.fit([I.x - I.r, I.x + I.r, I.y - I.r, I.y + I.r], 0.9, true); },
    nah: () => { const I = dash.data('islands').data.slice().sort((a, b) => b.machines - a.machines)[0];
      st.fit([I.x - 60, I.x + 60, I.y - 60, I.y + 60], 0.9, true); },
  };
  const out = {};
  for (const [name, set] of Object.entries(views)) {
    set();
    await new Promise((r) => setTimeout(r, 50));
    const t = [];
    for (let i = 0; i < 25; i++) {
      const a = performance.now();
      st.drawNow();
      ctx.getImageData(0, 0, 1, 1);
      t.push(performance.now() - a);
    }
    t.sort((x, y) => x - y);
    out[name] = Math.round(t[12] * 100) / 100;
  }
  return out;
}
"""

label = sys.argv[1] if len(sys.argv) > 1 else 'run'
res = {}
with sync_playwright() as p:
    b = p.chromium.launch()
    for scen in ('Standard', 'alle Ebenen', 'Höhe', 'Spieler', 'Dichte', 'Höhe + Dichte + alle'):
        pg = b.new_page(viewport={'width': 1440, 'height': 950})
        errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.goto(BASE + '/index.html#karte')
        pg.evaluate("localStorage.clear(); localStorage.setItem('gw-tour-v1', '{\"done\":true}'); localStorage.setItem('gw-neu-v1', '9.9.9')")
        pg.goto(BASE + '/index.html#karte')
        pg.wait_for_function("() => window.gwMainMap && gwMainMap.P && gwMainMap.W", timeout=20000)
        time.sleep(0.5)
        if pg.query_selector('#gw-kpbtn'):  # Ebenen-Leiste ist standardmäßig zu
            pg.click('#gw-kpbtn')
        if scen in ('alle Ebenen', 'Höhe + Dichte + alle'):
            pg.evaluate("document.querySelectorAll('#karte .gw-layer').forEach(c => { if (!c.checked) c.click(); })")
        # die neuen Ansichten gibt es erst seit Ebenen-Version 2; ältere Stände überspringen sie
        if scen in ('Höhe', 'Höhe + Dichte + alle') and pg.query_selector('[data-cmode=hoehe]'):
            pg.click('[data-cmode=hoehe]')
        if scen == 'Spieler' and pg.query_selector('[data-cmode=spieler]'):
            pg.click('[data-cmode=spieler]')
        if scen in ('Dichte', 'Höhe + Dichte + alle') and pg.query_selector('.gw-dichte-an'):
            pg.check('.gw-dichte-an')
        time.sleep(0.4)
        r = pg.evaluate(JS)
        res[scen] = r
        if errs:
            res.setdefault('errs', []).extend(errs)
        pg.close()
    b.close()
print(json.dumps({label: res}, ensure_ascii=False))
