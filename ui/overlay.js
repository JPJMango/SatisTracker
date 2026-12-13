// Overlay-Fenster: zeigt das Wichtigste über dem Spiel. Daten kommen vom Hauptfenster über gwBus.
(function () {
  const T = window.__TAURI__;
  const desktop = !!(T && T.core);
  const invoke = desktop ? T.core.invoke : null;
  const RKEY = 'gw-rechner-v1', OKEY = 'gw-overlay-v1';
  const $ = (id) => document.getElementById(id);
  const mk = (tag, cls, txt) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (txt != null) e.textContent = txt;
    return e;
  };
  const de = (v, d) => (Number(v) || 0).toLocaleString('de-DE', {maximumFractionDigits: d == null ? 0 : d});
  const icon = (id) => {
    if (!data.icons || !id || !desktop || !T.core.convertFileSrc) return null;
    const img = new Image();
    img.className = 'ovico';
    img.alt = '';
    img.addEventListener('error', () => img.remove());
    img.src = T.core.convertFileSrc(id, 'gwicon');
    return img;
  };

  let cfg = {blocks: {power: true, risks: true, starving: true, elev: true, todos: true, calc: true}, opacity: 0.88, size: 'm'};
  let data = {};
  let interactive = !desktop;
  const readCfg = () => {
    try { const v = JSON.parse(localStorage.getItem(OKEY) || '{}'); cfg = Object.assign({}, cfg, v, {blocks: Object.assign({}, cfg.blocks, v.blocks || {})}); } catch (e) { /* Standard */ }
  };
  const readR = () => { try { return JSON.parse(localStorage.getItem(RKEY) || '{}'); } catch (e) { return {}; } };
  const writeR = (r) => {
    try { localStorage.setItem(RKEY, JSON.stringify(r)); } catch (e) { return; }
    if (window.gwBus) gwBus.send('rechner', null, 'main');
  };

  function applyLook() {
    const ov = $('ov');
    ov.style.setProperty('--ov-alpha', String(cfg.opacity));
    ov.dataset.size = cfg.size || 'm';
    ov.classList.toggle('inter', interactive);
  }

  // Rechner behält seine Eingabe über Neuzeichnen hinweg
  const calcIn = mk('input', 'ovcalc');
  calcIn.placeholder = 'rechnen, z. B. 780/60*4';
  calcIn.setAttribute('aria-label', 'Rechnung');
  calcIn.autocomplete = 'off';
  calcIn.spellcheck = false;
  const calcOut = mk('div', 'ovcres');
  const lastAns = () => { const r = readR(); return r.hist && r.hist.length ? r.hist[r.hist.length - 1].v : 0; };
  const calcPrev = () => {
    let v = null;
    try { v = calcIn.value.trim() ? gwCalc.evaluate(calcIn.value, lastAns(), readR().mem || 0) : null; } catch (e) { v = null; }
    calcOut.textContent = v == null || Number.isNaN(v) ? (calcIn.value.trim() ? '…' : (readR().hist || []).slice(-1).map((h) => gwCalc.pretty(h.e) + ' = ' + gwCalc.show(h.v))[0] || '') : '= ' + gwCalc.show(v);
    return v;
  };
  calcIn.addEventListener('input', calcPrev);
  calcIn.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') {
      const v = calcPrev();
      if (v == null || Number.isNaN(v)) return;
      const r = readR();
      r.hist = r.hist || [];
      r.hist.push({e: calcIn.value.trim(), v, t: Date.now()});
      if (r.hist.length > 200) r.hist.splice(0, r.hist.length - 200);
      writeR(r);
      calcIn.value = gwCalc.plain(v);
      calcIn.select();
      calcPrev();
    }
    if (ev.key === 'Escape') backToGame();
  });

  function block(title, body, extraCls) {
    const b = mk('section', 'ovblk' + (extraCls ? ' ' + extraCls : ''));
    b.append(mk('h3', null, title), body);
    return b;
  }

  function render() {
    const root = $('ovbody');
    const keepFocus = document.activeElement === calcIn;
    root.replaceChildren();
    const B = cfg.blocks;
    $('ovsrc').textContent = data.src === 'live' ? '● live ' + (data.at || '') : data.at ? 'Spielstand ' + data.at : '';
    $('ovsrc').className = 'ovsrc ' + (data.src || '');
    // Strom
    if (B.power && data.power && data.power.cap) {
      const p = data.power;
      const w = mk('div');
      const bar = mk('div', 'ovbar' + (p.fuse || p.max > p.cap ? ' bad' : p.max > p.cap * 0.9 ? ' warn' : ''));
      const a = mk('span', 'use');
      a.style.width = Math.min(100, 100 * p.cons / p.cap) + '%';
      const m = mk('span', 'max');
      m.style.left = Math.min(100, 100 * p.max / p.cap) + '%';
      bar.append(a, m);
      w.append(mk('div', 'ovbig', de(p.cons) + ' / ' + de(p.cap) + ' MW'), bar,
        mk('div', 'ovsub', p.fuse ? 'Sicherung ausgelöst!' : 'Volllast ' + de(p.max) + ' MW · Reserve ' + Math.round(100 * (1 - p.max / p.cap)) + ' %'));
      root.append(block('Strom', w));
    }
    // Unterversorgt (nur live)
    if (B.starving && data.starving && data.starving.length) {
      const ul = mk('ul', 'ovlist');
      data.starving.forEach((s) => {
        const li = mk('li');
        const ic = icon(s.id);
        if (ic) li.append(ic);
        li.append(mk('span', 'n', s.name), mk('span', 'v bad', '−' + de(s.miss, 1) + '/min'));
        ul.append(li);
      });
      root.append(block('Unterversorgt', ul));
    }
    // Risiken
    if (B.risks && data.risks && data.risks.length) {
      const ul = mk('ul', 'ovlist');
      data.risks.forEach((r) => {
        const li = mk('li', 'lv-' + r.lvl);
        li.append(mk('span', 'dot'), mk('span', 'n', r.title));
        li.title = r.text || '';
        ul.append(li);
      });
      root.append(block('Achtung', ul));
    }
    // Weltraumlift
    if (B.elev && data.elev && data.elev.items && data.elev.items.length) {
      const ul = mk('ul', 'ovlist ovelev');
      data.elev.items.forEach((p) => {
        const li = mk('li');
        const ic = icon(p.id);
        if (ic) li.append(ic);
        const bar = mk('span', 'ovmini');
        const a = mk('span');
        a.style.width = (p.total ? Math.min(100, 100 * p.done / p.total) : 0) + '%';
        bar.append(a);
        li.append(mk('span', 'n', p.name), bar, mk('span', 'v', de(p.done) + '/' + de(p.total)));
        ul.append(li);
      });
      const head = 'Weltraumlift' + (data.elev.phase ? ' · Phase ' + data.elev.phase : '') + (data.elev.ready ? ' · fertig zum Abschicken!' : '');
      root.append(block(head, ul));
    }
    // To-dos
    if (B.todos) {
      const r = readR();
      const open = (r.todos || []).filter((t) => !t.done);
      const ul = mk('ul', 'ovlist ovtodo');
      open.slice(0, 8).forEach((t) => {
        const li = mk('li');
        const l = mk('label');
        const c = mk('input');
        c.type = 'checkbox';
        c.addEventListener('change', () => {
          const rr = readR();
          const it = (rr.todos || []).find((x) => x.id === t.id);
          if (it) { it.done = c.checked; writeR(rr); render(); }
        });
        l.append(c, mk('span', 'n', t.text));
        li.append(l);
        ul.append(li);
      });
      if (!open.length) ul.append(mk('li', 'ovempty', 'Keine offenen Aufgaben'));
      root.append(block('To-dos' + (open.length > 8 ? ' · ' + open.length + ' offen' : ''), ul));
    }
    // Rechner
    if (B.calc) {
      const w = mk('div', 'ovcalcw');
      w.append(calcIn, calcOut);
      calcPrev();
      root.append(block('Rechner', w));
    }
    if (!root.childElementCount) root.append(mk('p', 'ovempty', 'Nichts ausgewählt. Was das Overlay zeigt, stellt ihr im Hauptfenster unter Einstellungen ein.'));
    if (keepFocus) calcIn.focus();
  }

  // Bedienen oder durchklicken
  let hintT = null;
  function setInteractive(on) {
    interactive = on;
    applyLook();
    const h = $('ovhint');
    h.textContent = on ? 'Overlay bedienen · Esc oder Strg+Umschalt+M: zurück zum Spiel' : 'Klicks gehen ans Spiel · Strg+Umschalt+M: Overlay bedienen';
    h.classList.add('show');
    clearTimeout(hintT);
    hintT = setTimeout(() => h.classList.remove('show'), 3500);
    if (on) setTimeout(() => { if (cfg.blocks.calc) calcIn.focus(); }, 50);
  }
  function backToGame() { if (desktop) invoke('overlay_show', {interactive: false}); }
  $('ovmode').addEventListener('click', backToGame);
  $('ovhide').addEventListener('click', () => { if (desktop) invoke('overlay_show', {visible: false}); else window.close(); });
  document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && interactive) backToGame(); });
  $('ovgrip').addEventListener('pointerdown', (ev) => {
    if (!desktop || !T.window) return;
    ev.preventDefault();
    T.window.getCurrentWindow().startResizeDragging('SouthEast');
  });

  if (desktop && T.event) {
    T.event.listen('overlay-state', (e) => setInteractive(!!(e.payload && e.payload.interactive)));
    invoke('overlay_status').then((s) => setInteractive(!!s.interactive)).catch(() => {});
  }
  if (window.gwBus) {
    gwBus.on('ovdata', (d) => { data = d || {}; render(); });
    gwBus.on('ovcfg', (c) => { cfg = Object.assign({}, cfg, c || {}); applyLook(); render(); });
    gwBus.on('rechner', () => render());
    gwBus.on('icons', (i) => { data.icons = !!(i && i.on); render(); });
  }
  window.addEventListener('storage', (e) => { if (e.key === RKEY || e.key === OKEY) { readCfg(); applyLook(); render(); } });

  readCfg();
  applyLook();
  render();
  if (window.gwBus) gwBus.send('ovhello', null, 'main');
  // falls das Hauptfenster noch lädt: später noch einmal fragen
  setTimeout(() => { if (!data.src && window.gwBus) gwBus.send('ovhello', null, 'main'); }, 3000);
})();
