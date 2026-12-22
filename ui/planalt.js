// Planer: Rezepte wählen. Alle Schritte mit Alternativen auf einen Blick, je Rezept die Wirkung auf den ganzen Plan,
// dazu „automatisch wählen“ (probiert jede Wahl durch, bis sich nichts mehr verbessert).
(function () {
  const mk = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  };
  const KEY = 'gw-planalt-v1';
  const S = {open: true, locked: false};
  try { Object.assign(S, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { /* Standard */ }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* egal */ } };
  const PU = () => window.gwPU;
  const label = (o) => o.name.replace(/^Alt(ernate)?: /, '');
  const pickList = (p) => (p.planPick || []).map(String);
  const withPick = (list, item, id) => list.filter((s) => !s.startsWith(item + '=')).concat([item + '=' + id]);

  // Bewertung eines Plans: Rohstoffpunkte (seltene Erze zählen mehr), Maschinen, Strom, Ausgabe.
  // hand = Waren, die der Plan nicht herstellen kann und die niemand eingetragen hat (Holz, Kreis im Rezept). Sie haben keine
  // Rohstoffpunkte und wären sonst „gratis“; Rezepte, die mehr davon brauchen, gewinnen deshalb nie.
  function score(rows, wt) {
    const t = rows.find((k) => k.kind === 'total') || {};
    const raw = rows.filter((k) => k.kind === 'raw').reduce((a, k) => a + k.rate * (wt.get(k.itemId) || 0), 0);
    const hand = rows.filter((k) => k.kind === 'raw' && k.hand).reduce((a, k) => a + k.rate, 0);
    const locked = rows.filter((k) => k.kind === 'step' && k.locked).length;
    return {raw, machines: t.machines || 0, mw: t.mw || 0, out: t.rate || 0, hand, locked};
  }
  const ORDER = {raw: [['raw', 1], ['machines', 1], ['mw', 1]], machines: [['machines', 1], ['raw', 1], ['mw', 1]],
    mw: [['mw', 1], ['raw', 1], ['machines', 1]], out: [['out', -1], ['raw', 1], ['machines', 1]]};
  // Im Eingangsmodus zählen Maschinen und Strom je Ausgabe, sonst gewinnt einfach der Plan, der weniger herstellt.
  const better = (a0, b0, goal, inMode, allowLocked) => {
    if (!allowLocked && a0.locked > b0.locked) return false;   // eine freie Wahl kann weiter hinten ein gesperrtes Rezept brauchen
    if (inMode && !(a0.out > 1e-9)) return false;
    const per = (x) => (inMode && x.out > 1e-9 ? Object.assign({}, x, {raw: x.raw / x.out, machines: x.machines / x.out, mw: x.mw / x.out, hand: x.hand / x.out}) : x);
    const a = per(a0), b = per(b0);
    if (a.hand > b.hand + 1e-6 * Math.max(1, b.hand)) return false;
    for (const [k, s] of ORDER[goal]) {
      const d = (a[k] - b[k]) * s, tol = 1e-6 * Math.max(1, Math.abs(b[k]));
      if (d < -tol) return true;
      if (d > tol) return false;
    }
    return false;
  };
  function ctx() {
    const rc = dash.data('recipes'), it = dash.data('items');
    if (rc.status !== 'ok' || it.status !== 'ok') return null;
    return {rc: rc.data, it: it.data, wt: new Map(it.data.map((i) => [i.id, i.weight || 0]))};
  }

  // ---------- automatisch wählen ----------
  // Sucht die beste Rezeptwahl für p; from = Startwahl. Gibt {picks, rows, best, start} zurück.
  function search(goal, p, from) {
    const c = ctx();
    if (!c) return null;
    const inMode = p.planMode === 'input';
    const run = (pk) => window.gwPlan(c.rc, c.it, Object.assign({}, p, {planPick: pk}));
    let picks = from.slice();
    let rows = run(picks), best = score(rows, c.wt);
    const start = best;
    const t0 = performance.now();
    for (let pass = 0; pass < 5; pass++) {
      let changed = false;
      const steps = rows.filter((r) => r.kind === 'step' && r.options.length > 1);
      for (const s of steps) {
        for (const o of s.options) {
          if (!o.unlocked && !p.planLocked) continue;
          const pk = withPick(picks, s.itemId, o.id);
          const r2 = run(pk), sc = score(r2, c.wt);
          if (better(sc, best, goal, inMode, p.planLocked)) { picks = pk; rows = r2; best = sc; changed = true; }
        }
        if (performance.now() - t0 > 4000) break;
      }
      if (!changed || performance.now() - t0 > 4000) break;
    }
    return {picks, rows, best, start, improved: better(best, start, goal, inMode, true)};
  }
  function optimize(goal) {
    const p = dash.params(), f = search(goal, p, pickList(p));
    if (!f) return;
    const {picks, rows, best, start} = f;
    // gezählt werden nur Schritte, die schon im Plan waren und jetzt ein anderes Rezept nutzen
    const before = new Map(PU().planRows('step').map((r) => [r.itemId, r.recipeId]));
    const n = Math.max(1, rows.filter((r) => r.kind === 'step' && before.has(r.itemId) && before.get(r.itemId) !== r.recipeId).length);
    const toast = (window.gwApp && gwApp.toast) || (() => {});
    if (!f.improved) { toast('Die Rezepte sind schon die beste Wahl dafür.'); return; }
    // im Eingangsmodus je Ausgabe, genau wie gesucht wird
    const u = (x, k) => (p.planMode === 'input' && k !== 'out' && x.out > 0 ? x[k] / x.out : x[k]);
    const pct = (k) => { const a = u(best, k), b = u(start, k); return b ? Math.round((a - b) / b * 100) : 0; };
    const je = p.planMode === 'input' ? ' je Stück' : '';
    const what = {raw: ['Rohstoffe' + je, pct('raw')], machines: ['Maschinen' + je, pct('machines')],
      mw: ['Strom' + je, pct('mw')], out: ['Ausgabe', pct('out')]}[goal];
    dash.setParams({planPick: picks});
    toast((n === 1 ? '1 Rezept' : n + ' Rezepte') + ' geändert · ' + what[0] + ' ' + (what[1] > 0 ? '+' : what[1] < 0 ? '−' : '±') + Math.abs(what[1]) + ' %');
  }

  // ---------- Wirkung je Rezept, nach und nach berechnet ----------
  const cache = new Map();
  let cacheKey = null, job = 0;
  function effects(list, base, c, onOne) {
    const p = dash.params();
    const key = JSON.stringify(p);
    if (key !== cacheKey) { cache.clear(); cacheKey = key; }
    const my = ++job;
    const todo = list.slice();
    const step = () => {
      if (my !== job) return;
      const t0 = performance.now();
      while (todo.length && performance.now() - t0 < 12) {
        const [s, o] = todo.shift();
        const k = s.itemId + '=' + o.id;
        if (!cache.has(k)) {
          // gesperrte Rezepte mitrechnen, damit man sieht, was das Freischalten brächte
          const rows = window.gwPlan(c.rc, c.it, Object.assign({}, p, {planPick: withPick(pickList(p), s.itemId, o.id), planLocked: true}));
          cache.set(k, score(rows, c.wt));
        }
        onOne(s, o, cache.get(k));
      }
      if (todo.length) setTimeout(step, 0);
    };
    step();
  }
  function effectText(sc, base, inMode) {
    const rel = (a, b) => (Math.abs(b) < 1e-9 ? (Math.abs(a) < 1e-9 ? 0 : Infinity) : (a - b) / b * 100);
    const parts = [];
    const add = (v, name, goodLow, abs) => {
      if (!isFinite(v)) { parts.push({t: 'mehr ' + name, good: false}); return; }
      if (Math.abs(v) < (abs ? 0.5 : 1)) return;
      const r = Math.round(v);
      parts.push({t: (r > 0 ? '+' : '−') + Math.abs(r) + (abs ? ' ' : ' % ') + name, good: goodLow ? r < 0 : r > 0});
    };
    if (sc.hand > base.hand + 1e-6) parts.push({t: 'braucht Zulieferung', good: false});
    if (inMode) add(rel(sc.out, base.out), 'Ausgabe', false);
    else add(rel(sc.raw, base.raw), 'Rohstoffe', true);
    add(sc.machines - base.machines, sc.machines - base.machines === 1 || base.machines - sc.machines === 1 ? 'Maschine' : 'Maschinen', true, true);
    return parts;
  }
  const fmtTip = (sc, inMode) => {
    const f = PU().fmt;
    return (inMode ? 'Ausgabe ' + f(sc.out) + ' /min · ' : 'Rohstoffpunkte ' + f(Math.round(sc.raw)) + ' · ') + f(sc.machines) + ' Maschinen · ' + PU().mwTxt(sc.mw);
  };

  // ---------- Liste ----------
  dash.draw('planalts', (box) => {
    const c = ctx();
    const all = PU() ? PU().planRows('step') : [];
    box.replaceChildren();
    if (!c || !all.length) { box.append(mk('p', 'note', 'Noch kein Plan.')); return; }
    const p = dash.params();
    const inMode = p.planMode === 'input';
    const allowLocked = !!p.planLocked;
    const usable = (o) => o.unlocked || allowLocked;
    const steps = all.filter((s) => s.options.length > 1).sort((a, b) => b.level - a.level || a.item.localeCompare(b.item));
    const free = steps.filter((s) => s.options.filter(usable).length > 1);
    const lockedOnly = steps.filter((s) => !free.includes(s));
    const planRows = dash.data('plan');
    const base = score(planRows.status === 'ok' ? planRows.data : [], c.wt);

    // Werkzeuge
    const bar = mk('div', 'gw-pa-bar');
    bar.append(mk('span', 'lbl', 'Automatisch wählen:'));
    const goals = inMode ? [['out', 'Meiste Ausgabe'], ['machines', 'Wenigste Maschinen'], ['mw', 'Wenigster Strom']]
      : [['raw', 'Wenigste Rohstoffe'], ['machines', 'Wenigste Maschinen'], ['mw', 'Wenigster Strom']];
    goals.forEach(([g, t]) => {
      const b = mk('button', 'gw-btn', t);
      b.type = 'button';
      b.disabled = !free.length;
      b.addEventListener('click', () => {
        b.disabled = true;
        b.textContent = 'rechnet …';
        setTimeout(() => { try { optimize(g); } finally { b.textContent = t; b.disabled = false; } }, 20);
      });
      bar.append(b);
    });
    const nonStd = all.filter((s) => s.options.some((o) => o.std) && !s.options.find((o) => o.id === s.recipeId).std);
    const reset = mk('button', 'gw-btn', 'Alle auf Standard');
    reset.type = 'button';
    reset.disabled = !nonStd.length && !pickList(p).length;
    reset.addEventListener('click', () => dash.setParams({planPick: []}));
    bar.append(reset);
    bar.append(gwNote('Probiert jede Wahl durch.', 'Wechselt Rezept für Rezept, solange der ganze Plan dadurch besser wird, und hört auf, wenn keine Änderung mehr hilft. '
      + (allowLocked ? 'Gesperrte Rezepte sind erlaubt.' : 'Nur freigeschaltete Rezepte; oben „gesperrte Rezepte erlauben“ nimmt die anderen dazu.')
      + ' Rohstoffe zählen gewichtet: seltene Erze mehr, 1 Punkt = 1 Eisenerz.'));
    box.append(bar);

    if (!steps.length) { box.append(mk('p', 'note', 'Für keinen Schritt in diesem Plan gibt es ein anderes Rezept.')); return; }

    const list = mk('div', 'gw-pa-list');
    const spans = new Map();
    const work = [];
    const row = (s) => {
      const r = mk('div', 'gw-pa-row');
      const head = mk('div', 'gw-pa-item');
      const nm = mk('span', 'gw-pa-name', s.item);
      nm.dataset.item = s.itemId;
      head.append(nm, mk('span', 'gw-pa-sub', PU().fmt(s.machines) + ' × ' + s.machine));
      const opts = mk('div', 'gw-pa-opts');
      opts.setAttribute('role', 'group');
      opts.setAttribute('aria-label', 'Rezept für ' + s.item);
      s.options.forEach((o) => {
        const cur = o.id === s.recipeId;
        const b = mk('button', 'gw-pa-opt');
        b.type = 'button';
        b.setAttribute('aria-pressed', String(cur));
        const top = mk('span', 'gw-pa-on', label(o));
        if (o.std) top.append(mk('span', 'gw-tag', 'Standard'));
        if (!o.unlocked) top.append(mk('span', 'gw-tag', 'gesperrt'));
        const eff = mk('span', 'gw-pa-d', cur ? 'aktiv' : ' ');
        b.append(top, eff);
        if (!usable(o)) {
          b.disabled = true;
          b.title = 'Gesperrt. Oben „gesperrte Rezepte erlauben“ anhaken, um es im Plan zu nutzen.';
        } else if (!cur) {
          b.addEventListener('click', () => dash.setParams({planPick: withPick(pickList(dash.params()), s.itemId, o.id)}));
        }
        if (!cur) { spans.set(s.itemId + '=' + o.id, [eff, b]); work.push([s, o]); }
        opts.append(b);
      });
      r.append(head, opts);
      return r;
    };
    free.forEach((s) => list.append(row(s)));
    box.append(list);
    if (!free.length) box.append(mk('p', 'note', 'Nur gesperrte Alternativen in diesem Plan.'));
    if (lockedOnly.length && !allowLocked) {
      const t = mk('button', 'gw-linkbtn', S.locked ? 'Schritte mit nur gesperrten Alternativen ausblenden'
        : lockedOnly.length + (lockedOnly.length === 1 ? ' Schritt hat' : ' Schritte haben') + ' nur gesperrte Alternativen: zeigen, was sie brächten');
      t.type = 'button';
      t.addEventListener('click', () => { S.locked = !S.locked; save(); dash.draw('planalts'); });
      box.append(t);
      if (S.locked) {
        const l2 = mk('div', 'gw-pa-list gw-pa-lockedlist');
        lockedOnly.forEach((s) => l2.append(row(s)));
        box.append(l2);
      }
    }
    effects(work, base, c, (s, o, sc) => {
      const e = spans.get(s.itemId + '=' + o.id);
      if (!e || !e[0].isConnected) return;
      const parts = effectText(sc, base, inMode);
      e[0].replaceChildren();
      if (!parts.length) e[0].textContent = 'gleich';
      parts.forEach((x, i) => {
        if (i) e[0].append(document.createTextNode(' · '));
        e[0].append(mk('span', x.good ? 'ok' : 'bad', x.t));
      });
      e[1].title = (e[1].disabled ? e[1].title + '\n' : '') + 'Ganzer Plan damit: ' + fmtTip(sc, inMode);
    });
  });

  dash.draw('planaltsum', (el) => {
    const all = PU() ? PU().planRows('step') : [];
    const p = dash.params();
    const usable = (o) => o.unlocked || p.planLocked;
    const free = all.filter((s) => s.options.filter(usable).length > 1).length;
    const alts = all.filter((s) => { const o = s.options.find((x) => x.id === s.recipeId); return o && o.alt; }).length;
    el.textContent = !all.length ? '—' : (alts ? (alts === 1 ? '1 Alternative aktiv' : alts + ' Alternativen aktiv') : 'nur Standardrezepte')
      + (free ? ' · ' + free + (free === 1 ? ' Schritt' : ' Schritte') + ' wählbar' : '');
  });

  // aufgeklappt oder nicht merken
  const det = document.getElementById('plan-rezepte');
  if (det) {
    det.open = !!S.open;
    det.addEventListener('toggle', () => { S.open = det.open; save(); if (det.open) dash.draw('planalts'); });
  }

  window.gwPlanAlt = {search, score: (rows) => { const c = ctx(); return c ? score(rows, c.wt) : null; }, withPick, pickList, effectText};

  // Aus dem Tab Alternativrezepte: Rezept im Planer ausprobieren
  window.gwPlanRecipe = (rid) => {
    const c = ctx();
    if (!c || !PU()) return;
    const r = c.rc.find((x) => x.id === rid);
    if (!r) return;
    const outs = typeof r.outs === 'string' ? JSON.parse(r.outs) : r.outs;
    if (!outs || !outs.length) return;
    const main = outs[0][0];
    const rate = Math.round(outs[0][1] * 60 / (r.time || 60) * 100) / 100;
    const p = dash.params();
    PU().openPlan({planItem: main, planMode: 'target', planRate: rate, planPick: withPick(pickList(p), main, rid), planInputs: [], planMore: [],
      planLocked: !!p.planLocked || !r.unlocked});
    if (window.gwNav) gwNav.show('planer');
    const d = document.getElementById('plan-rezepte');
    if (d) d.open = true;
  };
})();
