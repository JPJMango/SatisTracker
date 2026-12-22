// Bilder für Waren und Gebäude: eigene Zeichnung (symbole.js), darüber das echte Spiel-Icon, wenn eines hinterlegt ist.
// Beide sitzen im selben Rahmen, das Layout ändert sich nie. Fehlt ein einzelnes Icon, bleibt dort die Zeichnung stehen.
// Quellen der Spiel-Icons: Desktop-App ein Ordner auf eurem Rechner (oder der des Mods Ficsit Remote Monitoring), Browser ein einmal
// eingelesener Ordner (bleibt verkleinert in diesem Browser), sonst live vom Mod-Webserver. Die App selbst enthält keine Spiel-Icons.
(function () {
  const KEY = 'gw-icons-v1', NS = 'http://www.w3.org/2000/svg';
  const S = {on: true, dir: ''};
  try { Object.assign(S, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { /* Standard */ }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* egal */ } };
  const T = window.__TAURI__;
  const app = window.gwApp || {};
  let status = null;                 // Desktop: Antwort von icons_set
  let stems = null;                  // Desktop: vorhandene Dateinamen, gekürzt -> wie die App sie kennt
  let stored = new Map();            // Browser: Kennung -> Daten-Adresse
  const miss = new Set();            // vergeblich geladen: nicht noch einmal versuchen
  const live = () => !!(window.gwLive && gwLive.ok());
  const active = () => S.on && (stored.size > 0 || !!(status && status.count > 0) || live());

  // ---------- Welche Datei gehört zu welcher Ware? ----------
  const kurz = (t) => String(t).toLowerCase().replace(/[^a-z0-9]/g, '');
  const ents = () => { const w = window.dash && dash.data('wiki'); return w && w.status === 'ok' && w.data[0] ? w.data[0].items.concat(w.data[0].buildings) : []; };
  let entSrc = null, byId = new Map(), names = new Map();
  function entIndex() {
    const l = ents();
    if (entSrc === l[0]) return;
    entSrc = l[0]; byId = new Map(l.map((e) => [e.id, e])); names = new Map();
    l.forEach((e) => [e.en, e.name].forEach((n) => { const k = n && kurz(n); if (k && !names.has(k)) names.set(k, e.id); }));
  }
  // Kandidaten der Reihe nach: Klassenname, Anzeigename, Klassenname ohne „Desc_“ und „_C“ (nur wenn so keine andere Ware heißt)
  function keysOf(id) {
    entIndex();
    const b = kurz(id.replace(/^Desc_|_C$/g, '')), e = byId.get(id), out = [kurz(id), 'desc' + b, 'build' + b + 'c', 'icondesc' + b, 'icondesc' + b + 'c'];
    if (e) [e.en, e.name].forEach((n) => { const k = n && kurz(n); if (k && names.get(k) === id) out.push(k); });
    if (!names.has(b) || names.get(b) === id) out.push(b, b + 'c');
    return out;
  }
  const stemOf = (id) => { if (!stems) return null; for (const k of keysOf(id)) if (stems.has(k)) return stems.get(k); return null; };

  // Adresse des Spiel-Icons oder ''
  window.gwIcon = (id) => {
    if (!id || !S.on || miss.has(id)) return '';
    if (stored.has(id)) return stored.get(id);
    if (T && T.core && T.core.convertFileSrc) {
      const s = stemOf(id);
      if (s) return T.core.convertFileSrc(s, 'gwicon');
      return live() || (status && status.count && !stems) ? T.core.convertFileSrc(id, 'gwicon') : '';
    }
    return live() ? gwLive.base() + '/Icons/' + encodeURIComponent(id) + '.png' : '';
  };
  window.gwIconsOn = active;

  // ---------- Das gemeinsame Bauteil ----------
  // echt(box, id): hängt das Spiel-Icon in einen Rahmen, der schon die Zeichnung zeigt. Erst wenn es geladen ist, wechselt das Bild.
  function echt(box, id) {
    box.dataset.bild = id;
    const old = box.querySelector(':scope > img.gw-echt'), u = gwIcon(id);
    if (old && old.getAttribute('src') === u) return box;
    if (old) old.remove();
    box.classList.remove('echt');
    if (!u) return box;
    const img = new Image();
    img.className = 'gw-echt';
    img.alt = '';
    img.decoding = 'async';
    img.addEventListener('load', () => box.classList.add('echt'));
    img.addEventListener('error', () => { miss.add(id); img.remove(); });
    img.src = u;
    box.append(img);
    return box;
  }
  const hue = (box, id) => { if (window.gwPV) box.style.setProperty('--pv-h', gwPV.hueOf(id)); };
  // Klein neben einem Namen; cls 'gross': mit Rahmen (Titel)
  function el(id, cls) {
    const z = window.gwSym && gwSym.el(id);
    if (!z && !gwIcon(id)) return null;
    const w = document.createElement('span');
    w.className = 'gw-bild' + (cls ? ' ' + cls : '');
    w.setAttribute('aria-hidden', 'true');
    hue(w, id);
    if (z) w.append(z);
    return echt(w, id);
  }
  // In einer SVG-Grafik: Zeichnung auf getöntem Grund, darüber das Spiel-Icon auf ruhigem Grund
  function svg(g, id, name, x, y, size, cls) {
    const mk = (t, a) => { const e = document.createElementNS(NS, t); Object.keys(a).forEach((k) => e.setAttribute(k, a[k])); return e; };
    const mach = !!(id && window.gwMach && gwMach.MD[id]), nm = mach ? gwMach.nameOf(id) : name, sym = id && window.gwSym && gwSym.el(id);
    const ph = mk('g', {class: 'gw-pv-sph' + (cls ? ' ' + cls : '')}), r = mk('rect', {x, y, width: size, height: size, rx: mach ? size / 6 : size / 3.6});
    if (window.gwPV) r.style.setProperty('--pv-h', gwPV.hueOf(id || name));
    ph.append(r);
    if (sym) {
      const pad = size * 0.14;
      Object.entries({x: x + pad, y: y + pad, width: size - 2 * pad, height: size - 2 * pad}).forEach(([k, v]) => sym.setAttribute(k, v));
      ph.classList.add('gw-sym-on');
      if (window.gwPV) ph.style.setProperty('--pv-h', gwPV.hueOf(id));
      ph.append(sym);
    } else { const t = mk('text', {x: x + size / 2, y: y + size * 0.64, 'text-anchor': 'middle', style: 'font-size:' + Math.round(size * 0.4) + 'px'}); t.textContent = window.gwPV ? gwPV.abbr(nm, mach ? 'mach' : 'item') : ''; ph.append(t); }
    g.append(ph);
    const u = gwIcon(id);
    if (!u) return;
    const p = size * 0.07, img = mk('image', {x: x + p, y: y + p, width: size - 2 * p, height: size - 2 * p, class: 'gw-echt'});
    img.addEventListener('load', () => ph.classList.add('echt'));
    img.addEventListener('error', () => { miss.add(id); img.remove(); });
    img.setAttribute('href', u);
    ph.append(img);
  }
  window.gwBild = {el, echt, svg};

  // Elemente mit data-item bekommen ihr Bild vorangestellt; Namen mitten im Fließtext (gw-fl) nicht
  window.gwDecorate = (root) => {
    if (!root || !root.querySelectorAll) return;
    root.querySelectorAll('[data-item]').forEach((e) => {
      if (e.matches('[data-bild], .gw-fl, .gw-wli') || e.querySelector(':scope > [data-bild]')) return;
      const b = el(e.dataset.item);
      if (b) e.prepend(b);
    });
  };
  function refresh() {
    miss.clear();
    document.querySelectorAll('[data-bild]').forEach((b) => echt(b, b.dataset.bild));
    if (window.dash && dash.recolor) dash.recolor();   // Grafiken (SVG) neu
    if (window.gwBus) gwBus.send('icons', {on: active(), map: stemMap()}, 'overlay');
    if (window.dash) dash.draw('iconset');
  }
  window.gwIconsRefresh = refresh;
  // fürs Overlay: nur Kennungen, deren Datei anders heißt
  const stemMap = () => { const o = {}; if (stems) ents().forEach((e) => { const s = stemOf(e.id); if (s && s !== e.id.toLowerCase()) o[e.id] = s; }); return o; };
  window.gwIconMap = stemMap;

  // ---------- Desktop: Ordner ----------
  async function apply() {
    if (!app.desktop) { status = {count: 0, found: [], dir: null}; return; }
    try { status = await app.invoke('icons_set', {dir: S.dir || null}); } catch (e) { status = {count: 0, found: [], dir: null, err: String(e)}; }
    stems = Array.isArray(status.names) ? new Map(status.names.map((n) => [kurz(n), n])) : null;
  }

  // ---------- Browser: einmal einlesen, verkleinert in IndexedDB ----------
  const db = () => new Promise((ok, no) => { const r = indexedDB.open('gw-icons', 1); r.onupgradeneeded = () => r.result.createObjectStore('b'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  const dbDo = async (mode, fn) => { const d = await db(); try { return await new Promise((ok, no) => { const t = d.transaction('b', mode), r = fn(t.objectStore('b')); t.oncomplete = () => ok(r && r.result); t.onerror = () => no(t.error); }); } finally { d.close(); } };
  async function loadStored() { try { const m = await dbDo('readonly', (s) => s.get('icons')); if (m instanceof Map) stored = m; } catch (e) { /* kein Speicher: ohne */ } }
  let busy = '';
  async function readFiles(list) {
    const files = new Map();
    Array.from(list).forEach((f) => { const m = /^(.+)\.(png|webp|jpe?g)$/i.exec(f.name); if (!m) return; const k = kurz(m[1].replace(/[ _-]*(64|128|256|512|1024)$/, '')); if (k && !files.has(k)) files.set(k, f); });
    const all = ents(), next = new Map();
    if (!files.size) { app.toast('In diesem Ordner sind keine Bilder.'); return; }
    let n = 0;
    for (const e of all) {
      const k = keysOf(e.id).find((x) => files.has(x));
      if (k) {
        try {
          const bm = await createImageBitmap(files.get(k)), q = Math.min(1, 96 / Math.max(bm.width, bm.height)), c = document.createElement('canvas');
          c.width = Math.max(1, Math.round(bm.width * q)); c.height = Math.max(1, Math.round(bm.height * q));
          const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(bm, 0, 0, c.width, c.height); bm.close();
          next.set(e.id, c.toDataURL('image/webp', 0.9));
        } catch (err) { /* kaputtes Bild: Zeichnung bleibt */ }
      }
      if (++n % 20 === 0) { busy = 'Liest ' + Math.round(100 * n / all.length) + ' % …'; dash.draw('iconset'); await new Promise((r) => setTimeout(r)); }
    }
    busy = '';
    if (!next.size) { app.toast('Keine Datei passt zu einer Ware. Hinweise zu den Namen stehen unter „Fehlende“.'); dash.draw('iconset'); return; }
    stored = next; S.on = true; save();
    try { await dbDo('readwrite', (s) => s.put(next, 'icons')); } catch (err) { app.toast('Die Icons gelten nur bis zum Neuladen: Dieser Browser speichert hier nichts.'); }
    refresh();
  }

  // ---------- Einstellungen ----------
  const mk = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  const button = (txt, fn, cls) => { const b = mk('button', 'gw-btn' + (cls ? ' ' + cls : ''), txt); b.type = 'button'; b.addEventListener('click', fn); return b; };
  const PROBE = ['Desc_IronPlate_C', 'Desc_ModularFrameHeavy_C', 'Desc_Motor_C', 'Desc_Computer_C', 'Desc_LiquidFuel_C', 'Desc_ManufacturerMk1_C'];
  const have = () => ents().filter((e) => gwIcon(e.id) && (stored.has(e.id) || stemOf(e.id)));
  if (window.dash) dash.draw('iconset', {
    mount: (box) => {
      box.replaceChildren();
      const row = mk('div', 'gw-lrow'), l = mk('label', 'gw-check'), on = mk('input');
      on.type = 'checkbox';
      on.id = 'gw-ic-on';
      on.addEventListener('change', () => { S.on = on.checked; save(); refresh(); });
      l.append(on, document.createTextNode('Spiel-Icons anzeigen'));
      const file = mk('input');
      file.type = 'file'; file.multiple = true; file.hidden = true; file.id = 'gw-ic-file';
      file.setAttribute('webkitdirectory', '');
      file.addEventListener('change', () => { const f = Array.from(file.files); file.value = ''; if (f.length) readFiles(f); });
      const pick = button('Icon-Ordner wählen …', async () => {
        if (!app.desktop) { file.click(); return; }
        const d = await T.dialog.open({directory: true, title: 'Ordner mit den Spiel-Icons wählen'});
        if (!d) return;
        S.dir = String(d); S.on = true; save();
        await apply(); refresh();
      });
      pick.id = 'gw-ic-pick';
      const other = app.desktop ? button('Automatisch suchen', async () => { S.dir = ''; save(); await apply(); refresh(); })
        : button('Entfernen', async () => { stored = new Map(); try { await dbDo('readwrite', (s) => s.delete('icons')); } catch (e) { /* egal */ } refresh(); });
      other.id = 'gw-ic-weg';
      row.append(l, pick, other, file);
      const st = mk('p', 'gw-livestatus'), meter = mk('div', 'gw-ic-bar'), fill = mk('i'), prev = mk('div', 'gw-ic-probe'), lack = mk('details', 'gw-ic-fehlt'), sum = mk('summary'), body = mk('div', 'gw-ic-liste');
      st.setAttribute('role', 'status');
      meter.append(fill);
      PROBE.forEach((id) => { const p = mk('span', 'gw-ic-paar'), a = mk('span', 'gw-bild gross'), z = gwSym.el(id); a.setAttribute('aria-hidden', 'true'); hue(a, id); a.append(z); p.append(a); const b = el(id, 'gross'); p.append(b); prev.append(p); });
      const copy = button('Dateinamen kopieren', async () => {
        const t = lackList().map((e) => e.id + '.png\t' + e.name).join('\n');
        try { await navigator.clipboard.writeText(t); app.toast('Liste kopiert'); } catch (e) { app.toast('Kopieren hat nicht geklappt'); }
      }, 'gw-btn-s');
      lack.append(sum, mk('p', 'gw-cempty', 'Eine Datei passt, wenn sie wie die Klasse heißt (Desc_IronPlate_C.png) oder wie die Ware auf Englisch (Iron Plate.png). Größen am Ende wie _256 stören nicht.'), copy, body);
      lack.addEventListener('toggle', () => { if (lack.open) fillLack(body); });
      box.append(row, st, meter, prev, lack, gwNote(app.desktop ? 'Bleiben auf eurem Rechner.' : 'Bleiben in diesem Browser, nichts wird hochgeladen.', 'Ohne Icons zeigt SatisTracker eigene Zeichnungen, auch für jedes einzelne Icon, das im Ordner fehlt. ' + (app.desktop ? 'Ohne gewählten Ordner sucht die App den Icons-Ordner des Mods Ficsit Remote Monitoring.' : 'Mitspieler, die diese Seite öffnen, sehen die Zeichnungen, bis sie selbst einen Ordner wählen.'), 'Woher die Icons kommen'));
      return {on, st, prev, meter, fill, lack, sum, body, other, pick};
    },
    update: (box, m) => {
      if (!m.on) return;
      const all = ents().length, n = have().length, s = status || {}, lv = live();
      m.on.checked = S.on;
      m.other.hidden = !app.desktop && !stored.size;
      m.pick.disabled = !!busy;
      m.st.textContent = busy || (!S.on ? 'Aus: überall eigene Zeichnungen.' : n ? n + ' von ' + all + ' gefunden' + (s.dir ? ' in ' + s.dir + (s.auto ? ' (automatisch gefunden)' : '') : '') + (n < all ? '. Der Rest zeigt die eigene Zeichnung.' : '.')
        : lv ? 'Die Icons kommen live vom Mod-Server.' : S.dir ? 'Im gewählten Ordner passt keine Datei. Es gelten die eigenen Zeichnungen.' : 'Kein Ordner hinterlegt: überall eigene Zeichnungen.');
      m.st.className = 'gw-livestatus ' + (active() && !busy ? 'ok' : 'off');
      m.meter.hidden = !S.on || !n;
      m.prev.hidden = !active();
      m.fill.style.width = (all ? 100 * n / all : 0) + '%';
      m.lack.hidden = !S.on || !n || n >= all;
      m.sum.textContent = 'Fehlende: ' + (all - n);
      if (m.lack.open) fillLack(m.body);
      if (window.gwSet) gwSet.sum('icons', !S.on ? 'aus' : n ? n + ' von ' + all : lv ? 'vom Mod' : 'eigene Zeichnungen');
    }
  });
  const lackList = () => { const h = new Set(have().map((e) => e.id)); return ents().filter((e) => !h.has(e.id)); };
  function fillLack(body) {
    body.replaceChildren(...lackList().map((e) => { const r = mk('div'); const b = el(e.id); if (b) r.append(b); r.append(mk('span', null, e.name), mk('code', null, e.id + '.png')); return r; }));
  }
  (async () => { await (app.desktop ? apply() : loadStored()); if (active()) refresh(); if (window.dash) dash.draw('iconset'); })();
})();
