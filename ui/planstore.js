// Pläne speichern („Meine Pläne“) und teilen: Plan-Code, Link, Datei, Text. Ablage im Browser-/WebView-Speicher (localStorage).
// Gespeichert werden genau die plan*-Parameter des Planers (PKEYS in planui.js), sonst nichts.
(function () {
  if (!window.dash || !window.gwPU) return;
  const KEY = 'gw-plans-v1';
  const PREFIX = 'ST1:';
  const MAX_CODE = 20000, MAX_FILE = 2000000, MAX_PLANS = 200, MAX_NAME = 60;
  const PKEYS = ['planItem', 'planRate', 'planPick', 'planLocked', 'planMode', 'planInputs', 'planOC', 'planClock', 'planEven', 'planSloop', 'planSplit', 'planMore', 'planByp', 'planStep'];
  const DEFAULTS = {planItem: 'Desc_ComputerSuper_C', planRate: 2, planPick: [], planLocked: false, planMode: 'target', planInputs: [],
    planOC: false, planClock: 100, planEven: false, planSloop: 'none', planSplit: 'auto', planMore: [], planByp: false, planStep: []};
  const {mk, fmt, mwTxt} = window.gwPU;
  const web = () => document.documentElement.classList.contains('gw-web');

  // Hash der Seite gleich merken: nav.js ersetzt ihn beim Start.
  const startHash = (() => { try { return decodeURIComponent(location.hash || ''); } catch (e) { return ''; } })();

  // ---------- Prüfen ----------
  const ID = /^[A-Za-z0-9_]{1,100}$/;
  const PAIR = /^[A-Za-z0-9_]{1,100}=\d{1,9}(\.\d{1,6})?$/;
  const list = (v, re, max) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string' && re.test(x)).slice(0, max) : []);
  // Nur bekannte Parameter mit gültigen Werten; alles andere fällt weg oder wird zum Standard.
  const clean = (raw) => {
    const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    const rate = Number(r.planRate), clock = Number(r.planClock);
    return {
      planItem: typeof r.planItem === 'string' && ID.test(r.planItem) ? r.planItem : DEFAULTS.planItem,
      planRate: Number.isFinite(rate) && rate > 0 && rate <= 1e6 ? rate : DEFAULTS.planRate,
      planPick: list(r.planPick, /^[A-Za-z0-9_]{1,100}=[A-Za-z0-9_]{1,100}$/, 200),
      planLocked: r.planLocked === true,
      planMode: r.planMode === 'input' ? 'input' : 'target',
      planInputs: list(r.planInputs, PAIR, 100),
      planOC: r.planOC === true,
      planClock: Number.isFinite(clock) && clock >= 1 && clock <= 250 ? clock : 100,
      planEven: r.planEven === true,
      planSloop: ['last', 'all'].includes(r.planSloop) ? r.planSloop : 'none',
      planSplit: ['even', 'fill'].includes(r.planSplit) ? r.planSplit : 'auto',
      planMore: list(r.planMore, PAIR, 100),
      planByp: r.planByp === true,
      planStep: list(r.planStep, /^[A-Za-z0-9_]{1,100}=(?=[cnks])(?:c\d{1,3}(?:\.\d{1,4})?|n\d{1,5}|k\d{1,5})?(?:s[0-4])?$/, 200)
    };
  };
  const cleanName = (n, alt) => {
    const s = typeof n === 'string' ? n.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME) : '';
    return s || alt || 'Plan';
  };
  const current = () => {
    const p = dash.params(), o = {};
    PKEYS.forEach((k) => { o[k] = p[k] !== undefined ? p[k] : DEFAULTS[k]; });
    return clean(o);
  };
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  // ---------- Code ----------
  const b64 = (s) => {
    const bytes = new TextEncoder().encode(s);
    let bin = '';
    bytes.forEach((b) => { bin += String.fromCharCode(b); });
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  };
  const unb64 = (s) => {
    const t = s.replace(/-/g, '+').replace(/_/g, '/');
    const bin = atob(t + '==='.slice((t.length + 3) % 4));
    return new TextDecoder('utf-8', {fatal: true}).decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
  };
  const encode = (name, params) => PREFIX + b64(JSON.stringify({n: cleanName(name), p: params}));
  // Gibt {name, params} zurück oder wirft einen Fehler mit deutschem Text. Auch ein ganzer Link wird erkannt.
  const decode = (text) => {
    const t = String(text || '').trim();
    if (!t) throw new Error('Nichts eingefügt.');
    if (t.length > MAX_CODE * 2) throw new Error('Der Code ist zu lang.');
    const m = t.match(/ST1:([A-Za-z0-9_-]+)/);
    if (!m) throw new Error('Das ist kein Plan-Code (er beginnt mit ST1:).');
    if (m[1].length > MAX_CODE) throw new Error('Der Code ist zu lang.');
    let o;
    try { o = JSON.parse(unb64(m[1])); } catch (e) { throw new Error('Der Code ist beschädigt oder unvollständig.'); }
    if (!o || typeof o !== 'object' || !o.p || typeof o.p !== 'object') throw new Error('Der Code enthält keinen Plan.');
    return {name: cleanName(o.n, 'Geteilter Plan'), params: clean(o.p)};
  };
  const linkFor = (code) => location.href.replace(/#.*$/, '') + '#plan=' + code;

  // ---------- Ablage ----------
  // Status als Projekt: nur „geplant“ zählt im Gesamtbedarf. „gebaut“ steckt schon in der Warenbilanz des Spielstands.
  const STATUS = ['idee', 'geplant', 'gebaut'], OKEY = 'gw-projekt-offen-v1';
  let plans = [], openId = null;
  try { openId = localStorage.getItem(OKEY) || null; } catch (e) { /* egal */ }
  const setOpen = (id) => { openId = id || null; try { if (openId) localStorage.setItem(OKEY, openId); else localStorage.removeItem(OKEY); } catch (e) { /* egal */ } };
  const load = () => {
    try {
      const a = JSON.parse(localStorage.getItem(KEY) || '[]');
      plans = (Array.isArray(a) ? a : []).filter((x) => x && typeof x.id === 'string').slice(0, MAX_PLANS)
        .map((x) => ({id: String(x.id).slice(0, 40), name: cleanName(x.name), t: Number(x.t) || 0, st: STATUS.includes(x.st) ? x.st : 'idee', params: clean(x.params)}));
    } catch (e) { plans = []; }
  };
  let failed = false;
  const store = () => {
    try { localStorage.setItem(KEY, JSON.stringify(plans)); failed = false; } catch (e) { failed = true; }
    return !failed;
  };
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const uniqueName = (n) => {
    const names = new Set(plans.map((p) => p.name));
    if (!names.has(n)) return n;
    for (let i = 2; i < 1000; i++) { const c = cleanName(n.slice(0, MAX_NAME - 6) + ' (' + i + ')'); if (!names.has(c)) return c; }
    return n;
  };
  const addPlan = (name, params, st) => {
    if (plans.length >= MAX_PLANS) throw new Error('Zu viele Pläne (höchstens ' + MAX_PLANS + ').');
    const p = {id: newId(), name: uniqueName(cleanName(name)), t: Date.now(), st: STATUS.includes(st) ? st : 'idee', params: clean(params)};
    plans.unshift(p);
    return p;
  };

  // ---------- Berechnen ----------
  const rowsFor = (params) => {
    const rc = dash.data('recipes'), it = dash.data('items');
    if (rc.status !== 'ok' || it.status !== 'ok') return null;
    try { return window.gwPlan(rc.data, it.data, params); } catch (e) { return null; }
  };
  const info = (params) => {
    const rows = rowsFor(params);
    if (!rows) return '';
    const t = rows.find((r) => r.kind === 'total'), outs = rows.filter((r) => r.kind === 'out');
    if (!t || !outs.length) return '';
    const o = outs[0];
    const parts = [o.item + (outs.length > 1 ? ' + ' + (outs.length - 1) : '')];
    parts.push(t.mode === 'input' ? 'Maximum ' + fmt(o.rate) + '/min' : fmt(o.rate) + '/min');
    parts.push(fmt(t.machines) + ' Maschinen', mwTxt(t.mw));
    return parts.join(' · ');
  };
  // Alternativrezepte des Plans, die der eigene Spielstand noch nicht freigeschaltet hat
  const lockedRecipes = (params) => {
    const rc = dash.data('recipes');
    if (rc.status !== 'ok') return [];
    const byId = new Map(rc.data.map((r) => [r.id, r]));
    const out = [];
    (params.planPick || []).forEach((s) => {
      const r = byId.get(String(s).split('=')[1]);
      if (r && !r.unlocked) out.push(r.name);
    });
    return out;
  };
  const textFor = (name, params) => {
    const rows = rowsFor(params);
    if (!rows) return null;
    const t = rows.find((r) => r.kind === 'total'), outs = rows.filter((r) => r.kind === 'out');
    if (!t || !outs.length) return null;
    const L = [];
    L.push(name + ' – ' + outs.map((o) => fmt(o.rate) + '/min ' + o.item).join(' + '));
    L.push(fmt(t.machines) + ' Maschinen, ' + mwTxt(t.mw) + (t.sloops ? ', ' + fmt(t.sloops) + ' Somersloops' : '')
      + (params.planOC ? ', Takt ' + fmt(params.planClock) + ' %' : ''));
    L.push('', 'Bauliste:');
    rows.filter((r) => r.kind === 'step').sort((a, b) => b.level - a.level || a.item.localeCompare(b.item)).forEach((s) => {
      L.push('- ' + fmt(s.machines) + '× ' + s.machine + ': ' + s.item + ' ' + fmt(s.rate) + '/min (' + s.recipe + ')');
    });
    const raws = rows.filter((r) => r.kind === 'raw').sort((a, b) => b.rate - a.rate);
    if (raws.length) {
      L.push('', 'Eingänge:');
      raws.forEach((r) => L.push('- ' + r.item + ' ' + fmt(r.rate) + '/min' + (r.supplied ? ' (angeliefert)' : '')));
    }
    const byp = rows.filter((r) => r.kind === 'byp');
    if (byp.length) { L.push('', 'Nebenprodukte:'); byp.forEach((r) => L.push('- ' + r.item + ' ' + fmt(r.rate) + '/min')); }
    return L.join('\n');
  };

  // ---------- Zwischenablage, Datei ----------
  const copyText = async (text) => {
    try { if (navigator.clipboard && navigator.clipboard.writeText) { await navigator.clipboard.writeText(text); return true; } } catch (e) { /* Fallback */ }
    try {
      const ta = document.createElement('textarea');
      ta.value = text; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;left:-9999px;top:0';
      document.body.append(ta); ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return !!ok;
    } catch (e) { return false; }
  };
  const download = (name, text) => {
    const url = URL.createObjectURL(new Blob([text], {type: 'application/json'}));
    const a = document.createElement('a');
    a.href = url; a.download = name; a.hidden = true;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };
  const FILEKIND = 'satistracker-plaene';
  const parseFile = (text) => {
    if (text.length > MAX_FILE) throw new Error('Die Datei ist zu groß.');
    let o;
    try { o = JSON.parse(text); } catch (e) { throw new Error('Die Datei ist kein gültiges JSON.'); }
    if (!o || o.kind !== FILEKIND || !Array.isArray(o.plans)) throw new Error('Das ist keine Plan-Datei von SatisTracker.');
    return o.plans.slice(0, MAX_PLANS).filter((x) => x && typeof x === 'object' && x.params && typeof x.params === 'object')
      .map((x) => ({name: cleanName(x.name, 'Importierter Plan'), params: clean(x.params)}));
  };

  // ---------- Oberfläche ----------
  const host = document.querySelector('#planer .gw-planner');
  const anchor = document.getElementById('plan-plaene-slot');
  if (!host || !anchor) return;
  const box = document.createElement('details');
  box.className = 'gw-plangroup gw-pm';
  box.id = 'plan-plaene';
  const sum = mk('summary');
  const sumTxt = mk('span', 'gw-sumtxt', '—');
  sum.append(mk('span', null, 'Meine Pläne'), sumTxt, window.gwInfo('Speichert den Plan mit allen Einstellungen in diesem Browser oder dieser App. Mit Code, Link oder Datei gebt ihr Pläne an andere weiter. Fehlt dort ein Alternativrezept, wird das angezeigt.'));
  const body = mk('div', 'gw-pgbody');
  box.append(sum, body);
  anchor.append(box);

  const nameIn = mk('input', 'gw-pm-name');
  nameIn.type = 'text'; nameIn.maxLength = MAX_NAME; nameIn.placeholder = 'Name'; nameIn.setAttribute('aria-label', 'Planname');
  const btn = (txt, fn, cls) => { const b = mk('button', 'gw-btn' + (cls ? ' ' + cls : ''), txt); b.type = 'button'; b.addEventListener('click', fn); return b; };
  const status = mk('p', 'note gw-pm-status');
  status.setAttribute('role', 'status');
  let statusT = null;
  const say = (txt, bad) => {
    status.textContent = txt || '';
    status.classList.toggle('gw-pm-bad', !!bad);
    clearTimeout(statusT);
    if (txt && !bad) statusT = setTimeout(() => { status.textContent = ''; }, 6000);
  };
  const warn = mk('div', 'gw-pm-warn');
  warn.setAttribute('data-draw', 'planwarn');
  warn.setAttribute('data-source', 'plan recipes');
  warn.hidden = true;

  const defName = () => {
    const rows = rowsFor(current());
    const outs = rows ? rows.filter((r) => r.kind === 'out') : [];
    return outs.length ? outs[0].item + (outs.length > 1 ? ' + ' + (outs.length - 1) : '') : 'Plan';
  };
  const saveCurrent = () => {
    try {
      const p = addPlan(nameIn.value || defName(), current(), 'geplant');
      setOpen(p.id);
      if (!store()) say('Speichern ging nicht (Speicher voll oder gesperrt).', true);
      else say('„' + p.name + '“ gespeichert.');
      nameIn.value = '';
    } catch (e) { say(e.message, true); }
    render();
  };
  const copyOut = async (txt, okMsg) => {
    if (await copyText(txt)) say(okMsg);
    else { manual.hidden = false; manual.value = txt; manual.select(); say('Kopieren ging nicht. Der Text ist unten markiert, mit Strg+C kopieren.', true); }
  };
  const manual = mk('input', 'gw-pm-manual');
  manual.type = 'text'; manual.readOnly = true; manual.hidden = true; manual.setAttribute('aria-label', 'Zum Kopieren');
  const codeNow = () => encode(nameIn.value || defName(), current());

  // Plan öffnen: Standardwerte + Plan, der bisherige Plan bleibt über „zurück“ erreichbar
  const open = (params, name, id) => {
    const full = Object.assign({}, DEFAULTS, clean(params));
    window.gwPU.openPlan(full);
    setOpen(id);
    changed();
    window.gwPU.gotoPlanner();
    const miss = lockedRecipes(full);
    say('„' + name + '“ geöffnet.' + (miss.length ? ' Achtung: ' + miss.length + (miss.length === 1 ? ' Rezept ist' : ' Rezepte sind') + ' bei euch noch gesperrt.' : ''));
    dash.draw('planwarn');
  };

  // Einfügen
  const pasteIn = mk('input', 'gw-pm-paste');
  pasteIn.type = 'text'; pasteIn.placeholder = 'Plan-Code oder Link einfügen'; pasteIn.setAttribute('aria-label', 'Plan-Code einfügen');
  const openCode = (text) => {
    try {
      const d = decode(text);
      open(d.params, d.name);
      pasteIn.value = '';
      return true;
    } catch (e) { say(e.message, true); return false; }
  };
  pasteIn.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') openCode(pasteIn.value); });

  // Datei
  const fileIn = mk('input'); fileIn.type = 'file'; fileIn.accept = '.json,application/json'; fileIn.hidden = true;
  fileIn.setAttribute('aria-label', 'Plan-Datei wählen');
  fileIn.addEventListener('change', async () => {
    const f = fileIn.files && fileIn.files[0];
    fileIn.value = '';
    if (!f) return;
    try {
      if (f.size > MAX_FILE) throw new Error('Die Datei ist zu groß.');
      const got = parseFile(await f.text());
      if (!got.length) throw new Error('Die Datei enthält keine Pläne.');
      let n = 0;
      got.forEach((g) => { try { addPlan(g.name, g.params); n++; } catch (e) { /* voll */ } });
      store(); render();
      say(n + (n === 1 ? ' Plan' : ' Pläne') + ' importiert.' + (n < got.length ? ' Rest passte nicht mehr.' : ''));
    } catch (e) { say(e.message || 'Import fehlgeschlagen.', true); }
  });
  const selected = new Set();
  const exportFile = () => {
    const pick = plans.filter((p) => selected.has(p.id));
    const out = pick.length ? pick : plans;
    if (!out.length) { say('Keine gespeicherten Pläne zum Exportieren.', true); return; }
    download('satistracker-plaene.json', JSON.stringify({kind: FILEKIND, version: 1, plans: out.map((p) => ({name: p.name, params: p.params}))}, null, 1));
    say(out.length + (out.length === 1 ? ' Plan' : ' Pläne') + ' exportiert.');
  };

  const row1 = mk('div', 'gw-inrow');
  row1.append(nameIn, btn('Plan speichern', saveCurrent, 'gw-pm-save'));
  const row2 = mk('div', 'gw-inrow');
  row2.append(btn('Code kopieren', () => copyOut(codeNow(), 'Plan-Code kopiert.'), 'gw-pm-code'),
    btn('Link kopieren', () => copyOut(linkFor(codeNow()), 'Link kopiert.'), 'gw-pm-link gw-pm-webonly'),
    btn('Als Text kopieren', () => {
      const t = textFor(nameIn.value || defName(), current());
      if (t) copyOut(t, 'Bauliste kopiert.'); else say('Der Plan ist noch nicht berechnet.', true);
    }, 'gw-pm-text'));
  const row3 = mk('div', 'gw-inrow');
  row3.append(pasteIn, btn('Öffnen', () => openCode(pasteIn.value), 'gw-pm-openbtn'));
  const row4 = mk('div', 'gw-inrow');
  row4.append(btn('Exportieren (.json)', exportFile, 'gw-pm-export'), btn('Importieren …', () => fileIn.click(), 'gw-pm-import'), fileIn);
  const listBox = mk('div', 'gw-pm-list');
  body.append(row1, row2, row3, row4, manual, status, listBox);
  warn.className = 'gw-pm-warn';
  anchor.before(warn);

  const renameRow = (p, li) => {
    const inp = mk('input', 'gw-pm-name'); inp.type = 'text'; inp.value = p.name; inp.maxLength = MAX_NAME; inp.setAttribute('aria-label', 'Neuer Name');
    const done = () => { p.name = cleanName(inp.value, p.name); store(); render(); };
    inp.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') done(); if (ev.key === 'Escape') render(); });
    const head = li.querySelector('.gw-pm-head');
    head.replaceChildren(inp, btn('OK', done, 'gw-btn-s gw-pm-ok'));
    inp.focus(); inp.select();
  };
  const changed = () => { ver++; dash.setParams({}); dash.draw('projekte'); };
  let ver = 0;
  const render = () => {
    changed();
    sumTxt.textContent = plans.length ? plans.length + (plans.length === 1 ? ' Plan' : ' Pläne') : 'noch keine';
    if (!plans.length) { listBox.replaceChildren(mk('p', 'note', 'Noch keine gespeicherten Pläne.')); return; }
    const ul = mk('ul', 'gw-pm-ul');
    plans.forEach((p) => {
      const li = mk('li', 'gw-pm-item');
      const head = mk('div', 'gw-pm-head');
      const cb = mk('input'); cb.type = 'checkbox'; cb.checked = selected.has(p.id); cb.setAttribute('aria-label', 'Zum Exportieren wählen: ' + p.name);
      cb.addEventListener('change', () => { if (cb.checked) selected.add(p.id); else selected.delete(p.id); });
      const nm = mk('b', 'gw-pm-title', p.name);
      head.append(cb, nm);
      const inf = mk('div', 'gw-pm-info', ({geplant: 'Projekt, geplant · ', gebaut: 'Projekt, gebaut · '}[p.st] || '') + (info(p.params) || '—'));
      const acts = mk('div', 'gw-pm-acts');
      const del = btn('Löschen', () => {
        if (del.dataset.sure) { plans = plans.filter((x) => x.id !== p.id); selected.delete(p.id); store(); render(); say('Gelöscht.'); return; }
        del.dataset.sure = '1'; del.textContent = 'Wirklich löschen?';
        setTimeout(() => { if (del.isConnected) { delete del.dataset.sure; del.textContent = 'Löschen'; } }, 4000);
      }, 'gw-btn-s gw-pm-del');
      acts.append(btn('Öffnen', () => open(p.params, p.name, p.id), 'gw-btn-s gw-pm-open'),
        btn('Umbenennen', () => renameRow(p, li), 'gw-btn-s gw-pm-ren'),
        btn('Kopieren', () => {
          try { const c = addPlan(p.name + ' (Kopie)', p.params); store(); render(); say('Kopie „' + c.name + '“ angelegt.'); } catch (e) { say(e.message, true); }
        }, 'gw-btn-s gw-pm-dup'), del);
      li.append(head, inf, acts);
      const miss = lockedRecipes(p.params);
      if (miss.length) li.append(mk('div', 'gw-pm-info gw-pm-bad', 'Gesperrt bei euch: ' + miss.join(', ')));
      ul.append(li);
    });
    listBox.replaceChildren(ul);
  };

  // Warnung unter dem Planer: Alternativrezepte, die der eigene Spielstand noch nicht kennt
  dash.draw('planwarn', (el) => {
    const p = current();
    const miss = lockedRecipes(p);
    el.hidden = !miss.length || !!p.planLocked;
    el.replaceChildren();
    if (el.hidden) return;
    el.append(mk('b', null, miss.length === 1 ? 'Ein Rezept ist bei euch noch gesperrt: ' : miss.length + ' Rezepte sind bei euch noch gesperrt: '),
      document.createTextNode(miss.join(', ') + '. Der Plan nimmt dafür das Standardrezept. '));
    const b = btn('Gesperrte Rezepte trotzdem nutzen', () => { dash.setParams({planLocked: true}); document.querySelectorAll('.gw-plan-locked').forEach((c) => { c.checked = true; }); }, 'gw-btn-s');
    el.append(b);
  });

  // Link mit #plan=ST1:… beim Laden und bei späterem Wechsel des Hashs
  const fromHash = (h) => {
    const m = String(h || '').match(/plan=(ST1:[A-Za-z0-9_-]+)/);
    return m ? m[1] : null;
  };
  const applyHash = (h) => {
    const code = fromHash(h);
    if (!code) return false;
    box.open = true;
    return openCode(code);
  };

  load();
  render();
  dash.draw('planwarn');
  // Zeilen mit Kurzinfo brauchen die Daten: nach dem Laden einmal neu zeichnen
  let tries = 0;
  const wait = setInterval(() => {
    tries++;
    if (dash.data('recipes').status === 'ok' || tries > 100) { clearInterval(wait); render(); dash.draw('planwarn'); }
  }, 200);
  if (fromHash(startHash)) {
    const go = () => {
      const t0 = setInterval(() => {
        if (dash.data('recipes').status === 'ok' || ++tries > 200) { clearInterval(t0); applyHash(startHash); }
      }, 100);
    };
    if (document.readyState === 'complete') go(); else window.addEventListener('load', go);
  }
  window.addEventListener('hashchange', () => { if (fromHash(location.hash)) applyHash(location.hash); });

  // Schnittstelle für den Tab „Projekte“ und die Leiste im Planer
  const byId = (id) => plans.find((p) => p.id === id);
  window.gwProjekte = {
    list: () => plans.slice(), ver: () => ver, openId: () => (byId(openId) ? openId : null), rowsFor, current, defName, setOpen: (id) => { if (openId !== (id || null)) { setOpen(id); ver++; } },
    dirty: () => { const p = byId(openId); return !!p && !same(p.params, current()); },
    saveNew: (name) => { const p = addPlan(name || defName(), current(), 'geplant'); setOpen(p.id); const ok = store(); render(); return ok ? p : null; },
    saveOpen: () => { const p = byId(openId); if (!p) return null; p.params = current(); p.t = Date.now(); const ok = store(); render(); return ok ? p : null; },
    open: (id) => { const p = byId(id); if (p) open(p.params, p.name, id); },
    setStatus: (id, st) => { const p = byId(id); if (p && STATUS.includes(st)) { p.st = st; store(); render(); } },
    rename: (id, n) => { const p = byId(id); if (p) { p.name = cleanName(n, p.name); store(); render(); } },
    remove: (id) => { plans = plans.filter((p) => p.id !== id); selected.delete(id); if (openId === id) setOpen(null); store(); render(); },
    copy: (id) => { const p = byId(id); if (p) { addPlan(p.name + ' (Kopie)', p.params, 'idee'); store(); render(); } }
  };

  window.gwPlans = {encode, decode, clean, list: () => plans.slice(), textFor};
})();
