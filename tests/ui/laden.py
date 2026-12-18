#!/usr/bin/env python3
# Laden in der Desktop-App: Wird ein Spielstand gewählt, während ein anderer noch eingelesen wird, gilt der zuletzt gewählte,
# auch wenn der frühere langsamer ist und später fertig wird. Die Desktop-App ist nachgestellt (read_save mit Verzögerung).
# Start: python3 laden.py   (Server mit ui/ und ui/dev-data.json muss laufen, siehe README)
import os, time
from playwright.sync_api import sync_playwright
BASE = os.environ.get('GW_TEST_URL', 'http://127.0.0.1:8765')
bad = []


def check(name, ok, info=''):
    print('ok   ' if ok else 'FEHLT', name, info if not ok else '')
    if not ok:
        bad.append(name)


# Drei Stände derselben Welt; LANGSAM braucht 1,2 s, die anderen 0,1 s. Der Name im Spielstand ist der Dateiname.
TAURI = """(() => {
  const saves = ['NEU', 'LANGSAM', 'SCHNELL'].map((n, i) => ({path: n + '.sav', folder: 'X', session: 'Welt', name: n, savedMs: 1797000000000 - i * 6e5,
    modifiedMs: 1797000000000 - i * 6e5, playSeconds: 3600, size: 1}));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  window.__calls = [];
  window.__TAURI__ = {core: {invoke: async (c, a) => {
    window.__calls.push(c + (a && a.path ? ':' + a.path : ''));
    if (c === 'list_saves') return saves;
    if (c === 'app_info') return {version: '0.0.0', roots: []};
    if (c === 'read_save') {
      const d = await (await fetch('dev-data.json')).json();
      d.save = Object.assign({}, d.save, {name: a.path.replace('.sav', '')});
      await wait(a.path === 'LANGSAM.sav' ? 1200 : 100);
      if (a.path === 'KAPUTT.sav') throw 'Spielstand ist abgeschnitten';
      return JSON.stringify(d);
    }
    if (c === 'watch_save') return null;
    throw 'nicht im Test: ' + c;
  }}, event: {listen: async () => () => {}, emit: async () => {}}};
})()"""

with sync_playwright() as p:
    b = p.chromium.launch()
    pg = b.new_page(viewport={'width': 1280, 'height': 900})
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.add_init_script(TAURI)
    pg.add_init_script("localStorage.setItem('gw-tour-v1', '{\"done\":true}'); localStorage.setItem('gw-neu-v1', '9.9.9')")
    pg.goto(BASE + '/index.html')
    pg.wait_for_function("() => window.dash && dash.data('__save').status === 'ok' && dash.data('__save').data[0].name === 'NEU'", timeout=20000)
    shown = lambda: pg.evaluate("dash.data('__save').data[0].name")
    check('Start: neuester Stand', shown() == 'NEU', shown())

    # langsamen Stand wählen, gleich danach einen schnellen
    pg.select_option('#gw-save', 'LANGSAM.sav')
    time.sleep(0.05)
    pg.select_option('#gw-save', 'SCHNELL.sav')
    time.sleep(0.5)
    check('schneller Stand ist da', shown() == 'SCHNELL', shown())
    time.sleep(1.2)
    check('der langsame, früher gewählte überschreibt ihn nicht', shown() == 'SCHNELL', shown())
    check('Auswahl zeigt den geladenen Stand', pg.eval_on_selector('#gw-save', 'e => e.value') == 'SCHNELL.sav')
    check('Ladeanzeige aus', not pg.evaluate("document.body.classList.contains('gw-loading')"))
    check('beide wurden angefragt', pg.evaluate("__calls.includes('read_save:LANGSAM.sav') && __calls.includes('read_save:SCHNELL.sav')"))

    # umgekehrt: erst schnell, dann langsam -> am Ende der langsame (zuletzt gewählt)
    pg.select_option('#gw-save', 'NEU.sav')
    time.sleep(0.05)
    pg.select_option('#gw-save', 'LANGSAM.sav')
    time.sleep(0.4)
    check('während der langsame lädt, bleibt die Ladeanzeige an', pg.evaluate("document.body.classList.contains('gw-loading')"))
    time.sleep(1.2)
    check('zuletzt gewählter langsamer Stand gilt', shown() == 'LANGSAM', shown())
    check('keine JS-Fehler', not errs, errs)
    b.close()
print('\nFEHLER:', ', '.join(bad) if bad else 'keine')
raise SystemExit(1 if bad else 0)
