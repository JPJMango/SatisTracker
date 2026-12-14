# Veröffentlichen und Updates

So kommt eine neue Version sicher zu euch und zu allen, die SatisTracker installiert haben.

Ein Update kann nur verteilen, wer **beides** hat: den Signaturschlüssel **und** Schreibrechte auf die Releases im GitHub-Repo. Beides wird hier geschützt.

## Wie es abläuft

| Ereignis | Was die GitHub Action macht |
|---|---|
| Push auf `main`, Pull Request | Test-Installer als Artefakt „SatisTracker-Windows“, **ohne** Schlüssel |
| Release mit Tag `v…` | Installer, Signatur (`.sig`) und `latest.json` am Release, **mit** Schlüssel aus der Environment `release` |

Die App fragt `https://github.com/JPJMango/SatisTracker/releases/latest/download/latest.json` ab, prüft die Signatur mit dem öffentlichen Schlüssel aus `src-tauri/tauri.conf.json` und installiert nur eine höhere Version.

## Einmalig einrichten

### 1. GitHub-Konto absichern
- **Settings (Profil) → Password and authentication**: Zwei-Faktor-Anmeldung mit Passkey oder Authenticator-App einschalten, nicht per SMS.
- Wiederherstellungscodes sicher aufheben.

### 2. Signaturschlüssel sichern
- `satistracker-update-key.txt` gehört nie ins Repo.
- Eine Kopie in den Passwortmanager oder auf einen USB-Stick legen. Ohne Schlüssel kann keine installierte App mehr Updates annehmen.
- Hat der Schlüssel kein Passwort: einen neuen mit Passwort erzeugen, **bevor** die erste Version mit Updater verteilt ist:
  ```powershell
  npx tauri signer generate -w satistracker-update-key.txt
  ```
  Danach den neuen öffentlichen Schlüssel (Datei `satistracker-update-key.txt.pub`) in `src-tauri/tauri.conf.json` bei `pubkey` eintragen lassen.

### 3. Environment „release“ mit dem Schlüssel anlegen
1. Repo → **Settings → Environments → New environment**, Name: `release`.
2. **Required reviewers**: dich selbst eintragen. Dann wartet jeder Release-Build auf deine Freigabe.
3. **Deployment branches and tags** → **Selected branches and tags** → **Add deployment branch or tag rule** → Typ **Tag**, Muster `v*`.
4. **Environment secrets → Add secret**:
   - `TAURI_SIGNING_PRIVATE_KEY`: kompletter Inhalt von `satistracker-update-key.txt`
   - `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`: das Passwort des Schlüssels
5. Falls der Schlüssel schon als **Repository secret** angelegt ist (Settings → Secrets and variables → Actions): dort löschen. Er soll nur in der Environment liegen.

### 4. Tags schützen
Repo → **Settings → Rules → Rulesets → New ruleset → New tag ruleset**:
- Name: `Versions-Tags`, Enforcement: **Active**
- **Target tags → Add target → Include by pattern**: `v*`
- Regeln anhaken: **Restrict creations**, **Restrict updates**, **Restrict deletions**
- **Bypass list**: dich (Repository admin) hinzufügen

Damit darf nur du Versions-Tags anlegen, ändern oder löschen.

### 5. Fremde Beiträge absichern
Repo → **Settings → Actions → General**:
- **Fork pull request workflows from outside collaborators**: „Require approval for all external contributors“
- **Workflow permissions**: „Read repository contents and packages permissions“

### 6. Vor dem Öffentlichschalten
- `LICENSE` ins Repo (z. B. MIT).
- In die README: „Kein offizielles Produkt von Coffee Stain Studios.“ und die Quelle der Spieldaten (SatisfactoryTools, MIT).
- Dann **Settings → General → Danger Zone → Change visibility → Public**.

## Jede neue Version

1. **Version erhöhen**: Claude sagen „neue Version“. Claude erhöht `version` in `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, `package.json`, `package-lock.json` und `Cargo.lock` und pusht.
2. **Warten**, bis der normale Build auf `main` grün ist. Den Test-Installer aus dem Artefakt kurz ausprobieren.
3. **Release anlegen**: **Releases → Draft a new release**
   - **Choose a tag**: `v` + Version, z. B. `v0.1.1` → **Create new tag**, Target `main`
   - Titel und Beschreibung (was ist neu)
   - „Set as a pre-release“ **nicht** ankreuzen
   - **Publish release**
4. **Freigeben**: Unter **Actions** wartet der Lauf „release“ auf dich → **Review deployments** → `release` anhaken → **Approve and deploy**.
5. **Prüfen** (nach etwa 10–15 Minuten): Am Release hängen
   - `SatisTracker_<Version>_x64-setup.exe`
   - `SatisTracker_<Version>_x64-setup.exe.sig`
   - `latest.json`
6. **Testen**: In der App **Einstellungen → Updates → Nach Updates suchen**. Danach steht dort die neue Version.

Passen Tag und Version nicht zusammen, bricht der Lauf mit einer Meldung ab. Dann das Release und den Tag löschen, die Version korrigieren und neu anlegen.

## Wenn etwas schiefgeht

- **Kaputte Version verteilt**: Zurückspringen per Updater geht nicht. Schnell eine höhere Version mit der Korrektur veröffentlichen. Alte Installer bleiben an den alten Releases.
- **`.sig` oder `latest.json` fehlen**: Secret in der Environment `release` prüfen, dann unter Actions **Re-run all jobs**.
- **Schlüssel verloren**: Neuen Schlüssel erzeugen und den öffentlichen Schlüssel in `tauri.conf.json` tauschen. Alle Nutzer müssen diese Version einmal von Hand installieren.
- **Schlüssel durchgesickert**: Neuen Schlüssel erzeugen. Eine Version mit dem neuen öffentlichen Schlüssel noch mit dem **alten** signieren und veröffentlichen, danach nur noch mit dem neuen. Das GitHub-Passwort ändern und die Sitzungen unter **Settings → Sessions** prüfen.

## Für die Nutzer

- **Windows-Warnung beim ersten Installieren** („Unbekannter Herausgeber“): Der Installer hat kein Windows-Codezertifikat. „Weitere Informationen → Trotzdem ausführen“. Für zahlende Kunden lohnt sich ein Zertifikat (z. B. Azure Trusted Signing).
- **Updates** prüft die App selbst. Unsignierte oder fremd signierte Updates lehnt sie ab.
- **Datenschutz**: Die App schickt nichts nach außen. Sie fragt nur GitHub nach Updates und den lokalen FRM-Mod nach Live-Daten.
