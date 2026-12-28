# Oberflächentests

Playwright-Skripte, die die Oberfläche im Browser prüfen. Sie brauchen einen eigenen Spielstand. Der bleibt außerhalb des Repos, genau wie die daraus erzeugte `ui/dev-data.json`.

## Vorbereiten

```bash
cargo run -p gw-core --release --bin gwdump -- /pfad/zu/WELT_autosave_0.sav ui/dev-data.json
# für Verlauf und Vergleich: Kennzahlen eines zweiten Stands als Datensatz „history“ dazulegen
python3 - <<'PY'
import json, subprocess
d = json.load(open('ui/dev-data.json'))
d['datasets']['history'] = [json.loads(subprocess.run(['target/release/gwdump', '--snapshot', f], capture_output=True, check=True).stdout)
                            for f in ['/pfad/zu/WELT_autosave_1.sav', '/pfad/zu/WELT_autosave_0.sav']]
json.dump(d, open('ui/dev-data.json', 'w'))
PY
cd ui && python3 -m http.server 8765 --bind 127.0.0.1     # in einem eigenen Fenster laufen lassen
pip install playwright && python3 -m playwright install chromium
```

Läuft der Server woanders, die Adresse mit `GW_TEST_URL=http://…` setzen.

Die Skripte erwarten die eingebauten Spieldaten (englische Namen): `ui/dev-data.json` ohne `GW_GAME_DIR` erzeugen. Mit `GW_GAME_DIR=<Spielordner>` nimmt `gwdump` die Daten der Installation (deutsche Namen); dafür taugt nur `tabs_audit.py`.

## Skripte

| Skript | prüft |
|---|---|
| `tabs_audit.py [Breiten …]` | alle Tabs: JS-Fehler, Überlappungen, Überlauf (Standard 1600, 1280, 1024, 820 px); mit `GW_TEST_PERSONAL='{…}'` unter gesetzten Anpassungen (Schlüssel `gw-personal-v1`) |
| `mapnew.py [light\|dark] [Breite]` | Karte: Detailstufen, Detailkarte, Auswahl mit Rechteck, Lasso, Insel, Hinzufügen und Abziehen, gemerkte Bereiche; Bilder nach `GW_TEST_OUT` (sonst in den Temp-Ordner) |
| `mapbench.py [Name]` | Zeichenzeit der Karte je Ansicht (Standard, alle Ebenen, Höhe, Spieler, Dichte, alles zusammen), Median in ms. `GW_TEST_SCALE=8` stellt eine 8-mal so große Fabrik nach, `GW_TEST_MAXMS=20` beendet mit Fehler, wenn eine Ansicht länger braucht |
| `kartecache.py` | Karte, Zwischenbild für Fundamente und Linien: nach Ziehen, Zoomen und sofort Weiterziehen, Ebene aus, Farbe nach Höhe, Etage und Themenwechsel gleich wie direkt gezeichnet (bis auf Rundung an Kantenpixeln); Verschieben einer großen Fabrik unter 16 ms je Bild; bei 100 % und 150 % Skalierung. `GW_TEST_SCALE` (Standard 4) vervielfacht die Fabrik |
| `ebenen.py [light\|dark] [Breite]` | Karte, neue Ansichten: Farbe nach Höhe und Spieler (Legende, Tooltip), Dichte (Maschinen, Strom, zu langsam), Absturzstellen offen/geleert, Merken über Neuladen, Themenwechsel; Bilder `e*.png` |
| `karte.py` | Karte: Ansichten „Nur Karte“, „Überblick“ und „Bisher“ (passen ins Fenster, gemerkt, geteilte Ansicht), Verschieben mit Mausrad-Klick, rechter Taste und Leertaste in jedem Werkzeug, Strg+Ziehen und Strg+Klick, Tasten; die übrigen Kartentests laufen in „Bisher“ |
| `verlauf.py` | Zurück und Vorwärts über Tabs und Wiki-Seiten (Knöpfe, Alt+Pfeile, Seitentasten der Maus); Klick auf einen Warennamen öffnet das Wiki daneben |
| `planmaus.py` | Planer: Verschieben mit linker, mittlerer und rechter Maustaste in allen Ansichten; Wiki: jeder Eintrag hat ein eigenes Piktogramm |
| `start.py` | Startanimation: einmal je Fenster, Dauer, Landung auf dem Logo, Überspringen, abschaltbar, dunkles Design sofort, langsames Einlesen; Bilderfolge `st_*.png` |
| `wiki.py [light\|dark] [Breite]` | Wiki: Seiten, Suche, Kategorien, Zurück, Markieren auf der Karte |
| `altsuche.py` | Alternativrezepte: Textsuche (Treffer, Mehrwort, Trefferzahl, Esc, Tab-Wechsel) |
| `plaene.py` | Planer: Pläne speichern, umbenennen, kopieren, löschen, öffnen; Plan-Code, Link, Export/Import, Text, kaputte Eingaben, gesperrte Rezepte |
| `knoten.py [light\|dark] [Breite]` | Ressourcenknoten: Panel mit Zählung, Reinheit- und Rohstoff-Filter, „nur freie“, Klick-Details, Brunnen-Gruppe, Suche nach dem nächsten freien Knoten; einmal ohne und einmal mit dem nachgebauten FRM-Server (startet ihn selbst auf Port 8081); Bilder `k_*.png` |
| `knotenmarke.py [light\|dark] [Breite]` | Knoten markieren (#30): Knopf in der Knotenkarte, ganzer Brunnen, Ring auf der Karte, Markieren und Entfernen per Auswahl (auch nach Ebene aus/an), Liste mit Entfernen, Merken über Neuladen, Hinweis bei belegten Knoten, „In den Ausbau“ (anhängen, zusammenzählen, ersetzen, Wasser nicht übernommen, höchstens 30 Zeilen, über 99 Miner in weitere Zeilen; in geteilter Ansicht neben der Karte), alle Knoten der Welt gemerkt, kaputter gespeicherter Wert. Bilder km*.png |
| `standort.py` | Ausbau, Produkt wählen: Standort, Knoten je Rohstoff, Fehlendes, Weglassen, Ort und Umkreis, Module, Planer und große Karte, Merken, dunkel, 420 px, geteilte Ansicht, Leiste unten, Daten ohne Knoten und ohne Spielstand; Bilder `so_*.png` |
| `bahnhof.py` | Bahnhöfe: Ebene auf der großen Karte und Schalter auf den kleinen Karten (gemerkt), Namen beim Hineinzoomen, Spielstand ohne Bahnhöfe; Bilder `bf_*.png` |
| `bewegung.py` | Bewegung: Aufklappen und Zuklappen gleiten (auch per Tastatur, Zustand gemerkt), nach neuem Spielstand zählt die Spielzeit hoch und Balken wachsen vom alten Wert aus, im Planer zählt die Kennzahl nach einer Änderung; nichts davon beim ersten Zeigen, mit „Bewegung reduzieren“ im System und mit „Bewegung: wenig“ |
| `einstellungen.py` | Einstellungen: Version oben, Themen ein- und ausklappen (gemerkt, Tastatur, Sprung aus der Suche, Kurzstand), Spalten bei 420 bis 1900 px, Dedicated Server nur in der Desktop-App, Update-Hinweis mit nachgestellter Desktop-App; Bilder `einst_*.png` |
| `aussehen.py` | Aussehen: fertige und eigene Stile, Lesbarkeit aller Farbwelten, Schriften, Luft, Zeilenhöhe, Ecken, Kästen, Breite, Stil-Code (auch kaputte), Stil ab dem ersten Bild; Bilder `as_*.png` |
| `icons.py` | Bilder für Waren: überall eigene Zeichnung, mit hinterlegtem Ordner das Spiel-Icon im selben Rahmen (gleiches Layout), Zuordnung nach Klassen- und Anzeigename, einzelne fehlende, Merken, Ausschalten, Entfernen; Desktop-App nachgestellt. Erzeugt Platzhalter, braucht keine Spielgrafiken; Bilder `ic_*.png` |
| `leiste.py` | Leiste: Lage links, rechts, oben, unten (auch mit Karte, Planer, geteilter Ansicht und schmalem Fenster), Breite, Hintergrund, Symbole, Gruppen, Favoriten, Ausblenden, Umordnen mit der Maus, Förderband mit Bandi, Zurücksetzen, kaputter Speicher; Bilder `le_*.png` |
| `vollbild.py` | Vollbild: Tore, Kennzahlen, Tafeln, Dock, Karte und Planer passen über die Leiste, Esc-Reihenfolge, Rundlauf (gestellte Uhr), „Bewegung reduzieren“, Browser ohne Erlaubnis, Desktop-App nachgestellt; Bilder `vb_*.png` |
| `fenster.py [Teil …]` | Eigenes Dashboard im Vollbild: Rasterrechnung, Verschieben, Größe an Rand und Ecke, Optionen, alle Arten von Fenstern, Tasten, Zurück, Sperren, Merken, Bildrate beim Ziehen; Teile `ziehen`, `optionen`, `arten`, `bildschirme` laufen auch gleichzeitig (der Python-Server nimmt dafür zu wenige Verbindungen an), `bildrate` allein; Bilder `fe_*.png` |
| `bereichplan.py` | Karte → Planer: Überschuss eines Bereichs als Eingänge übernehmen (alles, einzeln, ersetzen, entfernen, Ware ist schon Ziel), Sprung, geteilte Ansicht, Rechnung; Bilder `bp_*.png` |
| `anpassen.py [Breite]` | Anpassen in den Einstellungen: Design, Akzentfarbe (Kontrastschrift), Schriftgröße, Dichte, Karte scharf bei 130 %; Tabs ausblenden und ordnen (Ziehen und Tastatur), Start-Tab, Suche findet ausgeblendete Tabs; Übersicht-Kacheln, angeheftete Kennzahl; Zurücksetzen je Bereich, Neuladen, kaputter Speicher; Bilder `p*.png` |
| `split.py` | Geteilte Ansicht: Öffnen per Kontextmenü (Maus, Umschalt+F10) und Ziehen, Trenner mit Maus und Tastatur, Mindestbreite, ✕, Speichern über Neuladen, kaputter Speicher, Tausch, Wiki-Sprung aus dem Planer, schmales Fenster, Karte + Planer, „Mehr Optionen“ nur über der Hälfte des Planers; Bilder `s*.png` |
| `suche.py` | Suche auf Deutsch und Englisch (Strg+K, Planer, Alternativrezepte), „Im Planer öffnen“ und Zurück über mehrere Pläne, Kartengröße Klein/Mittel/Groß. Benennt einige Waren in den Testdaten selbst deutsch um |
| `schienen.py` | Schienenplaner: Geometrie von 714 Netzen (Anschlüsse, Radien, Signale, kein Bahnhof im Pfadblock), dann Setzen, Vorschläge, Kreuzungen, Ziehen, Biegen, Prüfungen, Speichern, schmales Fenster |
| `wikilinks.py` | Waren- und Rezeptnamen in Vorschlägen führen ins Wiki |
| `planrezepte.py` | Planer: Rezeptwahl mit Wirkung je Rezept, automatisch wählen, Standard, gesperrte Alternativen, „im Planer“ aus dem Tab Alternativrezepte |
| `bandstufe.py` | Planer: höchste Band-/Rohrstufe (freigeschaltet laut Datensatz `transport` oder von Hand), keine Leitung über der Stufe, Auswahl, Zusammenfassung, Zurücksetzen |
| `planviews.py` | Planer-Prototyp: Ansichten Bisher, Karten, Fluss, Bauliste je Plan (Heavy Modular Frame, Turbo Fuel), Merken der Auswahl, Zoom, keine JS-Fehler; Bilder hell/dunkel bei 1440 und 820 px nach `GW_TEST_OUT` |
| `kompakt.py` | Planer, Ansicht Kompakt: passt ins Fenster, Ein- und Ausgänge ergänzen, ändern, erweitern und entfernen, Rezeptwahl, fertige Pläne, Nebenprodukte wiederverwenden, Rücksprung; dazu der Rechenkern über alle Waren (Warenbilanz, Bandstufe, Rezeptsuche) |
| `takt.py` | Planer, Takt je Schritt: eigener Takt, feste Maschinenzahl, Shards, teilweise Somersloops, automatisch verteilen; Kapazität, Grenzen und Strom über alle Waren |
| `netz.py` | Tab Strom: Stand des Netzes (Verbrauch, möglich, frei, Volllast), Kraftwerke und Verbraucher ohne Anschluss mit Sprung auf die Karte, mehrere Netze, ältere Daten ohne Netze |
| `stromplan.py` | Stromplaner: bekannte Werte (Brennwerte, Wasser, Müll, Augmenter), Ziel nach Eigenbedarf, Bedienung in beiden Richtungen, Merken, Sprung in den Produktionsplaner |
| `projekte.py` | Projekte: speichern, Status, Gesamtbedarf, Überschüsse nicht doppelt verplant, Lieferung zwischen Projekten, Umbenennen, Löschen; Förderung mit Miner-Stufe, Takt und freien Knoten; Bewegung in der Kette (Aufbau, Gleiten, laufende Bänder, aus bei „wenig“) |
| `statistik.py [light\|dark]` | Verlauf und Vergleich (rechnet den Verlauf im Test auf 14 Stände hoch), Etagen-Filter und Inselnamen auf der Karte |
| `laden.py` | Desktop-App nachgestellt: Wird ein Spielstand gewählt, während ein anderer noch eingelesen wird, gilt der zuletzt gewählte; Auswahl und Ladeanzeige passen dazu |
| `dedicated.py` | Einstellungen → Dedicated Server: Token nie im Klartext zurück, Fingerprint bestätigen, geändertes Zertifikat, falsches Token, Browser-Version blendet aus. Startet `fakededicated/server.py` (HTTPS, selbst signiert, Spielstand aus dem Spielordner) und prüft dessen Protokoll; die `ded_*`-Befehle ersetzt eine Attrappe im Browser. Braucht `ui/dev-data.json` |
| `fakededicated/server.py [--port 8443] [--token T] [--newcert] [--pascal]` | nachgebauter Dedicated Server für die App selbst: in den Einstellungen Adresse `127.0.0.1`, Port 8443, Token `TEST-TOKEN`; mit `--newcert` ein anderes Zertifikat, um die Fingerprint-Warnung zu sehen |
| `fakefrm/server.py ui/dev-data.json 8080` | nachgebauter FRM-Server für Live-Daten ohne laufendes Spiel (Icons sind einfarbige Platzhalter; Rohstoff und Reinheit der Knoten sind aus der Lage abgeleitet, nicht die echten) |

Ein Befund ist gewollt: `tabs_audit.py` meldet im Planer und im Ausbau, dass Eingabefeld und Knopf der Auswahlliste (`gw-combo`) überlappen.

Die Rust-Tests laufen mit `GW_TEST_SAVE=/pfad/zu/WELT.sav cargo test -p gw-core --release`.
