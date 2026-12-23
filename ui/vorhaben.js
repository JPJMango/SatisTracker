// Tab „Vorhaben“: was ihr vorhabt und in welcher Reihenfolge. Jedes Vorhaben sammelt Texte, Listen, Produktions- und Strompläne.
// Pläne sind Kopien: Änderungen im Planer ändern ein Vorhaben erst, wenn man es dort speichert. Ablage: localStorage 'gw-vorhaben-v1'.
(function () {
  if (!window.dash || !window.gwPU || !window.gwPlans || !window.gwProjekte) return;
  const {mk, fmt, mwTxt, unitOf} = window.gwPU, G = window.gwProjekte;
  const KEY = 'gw-vorhaben-v1', MAX = 300;
  const ST = [['jetzt', 'Jetzt', 'Woran ihr gerade baut'], ['dann', 'Als Nächstes', 'Kommt danach'], ['spaeter', 'Später', 'Ideen und Fernziele'], ['fertig', 'Fertig', '']];
  const stName = (id) => ST.find((x) => x[0] === id)[1];
  const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

  // ---------- Speicher ----------
  const normBlock = (b) => {
    if (!b || typeof b !== 'object') return null;
    const o = {id: str(b.id, 40) || uid(), k: b.k};
    if (b.k === 'text') return Object.assign(o, {v: str(b.v, 20000)});
    if (b.k === 'liste') return Object.assign(o, {n: str(b.n, 80), items: (Array.isArray(b.items) ? b.items : []).slice(0, 300).map((i) => ({id: str(i && i.id, 40) || uid(), t: str(i && i.t, 500), d: !!(i && i.d)})).filter((i) => i.t)});
    if (b.k === 'plan') return Object.assign(o, {n: str(b.n, 60), p: gwPlans.clean(b.p), d: b.d === true});
    if (b.k === 'strom') return Object.assign(o, {n: str(b.n, 80), r: str(b.r, 120), s: window.gwStromTab ? gwStromTab.clean(b.s) : b.s, d: b.d === true});
    return null;
  };
  const normItem = (x) => (x && typeof x === 'object' ? {id: str(x.id, 40) || uid(), t: str(x.t, 120) || 'Ohne Titel', st: ST.some((s) => s[0] === x.st) ? x.st : 'spaeter', after: str(x.after, 40), done: Number(x.done) || 0, blocks: (Array.isArray(x.blocks) ? x.blocks : []).slice(0, 60).map(normBlock).filter(Boolean)} : null);
  const normAll = (l) => { const seen = new Set(); return (Array.isArray(l) ? l : []).slice(0, MAX).map(normItem).filter((x) => x && !seen.has(x.id) && seen.add(x.id)); };
  let L = [], sel = null, q = '', showDone = false, sure = null, warned = false;
  const load = () => { try { const o = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; L = normAll(o.items); showDone = o.showDone === true; if (sel == null) sel = str(o.sel, 40); } catch (e) { L = []; } if (!L.some((x) => x.id === sel)) sel = ''; };
  const toast = (t) => { if (window.gwApp && gwApp.toast) gwApp.toast(t); };
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify({v: 1, items: L, sel, showDone})); warned = false; } catch (e) { if (!warned) toast('Speichern ging nicht: Der Speicher ist voll oder gesperrt.'); warned = true; } };
  const get = (id) => L.find((x) => x.id === id);
  load();
  window.addEventListener('storage', (e) => { if (e.key === KEY) { load(); dash.draw('vorhaben'); } });

  // ---------- Rechnen ----------
  let cGen = '', cache = new Map();
  const rowsOf = (p) => {
    const d = dash.params(), g = (dash.gen || 0) + '|' + dash.data('recipes').status + '|' + d.planBelt + '|' + d.planPipe, k = JSON.stringify(p);
    if (g !== cGen) { cGen = g; cache = new Map(); }
    if (!cache.has(k)) { const r = G.rowsFor(Object.assign({}, p, {planBelt: d.planBelt, planPipe: d.planPipe})); if (!r) return null; cache.set(k, r); }
    return cache.get(k);
  };
  const outsOf = (rows) => (rows || []).filter((r) => r.kind === 'out');
  // Fortschritt: Punkte der Listen und Pläne mit „gebaut“
  const progress = (x) => { let n = 0, d = 0; x.blocks.forEach((b) => { if (b.k === 'liste') b.items.forEach((i) => { n++; if (i.d) d++; }); if (b.k === 'plan' || b.k === 'strom') { n++; if (b.d) d++; } }); return {n, d}; };
  const blocked = (x) => { const a = x.st !== 'fertig' && x.after && get(x.after); return a && a.st !== 'fertig' ? a : null; };
  // Kein Kreis: „nach“ darf nicht über Umwege auf das Vorhaben selbst zeigen
  const loops = (x, id) => { for (let c = id, n = 0; c && n < MAX; n++) { if (c === x.id) return true; c = (get(c) || {}).after; } return false; };

  // ---------- Ändern ----------
  const setSt = (x, st) => { if (x.st === st) return; x.st = st; x.done = st === 'fertig' ? Date.now() : 0; };
  // In eine Spalte setzen, vor das Vorhaben before (sonst ans Ende)
  const place = (id, st, before) => {
    const x = get(id);
    if (!x || before === id) return;
    const free = L.filter((y) => y.after === id && y.st !== 'fertig' && st === 'fertig' && x.st !== 'fertig');
    setSt(x, st);
    L.splice(L.indexOf(x), 1);
    const i = before ? L.findIndex((y) => y.id === before) : -1;
    if (i >= 0) L.splice(i, 0, x); else L.push(x);
    save(); redraw();
    if (free.length) toast('Jetzt möglich: ' + free.map((y) => '„' + y.t + '“').join(', '));
  };
  const nudge = (x, d) => { const c = L.filter((y) => y.st === x.st), i = c.indexOf(x), o = c[i + d]; if (!o) return; const a = L.indexOf(x), b = L.indexOf(o); L[a] = o; L[b] = x; save(); redraw(); };
  const create = (t, st, blocks) => { if (L.length >= MAX) { toast('Mehr als ' + MAX + ' Vorhaben gehen nicht.'); return null; } const x = normItem({t, st: st || 'spaeter', blocks}); L.push(x); save(); return x; };
  const addBlock = (x, b) => { const n = normBlock(b); if (n) { x.blocks.push(n); save(); } return n; };
  const planBlock = (name, p) => ({k: 'plan', n: name, p});
  const nowPlan = () => { const id = G.openId(), o = id && G.list().find((y) => y.id === id); return planBlock(o ? o.name : G.defName(), G.current()); };

  // ---------- Bausteine der Oberfläche ----------
  const button = (cls, txt, fn, id) => { const b = mk('button', cls, txt); b.type = 'button'; if (id) b.id = id; b.addEventListener('click', fn); return b; };
  const small = (txt, fn, id) => button('gw-btn gw-btn-s', txt, fn, id);
  const xbtn = (label, fn) => { const b = button('gw-x', '×', fn); b.setAttribute('aria-label', label); b.title = label; return b; };
  const glyph = (id, name, cls) => window.gwPV.glyph(id, 'item', name, cls);
  let root = null, board = null, side = null;
  const redraw = () => { drawBoard(); drawSide(); };

  // Aufklappmenü an einem Knopf: rows [[Text, Zusatz, fn]]
  let pop = null;
  const closePop = (focus) => { if (!pop) return; const p = pop; pop = null; p.el.remove(); p.b.setAttribute('aria-expanded', 'false'); if (focus) p.b.focus(); };
  document.addEventListener('pointerdown', (ev) => { if (pop && !pop.el.contains(ev.target) && !pop.b.contains(ev.target)) closePop(); }, true);
  window.addEventListener('resize', () => closePop());
  function menu(b, rows) {
    if (pop) { const same = pop.b === b; closePop(); if (same) return; }
    const el = mk('div', 'gw-vh-pop'); el.setAttribute('role', 'menu');
    rows.forEach((r) => {
      if (typeof r === 'string') { el.append(mk('div', 'gw-vh-poph', r)); return; }
      const m = button('gw-vh-popb', '', () => { closePop(); r[2](); }); m.setAttribute('role', 'menuitem'); m.append(mk('span', null, r[0])); if (r[1]) m.append(mk('small', null, r[1])); el.append(m);
    });
    el.addEventListener('keydown', (ev) => {
      const l = [...el.querySelectorAll('button')], i = l.indexOf(document.activeElement);
      if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); closePop(true); }
      if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') { ev.preventDefault(); l[(i + (ev.key === 'ArrowDown' ? 1 : l.length - 1)) % l.length].focus(); }
      if (ev.key === 'Tab') closePop();
    });
    document.body.append(el);
    const r = b.getBoundingClientRect(), m = el.getBoundingClientRect(), under = r.bottom + 6 + m.height < innerHeight - 8;
    el.style.left = Math.max(8, Math.min(r.left, innerWidth - m.width - 8)) + 'px';
    el.style.top = (under ? r.bottom + 6 : Math.max(8, r.top - m.height - 6)) + 'px';
    b.setAttribute('aria-expanded', 'true');
    pop = {el, b};
    const f = el.querySelector('button'); if (f) f.focus({preventScroll: true});
  }

  // ---------- Brett ----------
  let drag = null;
  const card = (x) => {
    const c = button('gw-vh-card' + (x.id === sel ? ' on' : ''), '', () => { sel = x.id; save(); redraw(); const h = side.querySelector('.gw-vh-titel'); if (h && root.classList.contains('schmal')) h.focus(); }, 'gw-vh-c-' + x.id), P = progress(x), w = blocked(x);
    c.dataset.key = x.id; c.draggable = true;
    c.setAttribute('aria-pressed', String(x.id === sel));
    c.append(mk('b', null, x.t));
    if (w) c.append(mk('span', 'gw-vh-wait', 'wartet auf „' + w.t + '“'));
    const txt = x.blocks.find((b) => b.k === 'text' && b.v.trim());
    if (txt) c.append(mk('span', 'gw-vh-txt', txt.v.trim()));
    const chips = mk('span', 'gw-vh-chips');
    x.blocks.forEach((b) => {
      if (b.k === 'plan') { const o = outsOf(rowsOf(b.p))[0], s = mk('span', 'gw-vh-chip' + (b.d ? ' d' : '')); if (o) s.append(glyph(o.itemId, o.item, 'sm')); s.append(o ? fmt(o.rate) + unitOf(o.liquid) + ' ' + o.item : b.n); chips.append(s); }
      if (b.k === 'strom') { const s = mk('span', 'gw-vh-chip' + (b.d ? ' d' : ''), 'Strom: ' + b.n); chips.append(s); }
    });
    if (chips.childElementCount) c.append(chips);
    if (P.n) { const m = mk('span', 'gw-vh-prog'), bar = mk('span', 'gw-vh-bar'), i = mk('i'); i.style.width = 100 * P.d / P.n + '%'; bar.append(i); m.append(bar, mk('small', null, P.d + ' von ' + P.n)); c.append(m); }
    c.addEventListener('dragstart', (ev) => { drag = x.id; ev.dataTransfer.effectAllowed = 'move'; ev.dataTransfer.setData('text/plain', x.t); requestAnimationFrame(() => c.classList.add('zieht')); });
    c.addEventListener('dragend', () => { drag = null; c.classList.remove('zieht'); clearMark(); });
    return c;
  };
  const clearMark = () => { if (board) board.querySelectorAll('.ziel, .vor').forEach((e) => e.classList.remove('ziel', 'vor')); };
  const dropZone = (el, st) => {
    const at = (ev) => [...el.querySelectorAll('.gw-vh-card')].find((c) => c.dataset.key !== drag && ev.clientY < c.getBoundingClientRect().top + c.offsetHeight / 2);
    el.addEventListener('dragover', (ev) => { if (!drag) return; ev.preventDefault(); ev.dataTransfer.dropEffect = 'move'; clearMark(); el.classList.add('ziel'); const b = at(ev); if (b) b.classList.add('vor'); });
    el.addEventListener('dragleave', (ev) => { if (!el.contains(ev.relatedTarget)) clearMark(); });
    el.addEventListener('drop', (ev) => { if (!drag) return; ev.preventDefault(); const b = at(ev), id = drag; drag = null; clearMark(); place(id, st, b && b.dataset.key); });
  };
  const hit = (x) => { const t = q.trim().toLowerCase(); return !t || (x.t + ' ' + x.blocks.map((b) => (b.v || '') + ' ' + (b.n || '') + ' ' + (b.items || []).map((i) => i.t).join(' ')).join(' ')).toLowerCase().includes(t); };
  function drawBoard() {
    if (!board) return;
    const act = document.activeElement, fid = act && board.contains(act) ? act.id : '', old = window.gwMotion && gwMotion.rects ? gwMotion.rects(board, '.gw-vh-card') : null, tops = [...board.querySelectorAll('.gw-vh-list')].map((e) => e.scrollTop);
    const cols = mk('div', 'gw-vh-cols');
    ST.slice(0, 3).forEach(([id, n, hint]) => {
      const c = mk('section', 'gw-vh-col ' + id), l = L.filter((x) => x.st === id && hit(x)), h = mk('div', 'gw-vh-colh'), list = mk('div', 'gw-vh-list');
      c.setAttribute('aria-label', n);
      h.append(mk('h3', null, n), mk('span', 'lbl', String(l.length)));
      l.forEach((x) => list.append(card(x)));
      if (!l.length) list.append(mk('p', 'gw-vh-leer', q ? 'Nichts gefunden.' : hint + '.'));
      const add = mk('input', 'gw-vh-add'); add.type = 'text'; add.maxLength = 120; add.placeholder = '+ Vorhaben'; add.id = 'gw-vh-add-' + id; add.setAttribute('aria-label', 'Neues Vorhaben in „' + n + '“');
      add.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && add.value.trim()) { const x = create(add.value.trim(), id); add.value = ''; if (x) { sel = x.id; save(); redraw(); const f = document.getElementById('gw-vh-add-' + id); if (f) f.focus(); } } if (ev.key === 'Escape') add.value = ''; });
      c.append(h, list, add); dropZone(c, id); cols.append(c);
    });
    const done = L.filter((x) => x.st === 'fertig' && hit(x)).sort((a, b) => b.done - a.done), d = mk('section', 'gw-vh-done'), t = button('gw-vh-doneh', '', () => { showDone = !showDone; save(); drawBoard(); }, 'gw-vh-fertig');
    d.setAttribute('aria-label', 'Fertig');
    t.setAttribute('aria-expanded', String(showDone)); t.append(mk('b', null, 'Fertig'), mk('span', 'lbl', done.length ? String(done.length) : 'Hierher ziehen, wenn etwas geschafft ist')); d.append(t);
    if (showDone && done.length) { const l = mk('div', 'gw-vh-donel'); done.forEach((x) => { const c = card(x); if (x.done) c.append(mk('small', 'lbl', new Date(x.done).toLocaleDateString('de-AT', {day: 'numeric', month: 'long'}))); l.append(c); }); d.append(l); }
    dropZone(d, 'fertig');
    board.replaceChildren(cols, d);
    [...board.querySelectorAll('.gw-vh-list')].forEach((e, i) => { e.scrollTop = tops[i] || 0; });
    if (old && old.size) gwMotion.flip(board, '.gw-vh-card', old);
    const f = fid && document.getElementById(fid); if (f) f.focus({preventScroll: true});
  }

  // ---------- Rechte Seite: ein Vorhaben ----------
  const grow = (t) => { t.style.height = 'auto'; t.style.height = Math.max(44, t.scrollHeight + 2) + 'px'; };
  const frame = (x, b, title, ...acts) => {
    const s = mk('section', 'gw-vh-b k-' + b.k), h = mk('div', 'gw-vh-bh'); s.dataset.b = b.id;
    const i = x.blocks.indexOf(b), mv = (d) => { x.blocks.splice(i, 1); x.blocks.splice(i + d, 0, b); save(); redraw(); };
    h.append(title, ...acts);
    if (i > 0) { const u = button('gw-vh-ic', '↑', () => mv(-1)); u.setAttribute('aria-label', 'Nach oben'); u.title = 'Nach oben'; h.append(u); }
    h.append(xbtn('Entfernen', () => { const k = x.blocks.indexOf(b); x.blocks.splice(k, 1); save(); redraw(); undo('Entfernt.', () => { x.blocks.splice(k, 0, b); save(); redraw(); }); }));
    s.append(h); return s;
  };
  // Hinweis mit „Rückgängig“ unten in der rechten Seite
  let ut = 0;
  const undo = (t, fn) => { if (!root) return; const o = root.querySelector('.gw-vh-undo'); if (o) o.remove(); const e = mk('div', 'gw-vh-undo', t + ' '); e.setAttribute('role', 'status'); e.append(small('Rückgängig', () => { e.remove(); fn(); }, 'gw-vh-undo')); root.append(e); clearTimeout(ut); ut = setTimeout(() => e.remove(), 8000); };
  const built = (b, txt) => { const l = mk('label', 'gw-check'), c = mk('input'); c.type = 'checkbox'; c.checked = b.d; c.id = 'gw-vh-d-' + b.id; c.addEventListener('change', () => { b.d = c.checked; save(); redraw(); }); l.append(c, txt); return l; };
  const V = {
    text: (x, b) => {
      const s = frame(x, b, mk('h4', null, 'Text')), t = mk('textarea'); t.value = b.v; t.id = 'gw-vh-t-' + b.id; t.placeholder = 'Notizen, Koordinaten, Überlegungen …'; t.setAttribute('aria-label', 'Text');
      t.addEventListener('input', () => { b.v = t.value; grow(t); save(); drawBoard(); }); requestAnimationFrame(() => grow(t));
      s.append(t); return s;
    },
    liste: (x, b) => {
      const n = mk('input', 'gw-vh-name'); n.type = 'text'; n.value = b.n; n.maxLength = 80; n.placeholder = 'Liste'; n.setAttribute('aria-label', 'Name der Liste'); n.addEventListener('input', () => { b.n = n.value; save(); });
      const s = frame(x, b, n), ul = mk('ul');
      b.items.forEach((i) => {
        const li = mk('li', i.d ? 'd' : null), c = mk('input'), t = mk('input', 'gw-vh-it'); c.type = 'checkbox'; c.checked = i.d; c.id = 'gw-vh-i-' + i.id; c.setAttribute('aria-label', i.t + ' erledigt');
        c.addEventListener('change', () => { i.d = c.checked; save(); redraw(); });
        t.type = 'text'; t.value = i.t; t.maxLength = 500; t.title = i.t; t.setAttribute('aria-label', 'Punkt'); t.addEventListener('input', () => { if (t.value.trim()) { i.t = t.value; save(); } }); t.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { const a = document.getElementById('gw-vh-n-' + b.id); if (a) a.focus(); } });
        t.addEventListener('blur', () => { if (!t.value.trim()) t.value = i.t; });
        li.append(c, t, xbtn('Punkt löschen', () => { b.items.splice(b.items.indexOf(i), 1); save(); redraw(); })); ul.append(li);
      });
      const a = mk('input', 'gw-vh-new'); a.type = 'text'; a.id = 'gw-vh-n-' + b.id; a.maxLength = 500; a.placeholder = 'Neuer Punkt, Enter'; a.setAttribute('aria-label', 'Neuer Punkt');
      const add = (lines) => { lines.map((v) => v.replace(/^\s*(?:[-*•]|\d+[.)]|\[[ x]?\])\s+/i, '').trim()).filter(Boolean).forEach((v) => b.items.push({id: uid(), t: v.slice(0, 500), d: false})); save(); redraw(); const f = document.getElementById('gw-vh-n-' + b.id); if (f) f.focus(); };
      a.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && a.value.trim()) add([a.value]); });
      // mehrere Zeilen einfügen ergibt mehrere Punkte
      a.addEventListener('paste', (ev) => { const v = ev.clipboardData.getData('text'); if (/\n/.test(v.trim())) { ev.preventDefault(); add(v.split(/\r?\n/)); } });
      s.append(ul, a); return s;
    },
    plan: (x, b) => {
      const s = frame(x, b, mk('h4', null, 'Produktionsplan')), rows = rowsOf(b.p), t = rows && rows.find((r) => r.kind === 'total'), outs = outsOf(rows), top = mk('div', 'gw-vh-pl'), d = mk('div');
      if (outs[0]) top.append(glyph(outs[0].itemId, outs[0].item));
      d.append(mk('b', null, b.n)); if (outs.length) d.append(mk('span', null, outs.map((o) => fmt(o.rate) + unitOf(o.liquid) + ' ' + o.item + '/min').join(' + ')));
      d.append(mk('span', 'lbl', t ? fmt(t.machines) + ' Maschinen · ' + mwTxt(t.mw) : 'Kann gerade nicht berechnet werden.')); top.append(d);
      const a = mk('div', 'gw-pk-acts');
      a.append(small('Im Planer öffnen', () => { back = {x: x.id, b: b.id}; window.gwPU.openPlan(Object.assign({}, b.p)); window.gwPU.gotoPlanner(); }, 'gw-vh-o-' + b.id));
      if (rows) a.append(small('Schritte als Liste', () => {
        const items = rows.filter((r) => r.kind === 'step').sort((p, r) => r.level - p.level).map((r) => ({t: r.machines + '× ' + r.machine + ' für ' + r.item}));
        const n = normBlock({k: 'liste', n: 'Bauen: ' + b.n, items}); x.blocks.splice(x.blocks.indexOf(b) + 1, 0, n); save(); redraw();
      }, 'gw-vh-s-' + b.id));
      s.append(top, built(b, 'Gebaut'), a); return s;
    },
    strom: (x, b) => {
      const s = frame(x, b, mk('h4', null, 'Stromplan')), d = mk('div', 'gw-vh-pl'), i = mk('div'); i.append(mk('b', null, b.n)); if (b.r) i.append(mk('span', null, b.r)); d.append(i);
      const a = mk('div', 'gw-pk-acts'); a.append(small('Im Stromplaner öffnen', () => { gwStromTab.open(b.s); gwNav.show('stromplaner'); }, 'gw-vh-o-' + b.id));
      s.append(d, built(b, 'Gebaut'), a); return s;
    }
  };
  let back = null;   // zuletzt aus einem Vorhaben geöffneter Plan: „Speichern“ im Planer schlägt es zuerst vor

  const suggest = () => {
    const out = [], P = dash.data('power');
    if (P.status === 'ok') { const o = P.data.filter((p) => p.off), n = o.reduce((a, p) => a + p.off, 0); if (n) out.push([fmt(n) + ' Kraftwerke anschließen', o.map((p) => fmt(p.off) + '× ' + p.name + ' (' + mwTxt(p.offMW) + ')').join(', ') + ' haben keine Stromleitung.']); }
    (window.gwRisks ? gwRisks() : []).filter((r) => r.lvl !== 'info').slice(0, 5).forEach((r) => out.push([r.title, r.text]));
    return out.filter(([t]) => !L.some((x) => x.t === t));
  };
  function drawSide() {
    if (!side) return;
    const act = document.activeElement, fid = act && side.contains(act) ? act.id : '', y = side.scrollTop, x = get(sel), same = side.dataset.x === String(sel);
    side.dataset.x = String(sel);
    root.classList.toggle('offen', !!x);
    side.replaceChildren();
    if (!x) {
      side.append(mk('h3', null, L.length ? 'Kein Vorhaben gewählt' : 'So geht es los'), mk('p', 'note', L.length ? 'Klickt links eines an. Karten lassen sich zwischen den Spalten ziehen.' : 'Schreibt links in eine Spalte, was ihr vorhabt, und drückt Enter. Jedes Vorhaben kann Texte, Listen, Produktionspläne und Strompläne enthalten.'));
      const s = suggest();
      if (s.length) { const b = mk('section', 'gw-vh-sug'); b.append(mk('h4', null, 'Vorschläge aus eurem Spielstand')); s.forEach(([t, txt]) => { const r = mk('div'), d = mk('div'); d.append(mk('b', null, t), mk('span', 'lbl', txt)); r.append(d, small('Übernehmen', () => { const n = create(t, 'dann', [{k: 'text', v: txt}]); if (n) redraw(); })); b.append(r); }); side.append(b); }
      return;
    }
    const top = mk('div', 'gw-vh-top'), ti = mk('input', 'gw-vh-titel'); ti.type = 'text'; ti.value = x.t; ti.maxLength = 120; ti.id = 'gw-vh-titel'; ti.setAttribute('aria-label', 'Titel');
    ti.addEventListener('input', () => { if (ti.value.trim()) { x.t = ti.value; save(); drawBoard(); } }); ti.addEventListener('blur', () => { if (!ti.value.trim()) ti.value = x.t; });
    top.append(ti, xbtn('Schließen', () => { const c = document.getElementById('gw-vh-c-' + x.id); sel = ''; save(); redraw(); if (c) { const n = document.getElementById(c.id); if (n) n.focus(); } }));
    const seg = mk('div', 'gw-seg'); seg.setAttribute('role', 'radiogroup'); seg.setAttribute('aria-label', 'Wann');
    ST.forEach(([v, n]) => { const l = mk('label'), i = mk('input'); i.type = 'radio'; i.name = 'gw-vh-st'; i.value = v; i.id = 'gw-vh-st-' + v; i.checked = x.st === v; i.addEventListener('change', () => place(x.id, v)); l.append(i, mk('span', null, n)); seg.append(l); });
    const row = mk('div', 'gw-vh-row'), se = mk('select', 'dash-select'), col = L.filter((z) => z.st === x.st), pos = col.indexOf(x); se.id = 'gw-vh-nach'; se.setAttribute('aria-label', 'Erst nach');
    se.append(new Option('nichts', '')); L.filter((z) => z.id !== x.id && (z.st !== 'fertig' || z.id === x.after) && !loops(x, z.id)).forEach((z) => se.append(new Option(z.t, z.id))); se.value = get(x.after) ? x.after : '';
    se.addEventListener('change', () => { x.after = se.value; save(); redraw(); });
    const lab = mk('label', 'gw-vh-f', 'Erst nach '); lab.append(se); row.append(lab);
    if (x.st !== 'fertig' && col.length > 1) { const u = small('↑ Früher', () => nudge(x, -1), 'gw-vh-up'), d = small('↓ Später', () => nudge(x, 1), 'gw-vh-down'); u.disabled = pos === 0; d.disabled = pos === col.length - 1; row.append(u, d); }
    side.append(top, seg, row);
    const w = blocked(x); if (w) side.append(mk('p', 'gw-vh-wait', 'Wartet auf „' + w.t + '“ (' + stName(w.st) + ')'));
    x.blocks.forEach((b) => side.append(V[b.k](x, b)));
    const add = mk('div', 'gw-vh-plus'), then = (b, f) => { redraw(); const e = document.getElementById(f + b.id); if (e) { e.focus(); e.scrollIntoView({block: 'nearest'}); } };
    const pb = button('gw-btn', '+ Produktionsplan', () => {
      const l = G.list(), cur = nowPlan(), o = outsOf(rowsOf(cur.p)).map((r) => fmt(r.rate) + ' ' + r.item).join(' + '), put = (b) => then(addBlock(x, b), 'gw-vh-o-');
      menu(pb, ['Gerade im Planer', [cur.n, o, () => put(cur)]].concat(l.length ? ['Gespeicherte Projekte'].concat(l.map((p) => [p.name, {idee: 'Idee', geplant: 'Geplant', gebaut: 'Gebaut'}[p.st] || '', () => put(planBlock(p.name, p.params))])) : [], ['Neu', ['Neuen Plan rechnen', 'im Planer, dort „Ins Vorhaben“', () => window.gwPU.gotoPlanner()]]));
    }, 'gw-vh-plus-plan');
    const sb = button('gw-btn', '+ Stromplan', () => { const c = gwStromTab.get(); menu(sb, ['Gerade im Stromplaner', [c.n, c.r, () => then(addBlock(x, Object.assign({k: 'strom'}, c)), 'gw-vh-o-')], 'Neu', ['Neuen Stromplan rechnen', 'im Stromplaner, dort „Ins Vorhaben“', () => gwNav.show('stromplaner')]]); }, 'gw-vh-plus-strom');
    [pb, sb].forEach((b) => { b.setAttribute('aria-haspopup', 'menu'); b.setAttribute('aria-expanded', 'false'); });
    add.append(button('gw-btn', '+ Text', () => then(addBlock(x, {k: 'text', v: ''}), 'gw-vh-t-'), 'gw-vh-plus-text'), button('gw-btn', '+ Liste', () => then(addBlock(x, {k: 'liste', n: '', items: []}), 'gw-vh-n-'), 'gw-vh-plus-liste'), pb, sb);
    const foot = mk('div', 'gw-vh-foot');
    foot.append(small('Vorhaben löschen', () => { const i = L.indexOf(x), dep = L.filter((z) => z.after === x.id); L.splice(i, 1); dep.forEach((z) => { z.after = ''; }); sel = ''; save(); redraw(); undo('„' + x.t + '“ gelöscht.', () => { L.splice(i, 0, x); dep.forEach((z) => { z.after = x.id; }); sel = x.id; save(); redraw(); }); }, 'gw-vh-del'));
    side.append(add, foot);
    side.scrollTop = same ? y : 0;
    const f = fid && document.getElementById(fid); if (f) f.focus({preventScroll: true});
  }

  // ---------- Kopf ----------
  const download = () => { const a = mk('a'), u = URL.createObjectURL(new Blob([JSON.stringify({kind: 'satistracker-vorhaben', version: 1, items: L}, null, 1)], {type: 'application/json'})); a.href = u; a.download = 'satistracker-vorhaben.json'; a.click(); setTimeout(() => URL.revokeObjectURL(u), 1000); };
  const readFile = async (f) => {
    try {
      if (f.size > 4e6) throw new Error('Die Datei ist zu groß.');
      let o; try { o = JSON.parse(await f.text()); } catch (e) { throw new Error('Das ist keine Datei mit Vorhaben.'); }
      if (!o || o.kind !== 'satistracker-vorhaben') throw new Error('Das ist keine Datei mit Vorhaben.');
      // gleiche Kennung ersetzt, neue kommen dazu
      const l = normAll(o.items); let n = 0, r = 0;
      l.forEach((x) => { const i = L.findIndex((y) => y.id === x.id); if (i >= 0) { L[i] = x; r++; } else if (L.length < MAX) { L.push(x); n++; } });
      save(); redraw(); toast(n + ' neu, ' + r + ' aktualisiert.');
    } catch (e) { toast(e.message); }
  };
  const head = () => {
    const h = mk('div', 'gw-vh-head'), s = mk('input', 'dash-select'), f = mk('input'); s.type = 'search'; s.id = 'gw-vh-q'; s.placeholder = 'Suchen'; s.value = q; s.setAttribute('aria-label', 'Vorhaben durchsuchen'); s.addEventListener('input', () => { q = s.value; drawBoard(); });
    f.type = 'file'; f.accept = '.json,application/json'; f.hidden = true; f.id = 'gw-vh-file'; f.addEventListener('change', () => { const x = f.files[0]; f.value = ''; if (x) readFile(x); });
    h.append(s, button('gw-btn', 'Als Datei sichern', () => { if (L.length) download(); else toast('Es gibt noch keine Vorhaben.'); }, 'gw-vh-export'), button('gw-btn', 'Datei laden', () => f.click(), 'gw-vh-import'), f,
      window.gwNote('Gespeichert auf diesem Gerät.', 'Die Vorhaben liegen nur hier, nicht im Spielstand und nicht online. Zum Teilen mit Mitspielern: „Als Datei sichern“ und dort „Datei laden“. Gleiche Vorhaben werden dabei ersetzt, neue kommen dazu.', 'Speichern und teilen'));
    return h;
  };
  dash.draw('vorhaben', (el) => {
    if (dash.data('recipes').status !== 'ok' || dash.data('items').status !== 'ok') return;
    el.classList.remove('dash-skeleton');
    if (!root || !el.contains(root)) { root = mk('div', 'gw-vh'); board = mk('div', 'gw-vh-board'); side = mk('aside', 'gw-vh-side'); side.setAttribute('aria-label', 'Vorhaben im Detail'); const b = mk('div', 'gw-vh-body'); b.append(board, side); root.append(head(), b); el.replaceChildren(root); }
    root.classList.toggle('schmal', el.clientWidth > 0 && el.clientWidth < 900);
    const r = root.getBoundingClientRect(); if (r.width) root.style.setProperty('--vh-h', Math.max(520, Math.floor(innerHeight - gwRand() - 46 - r.top - scrollY)) + 'px');
    redraw();
  });
  let rt = 0; window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => dash.draw('vorhaben'), 150); });

  // ---------- „Ins Vorhaben“ in Produktionsplaner und Stromplaner ----------
  const into = (make, id) => {
    const b = button('gw-btn', 'Ins Vorhaben', () => {
      const c = make(), go = (x, t) => { sel = x.id; save(); dash.draw('vorhaben'); toast(t); };
      const l = L.filter((x) => x.st !== 'fertig').sort((p, r) => (back && r.id === back.x) - (back && p.id === back.x) || ST.findIndex((s) => s[0] === p.st) - ST.findIndex((s) => s[0] === r.st));
      const rows = [], src = c.k === 'plan' && back && get(back.x), old = src && src.blocks.find((z) => z.id === back.b);
      if (old) rows.push('Geöffnet aus „' + src.t + '“', ['Änderungen dort speichern', 'ersetzt „' + old.n + '“', () => { old.p = gwPlans.clean(c.p); if (c.n) old.n = c.n; go(src, 'In „' + src.t + '“ gespeichert.'); }]);
      rows.push('Neu', ['Neues Vorhaben', c.n, () => { const x = create(c.n, 'dann', [c]); if (x) go(x, 'Vorhaben „' + x.t + '“ angelegt.'); }]);
      if (l.length) rows.push('Hinzufügen zu', ...l.map((x) => [x.t, stName(x.st), () => { addBlock(x, c); go(x, 'Zu „' + x.t + '“ hinzugefügt.'); }]));
      menu(b, rows);
    }, id);
    b.setAttribute('aria-haspopup', 'menu'); b.setAttribute('aria-expanded', 'false');
    return b;
  };
  window.gwVorhaben = {planButton: () => into(nowPlan, 'gw-vh-ausplan'), stromButton: () => into(() => Object.assign({k: 'strom'}, gwStromTab.get()), 'gw-vh-ausstrom'), list: () => JSON.parse(JSON.stringify(L))};
  dash.draw('planprojekt'); dash.draw('stromplan');
})();
