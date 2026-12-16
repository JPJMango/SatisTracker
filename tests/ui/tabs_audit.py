# Alle Tabs nacheinander öffnen: JS-Fehler und Layout-Prüfung (Überlappung, Überlauf) je Breite
import json, sys, time
import os
# GW_TEST_PERSONAL='{...}' setzt vorab die Anpassungen (Schlüssel gw-personal-v1)
BASE = os.environ.get('GW_TEST_URL', 'http://127.0.0.1:8765')
from playwright.sync_api import sync_playwright
url = BASE + '/index.html'
JS = r"""
() => {
  const out = [];
  const main = document.querySelector('.gw-main') || document.querySelector('main');
  const mr = main.getBoundingClientRect();
  const secOf = (el) => (el.closest('section') || {}).id || '?';
  const name = (el) => el.dataset.draw ? '[' + el.dataset.draw + ']' : (el.id ? '#' + el.id : el.tagName.toLowerCase() + (el.className && typeof el.className === 'string' ? '.' + el.className.split(' ')[0] : ''));
  const vis = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden' && !el.closest('details:not([open]) > :not(summary)') && !el.closest('[hidden]'); };
  // 1. Inhalte, die über den Hauptbereich hinausragen
  document.querySelectorAll('main section *').forEach((el) => {
    if (!vis(el)) return;
    if (el.closest('.tw, .map, .plan, .gw-lside, [style*="overflow"]')) return;
    const r = el.getBoundingClientRect();
    if (r.right > mr.right + 2 && el.parentElement.getBoundingClientRect().right <= mr.right + 2)
      out.push({sec: secOf(el), what: 'ragt rechts heraus', el: name(el), by: Math.round(r.right - mr.right)});
  });
  // 2. Grafiken breiter als ihr Platz
  document.querySelectorAll('main section svg').forEach((s) => {
    if (!vis(s) || s.closest('.plan')) return;
    const p = s.parentElement.getBoundingClientRect(), r = s.getBoundingClientRect();
    if (r.width > p.width + 2) out.push({sec: secOf(s), what: 'Grafik breiter als Platz', el: name(s.parentElement), by: Math.round(r.width - p.width)});
  });
  // 3. Geschwister in Raster/Flex überlappen
  document.querySelectorAll('main section *').forEach((c) => {
    if (!vis(c)) return;
    const d = getComputedStyle(c).display;
    if (!/grid|flex/.test(d)) return;
    const kids = [...c.children].filter(vis);
    for (let i = 0; i < kids.length; i++) for (let j = i + 1; j < kids.length; j++) {
      const a = kids[i].getBoundingClientRect(), b = kids[j].getBoundingClientRect();
      const w = Math.min(a.right, b.right) - Math.max(a.left, b.left), h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (w > 3 && h > 3) out.push({sec: secOf(c), what: 'überlappt', el: name(kids[i]) + ' / ' + name(kids[j]), by: Math.round(w) + 'x' + Math.round(h)});
    }
  });
  // 4. Text, der aus seinem Kasten läuft (ohne Scrollbereich)
  document.querySelectorAll('main section [data-draw]').forEach((el) => {
    if (!vis(el)) return;
    const ov = getComputedStyle(el).overflowX;
    if (ov === 'visible' && el.scrollWidth > el.clientWidth + 3) out.push({sec: secOf(el), what: 'Inhalt breiter als Kasten', el: name(el), by: el.scrollWidth - el.clientWidth});
  });
  // 5. Tabellen, die seitlich scrollen müssen
  document.querySelectorAll('main section .tw').forEach((el) => {
    if (vis(el) && el.scrollWidth > el.clientWidth + 3) out.push({sec: secOf(el), what: 'Tabelle scrollt seitlich', el: name(el.querySelector('[data-draw]') || el), by: el.scrollWidth - el.clientWidth});
  });
  const seen = new Set();
  return out.filter((o) => { const k = o.sec + o.what + o.el; if (seen.has(k)) return false; seen.add(k); return true; });
}
"""

with sync_playwright() as p:
    b = p.chromium.launch()
    total = 0
    for W in [int(w) for w in (sys.argv[1:] or ['1600', '1280', '1024', '820'])]:
        pg = b.new_page(viewport={'width': W, 'height': 900}, color_scheme='dark')
        errs = []
        pg.on('pageerror', lambda e: errs.append('uncaught ' + str(e)))
        pg.on('console', lambda m: m.type == 'error' and errs.append(m.text))
        pg.goto(url); pg.evaluate("localStorage.clear(); localStorage.setItem('gw-tour-v1', '{\"done\":true}'); localStorage.setItem('gw-neu-v1', '99.0.0')"); pg.evaluate("p => p && localStorage.setItem('gw-personal-v1', p)", os.environ.get('GW_TEST_PERSONAL')); pg.reload()
        pg.wait_for_function("() => window.gwNav && dash.data('mappoints').status === 'ok'", timeout=20000)
        tabs = pg.evaluate("gwNav.all ? gwNav.all() : gwNav.list()")
        for t in tabs:
            pg.evaluate(f"gwNav.show('{t}')")
            try:
                pg.wait_for_function(f"() => !document.querySelector('#{t} .dash-skeleton')", timeout=8000)
            except Exception:
                print('  noch Skelett in', t)
            time.sleep(0.4)
            res = pg.evaluate(JS)
            res = [r for r in res if r['sec'] == t]
            total += len(res)
            for r in res: print(f'  {W} {t} | {r["what"]} | {r["el"]} | {r["by"]}')
        print(f'=== {W}: tabs {len(tabs)}, Fehler {errs}')
    print('Befunde', total)
    b.close()
