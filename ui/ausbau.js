// Ausbau-Berater: Was lässt sich aus neuen Vorkommen (plus ein paar mitgebrachten Waren) bauen, das in eurer Phase wichtig ist?
// Der Rechenweg (window.gwAusbau) hängt nur an gwPlan aus planner.js und läuft auch ohne Oberfläche; die Oberfläche steht darunter.
(function () {
  const WATER = 'Desc_Water_C';
  const BIG = 1e5;          // „unbegrenzt“ (klein genug, dass gwPlan nicht Millionen Leitungen aufteilt)
  const REF = 480;          // Richtwert für einen fehlenden Rohstoff, wenn sonst nichts die Menge begrenzt (1 reines Vorkommen mit Miner Mk.3)
  // Miner-Fördermenge bei normaler Reinheit und 100 % Takt; Reinheit als Faktor
  const MINER = {1: 60, 2: 120, 3: 240};
  const PURITY = {impure: 0.5, normal: 1, pure: 2};
  const ORES = ['Desc_OreIron_C', 'Desc_OreCopper_C', 'Desc_Stone_C', 'Desc_Coal_C', 'Desc_RawQuartz_C', 'Desc_Sulfur_C', 'Desc_OreBauxite_C', 'Desc_OreGold_C', 'Desc_OreUranium_C', 'Desc_SAM_C'];
  const FIXED = ['Desc_LiquidOil_C', 'Desc_NitrogenGas_C'];
  // Waren, die fast immer gebraucht werden (für die Marke „allgemein nützlich“)
  const GENERAL = ['Desc_IronPlate_C', 'Desc_IronRod_C', 'Desc_IronPlateReinforced_C', 'Desc_ModularFrame_C', 'Desc_SteelPlate_C', 'Desc_SteelPlateReinforced_C',
    'Desc_ModularFrameHeavy_C', 'Desc_Rotor_C', 'Desc_Stator_C', 'Desc_Motor_C', 'Desc_Cable_C', 'Desc_Wire_C', 'Desc_Cement_C', 'Desc_CircuitBoard_C',
    'Desc_Computer_C', 'Desc_HighSpeedConnector_C', 'Desc_Battery_C', 'Desc_Plastic_C', 'Desc_Rubber_C'];

  const minerRate = (row) => {
    if (FIXED.includes(row.res)) return Math.max(0, Number(row.amt) || 0);
    const per = (MINER[row.miner] || 60) * (PURITY[row.pur] || 1) * Math.min(250, Math.max(1, Number(row.clock) || 100)) / 100;
    return per * Math.max(0, Math.floor(Number(row.n) || 0));
  };
  const perMiner = (row) => (MINER[row.miner] || 60) * (PURITY[row.pur] || 1) * Math.min(250, Math.max(1, Number(row.clock) || 100)) / 100;

  // ---------- Rechenweg ----------
  const PREP = new WeakMap();
  const prep = (recipes, items) => {
    if (PREP.has(recipes)) return PREP.get(recipes);
    const parse = (v) => (typeof v === 'string' ? JSON.parse(v) : v || []);
    const recs = recipes.map((r) => Object.assign({}, r, {ins: parse(r.ins), outs: parse(r.outs)}))
      .filter((r) => !/^Recipe_Unpackage/.test(r.id) && r.outs.length)
      .sort((a, b) => (b.std - a.std) || (b.unlocked - a.unlocked));
    const byMain = new Map();
    recs.forEach((r) => { const m = r.outs[0][0]; if (!byMain.has(m)) byMain.set(m, []); byMain.get(m).push(r); });
    const v = {recs, byMain, IT: new Map(items.map((i) => [i.id, i]))};
    PREP.set(recipes, v);
    return v;
  };

  // Alle Waren, die sich aus A (Map Ware -> Gewicht) herstellen lassen, mit je einem günstigsten Rezept.
  // Kosten = Summe der Rohstoffe, jeweils durch ihre Knappheit geteilt: so gewinnt das Rezept, das die knappen Eingänge am besten ausnutzt.
  const scenario = (P, weights, showLocked) => {
    const cost = new Map(weights), pick = new Map();
    for (let it = 0; it < 60; it++) {
      let ch = false;
      for (const r of P.recs) {
        if (!(r.unlocked || showLocked)) continue;
        const main = r.outs[0][0];
        if (weights.has(main)) continue;
        let c = 0, ok = true;
        for (const [i, a] of r.ins) { const ci = cost.get(i); if (ci === undefined) { ok = false; break; } c += ci * a; }
        if (!ok) continue;
        c /= r.outs[0][1];
        const cur = cost.get(main);
        if (cur === undefined || c < cur * (1 - 1e-9)) { cost.set(main, c); pick.set(main, r.id); ch = true; }
      }
      if (!ch) break;
    }
    return {cost, pick};
  };

  // ctx: {recipes, items, supply: Map Ware -> Menge/min, water: bool, showLocked: bool, refine: Anzahl Zusatzrechnungen je Ware}
  // Ergebnis: {ok: [...], almost: [...]}; läuft in Stücken (step) oder am Stück (run).
  const createJob = (ctx) => {
    const P = prep(ctx.recipes, ctx.items);
    const plan = window.gwPlan;
    const supply = new Map();
    ctx.supply.forEach((v, k) => { if (v > 1e-9) supply.set(k, v); });
    const budget = ctx.refine == null ? 12 : ctx.refine;
    const nameOf = (id) => (P.IT.get(id) || {}).name || id;
    const result = {ok: [], almost: []};
    const tasks = [];

    const evalOne = (item, inputs, picks, allowMissing) => {
      const pk = [];
      picks.forEach((rid, id) => pk.push(id + '=' + rid));
      const rows = plan(ctx.recipes, ctx.items, {planMode: 'input', planItem: item, planInputs: inputs, planPick: pk, planLocked: true});
      const out = rows.find((r) => r.kind === 'out' && r.main);
      const rate = out ? out.rate : 0;
      const miss = rows.filter((r) => r.kind === 'raw' && !r.supplied && !(ctx.water && r.itemId === WATER));
      if (miss.length && !allowMissing(miss)) return null;
      return {rate, rows, miss};
    };
    const feasibleAlt = (item, cost, cur) => (P.byMain.get(item) || []).filter((r) => r.id !== cur && (r.unlocked || ctx.showLocked)
      && r.ins.every(([i]) => cost.has(i) && i !== item));
    // Rezeptwahl je Schritt probieren: nimmt, was die Menge erhöht
    const refine = (item, inputs, picks, first, cost, allowMissing) => {
      let best = first, left = budget;
      for (let round = 0; round < 2 && left > 0; round++) {
        let changed = false;
        for (const st of best.rows.filter((r) => r.kind === 'step')) {
          for (const alt of feasibleAlt(st.itemId, cost, st.recipeId)) {
            if (left-- <= 0) return best;
            const p2 = new Map(picks);
            p2.set(st.itemId, alt.id);
            const e = evalOne(item, inputs, p2, allowMissing);
            if (e && e.rate > best.rate * 1.001 + 1e-9) { best = e; picks = p2; changed = true; best.picks = p2; break; }
          }
        }
        if (!changed) break;
      }
      best.picks = picks;
      return best;
    };
    const summarize = (item, e, picks, shown) => {
      const total = e.rows.find((r) => r.kind === 'total') || {};
      const used = new Map(e.rows.filter((r) => r.kind === 'raw' && r.supplied).map((r) => [r.itemId, r]));
      const exhausted = [], leftover = [];
      shown.forEach((avail, id) => {
        const u = used.get(id);
        const rest = avail - (u ? u.rate : 0);
        if (u && rest <= 1e-6 * Math.max(1, avail)) exhausted.push(id);
        else if (rest > 0.05) leftover.push([id, rest]);
      });
      return {id: item, rate: e.rate, picks: e.rows.filter((r) => r.kind === 'step').map((r) => r.itemId + '=' + r.recipeId),
        machines: total.machines || 0, mw: total.mw || 0, mix: total.mix || '', exhausted, leftover};
    };

    // Grundfall: nur eigene Mengen und Wasser
    const base = new Map(supply);
    if (ctx.water) base.set(WATER, BIG);
    const weights = new Map();
    base.forEach((v, id) => weights.set(id, id === WATER ? 1e-6 : 1 / v));
    const sc = scenario(P, weights, ctx.showLocked);
    const inputs = [];
    supply.forEach((v, id) => inputs.push(id + '=' + v));
    const wantItem = (id) => { const it = P.IT.get(id); return it && !it.raw && !base.has(id) && P.byMain.has(id); };
    const noMissing = () => false;
    sc.cost.forEach((c, id) => {
      if (!wantItem(id)) return;
      tasks.push(() => {
        const picks = new Map(sc.pick);
        const e = evalOne(id, inputs, picks, noMissing);
        if (!e || !(e.rate > 1e-6)) return;
        const r = refine(id, inputs, picks, e, sc.cost, noMissing);
        result.ok.push(summarize(id, r, r.picks || picks, supply));
      });
    });
    // Fast möglich: genau ein Rohstoff fehlt
    const missingPool = P.recs.length ? Array.from(P.IT.values()).filter((i) => i.raw && !base.has(i.id)).map((i) => i.id) : [];
    missingPool.forEach((R) => {
      const w2 = new Map(weights);
      w2.set(R, 1 / 2000);
      const s2 = scenario(P, w2, ctx.showLocked);
      const in2 = inputs.concat([R + '=' + BIG]);
      s2.cost.forEach((c, id) => {
        if (!wantItem(id) || sc.cost.has(id) || id === R) return;
        tasks.push(() => {
          const only = (miss) => miss.length === 0;
          const needOf = (e2) => e2 && e2.rows.find((r) => r.kind === 'raw' && r.itemId === R);
          let e = evalOne(id, in2, new Map(s2.pick), only), need = needOf(e), ref = false;
          if (!e || !need) return;
          if (need.rate > BIG * 0.99) {
            // Der fehlende Rohstoff ist der einzige Engpass: Menge mit einem Richtwert angeben
            e = evalOne(id, inputs.concat([R + '=' + REF]), new Map(s2.pick), only);
            need = needOf(e);
            ref = true;
            if (!e || !need) return;
          }
          if (!(e.rate > 1e-6) || !(need.rate > 1e-6)) return;
          const s = summarize(id, e, null, supply);
          s.miss = R;
          s.missRate = need.rate;
          s.ref = ref;
          const prev = result.almost.findIndex((x) => x.id === id);
          if (prev < 0) result.almost.push(s);
          else if (result.almost[prev].rate < s.rate) result.almost[prev] = s;
        });
      });
    });

    let at = 0;
    const job = {
      total: tasks.length,
      get at() { return at; },
      get done() { return at >= tasks.length; },
      result,
      step(ms) {
        const t0 = Date.now();
        while (at < tasks.length && Date.now() - t0 < ms) tasks[at++]();
        return at >= tasks.length;
      },
      run() { while (at < tasks.length) tasks[at++](); return result; }
    };
    return job;
  };
  window.gwAusbau = {createJob, minerRate, perMiner, ORES, FIXED, GENERAL, MINER, PURITY};

  if (!window.dash || typeof document === 'undefined') return;

  // ---------- Oberfläche ----------
  const KEY = 'gw-ausbau-v1';
  const S = {rows: [], water: true, extra: [], showLocked: false, only: true, q: ''};
  try {
    const o = JSON.parse(localStorage.getItem(KEY) || '{}');
    if (Array.isArray(o.rows)) S.rows = o.rows.filter((r) => r && typeof r.res === 'string').slice(0, 30);
    if (Array.isArray(o.extra)) S.extra = o.extra.filter((r) => r && typeof r.id === 'string').slice(0, 3);
    ['water', 'showLocked', 'only'].forEach((k) => { if (typeof o[k] === 'boolean') S[k] = o[k]; });
    if (typeof o.q === 'string') S.q = o.q;
  } catch (e) { /* Standard */ }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* egal */ } };
  // Vorkommen von außen übernehmen (markierte Knoten auf der Karte). Gleiche Zeilen werden zusammengezählt, höchstens 30 Zeilen.
  window.gwAusbau.take = (rows, replace) => {
    if (replace) S.rows = [];
    let added = 0, dropped = 0;
    rows.forEach((r) => {
      const fixed = FIXED.includes(r.res);
      // gleiche Zeile: bei Öl und Stickstoff derselbe Rohstoff, bei Erzen auch Reinheit, Miner und Takt (und noch Platz bis 99)
      const same = S.rows.find((x) => x.res === r.res && (fixed || (x.pur === r.pur && Number(x.miner) === Number(r.miner)
        && Number(x.clock == null ? 100 : x.clock) === Number(r.clock) && (Number(x.n) || 1) < 99)));
      if (fixed) {
        if (same) { same.amt = (Number(same.amt) || 0) + r.amt; added++; } else if (S.rows.length < 30) { S.rows.push(Object.assign({}, r)); added++; } else dropped++;
        return;
      }
      // Anzahl je Zeile höchstens 99 (wie im Eingabefeld): der Rest kommt in eine weitere gleiche Zeile
      let rest = r.n;
      if (same) { const take = Math.min(rest, 99 - (Number(same.n) || 1)); if (take > 0) { same.n = (Number(same.n) || 1) + take; rest -= take; } }
      while (rest > 0 && S.rows.length < 30) { const n = Math.min(99, rest); S.rows.push(Object.assign({}, r, {n})); rest -= n; }
      if (rest < r.n) added++;
      if (rest > 0) dropped++;
    });
    if (window.gwStandort) gwStandort.mode('vorkommen');
    changed();
    if (ST) drawRows();
    return {added, dropped};
  };

  const fmt = (v, d) => (window.gwFmt ? gwFmt(v, d == null ? (Math.abs(v - Math.round(v)) < 1e-9 ? 0 : Math.abs(v) < 10 ? 2 : 1) : d) : String(Math.round(v * 100) / 100));
  const mk = (tag, cls, txt) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (txt != null) e.textContent = txt;
    return e;
  };
  const mins = (m) => (m < 1 ? 'unter 1 Min' : m < 90 ? fmt(Math.round(m)) + ' Min' : m < 60 * 48 ? fmt(Math.round(m / 6) / 10, 1) + ' h' : fmt(Math.round(m / 144) / 10, 1) + ' Tagen');

  let EL = null, ST = null;        // Wurzelelement, Teile
  let timer = null, job = null, token = 0, running = false, dirty = true;
  const CACHE = new Map();          // Schlüssel -> Ergebnis
  let CUR = null;                   // aktuelles Ergebnis {key, res, supply}
  let showN = 24, gen = -1;
  let IT = new Map(), nameToId = new Map();

  const tabHidden = () => !EL || !EL.isConnected || !!EL.closest('.gw-sec[hidden]');
  const dataOf = (id) => { const r = dash.data(id); return r.status === 'ok' ? r.data : null; };

  const supplyMap = () => {
    const m = new Map();
    S.rows.forEach((r) => { const v = minerRate(r); if (v > 0) m.set(r.res, (m.get(r.res) || 0) + v); });
    S.extra.forEach((x) => { const a = Math.max(0, Number(x.amt) || 0); if (x.id && a > 0) m.set(x.id, (m.get(x.id) || 0) + a); });
    return m;
  };

  // ---------- Eingaben ----------
  const sel = (opts, val, label) => {
    const s = mk('select', 'dash-select');
    s.setAttribute('aria-label', label);
    opts.forEach(([v, t]) => s.append(new Option(t, v)));
    s.value = String(val);
    return s;
  };
  const num = (val, min, max, label, step) => {
    const i = mk('input');
    i.type = 'number';
    i.min = min; i.max = max; i.step = step || 'any';
    i.value = val;
    i.setAttribute('aria-label', label);
    return i;
  };
  const nameOf = (id) => (IT.get(id) || {}).name || id;

  const rowInfo = (r) => {
    if (FIXED.includes(r.res)) return fmt(minerRate(r)) + ' pro Minute' + (IT.get(r.res) && IT.get(r.res).liquid ? ' (m³)' : '');
    const one = perMiner(r), tot = minerRate(r);
    const belt = window.gwBelt ? ' · je Miner ' + gwBelt(one, false) : '';
    return fmt(tot) + ' pro Minute' + (r.n > 1 ? ' (' + r.n + ' × ' + fmt(one) + ')' : '') + belt;
  };
  const drawRows = () => {
    const box = ST.rows;
    box.replaceChildren();
    if (!S.rows.length) box.append(mk('p', 'note', 'Noch kein Vorkommen eingetragen.'));
    S.rows.forEach((r, idx) => {
      const line = mk('div', 'gw-inrow gw-aurow');
      const resIds = ORES.concat(FIXED).filter((id) => IT.has(id));
      const res = sel(resIds.map((id) => [id, nameOf(id)]), r.res, 'Rohstoff');
      const info = mk('span', 'gw-inst gw-auinfo');
      const upd = () => { info.textContent = rowInfo(r); };
      res.addEventListener('change', () => { r.res = res.value; if (FIXED.includes(r.res) && !(r.amt > 0)) r.amt = 300; changed(); drawRows(); });
      line.append(res);
      if (FIXED.includes(r.res)) {
        const amt = num(r.amt || 0, 0, '', 'Menge pro Minute');
        amt.addEventListener('input', () => { r.amt = Number(amt.value) || 0; upd(); changed(); });
        line.append(amt, mk('span', 'gw-inst', 'pro Minute (fest)'));
      } else {
        const pur = sel([['impure', 'unrein'], ['normal', 'normal'], ['pure', 'rein']], r.pur || 'normal', 'Reinheit');
        pur.addEventListener('change', () => { r.pur = pur.value; upd(); changed(); });
        const mi = sel([[1, 'Miner Mk.1'], [2, 'Miner Mk.2'], [3, 'Miner Mk.3']], r.miner || 1, 'Miner-Stufe');
        mi.addEventListener('change', () => { r.miner = Number(mi.value); upd(); changed(); });
        const cl = num(r.clock == null ? 100 : r.clock, 1, 250, 'Takt in Prozent', 1);
        cl.addEventListener('input', () => { const v = Number(cl.value); if (v >= 1) { r.clock = Math.min(250, v); upd(); changed(); } });
        const n = num(r.n == null ? 1 : r.n, 1, 99, 'Anzahl Miner', 1);
        n.addEventListener('input', () => { const v = Math.floor(Number(n.value)); if (v >= 1) { r.n = Math.min(99, v); upd(); changed(); } });
        line.append(pur, mi, cl, mk('span', 'gw-inst', '% Takt ×'), n);
      }
      const x = mk('button', 'gw-x', '✕');
      x.type = 'button';
      x.setAttribute('aria-label', 'Vorkommen entfernen');
      x.addEventListener('click', () => { S.rows.splice(idx, 1); changed(); drawRows(); });
      upd();
      line.append(x, info);
      box.append(line);
    });
  };
  const drawExtra = () => {
    const box = ST.extra;
    box.replaceChildren();
    S.extra.forEach((r, idx) => {
      const line = mk('div', 'gw-inrow gw-aurow');
      const inp = mk('input', 'gw-auitem');
      inp.type = 'text';
      inp.setAttribute('list', 'gw-au-items');
      inp.setAttribute('aria-label', 'Ware suchen');
      inp.placeholder = 'Ware suchen …';
      inp.value = r.id ? nameOf(r.id) : (r.text || '');
      const hint = mk('span', 'gw-inst');
      const pick = () => {
        const id = nameToId.get(inp.value.trim().toLowerCase());
        r.id = id || '';
        r.text = id ? '' : inp.value;
        hint.textContent = !id && inp.value.trim() ? 'Ware nicht gefunden' : '';
        changed();
      };
      inp.addEventListener('input', pick);
      inp.addEventListener('change', pick);
      const amt = num(r.amt || 0, 0, '', 'Menge pro Minute');
      amt.addEventListener('input', () => { r.amt = Number(amt.value) || 0; changed(); });
      const x = mk('button', 'gw-x', '✕');
      x.type = 'button';
      x.setAttribute('aria-label', 'Ware entfernen');
      x.addEventListener('click', () => { S.extra.splice(idx, 1); changed(); drawExtra(); });
      line.append(inp, amt, mk('span', 'gw-inst', 'pro Minute'), hint, x);
      box.append(line);
    });
    ST.addExtra.hidden = S.extra.length >= 3;
  };

  const changed = () => {
    save();
    showN = 24;
    clearTimeout(timer);
    dirty = true;
    timer = setTimeout(() => { timer = null; start(); }, 300);
    if (ST) ST.status.textContent = 'rechnet gleich …';
  };

  // ---------- Rechnen in Stücken ----------
  const keyOf = (supply, rc) => JSON.stringify([Array.from(supply.entries()).sort(), S.water, S.showLocked, rc.length, dash.gen]);
  function start() {
    if (!EL || tabHidden()) return;
    const rc = dataOf('recipes'), it = dataOf('items');
    if (!rc || !it) return;
    const supply = supplyMap();
    dirty = false;
    token++;
    job = null;
    if (!supply.size) { CUR = {key: '', res: {ok: [], almost: []}, supply}; render(); return; }
    const key = keyOf(supply, rc);
    if (CACHE.has(key)) { CUR = {key, res: CACHE.get(key), supply}; render(); return; }
    const my = token;
    job = createJob({recipes: rc, items: it, supply, water: S.water, showLocked: S.showLocked});
    running = true;
    CUR = {key, res: null, supply};
    render();
    const tick = () => {
      if (my !== token) return;
      let done;
      try { done = job.step(12); } catch (e) { console.error('Ausbau-Berechnung fehlgeschlagen:', e); running = false; ST.status.textContent = 'Berechnung fehlgeschlagen.'; return; }
      if (done) {
        running = false;
        CACHE.set(key, job.result);
        if (CACHE.size > 6) CACHE.delete(CACHE.keys().next().value);
        CUR = {key, res: job.result, supply};
        render();
        return;
      }
      ST.status.textContent = 'rechnet … ' + Math.round(100 * job.at / Math.max(1, job.total)) + ' %';
      setTimeout(tick, 0);
    };
    setTimeout(tick, 0);
  }

  // ---------- Bewertung: was ist in eurer Phase wichtig? ----------
  const marksOf = () => {
    const M = new Map();
    const add = (id, m) => { if (!M.has(id)) M.set(id, []); M.get(id).push(m); };
    (dataOf('elevator') || []).forEach((e) => {
      const rest = e.need - e.delivered - (e.stock || 0);
      if (rest > 0) add(e.itemId, {k: 'lift', rank: 0, n: rest, text: 'Weltraumlift Phase ' + e.phase + ': noch ' + fmt(rest) + ' fehlen'});
    });
    (dataOf('milestones') || []).forEach((m) => {
      const id = nameToId.get(String(m.item).toLowerCase());
      if (id && m.missing > 0) add(id, {k: 'ms', rank: 1, n: m.missing, text: 'Meilenstein ' + m.milestone + ': noch ' + fmt(m.missing)});
    });
    (dataOf('balance') || []).forEach((b) => {
      if (b.itemId && !b.raw && b.net <= -0.5) add(b.itemId, {k: 'def', rank: 2, n: -b.net, text: 'fehlt in der Fabrik: −' + fmt(-b.net) + '/min'});
    });
    GENERAL.forEach((id) => add(id, {k: 'gen', rank: 3, n: 0, text: 'allgemein nützlich'}));
    // „allgemein nützlich“ nur, wenn keine stärkere Marke da ist
    M.forEach((list, id) => { if (list.length > 1) M.set(id, list.filter((m) => m.k !== 'gen')); });
    return M;
  };
  const markText = (m, rate) => {
    if (m.k === 'lift' || m.k === 'ms') return m.text + ' · deckt es in ' + mins(m.n / rate);
    if (m.k === 'def') return m.text + ' · deckt ' + fmt(Math.min(100, Math.round(100 * rate / m.n))) + ' %';
    return m.text;
  };
  const sortKey = (e, marks) => {
    const ms = marks.get(e.id) || [];
    const rank = ms.length ? Math.min(...ms.map((m) => m.rank)) : 4;
    const m0 = ms.find((m) => m.rank === rank);
    const t = m0 && m0.n ? m0.n / e.rate : 0;
    return [rank, t, -e.rate];
  };
  const cmpKey = (a, b) => { for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i]; return 0; };

  // ---------- Ergebnis zeichnen ----------
  const mwTxt = (mw) => (!mw ? '0 MW' : mw >= 1000 ? fmt(Math.round(mw / 10) / 100, 2) + ' GW' : fmt(Math.round(mw * 10) / 10, 1) + ' MW');
  const amtList = (list) => list.map(([id, v]) => fmt(Math.floor(v * 10) / 10) + ' ' + nameOf(id) + '/min').join(', ');
  const inputsFor = (supply, extra) => {
    const a = [];
    supply.forEach((v, id) => a.push(id + '=' + Math.round(v * 100) / 100));
    if (extra) a.push(extra[0] + '=' + Math.ceil(extra[1]));
    return a;
  };
  const openPlan = (e, supply) => {
    const next = {planMode: 'input', planItem: e.id, planMore: [], planInputs: inputsFor(supply, e.miss ? [e.miss, e.missRate] : null),
      planPick: e.picks, planLocked: S.showLocked};
    if (window.gwPU && gwPU.openPlan) { gwPU.openPlan(next); gwPU.gotoPlanner(); } else { dash.setParams(next); if (window.gwNav) gwNav.show('planer'); }
  };
  const planBtn = (e, supply) => {
    const b = mk('button', 'gw-btn gw-btn-s', 'Im Planer öffnen');
    b.type = 'button';
    b.addEventListener('click', () => openPlan(e, supply));
    return b;
  };

  function render() {
    if (!ST) return;
    const rc = dataOf('recipes'), it = dataOf('items');
    const status = dash.data('recipes').status;
    const ready = status === 'ok' && !!it && !!rc;
    ST.empty.hidden = ready;
    ST.body.hidden = !ready;
    if (!ready) {
      ST.empty.textContent = status === 'error' ? 'Erst Spielstand laden: Es konnte kein Spielstand eingelesen werden.' : 'Erst Spielstand laden. Die Rezepte kommen aus eurem Spielstand.';
      return;
    }
    ST.list.replaceChildren();
    ST.almost.replaceChildren();
    ST.almostHead.hidden = true;
    ST.more.hidden = true;
    if (!S.rows.length && !S.extra.some((x) => x.id)) { ST.status.textContent = ''; ST.head.hidden = true; return; }
    ST.head.hidden = false;
    if (!CUR || !CUR.res) { ST.list.append(mk('p', 'note', 'Rechnet …')); return; }
    ST.status.textContent = '';
    const marks = marksOf();
    const q = S.q.trim().toLowerCase();
    const keep = (e) => (!q || nameOf(e.id).toLowerCase().includes(q)) && (!S.only || marks.has(e.id));
    const ok = CUR.res.ok.filter(keep).map((e) => [sortKey(e, marks), e]).sort((a, b) => cmpKey(a[0], b[0]) || nameOf(a[1].id).localeCompare(nameOf(b[1].id)));
    const total = CUR.res.ok.length;
    if (!ok.length) {
      ST.list.append(mk('p', 'note', total ? (S.only ? 'Nichts Wichtiges für eure Phase. „Nur wichtige zeigen“ aus: alle ' + fmt(total) + '.' : 'Nichts gefunden.')
        : 'Damit lässt sich nichts bauen, siehe „Fast möglich“.'));
    }
    ok.slice(0, showN).forEach(([, e]) => ST.list.append(card(e, marks, CUR.supply)));
    if (ok.length > showN) { ST.more.hidden = false; ST.more.textContent = 'Mehr zeigen (' + (ok.length - showN) + ' weitere)'; }
    // Fast möglich
    const al = CUR.res.almost.filter(keep).map((e) => [sortKey(e, marks), e]).sort((a, b) => cmpKey(a[0], b[0]) || nameOf(a[1].id).localeCompare(nameOf(b[1].id)));
    if (al.length) {
      ST.almostHead.hidden = false;
      const tb = mk('table', 'stack-md');
      const hr = mk('tr');
      ['Ware', 'Menge pro Minute', 'Es fehlt', 'Wichtig, weil', ''].forEach((h) => hr.append(mk('th', null, h)));
      const th = mk('thead');
      th.append(hr);
      tb.append(th);
      const body = mk('tbody');
      al.slice(0, 40).forEach(([, e]) => {
        const tr = mk('tr');
        const mark = (marks.get(e.id) || []).map((m) => markText(m, e.rate)).join('; ') || '—';
        const cells = [[nameOf(e.id), 'Ware', e.id], [fmt(e.rate) + ' /min', 'Menge pro Minute'], [fmt(Math.ceil(e.missRate * 10) / 10) + ' ' + nameOf(e.miss) + '/min' + (e.ref ? ' (Richtwert)' : ''), 'Es fehlt'], [mark, 'Wichtig, weil']];
        cells.forEach(([t, l, id]) => {
          const td = mk('td', null, t);
          td.dataset.label = l;
          if (id) td.dataset.item = id;
          tr.append(td);
        });
        const tdb = mk('td');
        tdb.append(planBtn(e, CUR.supply));
        tr.append(tdb);
        body.append(tr);
      });
      tb.append(body);
      const wrap = mk('div', 'tw');
      wrap.append(tb);
      ST.almost.append(wrap);
      if (al.length > 40) ST.almost.append(mk('p', 'note', 'Erste 40 von ' + al.length + '.'));
    }
    if (window.gwDecorate) gwDecorate(ST.body);
  }

  function card(e, marks, supply) {
    const c = mk('div', 'gw-aucard');
    const head = mk('div', 'gw-auhead');
    const nm = mk('span', 'gw-auname');
    nm.dataset.item = e.id;
    nm.append(mk('b', null, nameOf(e.id)));
    head.append(nm, mk('span', 'gw-aurate', fmt(e.rate) + ' /min'));
    c.append(head);
    const ms = (marks.get(e.id) || []).slice().sort((a, b) => a.rank - b.rank);
    if (ms.length) {
      const chips = mk('div', 'gw-chips');
      ms.forEach((m) => chips.append(mk('span', 'gw-chip gw-au-' + m.k, markText(m, e.rate))));
      c.append(chips);
    }
    const meta = mk('div', 'gw-aumeta');
    meta.append(mk('span', null, fmt(e.machines) + ' Gebäude, ' + mwTxt(e.mw)));
    if (e.exhausted.length) meta.append(mk('span', null, 'ausgeschöpft: ' + e.exhausted.map(nameOf).join(', ')));
    if (e.leftover.length) meta.append(mk('span', null, 'übrig: ' + amtList(e.leftover)));
    c.append(meta, planBtn(e, supply));
    return c;
  }

  // ---------- Aufbau ----------
  dash.draw('ausbau', {
    mount: (el) => {
      EL = el;
      el.replaceChildren();
      const note = gwNote('Vorkommen eintragen, die ihr anbinden wollt.', 'Die Fördermenge hängt von der Reinheit ab (unrein, normal, rein). Die steht nicht im Spielstand, deshalb tragt ihr sie hier ein. Dann seht ihr, was ihr nur daraus bauen könnt und was in eurer Phase wichtig ist.');
      const empty = mk('p', 'note gw-auempty');
      empty.hidden = true;
      const body = mk('div', 'gw-aubody');
      // Vorkommen
      const g1 = mk('div', 'gw-augroup');
      g1.append(mk('h3', null, 'Neue Vorkommen'));
      const rows = mk('div', 'gw-inrows');
      const add = mk('button', 'gw-btn', 'Vorkommen hinzufügen');
      add.type = 'button';
      add.addEventListener('click', () => { S.rows.push({res: 'Desc_OreIron_C', pur: 'normal', miner: 3, clock: 100, n: 1}); changed(); drawRows(); });
      const water = mk('label', 'gw-check');
      const wc = mk('input');
      wc.type = 'checkbox';
      wc.addEventListener('change', () => { S.water = wc.checked; changed(); });
      water.append(wc, document.createTextNode('Wasser verfügbar (Wasserpumpen gibt es überall)'));
      const btns = mk('div', 'gw-aubtns');
      btns.append(add);
      g1.append(rows, btns, water);
      // Zusatz
      const g2 = mk('div', 'gw-augroup');
      g2.append(mk('h3', null, 'Zusätzlich hinbringen (optional)'));
      const extra = mk('div', 'gw-inrows');
      const addX = mk('button', 'gw-btn', 'Ware hinzufügen');
      addX.type = 'button';
      addX.addEventListener('click', () => { if (S.extra.length < 3) { S.extra.push({id: '', amt: 60}); drawExtra(); } });
      const dl = mk('datalist');
      dl.id = 'gw-au-items';
      g2.append(mk('p', 'note', 'z. B. Kunststoff oder Gummi, bis zu 3'), extra, addX, dl);
      const opts = mk('div', 'gw-auopts');
      const lk = mk('label', 'gw-check');
      const lkc = mk('input');
      lkc.type = 'checkbox';
      lkc.addEventListener('change', () => { S.showLocked = lkc.checked; changed(); });
      lk.append(lkc, document.createTextNode('auch gesperrte Alternativrezepte zeigen'));
      const on = mk('label', 'gw-check');
      const onc = mk('input');
      onc.type = 'checkbox';
      onc.addEventListener('change', () => { S.only = onc.checked; save(); showN = 24; render(); });
      on.append(onc, document.createTextNode('nur wichtige zeigen'));
      const q = mk('input');
      q.type = 'search';
      q.placeholder = 'Suchen …';
      q.setAttribute('aria-label', 'Ergebnisse durchsuchen');
      q.addEventListener('input', () => { S.q = q.value; save(); showN = 24; render(); });
      opts.append(lk, on, q);
      const inputs = mk('div', 'gw-auinputs');
      inputs.append(g1, g2);
      const head = mk('div', 'gw-auresh');
      head.append(mk('h3', null, 'Was ihr daraus bauen könnt'));
      const status = mk('span', 'gw-inst gw-austatus');
      head.append(status);
      const list = mk('div', 'gw-aulist');
      const more = mk('button', 'gw-btn', 'Mehr zeigen');
      more.type = 'button';
      more.addEventListener('click', () => { showN += 24; render(); });
      const almostHead = mk('div', 'gw-auresh');
      almostHead.append(mk('h3', null, 'Fast möglich: es fehlt nur 1 Rohstoff'));
      almostHead.hidden = true;
      almostHead.append(gwInfo('Diese Waren gehen, wenn ihr den genannten Rohstoff zusätzlich bringt.'));
      const almost = mk('div', 'gw-aualmost');
      body.append(inputs, opts, head, list, more, almostHead, almost);
      el.append(note, empty, body);
      ST = {rows, extra, addExtra: addX, dl, wc, lkc, onc, q, status, list, more, head, almost, almostHead, empty, body};
      return ST;
    },
    update: (el, st) => {
      ST = st; EL = el;
      const items = dataOf('items');
      if (items) {
        IT = new Map(items.map((i) => [i.id, i]));
        nameToId = new Map(items.map((i) => [String(i.name).toLowerCase(), i.id]));
        if (!st.dl.childElementCount) {
          items.filter((i) => i.producible || i.raw).sort((a, b) => a.name.localeCompare(b.name)).forEach((i) => st.dl.append(new Option(i.name)));
          st.wc.checked = S.water; st.lkc.checked = S.showLocked; st.onc.checked = S.only; st.q.value = S.q;
          drawRows();
          drawExtra();
        }
      }
      if (gen !== dash.gen) { gen = dash.gen; dirty = true; }
      render();
      if (dirty && !timer && items) start();
    }
  });
})();
