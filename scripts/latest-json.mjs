// Schreibt latest.json für den Updater: Version, Signatur und Download-Adresse des Windows-Installers.
// Aufruf im Build nach `tauri build` mit Updater-Dateien: node scripts/latest-json.mjs <owner/repo> <tag>
import fs from 'node:fs';
import path from 'node:path';

const [repo, tag] = process.argv.slice(2);
const conf = JSON.parse(fs.readFileSync('src-tauri/tauri.conf.json', 'utf8'));
const dir = 'target/release/bundle/nsis';
const exe = fs.readdirSync(dir).find((f) => f.endsWith('-setup.exe'));
if (!exe || !fs.existsSync(path.join(dir, exe + '.sig'))) {
  console.error('Kein signierter Installer gefunden. Fehlt das Secret TAURI_SIGNING_PRIVATE_KEY?');
  process.exit(1);
}
if (tag && tag.replace(/^v/, '') !== conf.version) {
  console.error(`Tag ${tag} passt nicht zur Version ${conf.version} in tauri.conf.json`);
  process.exit(1);
}
const out = {
  version: conf.version,
  notes: process.env.RELEASE_NOTES || `SatisTracker ${conf.version}`,
  pub_date: new Date().toISOString(),
  platforms: {
    'windows-x86_64': {
      signature: fs.readFileSync(path.join(dir, exe + '.sig'), 'utf8').trim(),
      url: `https://github.com/${repo}/releases/download/${tag}/${encodeURIComponent(exe)}`
    }
  }
};
fs.writeFileSync(path.join(dir, 'latest.json'), JSON.stringify(out, null, 2));
console.log('latest.json für', exe);
