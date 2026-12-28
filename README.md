# SatisTracker

Desktop-App für Satisfactory. Liest eure Spielstände direkt aus dem Speicherordner und zeigt Übersicht, Karte,
Logistik, Fortschritt, Produktionsplaner, Alternativrezepte, Engpässe, Strom, Warenbilanz, Lager und Sammelobjekte,
dazu Verlauf und Vergleich über alle bisherigen Spielstände.
Bei jedem neuen Autosave aktualisiert sich alles von selbst. Mit dem Mod Ficsit Remote Monitoring kommen
Live-Daten und Spiel-Icons dazu, und ein Overlay zeigt das Wichtigste direkt über dem Spiel.

## Installieren

1. Unter **Releases** den Installer `SatisTracker_…_x64-setup.exe` der neuesten Version herunterladen.
   Zwischenstände ohne Versionsnummer liegen unter **Actions → Windows-Build** beim jeweiligen Lauf
   als Artefakt **SatisTracker-Windows**.
2. Den Installer starten. Die App ist nicht signiert, deshalb warnt Windows
   SmartScreen: „Weitere Informationen“ → „Trotzdem ausführen“. Danach aktualisiert sich die App selbst
   (siehe „Updates“).
3. Die App findet die Spielstände unter `%LOCALAPPDATA%\FactoryGame\Saved\SaveGames\…` selbst.
   Liegen sie woanders, oben „Datei öffnen …“ nutzen; der Ordner wird gemerkt.

## Komfort

- Fenstergröße und -lage, offene Abschnitte, Lesestelle, Zoom (Strg+Plus/Minus/0) und die Ansicht von Karte und Planer
  bleiben erhalten, auch über neue Autosaves hinweg.
- Diagramme zeichnen sich bei jeder Breitenänderung neu (Fenster, Seitenleiste); breite Tabellen werden bei wenig Platz zu Karten.
- Ein zweiter Start holt das offene Fenster nach vorn. Alt+1 … Alt+9 springt zu den Abschnitten; alle Kürzel stehen unter Einstellungen.

## Browser-Version

`python3 scripts/web_build.py <spielstand.sav> [weitere.sav …]` baut nach `dist-web/` eine statische Seite aus derselben Oberfläche
plus `spielstand.json` (braucht `cargo build --release -p gw-core`). Angezeigt wird der neueste Stand, alle zusammen
ergeben Verlauf und Vergleich. Sie läuft ohne App im Browser;
Live-Daten, Overlay, Icons und Updates gibt es dort nicht, die Oberfläche sagt das an den jeweiligen Stellen.

## Spieldaten aus der eigenen Installation

Die App liest Waren, Rezepte, Gebäude und Freischaltungen aus `CommunityResources\Docs\de.json` und `en-US.json` im Spielordner
(Steam, Epic-Manifeste oder üblicher Epic-Ordner; sonst unter **Einstellungen → Spieldaten** von Hand wählen). Damit stehen neuere Rezepte
und deutsche Namen zur Verfügung; das Ergebnis liegt zwischengespeichert in `gamedata-cache.json` im App-Datenordner und wird nach einem Spiel-Update neu erzeugt.
Die Dateien gehören nicht zur App und kommen nicht ins Repo oder in den Installer. Ohne Spielordner gelten die eingebauten Daten von Version 1.0.
Pläne, Plan-Codes und To-dos speichern Klassennamen (`Desc_…`, `Recipe_…`), nicht die Anzeigenamen. Links ins Wiki nutzen die englischen Namen.
Die Browser-Version baut mit `--game-docs <Spielordner>` statt der eingebauten Daten die aus der Installation ein (die Seite dann nicht veröffentlichen).

## Live-Daten, Icons und Overlay

- **Live:** Den Mod [Ficsit Remote Monitoring](https://docs.ficsit.app/ficsitremotemonitoring/latest/index.html)
  über den Satisfactory Mod Manager installieren, im Spiel `/frm http start` eingeben (oder `Web_Autostart`
  in der Mod-Konfiguration einschalten) und in der App unter **Live** „Live-Daten verwenden“ anhaken.
  Standardadresse `localhost:8080`, bei einem Dedicated Server dessen IP und Port. Die App fragt Strom,
  Produktion, Weltraumlift, Spieler und Maschinen alle paar Sekunden ab.
- **Spiel-Icons:** Der Mod legt beim ersten Spielstart `FactoryGame\Mods\FicsitRemoteMonitoring\Icons` an.
  Die App sucht den Ordner in üblichen Steam- und Epic-Installationen selbst; sonst unter **Einstellungen**
  einen Ordner wählen. Ohne Ordner holt sie die Icons live vom Mod-Server. Die App enthält und verteilt keine Icons.
- **Overlay:** `Strg+Umschalt+O` blendet es ein und aus, `Strg+Umschalt+M` schaltet zwischen „Klicks ans Spiel“
  und „Overlay bedienen“ um. Satisfactory muss im Fenster oder randlosen Vollbild laufen.

## Dedicated Server

Unter **Einstellungen → Dedicated Server** holt die App den neuesten Spielstand selbst vom Server (offizielle HTTPS-API, Port 7777):
Adresse, Port und API-Token eintragen (Token erzeugt der Server mit `server.GenerateAPIToken`), „Verbindung testen“. Beim ersten Verbinden zeigt die App
den SHA-256-Fingerprint des (meist selbst signierten) Zertifikats; nach der Bestätigung akzeptiert sie nur noch genau dieses Zertifikat und verweigert die Verbindung,
wenn es sich ändert. Im eingestellten Abstand fragt sie `EnumerateSessions` ab und lädt einen neueren Stand nach `server-saves` im App-Datenordner;
dann läuft alles wie bei einem neuen Autosave. Das Token (Admin-Rechte) liegt unter Windows in der Anmeldeinformationsverwaltung, sonst in einer Datei mit Rechten 0600 im App-Ordner;
nie in der Oberfläche, in Exporten, Plan-Codes oder Feedback. In der Browser-Version gibt es das nicht.

## Updates

Die App prüft beim Start das neueste GitHub-Release (`latest.json`) und installiert neue Versionen,
wenn ihre Signatur stimmt. Einstellungen, Verlauf und To-dos bleiben dabei erhalten.
Wie eine neue Version veröffentlicht wird: [docs/RELEASE.md](docs/RELEASE.md).

## Wie es aufgebaut ist

| Teil | Aufgabe |
|---|---|
| `gw-core/` (Rust) | liest `.sav`-Dateien (ab Satisfactory 1.0), entpackt sie und bereitet alle Datensätze auf. Ein Spielstand mit 37.000 Objekten braucht etwa 0,15 s. |
| `src-tauri/` (Rust, Tauri 2) | Fenster, Liste der Spielstände, Ordner-Überwachung (neuer Autosave → Ereignis an die Oberfläche), `frm.rs` (Live-Abfragen an den Mod), `dedicated.rs` (Spielstand vom Dedicated Server: HTTPS mit Fingerprint-Prüfung, Token, Hintergrund-Abfrage), `icons.rs` (Schema `gwicon://` für Icons), `overlay.rs` (Overlay-Fenster, globale Tastenkürzel), `update.rs` (Updater) |
| `ui/` | Oberfläche ohne Build-Schritt: `runtime.js` (Datenfluss, zeichnet nur sichtbare Abschnitte), `dashboard.js`, `map.js` (Karte auf Canvas), `mapebenen.js` (Färbung nach Höhe/Spieler, Dichte-Wärmebild), `area.js` (Auswahl und Details auf der Karte), `knoten.js` (Ressourcenknoten: Panel, Symbole, Suche), `standort.js` (Ausbau: Standort, Knoten und Module zu einem Produkt), `statistik.js` (Verlauf und Vergleich), `info.js` (Erklärungen hinter ⓘ), `wiki.js` (Nachschlagen), `planner.js` (Rechenkern des Planers), `planui.js`, `planalt.js` (Rezeptwahl im Planer), `plangraph.js` (Manifold-Grafik), `plangame.js` (Abgleich mit dem Spielstand, Defizite), `logistik.js`, `rechner.js` + `calc.js`, `live.js`, `icons.js`, `settings.js`, `bus.js` (Nachrichten zwischen den Fenstern), `overlay.html/js/css` |

Neu in der Desktop-App:

- **Risiko-Radar** in der Übersicht: Treibstoff ohne Reserve, Defizite, deren Lager bald leer ist, volle Ausgänge, offene Festplatten; jeweils mit Knopf zum passenden Plan.
- **Vorhaben**: Brett mit Jetzt, Als Nächstes, Später und Fertig; jedes Vorhaben sammelt Texte, Listen, Produktions- und Strompläne.
- **Stand des Stromnetzes** im Tab Strom: Verbrauch, freie Leistung, Volllast, getrennte Netze sowie Kraftwerke und Maschinen ohne Anschluss.
- **Ansichten je Seite**: Umschalter oben rechts, z. B. Leitstand, Mosaik, Blasen, Stromfluss, Flächen.
- **Weltraumlift-Countdown** unter Fortschritt: Phasenkosten (Stand 1.0), Geliefertes, Lager, Produktion, geschätzte Zeit und ein Plan „Phase fertig in X Stunden“.
- **Seit dem letzten Spielstand** und **Verlauf**: Die App merkt sich die Kennzahlen jedes Spielstands in `history.json` im App-Datenordner (unter Windows `%APPDATA%\app.satistracker`), auch wenn die Autosaves längst überschrieben sind.
- **Karte mit Detailstufen**: weit draußen Inseln als beschriftete Blasen und Sammelobjekte als Zahlen, mittig eine Form je Gebäudeart (auch in der Legende), nah dran Namen an den Maschinen. Ebenen-Vorlagen Fabrik, Logistik, Erkunden. Nur der sichtbare Ausschnitt wird gezeichnet, Namen erst wenn die Karte ruht; Bänder werden zu Zügen verbunden.
- **Karte: Farbe nach Höhe oder Spieler** (Spieler laut Feld `BuiltBy`), **Dichte-Wärmebild** (Maschinen, Strom, zu langsam; Raster 50 m, einmal je Spielstand berechnet) und **Absturzstellen** offen/geleert. Eingesammelte Slugs, Sloops und Sphären haben im Spielstand keinen Ort und erscheinen nur als Zahl.
- **Ressourcenknoten** (Karte, Ebenen „Ressourcenknoten“, „Brunnen“, „Geysire“): belegt/frei und der Miner darauf kommen aus dem Spielstand; Rohstoff und Reinheit aus der festen Liste der Standardwelt, bei zufälligen Knoten (ab Spiel 1.2) live vom Mod (`/getResourceNode`, `/getResourceWell`, `/getResourceGeyser`). Panel mit Zählung je Rohstoff und Reinheit, Filter, „nur freie“, Klick-Details und Suche nach dem nächsten freien Knoten.
- **Ausbau, Produkt wählen**: Ware und Menge eingeben, die App sucht aus den Ressourcenknoten einen Standort (überall, bei einem Spieler, einer Insel oder einem Punkt auf der Karte) und zeigt je Rohstoff die nötigen Knoten mit Reinheit, Förderung und Entfernung, was fehlt, und die Fabrik in Modulen mit Maschinen. „Vorkommen eintragen“ ist der bisherige Ausbau.
- **Bahnhöfe** stehen mit Namen auf der großen Karte (Ebene unter „Wege“) und auf den kleinen Karten in Logistik und Ausbau; überall abschaltbar und gemerkt.
- **Knoten für den Ausbau markieren**: In der Knotenkarte auf „Markieren“ (bei Brunnen „Brunnen markieren“ für alle Satelliten), oder einen Bereich mit Rechteck, Lasso oder Insel wählen und „… Knoten markieren“. Markierte Knoten bekommen einen gestrichelten Ring, bleiben über neue Spielstände gemerkt und stehen über der Karte mit Liste je Rohstoff. „In den Ausbau“ trägt sie als Vorkommen ein (Erze je Rohstoff und Reinheit mit Miner Mk.2 und 100 %, Öl und Stickstoff als Menge), „Ausbau ersetzen“ ersetzt die bisherigen. Höchstens 30 Zeilen; Wasser rechnet der Ausbau selbst.
- **Förderung in der Warenbilanz**: Miner, Ölpumpen und Brunnen-Extraktoren auf Knoten mit bekannter Reinheit zählen mit (Grundrate × Reinheit × Takt, Brunnen mit dem Takt des Druckerzeugers). Unter „Rohstoffe: Bedarf / Förderung“ ist rot, wo der Bedarf die Förderung übersteigt. Bänder als Engpass sind nicht eingerechnet.
- **Bewegung, die Änderungen zeigt**: Aufklappen gleitet; nach einem neuen Autosave zählen geänderte Kennzahlen zum neuen Wert und leuchten kurz auf, Balken wachsen vom alten Wert aus; im Planer zählen Maschinen, Strom und Rohstoffe nach jeder Änderung. Sonst bewegt sich nichts von selbst. Aus mit „Bewegung reduzieren“ im System oder unter Einstellungen → Aussehen → Bewegung „Wenig“.
- **Leiste nach Wunsch**: links, rechts, oben oder unten, drei Breiten, mit oder ohne Symbole und Gruppen, Favoriten, Tabs ausblenden und mit der Maus umordnen (Einstellungen → Navigation oder Rechtsklick auf die Leiste). Als **Förderband** liegen die Tabs als Kisten auf einem laufenden Band, und Bandi, ein kleiner Helfer, fährt zur gewählten Kiste. Bei „Bewegung: wenig“ steht das Band.
- **Vollbild** (F11): Werkstore schließen und öffnen sich, dahinter erscheint eine Leitwarte mit Kennzahlen, Uhr, Dock und Tafeln für Strom, Mangel und Meldungen. „Rundlauf“ blättert alle 20 Sekunden weiter, praktisch für den zweiten Bildschirm.
- **Mein Dashboard** im Vollbild: 19 Arten von Fenstern frei zusammenstellen, z. B. die Grafik des offenen oder eines gespeicherten Produktionsplans (Kette, Fluss, Karten, Bauliste), Karte, Strom, Mangel, Lager, Weltraumlift, To-dos, Notizen und einzelne Kennzahlen. Am Titel ziehen verschiebt, an Rand oder Ecke ziehen ändert die Größe; die anderen Fenster weichen aus und alles rastet auf einem Raster ein. Doppelklick auf den Titel zeigt ein Fenster groß, Strg+Z nimmt zurück, „Sperren“ hält die Anordnung fest.
- **Rezeptkarten**: Überall, wo ihr ein Rezept wählt, zeigen Bilder die Zutaten, die Maschine und das Ergebnis mit Mengen, dazu Takt, Strom, was neu dazukommt oder wegfällt, die Wirkung auf den Plan und auf welcher Festplatte das Rezept wartet.
- **Bereich in den Planer**: auf der Karte einen Bereich auswählen (Rechteck, Lasso oder Insel) und unter „Geht hinaus“ auf „In den Planer“ klicken. Was die Fabrik dort übrig hat, steht dann als Eingang im Produktionsplaner. Mit + übernehmt ihr nur einzelne Waren.
- **Geteilte Ansicht**: zwei Seiten nebeneinander, z. B. Planer links und Wiki rechts. Rechtsklick (oder Umschalt+F10) auf einen Tab der Navigation → „Rechts daneben öffnen“, oder den Tab an den rechten Rand ziehen. Der Trenner lässt sich mit Maus und Pfeiltasten verschieben, ✕ schließt die rechte Seite; Waren- und Rezeptnamen öffnen das Wiki dann in der anderen Hälfte. Ab etwa 1100 px Inhaltsbreite, schmaler zeigt die App wie gewohnt nur die aktive Seite.
- **Wiki**: alle Waren und Gebäude zum Nachschlagen (Suche, Kategorien): Kurzbeschreibung, Werte, Gewinnung je Reinheit, Herstellung, Verwendung, Brennstoff, Baukosten, Meilensteine; dazu was eure Fabrik damit macht, „Auf der Karte“ und „Planen“. Warennamen in der ganzen App führen dorthin, „satisfactory.wiki.gg“ öffnet die Seite im Browser.
- **Klick auf eine Maschine**: Rezept, Takt, Produktivität, Strom, Ein- und Ausgang pro Minute, Insel; „Alle zeigen“ markiert alle mit demselben Rezept.
- **Auswahl auf der Karte**: Werkzeuge Bewegen (V), Rechteck (R), Lasso (L), Insel (I) oben links in der Karte, Doppelklick wählt eine Insel. Umschalt fügt hinzu, Alt zieht ab, Strg+Z nimmt zurück, Entf hebt auf. Außerhalb wird abgedunkelt, an der Auswahl stehen Maschinen und Strom. Darunter: was hineingeht, was herauskommt, Zwischenprodukte, Maschinen (Zeile zeigen markiert sie auf der Karte), Bänder über den Rand. Auswahlen lassen sich mit Namen merken.
- **Band- und Rohrstufe im Planer**: Der Planer nutzt nur Bänder und Rohre bis zur höchsten Stufe, die im Spielstand freigeschaltet ist, und teilt größere Ströme auf mehrere Leitungen. Unter „Erweitert“ lässt sich die Stufe auch von Hand setzen.
- **Suche auf Deutsch und Englisch** (Strg+K, Warenauswahl im Planer, Alternativrezepte): „Iron Plate“ und „Eisenplatte“ führen zum selben Treffer, auch mit Tippfehlern. „Im Planer öffnen“ macht aus einer Ware oder einem Rezept einen neuen Plan, „zurück“ führt Schritt für Schritt zu den verlassenen Plänen
- **Rezepte im Planer**: „Rezepte und Alternativen“ unter dem Ergebnis listet jeden Schritt mit anderen Rezepten; jede Karte zeigt, was sie am ganzen Plan ändert (Rohstoffe bzw. Ausgabe, Maschinen), ein Klick nutzt sie. „Automatisch wählen“ sucht die Rezepte mit den wenigsten Rohstoffen, Maschinen oder dem wenigsten Strom (im Eingangsmodus: meiste Ausgabe). Gesperrte Alternativen zeigen, was das Freischalten brächte. Im Tab Alternativrezepte öffnet „im Planer“ einen Plan mit genau diesem Rezept. Karten in Klein, Mittel oder Groß (über den Karten oder unter Einstellungen → Anpassen).
- **Schienenplaner** (Karte, Knopf „Schienen“): Stationen und Punkte auf die Karte klicken, dazu fertige Vorschläge (zweigleisig, Mischverkehr, eingleisig mit Ausweichen, Einbahn-Ring, Pendelstrecke, viergleisig), direkt, um Gebäude herum oder an vorhandenen Schienen entlang. Acht Bahnhofsarten mit Umkehr, Kreuzungen mit drei oder vier Armen, Kreisel, Signale für Rechts- oder Linksverkehr. Alles lässt sich ziehen, biegen und tauschen; geprüft werden Rückweg, Kurvenradius und Steigung. Eine Bauvorlage ohne Kenntnis des Geländes, gerechnet in `schienen.js`
- **Etagen auf der Karte**: oben rechts stehen die Höhen der Gebäude im Ausschnitt. Ein Klick zeigt nur diese Etage, der Rest wird blass; Umschalt nimmt weitere dazu, Bild↑/Bild↓ wechselt die Etage.
- **Inseln benennen**: unter Logistik oder direkt an der Auswahl (✎). Der Name steht dann auf der Karte, im Tooltip und überall, wo die Insel vorkommt.
- **Statistik**: „Verlauf“ zeigt Strom, Sink-Punkte, Maschinen, Bauteile, Wege, Treibstoff, Forschung und frei wählbare Waren über die Spielzeit (Zeitraum wählbar, Hover und Pfeiltasten zeigen die Werte je Stand). „Vergleich“ stellt zwei beliebige Stände gegenüber: Kennzahlen, Maschinen nach Typ, Warenproduktion. Die App merkt sich jeden Stand einer Welt in `history.json` im App-Datenordner, auch wenn der Autosave überschrieben wird.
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

Oberflächentests (Playwright) und wie man sie startet: `tests/ui/README.md`.

Die Oberfläche lässt sich auch ohne Tauri im Browser ansehen: `ausgabe.json` als `ui/dev-data.json`
ablegen und `ui/` über einen kleinen Webserver öffnen (z. B. `python -m http.server` im Ordner `ui`).

## Feedback

- Idee? [Vorschlagen und abstimmen](https://github.com/JPJMango/SatisTracker/discussions/categories/ideas) (GitHub Discussions)
- Fehler gefunden? [Melden](https://github.com/JPJMango/SatisTracker/issues/new?template=fehler.yml) (GitHub Issues)

In der App geht beides über „Feedback“ unten in der Navigation. Du brauchst ein kostenloses GitHub-Konto.

## Quellen

- Spieldaten (Waren, Rezepte, Gebäude) aus `data1.0.json` von [SatisfactoryTools](https://github.com/greeny/SatisfactoryTools) (MIT); Bilder werden keine verwendet.
- Rohstoff und Reinheit der Ressourcenknoten (Standardwelt) aus `WorldResourceNodes.json` von [satisfactory-logistics](https://github.com/rockfactory/satisfactory-logistics) (MIT), eingebettet als `gw-core/src/nodes1.0.json`; keine Grafiken. Zufällige Knoten (ab Spiel 1.2) kennt die Liste nicht, dort hilft der optionale Mod.
- Das Speicherformat folgt dem Parser [@etothepii/satisfactory-file-parser](https://github.com/etothepii4/satisfactory-file-parser) (MIT).
- Grafiken mit [d3](https://d3js.org) (ISC).

Lizenztexte der verwendeten Fremdteile: [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

## Rechtliches

SatisTracker ist ein Fan-Projekt und kein offizielles Produkt von Coffee Stain Studios.
Satisfactory ist eine Marke von Coffee Stain Studios. Spiel-Icons sind nicht enthalten; die App zeigt sie nur,
wenn sie auf dem eigenen Rechner (Mod Ficsit Remote Monitoring) vorhanden sind.

## Lizenz

[MIT](LICENSE)
