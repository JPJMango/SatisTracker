// Produktionsplaner: Rechenweg (gwPlan). Die Oberfläche steht in planui.js.
(function () {
  const ALL_BELTS = [[60, 'Mk.1'], [120, 'Mk.2'], [270, 'Mk.3'], [480, 'Mk.4'], [780, 'Mk.5'], [1200, 'Mk.6']];
  const ALL_PIPES = [[300, 'Mk.1'], [600, 'Mk.2']];
  // Höchste nutzbare Stufe: von Hand gewählt (planBelt/planPipe 1…n) oder freigeschaltet laut Spielstand (Datensatz transport).
  let BELTS = ALL_BELTS, PIPES = ALL_PIPES;
  const capTier = (want, have, n) => {
    const w = Number(want);
    if (w >= 1 && w <= n) return Math.round(w);
    const h = Number(have);
    return h >= 1 && h <= n ? Math.round(h) : n;
  };
  const transportOf = () => {
    const d = window.dash && window.dash.data ? window.dash.data('transport') : null;
    return d && d.status === 'ok' && d.data && !Array.isArray(d.data) ? d.data : {};
  };
  const setTiers = (p) => {
    const tr = transportOf();
    BELTS = ALL_BELTS.slice(0, capTier(p.planBelt, tr.belt, ALL_BELTS.length));
    PIPES = ALL_PIPES.slice(0, capTier(p.planPipe, tr.pipe, ALL_PIPES.length));
  };
  window.gwBeltTiers = {
    all: (liquid) => (liquid ? ALL_PIPES : ALL_BELTS),
    list: (liquid) => (liquid ? PIPES : BELTS),
    unlocked: () => { const tr = transportOf(); return {belt: Number(tr.belt) || 0, pipe: Number(tr.pipe) || 0}; },
    set: setTiers
  };
  const EXTRACT = {
    Desc_Water_C: [120, 'Wasserpumpe'], Desc_LiquidOil_C: [120, 'Ölpumpe (normaler Knoten)'],
    Desc_NitrogenGas_C: [0, 'Ressourcenbrunnen'], Desc_SAM_C: [120, 'Miner Mk.2 (normaler Knoten)']
  };
  // Maschinen nach Klassenname (Kürzel für Grafiken, Gruppe in der Warenliste). Namen kommen in der Sprache der Spieldaten,
  // deshalb merkt sich gwMach.learn(Name, Klasse) die Zuordnung und alles Weitere läuft über die Klasse.
  const MD = {Desc_SmelterMk1_C: ['SM', 'ingot'], Desc_FoundryMk1_C: ['FO', 'ingot'], Desc_ConstructorMk1_C: ['CO', 'basic'], Desc_AssemblerMk1_C: ['AS', 'parts'],
    Desc_ManufacturerMk1_C: ['MA', 'complex'], Desc_OilRefinery_C: ['RF', 'fluid'], Desc_Blender_C: ['BL', 'fluid'], Desc_Packager_C: ['PK', 'pack'],
    Desc_HadronCollider_C: ['PA', 'end'], Desc_Converter_C: ['CV', 'end'], Desc_QuantumEncoder_C: ['QE', 'end']};
  const byName = new Map(), byId = new Map();
  window.gwMach = {
    MD,
    learn: (name, id) => { if (name && id) { byName.set(name, id); byId.set(id, name); } },
    idOf: (x) => (MD[x] ? x : byName.get(x)),
    nameOf: (id) => byId.get(id) || id,
    abbr: (x) => (MD[window.gwMach.idOf(x)] || [])[0],
    group: (x) => (MD[window.gwMach.idOf(x)] || [])[1]
  };
  const parse = (v) => (typeof v === 'string' ? JSON.parse(v) : v || []);

  const beltFor = (rate, liquid) => {
    const list = liquid ? PIPES : BELTS;
    const kind = liquid ? 'Rohr ' : 'Band ';
    for (const [cap, n] of list) if (rate <= cap + 1e-6) return kind + n;
    const [cap, n] = list[list.length - 1];
    return Math.ceil(rate / cap - 1e-9) + '× ' + kind + n;
  };
  window.gwBelt = beltFor;

  // Somersloop-Plätze je Maschine (1.0); Packager kann nicht verstärkt werden.
  const SLOTS = {Desc_SmelterMk1_C: 1, Desc_ConstructorMk1_C: 1, Desc_AssemblerMk1_C: 2, Desc_FoundryMk1_C: 2, Desc_OilRefinery_C: 2,
    Desc_Converter_C: 2, Desc_ManufacturerMk1_C: 4, Desc_Blender_C: 4, Desc_HadronCollider_C: 4, Desc_QuantumEncoder_C: 4};
  // Einstellungen je Schritt (planStep): 'Ware=<Takt><Sloops>'. Takt: c150 = höchstens 150 %, n5 = genau 5 Maschinen, k4 = 4 Shards für den Schritt.
  // Sloops: s1 = 1 Somersloop je Maschine (auch teilweise gefüllt). Beides darf fehlen, dann gilt die Einstellung des Plans.
  const STEP_RE = /^(?:c(\d{1,3}(?:\.\d{1,4})?)|n(\d{1,5})|k(\d{1,5}))?(?:s([0-4]))?$/;
  const parseStep = (list) => {
    const m = new Map();
    (list || []).forEach((x) => {
      const [id, v] = String(x).split('='), r = v ? STEP_RE.exec(v) : null;
      if (!r) return;
      const o = {};
      if (r[1] != null) o.c = Math.min(250, Math.max(1, Number(r[1])));
      if (r[2] != null && Number(r[2]) > 0) o.n = Number(r[2]);
      if (r[3] != null) o.k = Number(r[3]);
      if (r[4] != null) o.s = Number(r[4]);
      if (Object.keys(o).length) m.set(id, o);
    });
    return m;
  };
  const MAXC = 2.5;
  // Kleinste Maschinenzahl, die mit K Shards den Bedarf von count Maschinen (bei 100 %) deckt
  const minMachines = (count, K) => Math.max(1, Math.ceil(count / MAXC - 1e-6), Math.ceil(count - K / 2 - 1e-6));
  // K Shards möglichst gleichmäßig verteilen: das kostet am wenigsten Strom. Ein Shard hebt eine Maschine um 50 Prozentpunkte.
  const shardGroups = (count, K) => {
    const n = minMachines(count, K), over = count - n;
    if (over <= 1e-6) { const full = Math.floor(count + 1e-6), part = count - full; return [{n: full, clock: 1}, {n: part > 1e-4 ? 1 : 0, clock: part}].filter((g) => g.n); }
    const S = Math.ceil(over * 2 - 1e-6), q = Math.floor(S / n), r = S % n, hiN = r || n, hi = 1 + 0.5 * (r ? q + 1 : q), rest = S / 2 - over;
    const g = [];
    if (rest > 1e-6) { if (hiN > 1) g.push({n: hiN - 1, clock: hi}); g.push({n: 1, clock: hi - rest}); } else g.push({n: hiN, clock: hi});
    if (r) g.push({n: n - r, clock: 1 + 0.5 * q});
    return g.filter((x) => x.n);
  };
  window.gwClock = {SLOTS, parse: parseStep, minMachines, shardGroups, shardsFor: (c) => shardsFor(c), MAXC};
  const shardsFor = (clock) => Math.max(0, Math.ceil((clock - 1) / 0.5 - 1e-9));

  // Leitungen: Ströme über der höchsten nutzbaren Stufe (höchstens Band Mk.6 1200/min, Rohr Mk.2 600 m³/min) auf mehrere Leitungen verteilen.
  // flows = Durchsatz je Maschine, damit jede Leitung eine ganze Maschinengruppe versorgt.
  const tierOf = (rate, liquid) => { const l = liquid ? PIPES : BELTS; for (let i = 0; i < l.length; i++) if (rate <= l[i][0] + 1e-6) return i; return l.length; };
  const splitLines = (total, flows, liquid, how) => {
    const list = liquid ? PIPES : BELTS, cap = list[list.length - 1][0], top = list.length - 1;
    if (total <= cap + 1e-6) return {lines: [{rate: total, n: flows ? flows.length : 0}], how: 'one'};
    const n = Math.ceil(total / cap - 1e-9);
    let mode = how;
    if (mode !== 'even' && mode !== 'fill') {
      // automatisch: Rohre gleichmäßig (volle Rohre lassen oft weniger durch); Bänder gleichmäßig,
      // außer die gleichmäßige Teilung braucht ohnehin die höchste Stufe und die Restleitung käme mit einer kleineren aus.
      mode = liquid ? 'even' : (tierOf(total / n, false) === top && tierOf(total - (n - 1) * cap, false) < top ? 'fill' : 'even');
    }
    let lines;
    if (!flows || flows.length < n || flows.length > 5000) {
      lines = Array.from({length: n}, (x, j) => ({rate: mode === 'even' ? total / n : (j < n - 1 ? cap : total - (n - 1) * cap), n: 0}));
    } else if (mode === 'fill') {
      lines = [{rate: 0, n: 0}];
      flows.forEach((f) => {
        let l = lines[lines.length - 1];
        if (l.n && l.rate + f > cap + 1e-6) { l = {rate: 0, n: 0}; lines.push(l); }
        l.rate += f; l.n++;
      });
    } else {
      for (let k = n; k <= flows.length; k++) {
        const base = Math.floor(flows.length / k), extra = flows.length % k;
        let i = 0;
        lines = [];
        for (let j = 0; j < k; j++) {
          const l = {rate: 0, n: base + (j < extra ? 1 : 0)};
          for (let t = 0; t < l.n; t++) l.rate += flows[i++];
          lines.push(l);
        }
        if (lines.every((l) => l.rate <= cap + 1e-6)) break;
      }
    }
    return {lines, how: mode};
  };

  // Rezepte einmal je Datensatz aufbereiten, nach Hauptprodukt sortiert.
  const CACHE = new WeakMap();
  const prep = (recipes) => {
    if (CACHE.has(recipes)) return CACHE.get(recipes);
    const byMain = new Map();
    recipes.map((r) => Object.assign({}, r, {ins: parse(r.ins), outs: parse(r.outs)})).forEach((r) => {
      window.gwMach.learn(r.machine, r.machineId);
      if (/^Recipe_Unpackage/.test(r.id)) return;
      const m = r.outs[0][0];
      if (!byMain.has(m)) byMain.set(m, []);
      byMain.get(m).push(r);
    });
    const v = {byMain};
    CACHE.set(recipes, v);
    return v;
  };

  // Rechnet den Plan: Schritte, Eingänge, Verbindungen, Nebenprodukte, Summen.
  // Fremde Rechnungen (Ausbau, gespeicherte Pläne, Overlay) dürfen die Band- und Rohrstufe des offenen Plans nicht verstellen.
  window.gwPlan = (recipes, items, p) => {
    setTiers(p);
    try { return calcPlan(recipes, items, p); } finally {
      if (window.dash && window.dash.params) setTiers(window.dash.params() || {});
    }
  };
  const calcPlan = (recipes, items, p) => {
    const IT = new Map(items.map((i) => [i.id, i]));
    const nameOf = (id) => (IT.get(id) || {}).name || id;
    const liquidOf = (id) => !!(IT.get(id) || {}).liquid;
    const {byMain} = prep(recipes);
    const target = p.planItem || 'Desc_ComputerSuper_C';
    const mode = p.planMode === 'input' ? 'input' : 'target';
    // Weitere Endprodukte mit fester Menge; im Eingangsmodus bekommt das erste Endprodukt, was übrig bleibt.
    const extra = new Map();
    (p.planMore || []).forEach((s) => {
      const [id, v] = String(s).split('=');
      const info = IT.get(id);
      if (!info || info.raw || id === target || !byMain.has(id)) return;
      extra.set(id, (extra.get(id) || 0) + Math.max(0, Number(v) || 0));
    });
    const isGoal = (id) => id === target || extra.has(id);
    const picks = new Map((p.planPick || []).map((s) => String(s).split('=')));
    const allowLocked = !!p.planLocked;
    const supplied = new Map();
    (p.planInputs || []).forEach((s) => {
      const [id, v] = String(s).split('=');
      if (IT.has(id) && !isGoal(id)) supplied.set(id, (supplied.get(id) || 0) + Math.max(0, Number(v) || 0));
    });
    const clockSet = p.planOC ? Math.min(2.5, Math.max(0.01, (Number(p.planClock) || 100) / 100)) : 1;
    const even = !!p.planEven;
    const sloopMode = ['last', 'all'].includes(p.planSloop) ? p.planSloop : 'none';
    const splitHow = ['even', 'fill'].includes(p.planSplit) ? p.planSplit : 'auto';
    const options = (item) => (byMain.get(item) || []).slice()
      .sort((a, b) => (b.std - a.std) || (b.unlocked - a.unlocked) || a.name.localeCompare(b.name));
    const choose = (item) => {
      const c = options(item);
      const ok = (r) => r.unlocked || allowLocked;
      const want = picks.get(item);
      return c.find((r) => r.id === want && ok(r)) || c.find((r) => r.std && ok(r)) || c.find(ok) || c[0];
    };
    const own = parseStep(p.planStep);
    const sloopsOf = (item, rec) => {
      const max = SLOTS[rec.machineId] || 0, o = own.get(item);
      if (o && o.s != null) return Math.min(max, o.s);
      return sloopMode === 'all' || (sloopMode === 'last' && isGoal(item)) ? max : 0;
    };
    // Teilweise gefüllt: Ausbeute 1 + belegt/Plätze, Strom das Quadrat davon
    const boostOf = (item, rec) => { const max = SLOTS[rec.machineId] || 0; return max ? 1 + sloopsOf(item, rec) / max : 1; };

    // Im Zielmodus werden angelieferte Zwischenprodukte zuerst genutzt, den Rest stellt der Plan her.
    // Im Eingangsmodus begrenzen sie die Menge. Rohstoffe werden nie hergestellt.
    const partial = mode === 'target';
    const kindOf = (item) => {
      const info = IT.get(item);
      if (!info || info.raw || !(byMain.get(item) || []).length) return 'raw';
      if (supplied.has(item) && !isGoal(item)) return partial ? 'mix' : 'raw';
      return 'step';
    };
    // credit = Nebenprodukte, die der Plan selbst wieder nutzt: Ware → {total, src: [[Schritt, Menge], …]}
    const expand = (goals, credit) => {
      // Reihenfolge: jede Ware nach allen ihren Abnehmern. Ein Kreis zählt als Anlieferung.
      const order = [], state = new Map(), cyc = new Set();
      const visit = (item) => {
        state.set(item, 1);
        if (kindOf(item) !== 'raw') {
          choose(item).ins.forEach(([ii]) => {
            const s0 = state.get(ii);
            if (s0 === 1) cyc.add(item + '>' + ii);
            else if (!s0) visit(ii);
          });
        }
        state.set(item, 2);
        order.push(item);
      };
      goals.forEach((r, id) => { if (!state.has(id)) visit(id); });
      order.reverse();
      const D = new Map(), contrib = new Map(), roots = new Map();
      const add = (item, consumer, r, rs) => {
        if (!(r > 1e-9)) return;
        D.set(item, (D.get(item) || 0) + r);
        if (!contrib.has(item)) { contrib.set(item, []); roots.set(item, new Set()); }
        contrib.get(item).push([consumer, r]);
        rs.forEach((x) => roots.get(item).add(x));
      };
      const steps = new Map(), raw = new Map(), edges = new Map();
      const loops = new Set(), reused = new Map();
      const edge = (from, to, item, r, ret) => {
        if (!(r > 1e-9)) return;
        const k = from + '>' + to + ':' + item;
        if (!edges.has(k)) edges.set(k, Object.assign({kind: 'edge', key: k, from, to, itemId: item, item: nameOf(item), rate: 0, liquid: liquidOf(item)}, ret ? {ret: true} : null));
        edges.get(k).rate += r;
      };
      goals.forEach((r, id) => add(id, 'out:' + id, r, [id]));
      order.forEach((item) => {
        const d = D.get(item) || 0;
        if (!(d > 1e-9)) return;
        const k = kindOf(item);
        const cr = credit && credit.get(item), back = cr ? Math.min(d, cr.total) : 0, need = d - back;
        if (back > 1e-9) reused.set(item, back);
        const use = k === 'raw' ? need : k === 'mix' ? Math.min(need, supplied.get(item)) : 0;
        const made = need - use;
        if (use > 1e-9) raw.set(item, (raw.get(item) || 0) + use);
        if (made > 1e-9) {
          const rec = choose(item);
          steps.set(item, {item, rec, rate: made, roots: roots.get(item)});
          const out = rec.outs.find((o) => o[0] === item)[1] * boostOf(item, rec);
          rec.ins.forEach(([ii, a]) => {
            const r = made * a / out;
            if (cyc.has(item + '>' + ii)) { loops.add(ii); raw.set(ii, (raw.get(ii) || 0) + r); edge('raw:' + ii, 'step:' + item, ii, r); }
            else add(ii, 'step:' + item, r, roots.get(item));
          });
        }
        contrib.get(item).forEach(([c, r]) => {
          if (back > 1e-9) cr.src.forEach(([from, m]) => edge('step:' + from, c, item, r * back / d * m / cr.total, true));
          if (use > 1e-9) edge('raw:' + item, c, item, r * use / d);
          if (made > 1e-9) edge('step:' + item, c, item, r * made / d);
        });
      });
      return {steps, raw, edges, loops, reused};
    };
    // Nebenprodukte aller Schritte: Ware → {total, src}
    const bypOf = (steps) => {
      const m = new Map();
      steps.forEach((st, id) => {
        const out = st.rec.outs.find((o) => o[0] === id)[1];
        st.rec.outs.forEach(([i, a]) => {
          if (i === id) return;
          if (!m.has(i)) m.set(i, {total: 0, src: []});
          const r = st.rate * a / out;
          m.get(i).total += r; m.get(i).src.push([id, r]);
        });
      });
      return m;
    };
    // Mit planByp speist der Plan seine Nebenprodukte wieder ein. Die Menge hängt vom Plan selbst ab, deshalb annähern, bis sich nichts mehr ändert.
    const solve = (goals) => {
      const plain = expand(goals, null);
      if (!p.planByp) return plain;
      let credit = bypOf(plain.steps), res = plain;
      for (let i = 0; i < 80; i++) {
        res = expand(goals, credit);
        const now = bypOf(res.steps);
        let diff = 0;
        new Set([...now.keys(), ...credit.keys()]).forEach((id) => {
          const a = (now.get(id) || {total: 0}).total, b = (credit.get(id) || {total: 0}).total;
          diff = Math.max(diff, Math.abs(a - b) / Math.max(1, a, b));
        });
        if (diff < 1e-9) return res;
        if (i >= 8) now.forEach((x, id) => { const t = (x.total + (credit.get(id) || {total: 0}).total) / 2, f = x.total ? t / x.total : 0; x.total = t; x.src.forEach((s) => { s[1] *= f; }); });
        credit = now;
      }
      return plain;   // schwingt: lieber ohne Rückführung als falsch
    };
    const goalsFor = (mainRate) => {
      const g = new Map([[target, mainRate]]);
      extra.forEach((r, id) => g.set(id, r));
      return g;
    };

    // Ziel- oder Eingangsmodus
    let rate = Math.max(0, Number(p.planRate) || 0), limitBy = null, unused = [];
    if (mode === 'input') {
      // feste Endprodukte zuerst abziehen, dann das erste Endprodukt so groß wie möglich
      const fixed = extra.size ? solve(goalsFor(0)).raw : new Map();
      const unit = solve(new Map([[target, 1]])).raw;
      let best = Infinity;
      supplied.forEach((avail, id) => {
        const d = unit.get(id) || 0;
        if (d > 1e-12) { const r = Math.max(0, (avail - (fixed.get(id) || 0)) / d); if (r < best) { best = r; limitBy = id; } }
      });
      rate = Number.isFinite(best) ? best : 0;
    }
    const goals = goalsFor(rate);
    const {steps, raw, edges, loops, reused} = solve(goals);
    supplied.forEach((avail, id) => { if (!(raw.get(id) > 1e-9)) unused.push(nameOf(id)); });

    // Ebenen: Eingänge links, Endprodukt rechts.
    const lvl = new Map();
    steps.forEach((st, id) => lvl.set('step:' + id, 1));
    for (let it = 0; it < 30; it++) {
      let changed = false;
      edges.forEach((e) => {
        if (e.ret || !e.to.startsWith('step:') || !e.from.startsWith('step:')) return;
        const want = (lvl.get(e.from) || 1) + 1;
        if (want > (lvl.get(e.to) || 1) && want < 40) { lvl.set(e.to, want); changed = true; }
      });
      if (!changed) break;
    }
    let maxL = 1;
    lvl.forEach((v) => { maxL = Math.max(maxL, v); });
    goals.forEach((r, id) => lvl.set('out:' + id, maxL + 1));
    raw.forEach((v, id) => {
      let m = maxL + 1;
      edges.forEach((e) => { if (e.from === 'raw:' + id) m = Math.min(m, lvl.get(e.to) || 1); });
      lvl.set('raw:' + id, Math.max(0, m - 1));
    });

    const rows = [];
    const byp = new Map(), bypSrc = [];
    let machinesTotal = 0, mwTotal = 0, splitters = 0, mergers = 0, junctions = 0, shards = 0, sloops = 0;
    const machineMix = new Map();
    const consumers = new Map();
    edges.forEach((e) => { consumers.set(e.from, (consumers.get(e.from) || 0) + 1); });
    steps.forEach((st, id) => {
      const rec = st.rec;
      const boost = boostOf(id, rec);
      const out = rec.outs.find((o) => o[0] === id)[1];
      const per = out * 60 / rec.time * boost;
      const o = own.get(id) || {}, stepClock = o.c ? o.c / 100 : clockSet;
      const count = st.rate / (per * stepClock);
      let groups = [], fix = null;
      if (o.n) {   // feste Maschinenzahl: alle gleich getaktet, im Rahmen von 1 bis 250 %
        const lo = Math.max(1, Math.ceil(st.rate / (per * MAXC) - 1e-6)), hi = Math.max(lo, Math.floor(st.rate / (per * 0.01) + 1e-6)), n = Math.min(hi, Math.max(lo, o.n));
        if (n !== o.n) fix = {want: o.n, min: lo, max: hi};
        groups.push({n, clock: st.rate / (n * per)});
      } else if (o.k != null) groups = shardGroups(st.rate / per, o.k);
      else if (even) {
        const n = Math.max(1, Math.ceil(count - 1e-6));
        groups.push({n, clock: st.rate / (n * per)});
      } else {
        const full = Math.floor(count + 1e-6);
        let part = count - full;
        if (part < 1e-4) part = 0;
        if (full) groups.push({n: full, clock: stepClock});
        if (part) groups.push({n: 1, clock: part * stepClock});
      }
      const machines = groups.reduce((a, g) => a + g.n, 0);
      const exp = rec.exp || 1.321929;
      const mw = groups.reduce((a, g) => a + g.n * rec.mw * Math.pow(g.clock, exp) * boost * boost, 0);
      const sh = groups.reduce((a, g) => a + g.n * shardsFor(g.clock), 0);
      const slN = sloopsOf(id, rec), sl = machines * slN;
      const ins = rec.ins.map(([i, a]) => ({id: i, name: nameOf(i), rate: st.rate * a / (out * boost), liquid: liquidOf(i)}));
      const outs = rec.outs.map(([i, a]) => ({id: i, name: nameOf(i), rate: st.rate * a / out, liquid: liquidOf(i), main: i === id}));
      // Durchsatz je Maschine, nach Taktgruppen, für die Aufteilung auf Leitungen
      const clocks = machines <= 5000 ? [].concat(...groups.map((g) => Array(g.n).fill(g.clock))) : null;
      const sumC = clocks ? clocks.reduce((a, c) => a + c, 0) : 0;
      ins.concat(outs).forEach((x) => {
        const sp = splitLines(x.rate, clocks && sumC ? clocks.map((c) => x.rate * c / sumC) : null, x.liquid, splitHow);
        x.lines = sp.lines; x.how = sp.how;
      });
      outs.filter((o) => !o.main).forEach((o) => { byp.set(o.id, (byp.get(o.id) || 0) + o.rate); bypSrc.push({from: 'step:' + id, id: o.id, rate: o.rate}); });
      const sp = ins.filter((x) => !x.liquid).length * Math.max(0, machines - 1);
      const mg = outs.filter((x) => !x.liquid).length * Math.max(0, machines - 1);
      const jn = (ins.filter((x) => x.liquid).length + outs.filter((x) => x.liquid).length) * Math.max(0, machines - 1);
      splitters += sp; mergers += mg; junctions += jn; shards += sh; sloops += sl;
      machinesTotal += machines; mwTotal += mw;
      machineMix.set(rec.machine, (machineMix.get(rec.machine) || 0) + machines);
      const opts = options(id).map((r) => ({id: r.id, name: r.name, unlocked: !!r.unlocked, std: !!r.std, alt: !!r.alt}));
      const full = groups.length && groups[0].clock === stepClock && !even && !o.n && o.k == null ? groups[0].n : 0;
      rows.push({kind: 'step', key: 'step:' + id, itemId: id, item: nameOf(id), recipeId: rec.id, recipe: rec.name, machine: rec.machine,
        rate: st.rate, perMachine: per, count, groups, full, machines, mw, ins, outs, level: lvl.get('step:' + id) || 1,
        locked: !rec.unlocked, options: opts, forGoals: goals.size > 1 ? Array.from(st.roots || []).map(nameOf) : [], splitters: sp, mergers: mg, shards: sh, sloops: sl, sloopsPer: slN, own: own.has(id) ? o : null, fix, base: st.rate / per, mw100: rec.mw, exp, machineId: rec.machineId, boost, slots: SLOTS[rec.machineId] || 0});
    });
    // Verteiler, wenn eine Ware an mehrere Stellen geht.
    consumers.forEach((n, from) => {
      if (n < 2) return;
      const id = from.split(':')[1];
      if (liquidOf(id)) junctions += n - 1; else splitters += n - 1;
    });
    raw.forEach((r, id) => {
      const it = IT.get(id) || {};
      const sup = supplied.has(id);
      // Rohstoffe: Miner, Pumpen und Brunnen laut Spielstand (foerderung.js); reicht der Vorrat nicht, für den Rest
      const dig = it.raw && window.gwFoerder ? window.gwFoerder.need(id, sup ? Math.max(0, r - supplied.get(id)) : r, p) : null;
      const ex = sup ? [0, 'von euch angeliefert'] : dig ? [r / Math.max(1, dig.n), dig.name] : EXTRACT[id] || (it.raw ? [120, 'Miner Mk.2 (normaler Knoten)'] : [0, loops.has(id) ? 'zuliefern, die Rezepte bilden einen Kreis' : 'von Hand / Lager']);
      rows.push({kind: 'raw', key: 'raw:' + id, itemId: id, item: nameOf(id), rate: r, liquid: liquidOf(id), raw: !!it.raw,
        supplied: sup, avail: sup ? supplied.get(id) : null, left: sup ? supplied.get(id) - r : null,
        made: steps.has(id) ? steps.get(id).rate : 0, hand: !sup && !it.raw,
        extractor: ex[1], extractors: dig && !sup ? dig.n : ex[0] ? Math.ceil(r / ex[0] - 1e-9) : null, dig,
        worldShare: it.world ? 100 * r / it.world : null, level: lvl.get('raw:' + id) || 0});
    });
    // was der Plan selbst wieder braucht, bleibt nicht übrig
    const both = Array.from(byp.keys()).filter((id) => steps.has(id) || raw.has(id) || goals.has(id));
    reused.forEach((r, id) => {
      const all = byp.get(id), rest = all - r, f = rest / all;
      if (rest > 1e-6) byp.set(id, rest); else byp.delete(id);
      bypSrc.forEach((b) => { if (b.id === id) b.rate *= f; });
    });
    byp.forEach((r, id) => rows.push({kind: 'byp', key: 'byp:' + id, itemId: id, item: nameOf(id), rate: r, liquid: liquidOf(id),
      level: maxL + 1, sink: (IT.get(id) || {}).sink || 0}));
    // Nebenprodukte laufen als eigene Ausgänge aus der Fabrik.
    bypSrc.filter((b) => byp.has(b.id)).forEach((b) => edges.set(b.from + '>byp:' + b.id, {kind: 'edge', key: b.from + '>byp:' + b.id, from: b.from, to: 'byp:' + b.id,
      itemId: b.id, item: nameOf(b.id), rate: b.rate, liquid: liquidOf(b.id)}));
    // Leitungen je Verbindung: wie beim Abnehmer aufgeteilt, sonst wie beim Erzeuger, sonst nach Menge.
    const stepRow = new Map(rows.filter((r) => r.kind === 'step').map((r) => [r.key, r]));
    const same = (a, b) => Math.abs(a - b) <= 1e-6 * Math.max(1, b);
    edges.forEach((e) => {
      const tin = (stepRow.get(e.to) || {ins: []}).ins.find((x) => x.id === e.itemId);
      const sout = (stepRow.get(e.from) || {outs: []}).outs.find((x) => x.id === e.itemId);
      const sp = tin && same(tin.rate, e.rate) ? tin : sout && same(sout.rate, e.rate) ? sout : splitLines(e.rate, null, e.liquid, splitHow);
      e.lines = sp.lines; e.how = sp.how;
      e.belt = beltFor(e.rate, e.liquid);
      rows.push(e);
    });
    let sinkPts = 0;
    goals.forEach((r, id) => {
      sinkPts += r * ((IT.get(id) || {}).sink || 0);
      rows.push({kind: 'out', key: 'out:' + id, itemId: id, item: nameOf(id), rate: r, liquid: liquidOf(id), main: id === target, level: maxL + 1});
    });
    const shared = Array.from(steps.values()).filter((st) => st.roots && st.roots.size > 1).map((st) => nameOf(st.item));
    rows.push({kind: 'total', key: 'total', mode, rate: Math.round(rate * 100) / 100, sinkPts: Math.round(sinkPts), goals: goals.size, shared: shared.join(', '), limitBy: limitBy ? nameOf(limitBy) : '',
      reused: Array.from(reused.entries()).map(([id, r]) => ({id, item: nameOf(id), rate: r, liquid: liquidOf(id)})), reusable: p.planByp ? [] : both.map(nameOf),
      unused: unused.join(', '),
      machines: machinesTotal, mw: Math.round(mwTotal * 10) / 10, splitters, mergers, junctions, shards, sloops,
      steps: steps.size, rawKinds: Array.from(raw.keys()).filter((k) => (IT.get(k) || {}).raw).length,
      mix: Array.from(machineMix.entries()).sort((a, b) => b[1] - a[1]).map(([m, n]) => n + '× ' + m).join(', ')});
    return rows;
  };
})();
