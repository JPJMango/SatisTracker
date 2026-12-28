// Laufzeit der Desktop-App: bildet die Dashboard-Schnittstelle (dash.*) nach, lädt Spielstände über Rust
// und zeichnet nur, was sichtbar ist. Versteckte Tabs und zugeklappte Bereiche werden beim Zeigen nachgeholt.
(function () {
  const TAURI = window.__TAURI__ || null;
  const invoke = TAURI ? TAURI.core.invoke : null;
  const PKEY = 'gw-params-v1';
  const DEFAULTS = {planItem: 'Desc_ComputerSuper_C', planRate: 2, planPick: [], planLocked: false, planMode: 'target', planInputs: [],
    planOC: false, planClock: 100, planEven: false, planSloop: 'none', planSplit: 'auto', planMore: [], planByp: false, planStep: []};

  let params = Object.assign({}, DEFAULTS);
  try { Object.assign(params, JSON.parse(localStorage.getItem(PKEY) || '{}')); } catch (e) { /* ohne gespeicherte Einstellungen */ }

  let datasets = null;     // {name: rows}
  let loadError = null;
  const draws = new Map(); // name -> fn | {mount, update, unmount}
  const calcs = new Map(); // id -> fn(...inputs)
  const calcInputs = new Map();
  let calcCache = new Map();
  const mades = new WeakMap();

  // Thema: data-theme am Wurzelelement geht vor der Systemeinstellung
  const dark = () => {
    const t = document.documentElement.dataset.theme;
    if (t === 'dark' || t === 'light') return t === 'dark';
    return !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
  };
  const LIGHT = ['#2a78b5', '#d0782f', '#3e9a62', '#b5465c', '#7d5fb2', '#9a7b2f', '#2f9aa0', '#c65f9a'];
  const DARK = ['#5aa6e0', '#e8984e', '#5cbf83', '#dc6f86', '#a68ade', '#c9a74e', '#4fc2c8', '#e384bd'];

  const status = () => (loadError ? 'error' : datasets ? 'ok' : 'loading');

  // Ist ein Element gerade zu sehen? Nicht in einem versteckten Tab (.gw-sec[hidden]) und nicht in einem zugeklappten
  // inneren details. Elemente außerhalb der Tabs (z. B. die unsichtbaren Sync-Elemente fürs Overlay) zählen immer als sichtbar.
  // Steht im Vollbild das eigene Dashboard (fenster.js), ruhen alle Tabs; sonst ruht das Dashboard.
  const hidden = (el) => !el.isConnected || !!el.closest('.gw-sec[hidden], .gw-fe[hidden], .gw-fe-an .gw-sec') || !!el.closest('details:not([open]) > :not(summary)');

  function runOne(name, el) {
    const d = draws.get(name);
    if (!d) return;
    if (hidden(el)) { el.dataset.gwStale = '1'; return; }
    delete el.dataset.gwStale;
    try {
      if (typeof d === 'function') d(el);
      else {
        if (!mades.has(el)) mades.set(el, d.mount ? d.mount(el) : {});
        d.update(el, mades.get(el));
      }
      if (window.gwMotion) window.gwMotion.after(el, name);
      if (window.gwDecorate) window.gwDecorate(el);
      labelCells(el);
      // Diagramme messen beim Zeichnen ihre Breite: bei Größenänderung neu zeichnen
      if (sizeObs) {
        if (typeof d === 'function' && el.querySelector('svg, canvas')) sizeObs.observe(el);
        else sizeObs.unobserve(el);
      }
    } catch (err) {
      console.error('Zeichnen fehlgeschlagen:', name, err);
    }
  }

  // Breite Tabellen werden in schmalen Fenstern zu Karten; dafür trägt jede Zelle ihre Spaltenüberschrift
  function labelCells(el) {
    const t = el.closest('table') || el.querySelector('table');
    if (!t || !/\bstack-/.test(t.className)) return;
    const heads = [...t.querySelectorAll('thead th')].map((th) => th.textContent.trim());
    t.querySelectorAll('tbody tr').forEach((tr) => {
      [...tr.children].forEach((td, i) => { if (heads[i] && td.dataset.label !== heads[i]) td.dataset.label = heads[i]; });
    });
  }

  // Fenster, Seitenleiste oder Navigation ändern die Breite: betroffene Diagramme einmal pro Bild neu zeichnen
  const widths = new WeakMap();
  let resized = null;
  const sizeObs = 'ResizeObserver' in window ? new ResizeObserver((entries) => {
    entries.forEach((e) => {
      const w = Math.round(e.contentRect.width);
      if (!w) return;   // ausgeblendet: letzte Breite behalten, sonst würde jedes Zeigen des Tabs neu zeichnen
      const old = widths.get(e.target);
      widths.set(e.target, w);
      if (old == null || Math.abs(old - w) < 3) return;
      if (!resized) {
        resized = new Set();
        requestAnimationFrame(() => {
          const els = resized;
          resized = null;
          els.forEach((el) => { if (el.isConnected) runOne(el.dataset.draw, el); });
        });
      }
      resized.add(e.target);
    });
  }) : null;
  function run(name) {
    document.querySelectorAll('[data-draw="' + name + '"]').forEach((el) => runOne(name, el));
  }
  function runWhere(pred) {
    document.querySelectorAll('[data-draw]').forEach((el) => { if (pred(el)) runOne(el.dataset.draw, el); });
  }
  const runAll = () => runWhere(() => true);

  // Mehrere Änderungen in einem Bild zusammenfassen
  let pending = null;
  function schedule(pred) {
    if (!pending) {
      pending = [];
      requestAnimationFrame(() => {
        const preds = pending;
        pending = null;
        runWhere((el) => preds.some((p) => p(el)));
      });
    }
    pending.push(pred);
  }
  const calcIds = () => Array.from(calcs.keys());
  const usesCalc = (el) => {
    const src = (el.dataset.source || '').split(/\s+/);
    return calcIds().some((id) => src.includes(id));
  };

  window.dash = {
    redraw: runAll,
    get colors() { return dark() ? DARK : LIGHT; },
    gen: 0,
    draw(name, fn) {
      if (fn) {
        draws.set(name, fn);
        if (datasets || loadError) run(name);
        else run(name); // Skelett zeigen
      } else run(name);
    },
    calc(id, o) {
      calcs.set(id, o.fn);
      calcInputs.set(id, o.inputs || []);
    },
    data(id) {
      if (calcs.has(id)) {
        if (status() !== 'ok') return {status: status(), data: null};
        if (!calcCache.has(id)) {
          try {
            calcCache.set(id, {status: 'ok', data: calcs.get(id)(...calcInputs.get(id).map((k) => datasets[k] || []))});
          } catch (err) {
            console.error('Berechnung fehlgeschlagen:', id, err);
            calcCache.set(id, {status: 'error', data: null});
          }
        }
        return calcCache.get(id);
      }
      if (status() !== 'ok') return {status: status(), data: null};
      return datasets[id] ? {status: 'ok', data: datasets[id]} : {status: 'error', data: null};
    },
    params: () => params,
    setParams(p) {
      params = Object.assign({}, params, p);
      try { localStorage.setItem(PKEY, JSON.stringify(params)); } catch (e) { /* egal */ }
      calcCache = new Map();
      schedule((el) => usesCalc(el) || !!el.closest('.gw-planner'));
    },
    resetParams() {
      params = Object.assign({}, DEFAULTS);
      try { localStorage.removeItem(PKEY); } catch (e) { /* egal */ }
      calcCache = new Map();
      schedule((el) => usesCalc(el) || !!el.closest('.gw-planner'));
    },
    // Ein einzelnes Element zeichnen, und alles in einem Bereich abmelden, bevor er entfernt wird
    one: (el) => runOne(el.dataset.draw, el),
    drop(root) {
      root.querySelectorAll('[data-draw]').forEach((el) => {
        if (sizeObs) sizeObs.unobserve(el);
        const d = draws.get(el.dataset.draw), m = mades.get(el);
        if (m && d && d.unmount) d.unmount(el, m);
        mades.delete(el);
      });
    },
    // Liegengebliebene Zeichnungen in einem Bereich (z. B. einem gerade gezeigten Tab) nachholen
    drawStale(root) {
      (root || document).querySelectorAll('[data-gw-stale]').forEach((el) => runOne(el.dataset.draw, el));
    }
  };

  // Aufgeklappt: liegengebliebene Zeichnungen nachholen
  document.addEventListener('toggle', (ev) => {
    const d = ev.target;
    if (!(d instanceof HTMLDetailsElement) || !d.open) return;
    d.querySelectorAll('[data-gw-stale]').forEach((el) => runOne(el.dataset.draw, el));
  }, true);
  // Hell/Dunkel gewechselt: Farben neu
  const themeChanged = () => { dash.gen++; runAll(); window.dispatchEvent(new Event('gw-theme')); };
  dash.recolor = themeChanged;   // stil.js: andere Farbwelt oder Schrift
  if (window.matchMedia) window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', themeChanged);
  new MutationObserver(themeChanged).observe(document.documentElement, {attributes: true, attributeFilter: ['data-theme']});

  // ---------- Spielstände ----------
  const $ = (id) => document.getElementById(id);
  const EXTRA = 'gw-extra-dirs';
  const LAST = 'gw-last-save';
  let current = null;
  let saves = [];

  const fmtDate = (ms) => new Date(ms).toLocaleString('de-AT', {day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit'});
  const hours = (s) => (s / 3600).toLocaleString('de-AT', {maximumFractionDigits: 1});
  const extraDirs = () => { try { return JSON.parse(localStorage.getItem(EXTRA) || '[]'); } catch (e) { return []; } };

  function toast(text) {
    const t = $('gw-toast');
    if (!t) return;
    t.textContent = text;
    t.hidden = false;
    clearTimeout(toast.t);
    toast.t = setTimeout(() => { t.hidden = true; }, 5000);
  }

  function fillPicker() {
    const sel = $('gw-save');
    if (!sel) return;
    sel.replaceChildren();
    const by = new Map();
    saves.forEach((s) => { if (!by.has(s.session)) by.set(s.session, []); by.get(s.session).push(s); });
    by.forEach((list, session) => {
      const og = document.createElement('optgroup');
      og.label = session || 'Ohne Namen';
      list.forEach((s) => og.append(new Option(s.name + ' · ' + fmtDate(s.modifiedMs) + ' · ' + hours(s.playSeconds) + ' h', s.path)));
      sel.append(og);
    });
    if (current && !saves.some((s) => s.path === current)) {
      // Browser-Version: statt des Dateinamens Welt, Zeitpunkt und Spielzeit
      const sv = datasets && datasets.__save && datasets.__save[0];
      sel.append(new Option(!invoke && sv ? sv.name + ' · ' + fmtDate(sv.savedMs) + ' · ' + hours(sv.playSeconds) + ' h' : current, current));
    }
    if (current) sel.value = current;
    sel.disabled = !saves.length && !current;
  }

  async function refreshList() {
    if (!invoke) return;
    try { saves = await invoke('list_saves', {extra: extraDirs()}); } catch (e) { saves = []; }
    fillPicker();
  }

  function setInfo(text, bad) {
    const i = $('gw-loadinfo');
    if (!i) return;
    i.textContent = text;
    i.classList.toggle('bad', !!bad);
  }

  // Nur der zuletzt angeforderte Spielstand zählt: Kommt ein langsamerer, früher angeforderter danach an, wird er verworfen
  // (z. B. von Hand gewählt, während ein Autosave noch eingelesen wird).
  let loadSeq = 0;
  async function load(path, why) {
    if (!path) return;
    const my = ++loadSeq;
    const first = !datasets;
    setInfo('lädt …');
    document.body.classList.add('gw-loading');
    const t0 = performance.now();
    try {
      let v;
      if (invoke) v = JSON.parse(await invoke('read_save', {path}));
      else v = await (await fetch(path)).json();
      if (my !== loadSeq) return;
      datasets = v.datasets;
      datasets.__save = [v.save];
      datasets.__game = [v.game || {kind: 'builtin', version: '1.0'}];
      loadError = null;
      current = path;
      try { localStorage.setItem(LAST, path); } catch (e) { /* egal */ }
      dash.gen++;
      calcCache = new Map();
      runAll();
      const s = v.save;
      setInfo('gespeichert ' + fmtDate(s.savedMs) + ' · eingelesen in ' + (Math.round(performance.now() - t0) / 1000).toLocaleString('de-AT') + ' s');
      if (why === 'auto') toast('Neuer Autosave geladen: ' + s.name);
      if (invoke) invoke('watch_save', {path}).catch(() => {});
    } catch (err) {
      if (my !== loadSeq) return;
      console.error(err);
      if (first) { loadError = String(err); runAll(); }
      setInfo('Fehler: ' + String(err), true);
    } finally {
      if (my === loadSeq) {
        document.body.classList.remove('gw-loading');
        fillPicker();
      }
    }
  }

  async function openDialog() {
    if (!TAURI || !TAURI.dialog) return;
    const path = await TAURI.dialog.open({multiple: false, directory: false, filters: [{name: 'Satisfactory-Spielstand', extensions: ['sav']}]});
    if (!path) return;
    const dir = String(path).replace(/[\\/][^\\/]*$/, '');
    const ex = extraDirs();
    if (!ex.includes(dir)) { ex.push(dir); try { localStorage.setItem(EXTRA, JSON.stringify(ex.slice(-8))); } catch (e) { /* egal */ } }
    await refreshList();
    load(String(path));
  }

  async function start() {
    const sel = $('gw-save');
    if (sel) sel.addEventListener('change', () => load(sel.value));
    const op = $('gw-open');
    if (op) op.addEventListener('click', openDialog);
    const rl = $('gw-reload');
    if (rl) rl.addEventListener('click', async () => { await refreshList(); load(current); });
    const fol = $('gw-follow');
    if (fol) {
      try { fol.checked = localStorage.getItem('gw-follow') !== '0'; } catch (e) { /* egal */ }
      fol.addEventListener('change', () => { try { localStorage.setItem('gw-follow', fol.checked ? '1' : '0'); } catch (e) { /* egal */ } });
    }
    runAll(); // Skelette
    if (!invoke) {
      document.documentElement.classList.add('gw-web');
      const dm = document.querySelector('meta[name="gw-data"]');
      load(window.GW_DEV_DATA || (dm && dm.content) || 'dev-data.json');
      return;
    }
    TAURI.event.listen('save-changed', async (ev) => {
      await refreshList();
      if (fol && !fol.checked) { toast('Neuer Autosave liegt bereit. Oben auswählen, um ihn zu laden.'); return; }
      load(ev.payload.path, 'auto');
    });
    await refreshList();
    let last = null;
    try { last = localStorage.getItem(LAST); } catch (e) { /* egal */ }
    const pick = (last && saves.find((s) => s.path === last)) ? last : (saves[0] && saves[0].path);
    if (pick) load(pick);
    else {
      loadError = 'Kein Spielstand gefunden';
      setInfo('Kein Spielstand gefunden. Mit „Datei öffnen…“ einen auswählen.', true);
      document.body.classList.add('gw-empty');
    }
  }
  window.gwStart = start;
  window.gwApp = {desktop: !!invoke, invoke, current: () => current, toast, reload: () => load(current)};
})();
