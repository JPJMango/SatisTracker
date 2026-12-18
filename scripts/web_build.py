#!/usr/bin/env python3
r"""Browser-Version von SatisTracker bauen: die App-Oberfläche plus ein Spielstand als JSON.

Aufruf: python3 scripts/web_build.py <spielstand.sav> [weitere.sav ...] [--out zielordner] [--game-docs <Spielordner>]
Standard sind die eingebauten Spieldaten (Version 1.0). Mit --game-docs liest gwdump stattdessen Waren, Rezepte und
Gebäude aus <Spielordner>\CommunityResources\Docs (de.json und en-US.json); der Spielordner oder der Docs-Ordner selbst geht.
Achtung: Die Namen und Werte stehen dann in der erzeugten Seite. Die Docs-Dateien haben keine Lizenz, die Seite deshalb nicht veröffentlichen.
Braucht ein gebautes gwdump (cargo build --release -p gw-core).
Der neueste Spielstand wird angezeigt; alle zusammen ergeben den Verlauf (Tabs Verlauf und Vergleich).
Das Ergebnis ist eine statische Seite (index.html + Skripte + spielstand.json),
die ohne Desktop-App läuft; Live-Daten, Overlay, Icons und Updates sind dort aus.
"""
import html, json, os, pathlib, shutil, subprocess, sys

root = pathlib.Path(__file__).resolve().parent.parent
args = sys.argv[1:]
out = root / 'dist-web'
if '--out' in args:
    i = args.index('--out')
    out = pathlib.Path(args[i + 1])
    del args[i:i + 2]
elif len(args) == 2 and not args[1].lower().endswith('.sav'):
    out = pathlib.Path(args.pop())   # alter Aufruf: <spielstand.sav> <zielordner>
out = out.resolve()
env = dict(os.environ)
if '--game-docs' in args:
    i = args.index('--game-docs')
    gd = pathlib.Path(args[i + 1]).resolve()
    del args[i:i + 2]
    if gd.name.lower() == 'docs' and gd.parent.name == 'CommunityResources':
        gd = gd.parent.parent
    if not (gd / 'CommunityResources' / 'Docs' / 'en-US.json').is_file():
        sys.exit(f'Keine Docs-Dateien unter {gd}\\CommunityResources\\Docs gefunden.')
    env['GW_GAME_DIR'] = str(gd)
if not args:
    sys.exit(__doc__)
gwdump = str(root / 'target/release/gwdump')
skip = {'dev-data.json', 'overlay.html', 'overlay.js', 'overlay.css'}

# Kennzahlen je Spielstand; der neueste wird angezeigt
snaps = []
for a in args:
    p = pathlib.Path(a).resolve()
    s = json.loads(subprocess.run([gwdump, '--snapshot', str(p)], check=True, capture_output=True, env=env).stdout)
    snaps.append((s['savedMs'], p, s))
snaps.sort(key=lambda t: t[0])
save = snaps[-1][1]

if out.exists():
    shutil.rmtree(out)
shutil.copytree(root / 'ui', out, ignore=lambda d, names: [n for n in names if n in skip])
subprocess.run([gwdump, str(save), str(out / 'spielstand.json')], check=True, env=env)
data = json.loads((out / 'spielstand.json').read_text(encoding='utf-8'))
session = data['save'].get('session')
data['datasets']['history'] = [s for _, _, s in snaps if not session or s.get('session') in (None, session)]
(out / 'spielstand.json').write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')

search = ('Browser-Version der Desktop-App SatisTracker für das Fabrikspiel Satisfactory. Sie zeigt einen Spielstand '
          'mit Karte, Logistik, Produktionsplaner, Engpässen, Strom und Fortschritt in Tabs; man misst Bereiche auf der Karte, '
          'plant Produktionsketten und führt Rechner und To-do-Liste. Aufgebaut wie ein Fabrik-Dashboard mit Seitenleiste.')
page = (out / 'index.html').read_text(encoding='utf-8')
marker = '</title>'
assert marker in page
page = page.replace(marker, marker + f'\n<meta name="claude:search" content="{html.escape(search)}">\n<meta name="gw-data" content="spielstand.json">', 1)
(out / 'index.html').write_text(page, encoding='utf-8')
size = sum(f.stat().st_size for f in out.rglob('*') if f.is_file())
print(json.dumps({'save': save.name, 'history': len(data['datasets']['history']), 'out': str(out), 'files': sum(1 for f in out.rglob('*') if f.is_file()), 'bytes': size}))
