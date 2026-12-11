# GOATEDWORLD – Fabrik-Check (Desktop-App)

Liest eure Satisfactory-Spielstände direkt aus dem Speicherordner und zeigt Übersicht, Karte, Fortschritt,
Produktionsplaner, Alternativrezepte, Engpässe, Strom, Warenbilanz, Lager und Sammelobjekte.
Bei jedem neuen Autosave aktualisiert sich alles von selbst.

## Installieren

1. Unter **Actions → Windows-Build** den letzten erfolgreichen Lauf öffnen und unten das Artefakt
   **GOATEDWORLD-Windows** herunterladen. Bei einem Versions-Tag (z. B. `v0.1.0`) liegt der Installer
   zusätzlich unter **Releases**.
2. Die `GOATEDWORLD_…_x64-setup.exe` starten. Die App ist nicht signiert, deshalb warnt Windows
   SmartScreen: „Weitere Informationen“ → „Trotzdem ausführen“.
3. Die App findet die Spielstände unter `%LOCALAPPDATA%\FactoryGame\Saved\SaveGames\…` selbst.
   Liegen sie woanders, oben „Datei öffnen …“ nutzen; der Ordner wird gemerkt.

## Wie es aufgebaut ist

| Teil | Aufgabe |
|---|---|
| `gw-core/` (Rust) | liest `.sav`-Dateien (ab Satisfactory 1.0), entpackt sie und bereitet alle Datensätze auf. Ein Spielstand mit 37.000 Objekten braucht etwa 0,15 s. |
| `src-tauri/` (Rust, Tauri 2) | Fenster, Liste der Spielstände, Ordner-Überwachung (neuer Autosave → Ereignis an die Oberfläche) |
| `ui/` | Oberfläche ohne Build-Schritt: `runtime.js` (Datenfluss, zeichnet nur sichtbare Abschnitte), `dashboard.js`, `map.js` (Karte auf Canvas), `planner.js` (Rechenkern des Planers), `planui.js`, `plangraph.js` (Manifold-Grafik), `plangame.js` (Abgleich mit dem Spielstand, Defizite) |

Neu in der Desktop-App:

- **Risiko-Radar** in der Übersicht: Treibstoff ohne Reserve, Defizite, deren Lager bald leer ist, volle Ausgänge, offene Festplatten; jeweils mit Knopf zum passenden Plan.
- **Weltraumlift-Countdown** unter Fortschritt: Phasenkosten (Stand 1.0), Geliefertes, Lager, Produktion, geschätzte Zeit und ein Plan „Phase fertig in X Stunden“.
- **Seit dem letzten Spielstand** und **Verlauf**: Die App merkt sich die Kennzahlen jedes Spielstands in `history.json` im App-Datenordner (unter Windows `%APPDATA%\app.goatedworld.fabrikcheck`), auch wenn die Autosaves längst überschrieben sind.
- **Sammel-Route** unter Logistik: kürzeste Runde vom Spieler, von einer Insel oder einem Kartenpunkt zu den nächsten übrigen Somersloops, Mercer-Sphären oder Power Slugs, mit Richtung, Abstand und Höhe je Stopp; lässt sich als To-dos übernehmen.
- **Transport zwischen Fabrik-Inseln**: Maschinen im Abstand bis 150 m bilden eine Insel mit Überschüssen und Fehlmengen. Für Von, Nach und eine Ware vergleicht die App Band, Zug (Güterwagen 32 Stapel, 27,08 s Umladen) und Drohne (9 Stapel, Tempo je Treibstoff).
- **Rechner & To-dos** (Alt+R): Seitenleiste mit Taschenrechner (Verlauf, M+/M−/MR/MC, Werte mit Namen merken, 200 + 10 % = 220) und To-do-Liste; Bauliste eines Plans oder eine Route lassen sich übernehmen. Gespeichert wird lokal in der App.

Der Planer rechnet in JavaScript im Fenster selbst, weil ein Plan unter einer Millisekunde braucht
und ein Umweg über Rust länger dauern würde.

## Selbst bauen

Voraussetzungen: [Rust](https://rustup.rs), Node.js 20, unter Windows die „Desktop development with C++“-Werkzeuge.

```sh
npm ci
npx tauri dev      # Entwicklungsfenster
npx tauri build    # Installer unter target/release/bundle/nsis/
```

Nur den Rust-Kern testen (mit eigenem Spielstand):

```sh
GW_TEST_SAVE=/pfad/zu/WELT_autosave_0.sav cargo test -p gw-core --release
cargo run -p gw-core --release --bin gwdump -- /pfad/zu/WELT.sav ausgabe.json
```

Die Oberfläche lässt sich auch ohne Tauri im Browser ansehen: `ausgabe.json` als `ui/dev-data.json`
ablegen und `ui/` über einen kleinen Webserver öffnen (z. B. `python -m http.server` im Ordner `ui`).

## Quellen

- Spieldaten (Waren, Rezepte, Gebäude) aus `data1.0.json` von [SatisfactoryTools](https://github.com/greeny/SatisfactoryTools) (MIT); Bilder werden keine verwendet.
- Das Speicherformat folgt dem Parser [@etothepii/satisfactory-file-parser](https://github.com/etothepii4/satisfactory-file-parser) (MIT).
- Grafiken mit [d3](https://d3js.org) (ISC).
