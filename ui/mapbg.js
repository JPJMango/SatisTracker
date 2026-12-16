// Kartenbild: ein eigenes Bild (z. B. Screenshot der Ingame-Karte) als unterste Ebene der Karten.
// Das Bild bleibt auf diesem Rechner (IndexedDB), nichts wird mitgeliefert oder hochgeladen.
// Einstellungen (an, Deckkraft, Versatz, Maßstab) liegen in localStorage 'gw-mapbg-v1'.
(function () {
  const KEY = 'gw-mapbg-v1';
  const DB = 'gw-mapbg';
  const MAXPX = 4096;
  // Spielwelt in Metern: X von -324600 bis 425302 cm, Y von -375000 bis 375000 cm
  const WX0 = -3246, WX1 = 4253.02, WY0 = -3750, WY1 = 3750;
  const DEF = {on: true, op: 70, dx: 0, dy: 0, sc: 100};
  const S = Object.assign({}, DEF);
  try { Object.assign(S, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { /* Standard */ }
  let bmp = null;
  const subs = [];
  const mk = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* egal */ } };
  const changed = () => { subs.forEach((f) => f()); if (window.gwMap && gwMap.redraw) gwMap.redraw(); };

  // ---------- Speicher (IndexedDB) ----------
  function idb() {
    return new Promise((res, rej) => {
      if (!window.indexedDB) { rej(new Error('kein IndexedDB')); return; }
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore('img');
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
  }
  async function dbOp(mode, fn) {
    const db = await idb();
    return new Promise((res, rej) => {
      const tx = db.transaction('img', mode);
      const rq = fn(tx.objectStore('img'));
      tx.oncomplete = () => { db.close(); res(rq && rq.result); };
      tx.onerror = tx.onabort = () => { db.close(); rej(tx.error); };
    });
  }

  // Großes Bild auf höchstens 4096 px Kantenlänge verkleinern; Ergebnis: {blob, bitmap}
  async function prepare(file) {
    let b = await createImageBitmap(file);
    let blob = file;
    const m = Math.max(b.width, b.height);
    if (m > MAXPX) {
      const f = MAXPX / m;
      const w = Math.max(1, Math.round(b.width * f)), h = Math.max(1, Math.round(b.height * f));
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      const x = c.getContext('2d');
      x.imageSmoothingQuality = 'high';
      x.drawImage(b, 0, 0, w, h);
      b.close();
      blob = await new Promise((res, rej) => c.toBlob((o) => (o ? res(o) : rej(new Error('Bild zu groß'))), 'image/webp', 0.92));
      b = await createImageBitmap(blob);
    }
    return {blob, bitmap: b};
  }

  async function load() {
    try {
      const blob = await dbOp('readonly', (s) => s.get('bg'));
      if (blob) { bmp = await createImageBitmap(blob); changed(); }
    } catch (e) { bmp = null; }
  }

  async function setFile(file) {
    const p = await prepare(file);
    await dbOp('readwrite', (s) => s.put(p.blob, 'bg'));
    if (bmp) bmp.close();
    bmp = p.bitmap;
    S.on = true;
    save();
    changed();
  }
  async function remove() {
    try { await dbOp('readwrite', (s) => s.delete('bg')); } catch (e) { /* egal */ }
    if (bmp) bmp.close();
    bmp = null;
    changed();
  }

  // ---------- Zeichnen: ctx steht schon auf CSS-Pixeln; sx/sy rechnen Meter in Pixel um ----------
  function draw(ctx, sx, sy, ppm, W, H) {
    if (!bmp || !S.on || S.op <= 0) return false;
    const iw = bmp.width, ih = bmp.height;
    const wm = (WX1 - WX0) * S.sc / 100, hm = wm * ih / iw;
    const x0 = (WX0 + WX1) / 2 + S.dx - wm / 2, y0 = (WY0 + WY1) / 2 + S.dy - hm / 2;
    const dx = sx(x0), dy = sy(y0), dw = wm * ppm, dh = hm * ppm;
    // nur den sichtbaren Teil zeichnen (beim Hineinzoomen wäre das Ziel sonst riesig)
    const a = Math.max(0, dx), b = Math.max(0, dy), c = Math.min(W, dx + dw), d = Math.min(H, dy + dh);
    if (c <= a || d <= b) return true;
    ctx.globalAlpha = S.op / 100;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'medium';
    ctx.drawImage(bmp, (a - dx) / dw * iw, (b - dy) / dh * ih, (c - a) / dw * iw, (d - b) / dh * ih, a, b, c - a, d - b);
    ctx.globalAlpha = 1;
    return true;
  }

  // ---------- Menü am Knopf „Kartenbild“ ----------
  let pop = null, btnEl = null;
  function close() {
    if (!pop) return;
    pop.remove(); pop = null;
    document.removeEventListener('pointerdown', onDoc, true);
    document.removeEventListener('keydown', onKey, true);
    window.removeEventListener('resize', close);
    if (btnEl) btnEl.setAttribute('aria-expanded', 'false');
  }
  const onDoc = (ev) => { if (pop && !pop.contains(ev.target) && !(btnEl && btnEl.contains(ev.target))) close(); };
  const onKey = (ev) => { if (ev.key === 'Escape' && pop) { ev.stopPropagation(); close(); if (btnEl) btnEl.focus(); } };

  function num(label, min, max, step, get, set, unit) {
    const l = mk('label', 'gw-mbg-f');
    l.append(mk('span', null, label));
    const i = mk('input');
    i.type = 'number'; i.min = min; i.max = max; i.step = step; i.value = get();
    i.addEventListener('input', () => {
      const v = parseFloat(i.value);
      if (!isFinite(v)) return;
      set(Math.max(min, Math.min(max, v)));
      save(); changed();
    });
    l.append(i, mk('span', 'gw-mbg-u', unit));
    return {l, i};
  }

  function open() {
    if (pop) { close(); return; }
    pop = mk('div', 'gw-mbg-pop');
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', 'Kartenbild');
    const file = mk('input');
    file.type = 'file'; file.accept = 'image/*'; file.hidden = true; file.id = 'gw-mbg-file';
    const pick = mk('button', 'gw-mbg-b', 'Bild wählen …');
    pick.type = 'button';
    pick.addEventListener('click', () => file.click());
    const del = mk('button', 'gw-mbg-b', 'Bild entfernen');
    del.type = 'button';
    const msg = mk('p', 'gw-mbg-msg');
    msg.setAttribute('role', 'status');
    file.addEventListener('change', async () => {
      const f = file.files && file.files[0];
      if (!f) return;
      msg.textContent = 'Lädt …';
      try { await setFile(f); msg.textContent = ''; sync(); } catch (e) { msg.textContent = 'Das Bild ließ sich nicht öffnen.'; }
      file.value = '';
    });
    del.addEventListener('click', async () => { await remove(); sync(); });
    const top = mk('div', 'gw-mbg-row');
    top.append(pick, del);
    if (window.gwInfo) top.append(gwInfo('Das Bild bleibt nur auf diesem Rechner. Am besten ein quadratischer Screenshot der Ingame-Karte. Sehr große Bilder werden auf 4096 px verkleinert. Die Karte deckt X −3246 bis 4253 m und Y −3750 bis 3750 m ab; mit Verschiebung und Maßstab passt ihr das Bild an.', 'Kartenbild'));
    const on = mk('label', 'gw-mbg-chk');
    const cb = mk('input'); cb.type = 'checkbox'; cb.checked = S.on;
    cb.addEventListener('change', () => { S.on = cb.checked; save(); changed(); });
    on.append(cb, document.createTextNode('anzeigen'));
    const opL = mk('label', 'gw-mbg-f');
    const rg = mk('input'); rg.type = 'range'; rg.min = 0; rg.max = 100; rg.step = 1; rg.value = S.op;
    const ov = mk('span', 'gw-mbg-u', S.op + ' %');
    rg.addEventListener('input', () => { S.op = +rg.value; ov.textContent = S.op + ' %'; save(); changed(); });
    opL.append(mk('span', null, 'Deckkraft'), rg, ov);
    const fx = num('Verschiebung X', -3000, 3000, 5, () => S.dx, (v) => { S.dx = v; }, 'm');
    const fy = num('Verschiebung Y', -3000, 3000, 5, () => S.dy, (v) => { S.dy = v; }, 'm');
    const fs = num('Maßstab', 50, 200, 0.5, () => S.sc, (v) => { S.sc = v; }, '%');
    const reset = mk('button', 'gw-mbg-b', 'Zurücksetzen');
    reset.type = 'button';
    reset.addEventListener('click', () => { Object.assign(S, DEF, {on: S.on}); save(); changed(); sync(); });
    const adj = mk('div', 'gw-mbg-adj');
    adj.append(fx.l, fy.l, fs.l, reset);
    function sync() {
      const has = !!bmp;
      del.disabled = !has;
      [cb, rg, fx.i, fy.i, fs.i, reset].forEach((e) => { e.disabled = !has; });
      cb.checked = S.on; rg.value = S.op; ov.textContent = S.op + ' %';
      fx.i.value = S.dx; fy.i.value = S.dy; fs.i.value = S.sc;
    }
    pop.append(file, top, msg, on, opL, adj);
    document.body.append(pop);
    sync();
    const r = btnEl.getBoundingClientRect(), m = pop.getBoundingClientRect();
    pop.style.left = Math.max(8, Math.min(r.left, window.innerWidth - m.width - 8)) + 'px';
    pop.style.top = Math.max(8, Math.min(r.bottom + 6, window.innerHeight - m.height - 8)) + 'px';
    btnEl.setAttribute('aria-expanded', 'true');
    document.addEventListener('pointerdown', onDoc, true);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', close);
    pick.focus({preventScroll: true});
  }

  btnEl = document.getElementById('gw-mbg-btn');
  if (btnEl) btnEl.addEventListener('click', open);
  window.gwMapBg = {draw, has: () => !!bmp, state: () => Object.assign({}, S), setFile, remove, open};
  load();
})();
