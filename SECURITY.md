# Sicherheit

## Unterstützte Versionen

Sicherheitskorrekturen gibt es nur für die neueste Version. Die App prüft beim Start selbst auf Updates und installiert nur signierte Versionen (siehe [docs/RELEASE.md](docs/RELEASE.md)).

## Eine Lücke melden

Bitte **kein öffentliches Issue** anlegen. Melde Sicherheitslücken vertraulich über GitHub: Reiter **Security** → **Report a vulnerability**.

Hilfreich sind:
- betroffene Version und Windows-Version
- was passiert und wie man es nachstellt
- was ein Angreifer damit erreichen könnte

SatisTracker ist ein Fan-Projekt in der Freizeit. Eine erste Antwort kommt in der Regel innerhalb einer Woche.

## Besonders wichtig

- Updater und Signaturprüfung (`src-tauri/src/update.rs`, `latest.json`)
- API-Token des Dedicated Servers und Zertifikatsprüfung (`src-tauri/src/dedicated.rs`)
- Lesen von Spielständen und Dateien auf dem eigenen Rechner (`gw-core`, `src-tauri/src/main.rs`)
- Abfragen an den Mod-Webserver (`src-tauri/src/frm.rs`) und die Content Security Policy in `src-tauri/tauri.conf.json`
