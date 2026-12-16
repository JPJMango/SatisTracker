"""Alternativrezepte: Textsuche (Treffer, Mehrwort, Trefferzahl, <mark>, Esc, bleibt beim Tab-Wechsel)"""
import json, os, sys, time
BASE = os.environ.get('GW_TEST_URL', 'http://127.0.0.1:8765')
from playwright.sync_api import sync_playwright

out, errs = {}, []
with sync_playwright() as p:
    b = p.chromium.launch()
    pg = b.new_page(viewport={'width': 1440, 'height': 950})
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.on('console', lambda m: m.type == 'error' and errs.append(m.text))
    pg.goto(BASE + '/index.html#alternativrezepte'); pg.evaluate("localStorage.clear(); localStorage.setItem('gw-tour-v1', '{\"done\":true}'); localStorage.setItem('gw-neu-v1', '99.0.0')"); pg.reload()
    pg.wait_for_function("() => document.querySelectorAll('#alternativrezepte tbody tr').length > 5", timeout=20000)
    time.sleep(1.5)
    if pg.query_selector('[role=dialog]'): pg.keyboard.press('Escape'); time.sleep(0.4)  # Was-ist-neu-Dialog
    rows = lambda: pg.evaluate("() => document.querySelectorAll('#alternativrezepte tbody tr[data-key]').length")
    cnt = lambda: pg.text_content('.gw-altn')
    total = rows(); out['gesamt'] = total
    pg.fill('.gw-altq', 'steel'); time.sleep(0.3)
    out['steel'] = {'zeilen': rows(), 'zahl': cnt(), 'marks': pg.evaluate("() => document.querySelectorAll('#alternativrezepte tbody mark').length")}
    pg.fill('.gw-altq', 'STEEL'); time.sleep(0.3)
    out['gross'] = rows()
    pg.fill('.gw-altq', 'steel screw'); time.sleep(0.3)
    out['mehrwort'] = {'zeilen': rows(), 'zahl': cnt()}
    pg.fill('.gw-altq', 'qqqxyz'); time.sleep(0.3)
    out['leer'] = {'zeilen': rows(), 'zahl': cnt()}
    pg.fill('.gw-altq', 'steel'); time.sleep(0.2)
    pg.select_option('.gw-altfilter', index=1); time.sleep(0.3)
    out['mitStatus'] = {'zeilen': rows(), 'zahl': cnt()}
    pg.select_option('.gw-altfilter', index=0)
    pg.evaluate("gwNav.show('uebersicht')"); time.sleep(0.5)
    pg.evaluate("gwNav.show('alternativrezepte')"); time.sleep(0.8)
    out['bleibt'] = {'wert': pg.input_value('.gw-altq'), 'zeilen': rows()}
    pg.focus('.gw-altq'); pg.keyboard.press('Escape'); time.sleep(0.3)
    out['esc'] = {'wert': pg.input_value('.gw-altq'), 'zeilen': rows(), 'zahl': cnt()}
    out['errs'] = errs
    b.close()
print(json.dumps(out, ensure_ascii=False, indent=1))
ok = (out['steel']['zeilen'] < total and out['steel']['zeilen'] > 0 and out['steel']['marks'] > 0
      and out['gross'] == out['steel']['zeilen'] and 0 < out['mehrwort']['zeilen'] <= out['steel']['zeilen']
      and out['steel']['zahl'] == f"{out['steel']['zeilen']} von {total}"
      and out['leer']['zeilen'] == 0 and out['mitStatus']['zeilen'] <= out['steel']['zeilen']
      and out['bleibt']['wert'] == 'steel' and out['bleibt']['zeilen'] == out['steel']['zeilen']
      and out['esc']['wert'] == '' and out['esc']['zeilen'] == total and not errs)
print('OK' if ok else 'FEHLER'); sys.exit(0 if ok else 1)
