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
    // eigene Zeichnung; ist ein Spiel-Icon hinterlegt, tritt es an ihre Stelle
    const z = id && window.gwSym ? gwSym.el(id) : null;
    if (z) z.setAttribute('class', 'ovico');
    if (!data.icons || !id || !desktop || !T.core.convertFileSrc) return z;
    const img = new Image();
    img.className = 'ovico';
    img.alt = '';
    img.addEventListener('error', () => { if (z) img.replaceWith(z); else img.remove(); });
    img.src = T.core.convertFileSrc((data.iconMap && data.iconMap[id]) || id, 'gwicon');
    return img;
  };

  // ---------- Einstellungen: geordnete Kachelliste ----------
  const ORDER = ['power', 'risks', 'starving', 'elev', 'todos', 'calc', 'recipe'];
  const NAMES = {power: 'Strom', risks: 'Risiko-Radar', starving: 'Unterversorgt', elev: 'Weltraumlift', todos: 'To-dos', calc: 'Rechner', recipe: 'Rezeptrechner'};
  const REC0 = {item: '', rate: 60, rec: '', raw: false};
  // Alte Einstellung (blocks) in die Liste übernehmen; fehlende Kacheln hängen hinten dran.
  const normCfg = (v) => {
    v = v || {};
    const seen = new Set(), tiles = [];
    (Array.isArray(v.tiles) ? v.tiles : []).forEach((t) => {
      if (!t || !ORDER.includes(t.id) || seen.has(t.id)) return;
      seen.add(t.id);
      tiles.push({id: t.id, on: !!t.on, folded: !!t.folded});
    });
    ORDER.forEach((id) => {
      if (seen.has(id)) return;
      const old = v.blocks && v.blocks[id] != null ? !!v.blocks[id] : id !== 'recipe';
      tiles.push({id, on: old, folded: false});
    });
    const c = Object.assign({opacity: 0.88, size: 'm'}, v, {tiles, recipe: Object.assign({}, REC0, v.recipe || {})});
    delete c.blocks;
    return c;
  };
  let cfg = normCfg({});
  let data = {};
  let interactive = !desktop;
  let editing = false;
  const readCfg = () => {
    try { cfg = normCfg(JSON.parse(localStorage.getItem(OKEY) || '{}')); } catch (e) { cfg = normCfg({}); }
  };
  // Änderungen im Overlay: speichern und dem Hauptfenster melden (dort wird nicht zurückgesendet)
  const saveCfg = () => {
    try { localStorage.setItem(OKEY, JSON.stringify(cfg)); } catch (e) { /* egal */ }
    if (window.gwBus) gwBus.send('ovcfg', cfg, 'main');
  };
  const tileOf = (id) => cfg.tiles.find((t) => t.id === id);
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
    ov.classList.toggle('ovediting', editing && interactive);
    $('ovedit').textContent = editing ? 'Fertig' : 'Anpassen';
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

  // ---------- Rezeptrechner ----------
  // Rezept- und Itemtabelle kommt einmalig vom Hauptfenster ('ovrecipes'); gerechnet wird mit gwPlan aus planner.js.
  const rcp = {recipes: null, items: null, list: [], byId: new Map(), ver: 0};
  function setRecipes(d) {
    if (!d || !Array.isArray(d.recipes) || !Array.isArray(d.items)) return;
    rcp.recipes = d.recipes;
    rcp.items = d.items;
    rcp.ver++;
    const mains = new Set();
    d.recipes.forEach((r) => { if (!/^Recipe_Unpackage/.test(r.id) && r.outs && r.outs[0]) mains.add(r.outs[0][0]); });
    rcp.list = d.items.filter((i) => i.producible && !i.raw && mains.has(i.id)).sort((a, b) => a.name.localeCompare(b.name, 'de'));
    rcp.byId = new Map(rcp.list.map((i) => [i.id, i]));
  }
  const num = (v) => { const n = Number(String(v).trim().replace(',', '.')); return Number.isFinite(n) ? n : 0; };
  const rn = (v) => de(v, v < 10 ? 2 : v < 100 ? 1 : 0);
  let planCache = {key: '', rows: null};
  function plan() {
    const R = cfg.recipe;
    if (!rcp.recipes || typeof window.gwPlan !== 'function') return {err: 'Erst Spielstand laden.'};
    if (!R.item) return {err: 'Ware suchen und Menge eingeben.'};
    if (!rcp.byId.has(R.item)) return {err: 'Diese Ware gibt es im Spielstand nicht.'};
    const rate = num(R.rate);
    if (!(rate > 0)) return {err: 'Menge pro Minute eingeben.'};
    const key = [R.item, rate, R.rec, rcp.ver].join('|');
    if (planCache.key !== key) {
      let rows = null;
      try { rows = window.gwPlan(rcp.recipes, rcp.items, {planItem: R.item, planRate: rate, planPick: R.rec ? [R.item + '=' + R.rec] : [], planEven: true}); } catch (e) { rows = null; }
      planCache = {key, rows};
    }
    const rows = planCache.rows;
    const step = rows && rows.find((r) => r.kind === 'step' && r.itemId === R.item);
    if (!step) return {err: 'Dafür gibt es keine Rechnung.'};
    return {step, raws: rows.filter((r) => r.kind === 'raw').sort((a, b) => b.rate - a.rate), total: rows.find((r) => r.kind === 'total') || {}};
  }
  const recIn = mk('input', 'ovrin');
  recIn.placeholder = 'Ware suchen, z. B. Computer';
  recIn.setAttribute('aria-label', 'Ware suchen');
  recIn.autocomplete = 'off';
  recIn.spellcheck = false;
  const rateIn = mk('input', 'ovrin ovrate');
  rateIn.setAttribute('inputmode', 'decimal');
  rateIn.setAttribute('aria-label', 'Menge pro Minute');
  rateIn.autocomplete = 'off';
  const sugUl = mk('ul', 'ovsug');
  const recSel = mk('select', 'ovrsel');
  recSel.setAttribute('aria-label', 'Rezept wählen');
  const recOut = mk('div', 'ovrout');
  const recBox = mk('div', 'ovrec');
  const rateRow = mk('div', 'ovrrow');
  rateRow.append(rateIn, mk('span', 'ovsub', '/min'), recSel);
  recBox.append(recIn, sugUl, rateRow, recOut);
  let sug = {list: [], idx: 0};
  const curName = () => (rcp.byId.get(cfg.recipe.item) || {}).name || '';
  function drawSug() {
    sugUl.replaceChildren();
    sug.list.forEach((it, i) => {
      const li = mk('li', i === sug.idx ? 'on' : '', it.name);
      li.addEventListener('mousedown', (ev) => { ev.preventDefault(); pickItem(it.id); });
      sugUl.append(li);
    });
  }
  function findSug() {
    const q = recIn.value.trim().toLowerCase();
    sug = {list: [], idx: 0};
    if (q && q !== curName().toLowerCase()) {
      const hit = rcp.list.filter((i) => i.name.toLowerCase().includes(q));
      const st = (i) => (i.name.toLowerCase().startsWith(q) ? 0 : 1);
      sug.list = hit.sort((a, b) => st(a) - st(b) || a.name.localeCompare(b.name, 'de')).slice(0, 6);
    }
    drawSug();
  }
  function pickItem(id) {
    cfg.recipe.item = id;
    cfg.recipe.rec = '';
    sug = {list: [], idx: 0};
    saveCfg();
    render();
    rateIn.focus();
    rateIn.select();
  }
  function drawRecipe() {
    const R = cfg.recipe;
    if (document.activeElement !== recIn) recIn.value = curName();
    if (document.activeElement !== rateIn) rateIn.value = String(R.rate == null ? '' : R.rate).replace('.', ',');
    recOut.replaceChildren();
    recSel.hidden = true;
    const p = plan();
    if (p.err) { recOut.append(mk('p', 'ovempty', p.err)); return; }
    const st = p.step;
    const opts = st.options.filter((o) => o.unlocked || o.id === R.rec);
    if (opts.length > 1) {
      recSel.replaceChildren(new Option('Standardrezept', ''));
      opts.filter((o) => !o.std || o.id === R.rec).forEach((o) => recSel.append(new Option(o.name, o.id)));
      recSel.value = R.rec && opts.some((o) => o.id === R.rec) ? R.rec : '';
      recSel.hidden = false;
    }
    const kv = (k, v, cls) => { const d = mk('div', 'ovkv' + (cls ? ' ' + cls : '')); d.append(mk('span', 'k', k), mk('span', 'v', v)); return d; };
    const g = st.groups[0] || {n: Math.ceil(st.count), clock: 1};
    const exact = Math.abs(st.count - Math.round(st.count)) < 0.005 && Math.abs(g.clock - 1) < 0.005;
    recOut.append(kv('Rezept', st.recipe + (st.options.find((o) => o.id === st.recipeId && o.alt) ? ' (Alternative)' : '') + (st.locked ? ' · noch gesperrt' : '')));
    recOut.append(kv('Maschinen', (exact ? '' : de(st.count, 1) + ' → ') + de(st.machines) + '× ' + st.machine + ' bei ' + de(g.clock * 100, 0) + ' %'));
    recOut.append(kv('Strom', de(st.mw, 1) + ' MW' + (p.total.machines > st.machines ? ' · ganze Kette ' + de(p.total.mw, 1) + ' MW' : '')));
    const ul = mk('ul', 'ovlist');
    st.ins.forEach((x) => {
      const li = mk('li');
      const ic = icon(x.id);
      if (ic) li.append(ic);
      li.append(mk('span', 'n', x.name), mk('span', 'v', rn(x.rate) + '/min'));
      ul.append(li);
    });
    recOut.append(mk('div', 'ovsub', 'Zutaten pro Minute'), ul);
    if (p.raws.length) {
      const tg = mk('button', 'ovtog', (R.raw ? '▾ ' : '▸ ') + 'Rohstoffe insgesamt (' + p.raws.length + ')');
      tg.type = 'button';
      tg.setAttribute('aria-expanded', R.raw ? 'true' : 'false');
      tg.addEventListener('click', () => { R.raw = !R.raw; saveCfg(); render(); });
      recOut.append(tg);
      if (R.raw) {
        const rl = mk('ul', 'ovlist');
        p.raws.forEach((x) => {
          const li = mk('li');
          const ic = icon(x.itemId);
          if (ic) li.append(ic);
          li.append(mk('span', 'n', x.item), mk('span', 'v', rn(x.rate) + '/min'));
          rl.append(li);
        });
        recOut.append(rl);
      }
    }
  }
  recIn.addEventListener('focus', () => recIn.select());
  recIn.addEventListener('input', findSug);
  recIn.addEventListener('blur', () => { sug = {list: [], idx: 0}; drawSug(); recIn.value = curName(); });
  recIn.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') { if (sug.list.length) { ev.preventDefault(); pickItem(sug.list[sug.idx].id); } }
    else if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      if (!sug.list.length) return;
      ev.preventDefault();
      sug.idx = (sug.idx + (ev.key === 'ArrowDown' ? 1 : sug.list.length - 1)) % sug.list.length;
      drawSug();
    }
  });
  let rateT = null;
  rateIn.addEventListener('input', () => {
    cfg.recipe.rate = rateIn.value.trim() === '' ? '' : num(rateIn.value);
    drawRecipeOut();
    clearTimeout(rateT);
    rateT = setTimeout(saveCfg, 400);
  });
  rateIn.addEventListener('focus', () => rateIn.select());
  recSel.addEventListener('change', () => { cfg.recipe.rec = recSel.value; saveCfg(); render(); });
  // beim Tippen nur das Ergebnis neu zeichnen, damit der Cursor bleibt
  function drawRecipeOut() { drawRecipe(); }

  // ---------- Kacheln ----------
  // Jede Kachel liefert {title, body} oder null (nichts anzuzeigen).
  const TILES = {
    power: () => {
      if (!(data.power && data.power.cap)) return null;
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
      return {title: 'Strom', body: w};
    },
    starving: () => {
      if (!(data.starving && data.starving.length)) return null;
      const ul = mk('ul', 'ovlist');
      data.starving.forEach((s) => {
        const li = mk('li');
        const ic = icon(s.id);
        if (ic) li.append(ic);
        li.append(mk('span', 'n', s.name), mk('span', 'v bad', '−' + de(s.miss, 1) + '/min'));
        ul.append(li);
      });
      return {title: 'Unterversorgt', body: ul};
    },
    risks: () => {
      if (!(data.risks && data.risks.length)) return null;
      const ul = mk('ul', 'ovlist');
      data.risks.forEach((r) => {
        const li = mk('li', 'lv-' + r.lvl);
        li.append(mk('span', 'dot'), mk('span', 'n', r.title));
        li.title = r.text || '';
        ul.append(li);
      });
      return {title: 'Achtung', body: ul};
    },
    elev: () => {
      if (!(data.elev && data.elev.items && data.elev.items.length)) return null;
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
      return {title: 'Weltraumlift' + (data.elev.phase ? ' · Phase ' + data.elev.phase : '') + (data.elev.ready ? ' · fertig zum Abschicken!' : ''), body: ul};
    },
    todos: () => {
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
      return {title: 'To-dos' + (open.length > 8 ? ' · ' + open.length + ' offen' : ''), body: ul};
    },
    calc: () => {
      const w = mk('div', 'ovcalcw');
      w.append(calcIn, calcOut);
      calcPrev();
      return {title: 'Rechner', body: w};
    },
    recipe: () => { drawRecipe(); return {title: 'Rezeptrechner', body: recBox}; }
  };

  // Eine Kachel mit anklickbarer Überschrift (ein-/ausklappen)
  function section(t, r) {
    const b = mk('section', 'ovblk' + (t.folded ? ' ovfolded' : ''));
    b.dataset.id = t.id;
    const h = mk('h3', 'ovth');
    h.setAttribute('role', 'button');
    h.tabIndex = 0;
    h.setAttribute('aria-expanded', t.folded ? 'false' : 'true');
    h.append(mk('span', 'ovchev', t.folded ? '▸' : '▾'), document.createTextNode(' ' + r.title));
    const flip = () => { t.folded = !t.folded; saveCfg(); render(); };
    h.addEventListener('click', flip);
    h.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); flip(); } });
    b.append(h);
    if (!t.folded) b.append(r.body);
    return b;
  }

  // ---------- Anpassen ----------
  let dragging = false, pendingRender = false, refocus = null;
  const onTiles = () => cfg.tiles.filter((t) => t.on);
  function move(id, dir) {
    const on = onTiles();
    const i = on.findIndex((t) => t.id === id), j = i + dir;
    if (i < 0 || j < 0 || j >= on.length) return;
    const a = cfg.tiles.indexOf(on[i]), b = cfg.tiles.indexOf(on[j]);
    [cfg.tiles[a], cfg.tiles[b]] = [cfg.tiles[b], cfg.tiles[a]];
    refocus = '[data-id="' + id + '"] .' + (dir < 0 ? 'ovup' : 'ovdown');
    saveCfg();
    render();
  }
  function startDrag(ev, row) {
    ev.preventDefault();
    const list = row.parentNode, main = $('ovbody');
    dragging = true;
    row.classList.add('ovdrag');
    const h = ev.currentTarget;
    try { h.setPointerCapture(ev.pointerId); } catch (e) { /* egal */ }
    const mv = (e) => {
      const mb = main.getBoundingClientRect();
      if (e.clientY < mb.top + 18) main.scrollTop -= 10;
      else if (e.clientY > mb.bottom - 18) main.scrollTop += 10;
      let before = null;
      for (const r of Array.from(list.children)) {
        if (r === row) continue;
        const b = r.getBoundingClientRect();
        if (e.clientY < b.top + b.height / 2) { before = r; break; }
      }
      if (before !== row.nextElementSibling) list.insertBefore(row, before);
    };
    const up = () => {
      h.removeEventListener('pointermove', mv);
      h.removeEventListener('pointerup', up);
      h.removeEventListener('pointercancel', up);
      dragging = false;
      const ids = Array.from(list.children).map((r) => r.dataset.id);
      const on = ids.map((id) => tileOf(id)).filter(Boolean);
      cfg.tiles = on.concat(cfg.tiles.filter((t) => !t.on));
      saveCfg();
      pendingRender = false;
      render();
    };
    h.addEventListener('pointermove', mv);
    h.addEventListener('pointerup', up);
    h.addEventListener('pointercancel', up);
  }
  function renderEdit(root) {
    const list = mk('div', 'ovedlist');
    const on = onTiles();
    on.forEach((t, i) => {
      const row = mk('div', 'ovedrow');
      row.dataset.id = t.id;
      const hd = mk('span', 'ovhandle', '⠿');
      hd.title = 'Ziehen zum Verschieben';
      hd.addEventListener('pointerdown', (ev) => startDrag(ev, row));
      const tb = (cls, txt, label, fn, dis) => {
        const b = mk('button', 'ovtb ' + cls, txt);
        b.type = 'button';
        b.title = label;
        b.setAttribute('aria-label', label + ': ' + NAMES[t.id]);
        b.disabled = !!dis;
        b.addEventListener('click', fn);
        return b;
      };
      row.append(hd, mk('span', 'ovedname', NAMES[t.id]),
        tb('ovup', '▲', 'Nach oben', () => move(t.id, -1), i === 0),
        tb('ovdown', '▼', 'Nach unten', () => move(t.id, 1), i === on.length - 1),
        tb('ovdel', '✕', 'Entfernen', () => { t.on = false; saveCfg(); render(); }));
      list.append(row);
    });
    root.append(list);
    const off = cfg.tiles.filter((t) => !t.on);
    const add = mk('div', 'ovadd');
    add.append(mk('div', 'ovsub', off.length ? 'Kachel hinzufügen' : 'Alle Kacheln sind sichtbar.'));
    off.forEach((t) => {
      const b = mk('button', 'ovb ovaddb', '+ ' + NAMES[t.id]);
      b.type = 'button';
      b.addEventListener('click', () => {
        t.on = true;
        t.folded = false;
        cfg.tiles = cfg.tiles.filter((x) => x !== t).concat([t]);
        saveCfg();
        render();
      });
      add.append(b);
    });
    const done = mk('button', 'ovb ovdone', 'Fertig');
    done.type = 'button';
    done.addEventListener('click', () => setEditing(false));
    add.append(done);
    root.append(add);
  }
  function setEditing(on) {
    editing = !!on && interactive;
    applyLook();
    render();
  }

  const FOCUSABLE = () => [calcIn, recIn, rateIn];
  function render() {
    if (dragging) { pendingRender = true; return; }
    const root = $('ovbody');
    const ae = document.activeElement;
    const keep = FOCUSABLE().includes(ae) ? {el: ae, a: ae.selectionStart, b: ae.selectionEnd} : null;
    root.replaceChildren();
    $('ovsrc').textContent = data.src === 'live' ? '● live ' + (data.at || '') : data.at ? 'Spielstand ' + data.at : '';
    $('ovsrc').className = 'ovsrc ' + (data.src || '');
    if (editing && interactive) renderEdit(root);
    else {
      cfg.tiles.forEach((t) => {
        if (!t.on || !TILES[t.id]) return;
        const r = TILES[t.id]();
        if (r) root.append(section(t, r));
      });
      if (!root.childElementCount) root.append(mk('p', 'ovempty', 'Keine Kachel sichtbar. „Anpassen“ zeigt alle.'));
    }
    if (keep && keep.el.isConnected) {
      keep.el.focus();
      try { if (keep.a != null) keep.el.setSelectionRange(keep.a, keep.b); } catch (e) { /* egal */ }
    }
    if (refocus) { const f = root.querySelector(refocus); refocus = null; if (f && !f.disabled) f.focus(); }
  }

  // Bedienen oder durchklicken
  let hintT = null;
  function setInteractive(on) {
    interactive = on;
    if (!on) editing = false;
    applyLook();
    const h = $('ovhint');
    h.textContent = on ? 'Overlay bedienen · „Anpassen“ ordnet die Kacheln · Esc: zurück zum Spiel' : 'Klicks gehen ans Spiel · Strg+Umschalt+M: Overlay bedienen';
    h.classList.add('show');
    clearTimeout(hintT);
    hintT = setTimeout(() => h.classList.remove('show'), 3500);
    const ct = tileOf('calc');
    if (on) setTimeout(() => { if (ct && ct.on && !ct.folded && !editing && calcIn.isConnected) calcIn.focus(); }, 50);
    render();
  }
  function backToGame() { if (desktop) invoke('overlay_show', {interactive: false}); }
  $('ovmode').addEventListener('click', backToGame);
  $('ovedit').addEventListener('click', () => setEditing(!editing));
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
    // vom Hauptfenster: übernehmen, nicht zurücksenden
    gwBus.on('ovcfg', (c) => {
      cfg = normCfg(c);
      try { localStorage.setItem(OKEY, JSON.stringify(cfg)); } catch (e) { /* egal */ }
      applyLook();
      render();
    });
    gwBus.on('ovrecipes', (d) => { setRecipes(d); render(); });
    gwBus.on('rechner', () => render());
    gwBus.on('icons', (i) => { data.icons = !!(i && i.on); data.iconMap = (i && i.map) || {}; render(); });
  }
  window.addEventListener('storage', (e) => { if (e.key === RKEY || e.key === OKEY) { readCfg(); applyLook(); render(); } });

  readCfg();
  applyLook();
  render();
  if (window.gwBus) gwBus.send('ovhello', null, 'main');
  // falls das Hauptfenster noch lädt: später noch einmal fragen
  setTimeout(() => { if (!data.src && window.gwBus) gwBus.send('ovhello', null, 'main'); }, 3000);
})();
