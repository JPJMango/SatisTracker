#!/usr/bin/env python3
"""Browser-Version von SatisTracker bauen: die App-Oberfläche plus ein Spielstand als JSON.

Aufruf: python3 scripts/web_build.py <spielstand.sav> [zielordner]
Braucht ein gebautes gwdump (cargo build --release -p gw-core).
Das Ergebnis ist eine statische Seite (index.html + Skripte + spielstand.json),
die ohne Desktop-App läuft; Live-Daten, Overlay, Icons und Updates sind dort aus.
"""
import html, json, pathlib, shutil, subprocess, sys

root = pathlib.Path(__file__).resolve().parent.parent
save = pathlib.Path(sys.argv[1]).resolve()
out = pathlib.Path(sys.argv[2] if len(sys.argv) > 2 else root / 'dist-web').resolve()
skip = {'dev-data.json', 'overlay.html', 'overlay.js', 'overlay.css'}

if out.exists():
    shutil.rmtree(out)
shutil.copytree(root / 'ui', out, ignore=lambda d, names: [n for n in names if n in skip])
subprocess.run([str(root / 'target/release/gwdump'), str(save), str(out / 'spielstand.json')], check=True)

search = ('Browser-Version der Desktop-App SatisTracker für das Fabrikspiel Satisfactory. Sie zeigt einen Spielstand '
          'mit Karte, Logistik, Produktionsplaner, Engpässen, Strom und Fortschritt in Tabs; man misst Bereiche auf der Karte, '
          'plant Produktionsketten und führt Rechner und To-do-Liste. Aufgebaut wie ein Fabrik-Dashboard mit Seitenleiste.')
page = (out / 'index.html').read_text(encoding='utf-8')
marker = '</title>'
assert marker in page
page = page.replace(marker, marker + f'\n<meta name="claude:search" content="{html.escape(search)}">\n<meta name="gw-data" content="spielstand.json">', 1)
(out / 'index.html').write_text(page, encoding='utf-8')
size = sum(f.stat().st_size for f in out.rglob('*') if f.is_file())
print(json.dumps({'out': str(out), 'files': sum(1 for f in out.rglob('*') if f.is_file()), 'bytes': size}))
