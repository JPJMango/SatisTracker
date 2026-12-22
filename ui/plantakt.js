// Produktionsplaner: Takt, Shards und Somersloops je Schritt (planStep) und automatisches Verteilen. Gerechnet wird in planner.js (gwClock).
(function () {
  if (!window.dash || !window.gwPU || !window.gwClock) return;
  const {planRows, fmt, pct, mwTxt, mk, byItem} = window.gwPU;
  const {parse, SLOTS, minMachines, shardGroups} = window.gwClock;
  const str = (o) => (o.c ? 'c' + Math.round(o.c * 1e4) / 1e4 : o.n ? 'n' + o.n : o.k != null ? 'k' + o.k : '') + (o.s != null ? 's' + o.s : '');
  const toList = (m) => Array.from(m.entries()).map(([id, o]) => [id, str(o)]).filter((x) => x[1]).map((x) => x.join('='));
  const own = () => parse(dash.params().planStep);
  const setStep = (id, o) => { const m = own(); if (o && str(o)) m.set(id, o); else m.delete(id); dash.setParams({planStep: toList(m)}); };
  const button = (cls, txt, fn, id) => { const b = mk('button', cls, txt); b.type = 'button'; if (id) b.id = id; b.addEventListener('click', fn); return b; };
  const select = (opts, val, label, fn, id) => {
    const s = mk('select', 'dash-select');
    opts.forEach(([v, t]) => s.append(new Option(t, v)));
    s.value = val; s.setAttribute('aria-label', label); if (id) s.id = id;
    s.addEventListener('change', () => fn(s.value));
    return s;
  };

  // ---------- Einstellung für einen Schritt ----------
  const editor = (s, pre) => {
    const o = own().get(s.itemId) || {}, id = s.itemId, box = mk('div', 'gw-tk'), key = 'gw-tk-' + pre + '-';
    const put = (ch) => { const n = Object.assign({}, o, ch); ['c', 'n', 'k', 's'].forEach((k) => { if (n[k] == null) delete n[k]; }); setStep(id, n); };
    const clear = {c: null, n: null, k: null}, mode = o.c ? 'c' : o.n ? 'n' : o.k != null ? 'k' : '';
    const row = mk('div', 'gw-tkrow');
    row.append(select([['', 'Takt wie im Plan'], ['c', 'Eigener Takt'], ['n', 'Feste Maschinenzahl'], ['k', 'Shards einsetzen']], mode, 'Takt für ' + s.item, (v) => {
      put(Object.assign({}, clear, v === 'c' ? {c: 150} : v === 'n' ? {n: Math.max(1, s.machines)} : v === 'k' ? {k: Math.max(1, s.shards)} : {}));
    }, key + 'm'));
    if (mode) {
      const n = mk('input'), [min, max, unit] = {c: [1, 250, '%'], n: [1, 99999, s.machine], k: [0, 99999, 'Shards']}[mode];
      n.type = 'number'; n.min = min; n.max = max; n.step = mode === 'c' ? 'any' : '1'; n.value = o[mode]; n.id = key + 'v';
      n.setAttribute('aria-label', {c: 'Takt in Prozent', n: 'Anzahl Maschinen', k: 'Anzahl Shards'}[mode] + ' für ' + s.item);
      n.addEventListener('change', () => { let v = Number(n.value); if (n.value === '' || !Number.isFinite(v)) { n.value = o[mode]; return; } v = Math.min(max, Math.max(min, mode === 'c' ? v : Math.round(v))); put(Object.assign({}, clear, {[mode]: v})); });
      row.append(n, mk('span', 'lbl', unit));
    }
    box.append(row);
    if (mode === 'c') {
      const q = mk('div', 'gw-tkrow');
      [50, 100, 150, 200, 250].forEach((v) => { const b = button('gw-btn gw-btn-s', v + ' %', () => put(Object.assign({}, clear, {c: v})), key + 'q' + v); b.setAttribute('aria-pressed', String(o.c === v)); q.append(b); });
      box.append(q);
    }
    const max = SLOTS[s.machineId] || 0;
    if (max) {
      const opts = [['', 'Somersloops wie im Plan']];
      for (let i = 0; i <= max; i++) opts.push([String(i), i === 0 ? 'keine Somersloops' : i + ' von ' + max + ' je Maschine: ×' + fmt(1 + i / max)]);
      const r2 = mk('div', 'gw-tkrow');
      r2.append(select(opts, o.s != null ? String(Math.min(max, o.s)) : '', 'Somersloops für ' + s.item, (v) => put({s: v === '' ? null : Number(v)}), key + 's'));
      box.append(r2);
    }
    if (s.own || s.shards || s.sloops) box.append(mk('div', 'lbl', s.groups.map((g) => g.n + '× ' + pct(g.clock)).join(' + ') + (s.shards ? ' · ' + fmt(s.shards) + ' Shards' : '') + (s.sloops ? ' · ' + fmt(s.sloops) + ' Sloops' : '')));
    if (s.fix) box.append(mk('div', 'warn', s.fix.want < s.fix.min ? s.fix.want + ' reichen auch bei 250 % nicht, gerechnet wird mit ' + s.machines + '.' : 'Unter 1 % Takt geht nicht, gerechnet wird mit ' + s.machines + '.'));
    return box;
  };

  // ---------- Automatisch verteilen ----------
  // Grundfläche in m², nur zum Ordnen nach Größe
  const AREA = {Desc_SmelterMk1_C: 54, Desc_PackagerMk1_C: 64, Desc_Packager_C: 64, Desc_ConstructorMk1_C: 80, Desc_FoundryMk1_C: 90, Desc_AssemblerMk1_C: 150, Desc_OilRefinery_C: 200,
    Desc_Converter_C: 256, Desc_Blender_C: 288, Desc_ManufacturerMk1_C: 360, Desc_HadronCollider_C: 912, Desc_QuantumEncoder_C: 1056};
  const power = (groups, s) => groups.reduce((a, g) => a + g.n * s.mw100 * Math.pow(g.clock, s.exp) * s.boost * s.boost, 0);
  // opt: {shards, sloops, first: 'strom'|'platz', aim: 'machines'|'raw'}; Schritte mit eigenem Takt oder fester Anzahl bleiben, wie sie sind
  const distribute = (opt, p) => {
    const rc = dash.data('recipes'), it = dash.data('items');
    if (rc.status !== 'ok' || it.status !== 'ok') return null;
    const m = parse(p.planStep), t0 = performance.now(), inMode = p.planMode === 'input';
    m.forEach((o, id) => { delete o.k; delete o.s; if (!o.c && !o.n) m.delete(id); });
    const run = () => window.gwPlan(rc.data, it.data, Object.assign({}, p, {planStep: toList(m), planSloop: opt.sloops > 0 ? 'none' : p.planSloop}));
    const steps = (rows) => rows.filter((r) => r.kind === 'step'), tot = (rows) => rows.find((r) => r.kind === 'total');
    const value = (rows) => (inMode ? tot(rows).rate : -(opt.aim === 'raw' ? window.gwPlanAlt.score(rows).raw + 1e-3 * steps(rows).reduce((a, s) => a + s.base, 0) : steps(rows).reduce((a, s) => a + s.base, 0)));
    let rows = run();
    // Somersloops: immer dorthin, wo ein Stück am meisten bringt; verdoppelt wird auch alles, was davor liegt
    while (opt.sloops > 0 && performance.now() - t0 < 3000) {
      let best = null;
      const v0 = value(rows), used = tot(rows).sloops;
      for (const s of steps(rows)) {
        const max = SLOTS[s.machineId] || 0, o = m.get(s.itemId) || {};
        for (let k = (o.s || 0) + 1; k <= max; k++) {
          m.set(s.itemId, Object.assign({}, o, {s: k}));
          const r2 = run(), cost = tot(r2).sloops - used, gain = value(r2) - v0;
          if (tot(r2).sloops <= opt.sloops && gain > 1e-9) { const q = gain / Math.max(0.5, cost); if (!best || q > best.q * (1 + 1e-9)) best = {q, id: s.itemId, o: Object.assign({}, o, {s: k}), rows: r2}; }
        }
        if (str(o)) m.set(s.itemId, o); else m.delete(s.itemId);
      }
      if (!best) break;
      m.set(best.id, best.o); rows = best.rows;
    }
    // Shards: Schritt für Schritt eine Maschine einsparen, bis der Vorrat leer ist
    let left = opt.shards - steps(rows).reduce((a, s) => { const o = m.get(s.itemId); return a + (o && (o.c || o.n) ? s.shards : 0); }, 0);
    const free = steps(rows).filter((s) => { const o = m.get(s.itemId); return !o || (!o.c && !o.n); }).map((s) => ({s, k: 0, n: minMachines(s.base, 0)}));
    for (;;) {
      let best = null;
      free.forEach((f) => {
        const n = f.n - 1;
        if (n < 1 || n < f.s.base / 2.5 - 1e-6) return;
        const k = Math.max(0, Math.ceil((f.s.base - n) * 2 - 1e-6)), cost = k - f.k;
        if (cost > left) return;
        const area = AREA[f.s.machineId] || 100, mw = power(shardGroups(f.s.base, k), f.s) - power(shardGroups(f.s.base, f.k), f.s);
        const q = opt.first === 'platz' ? area / Math.max(0.5, cost) : 1000 / Math.max(0.5, cost) - Math.min(400, mw);
        if (!best || q > best.q) best = {q, f, n, k, cost};
      });
      if (!best) break;
      best.f.n = best.n; best.f.k = best.k; left -= best.cost;
    }
    free.forEach((f) => { if (f.k > 0) m.set(f.s.itemId, Object.assign({}, m.get(f.s.itemId), {k: f.k})); });
    const q = {planStep: toList(m)};
    if (opt.sloops > 0) q.planSloop = 'none';
    if (opt.shards > 0) { q.planOC = false; q.planEven = false; }
    return {q, rows: window.gwPlan(rc.data, it.data, Object.assign({}, p, q))};
  };

  const KEY = 'gw-takt-v1', S = {first: 'strom', aim: 'machines'};
  try { Object.assign(S, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { /* Standard */ }
  const keep = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* egal */ } };
  let last = null;   // {before, text} für „Rückgängig“
  dash.draw('plantakt', (box) => {
    if (dash.data('plan').status !== 'ok') { box.replaceChildren(); return; }
    const act = document.activeElement, fid = act && box.contains(act) ? act.id : '';
    const stock = (id) => Math.floor((byItem('storage').get(id) || {amount: 0}).amount), have = {shards: stock('Desc_CrystalShard_C'), sloops: stock('Desc_WAT1_C')};
    const val = (k) => (S[k] != null ? S[k] : have[k]);
    const num = (k, label) => {
      const l = mk('label', null, label + ' '), n = mk('input');
      n.type = 'number'; n.min = '0'; n.step = '1'; n.value = val(k); n.id = 'gw-tk-b-' + k;
      n.addEventListener('change', () => { S[k] = n.value === '' ? null : Math.min(9999, Math.max(0, Math.round(Number(n.value) || 0))); keep(); dash.draw('plantakt'); });
      l.append(n, mk('span', 'lbl', ' im Lager: ' + fmt(have[k])));
      return l;
    };
    const r1 = mk('div', 'gw-tkrow'), r2 = mk('div', 'gw-tkrow');
    r1.append(num('shards', 'Power Shards'), num('sloops', 'Somersloops'));
    r2.append(select([['strom', 'Shards: am sparsamsten'], ['platz', 'Shards: große Maschinen zuerst']], S.first, 'Shards zuerst', (v) => { S.first = v; keep(); }, 'gw-tk-first'),
      select([['machines', 'Sloops: Maschinen sparen'], ['raw', 'Sloops: Rohstoffe sparen']], S.aim, 'Sloops zuerst', (v) => { S.aim = v; keep(); }, 'gw-tk-aim'),
      button('gw-btn', 'Verteilen', () => {
        const p = dash.params(), a = planRows('total')[0], r = distribute({shards: val('shards'), sloops: val('sloops'), first: S.first, aim: S.aim}, p);
        if (!r) return;
        const b = r.rows.find((x) => x.kind === 'total'), d = b.machines - a.machines, w = b.mw - a.mw, sign = (v) => (v > 0 ? '+' : v < 0 ? '−' : '±');
        last = {before: {planStep: (p.planStep || []).slice(), planSloop: p.planSloop, planOC: p.planOC, planEven: p.planEven}, after: JSON.stringify(r.q.planStep),
          text: fmt(b.shards) + ' Shards und ' + fmt(b.sloops) + ' Sloops eingesetzt: ' + sign(d) + fmt(Math.abs(d)) + ' Maschinen, ' + sign(w) + mwTxt(Math.abs(w)) + (p.planMode === 'input' ? ', Ausgabe ' + fmt(a.rate) + ' → ' + fmt(b.rate) + '/min' : '')};
        dash.setParams(r.q); window.gwPU.syncCtl();
      }, 'gw-tk-go'));
    const list = own(), rows = [r1, r2];
    if (last && last.after === JSON.stringify(dash.params().planStep || [])) {
      const l = mk('div', 'gw-tkrow ok', last.text + ' ');
      l.append(button('gw-btn gw-btn-s', 'Rückgängig', () => { const b = last.before; last = null; dash.setParams(b); window.gwPU.syncCtl(); }, 'gw-tk-undo'));
      rows.push(l);
    }
    if (list.size) {
      const names = new Map(planRows('step').map((s) => [s.itemId, s.item])), ul = mk('div', 'gw-tkrow');
      list.forEach((o, id) => {
        const c = mk('span', 'gw-tkc' + (names.has(id) ? '' : ' aus'), ((names.get(id) || (dash.data('items').data.find((i) => i.id === id) || {name: id}).name)) + ': '
          + [o.c ? fmt(o.c) + ' %' : o.n ? o.n + ' Maschinen' : o.k != null ? o.k + (o.k === 1 ? ' Shard' : ' Shards') : '', o.s != null ? o.s + (o.s === 1 ? ' Sloop je Maschine' : ' Sloops je Maschine') : ''].filter(Boolean).join(', ') + (names.has(id) ? '' : ' (nicht im Plan)'));
        const x = button('gw-x', '×', () => setStep(id, null)); x.setAttribute('aria-label', 'Einstellung entfernen'); c.append(x); ul.append(c);
      });
      ul.append(button('gw-btn gw-btn-s', 'Alle entfernen', () => dash.setParams({planStep: []}), 'gw-tk-leer'));
      rows.push(ul);
    } else rows.push(mk('div', 'lbl', 'Einzelne Schritte stellt ihr in ihren Details ein: Ware in der Kette anklicken.'));
    box.replaceChildren(...rows);
    const f = fid && document.getElementById(fid); if (f) f.focus({preventScroll: true});
  });
  // Schnellwahl für den Takt des ganzen Plans
  document.querySelectorAll('.gw-clockq').forEach((q) => [50, 100, 150, 200, 250].forEach((v) => q.append(button('gw-btn gw-btn-s', v + ' %', () => { dash.setParams({planOC: v !== 100, planClock: v}); window.gwPU.syncCtl(); }))));
  window.gwTakt = {editor, distribute, setStep};
})();
