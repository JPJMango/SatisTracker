// Stromplaner: „Eingänge → Strom“ (was geben meine Waren her?) und „Ziel → Bedarf“ (was brauche ich für x GW?).
// Der Rechenweg (window.gwStrom) hängt an gwPlan aus planner.js; Generatoren, Brennwerte und Rezepte kommen aus den Spieldaten.
(function () {
  if (!window.dash || !window.gwPlan) return;
  const WATER = 'Desc_Water_C', MATRIX = 'Desc_AlienPowerFuel_C';
  // Steht nicht in den Spieldaten: Atommüll je Brennstab, Geysire (Mittelwert, die Leistung schwankt), Alien Power Augmenter
  const WASTE = {Desc_NuclearFuelRod_C: ['Uranium Waste', 50], Desc_PlutoniumFuelRod_C: ['Plutonium Waste', 10]};
  const GEYSER = [100, 200, 400], APA = {mw: 500, plain: 0.1, fed: 0.3, matrix: 5, sloops: 10};
  // Strom der Förderung: eure Miner auf euren freien Knoten (foerderung.js)
  const digMW = (id, rate) => (window.gwFoerder ? window.gwFoerder.need(id, rate, dash.params ? dash.params() : {}).mw : 0);
  const parse = (v) => (typeof v === 'string' ? JSON.parse(v) : v || []);

  // ---------- Rechenweg ----------
  const setup = (recipes, items, wiki) => {
    const IT = new Map(items.map((i) => [i.id, i])), W = new Map((wiki.items || []).map((i) => [i.id, i])), made = new Set();
    recipes.forEach((r) => { if (!/^Recipe_Unpackage/.test(r.id)) made.add(parse(r.outs)[0][0]); });
    const gens = (wiki.buildings || []).filter((b) => b.gen && b.gen.mw > 0 && b.gen.fuels);
    const fuels = [];
    gens.forEach((g) => g.gen.fuels.forEach((id) => {
      const w = W.get(id), i = IT.get(id);
      if (!w || !i || !(w.mj > 0)) return;
      fuels.push({id, name: i.name, liquid: !!i.liquid, raw: !!i.raw, made: made.has(id), mj: w.mj, gen: g, mw: g.gen.mw, water: g.gen.water || 0, per: w.mj / 60,
        cat: /Nuclear/.test(g.id) ? 'atom' : /Biomass/.test(g.id) ? 'bio' : /Coal/.test(g.id) ? 'kohle' : 'treib'});
    }));
    return {recipes, items, IT, fuels, nameOf: (id) => (IT.get(id) || {}).name || id};
  };
  const base = (F, o) => ({planItem: F.id, planRate: 1, planMode: 'target', planPick: [], planInputs: [], planMore: [], planLocked: !!o.locked, planByp: true, planStep: []});
  const isExtra = (r) => r.kind === 'raw' && !r.supplied && r.itemId !== WATER;
  // Kleiner ist besser, von links nach rechts: gesperrte Rezepte, Handarbeit, fehlende Waren, dann Ausgabe oder Rohstoffe
  const rank = (C, rows, inMode) => {
    const t = rows.find((r) => r.kind === 'total'), out = t.rate;
    const raw = rows.filter((r) => r.kind === 'raw').reduce((a, r) => a + r.rate * ((C.IT.get(r.itemId) || {}).weight || 0), 0);
    return [rows.filter((r) => r.kind === 'step' && r.locked).length, rows.filter((r) => r.kind === 'raw' && r.hand).length, inMode ? rows.filter(isExtra).length : 0, inMode ? -out : raw, inMode ? raw / Math.max(1e-9, out) : t.mw];
  };
  const less = (a, b) => { for (let i = 0; i < a.length; i++) { const t = 1e-6 * Math.max(1, Math.abs(b[i])); if (a[i] < b[i] - t) return true; if (a[i] > b[i] + t) return false; } return false; };
  // Rezepte so wählen, dass der Brennstoff am meisten hergibt (Eingänge) oder am wenigsten Rohstoffe braucht (Ziel)
  const choose = (C, q, inMode) => {
    const run = (pk) => window.gwPlan(C.recipes, C.items, Object.assign({}, q, {planPick: Array.from(pk, (x) => x.join('='))}));
    let pk = new Map(), rows = run(pk), best = rank(C, rows, inMode);
    const t0 = performance.now();
    for (let pass = 0, ch = true; ch && pass < 6 && performance.now() - t0 < 2500; pass++) {
      ch = false;
      for (const s of rows.filter((r) => r.kind === 'step')) for (const o of s.options) {
        if (o.id === s.recipeId || (!o.unlocked && !q.planLocked)) continue;
        const p2 = new Map(pk).set(s.itemId, o.id), r2 = run(p2), k2 = rank(C, r2, inMode);
        if (inMode && !(r2.find((r) => r.kind === 'total').rate > 1e-9)) continue;
        if (less(k2, best)) { pk = p2; rows = r2; best = k2; ch = true; }
      }
    }
    return {rows, pick: Array.from(pk, (x) => x.join('='))};
  };
  const extractMW = (rows, all) => rows.filter((r) => r.kind === 'raw' && r.raw && (all || !r.supplied)).reduce((a, r) => a + digMW(r.itemId, r.rate), 0);
  const EMPTY = [{kind: 'total', machines: 0, mw: 0, rate: 0, mix: ''}];
  // Ergebnis für eine Menge Brennstoff: Generatoren, Eigenbedarf, Wasser, Abfall
  const result = (C, F, rate, rows, pick, o, info) => {
    const gross = rate * F.per, one = F.mw * o.clock, n = Math.max(rate > 0 ? 1 : 0, Math.ceil(gross / one - 1e-6)), t = rows.find((r) => r.kind === 'total');
    const water = gross * F.water * 60 / 1000, made = rate - (info.direct || 0), raws = rows.filter((r) => r.kind === 'raw');
    const extract = extractMW(rows, info.all) + digMW(WATER, water);
    return Object.assign({F, rate, made, rows, pick, gross, n, clock: o.clock, shards: n > 0 ? window.gwClock.shardsFor(o.clock) * n : 0, last: gross / one - (n - 1), water, factory: t.mw, machines: t.machines, mix: t.mix,
      extract, net: gross - t.mw - extract, raws, byps: rows.filter((r) => r.kind === 'byp'), waste: WASTE[F.id] ? {name: WASTE[F.id][0], rate: rate * WASTE[F.id][1]} : null,
      locked: rows.filter((r) => r.kind === 'step' && r.locked).map((r) => r.recipe), hand: raws.filter((r) => r.hand), extra: rows.filter(isExtra)}, info);
  };

  // Eingänge → Strom: ein Brennstoff
  const fromInputs = (C, F, inputs, o, known) => {
    const direct = inputs.get(F.id) || 0, rest = Array.from(inputs).filter(([id, v]) => id !== F.id && v > 1e-9 && id !== WATER), haveW = inputs.has(WATER) ? inputs.get(WATER) : Infinity;
    let rows = EMPTY, pick = [], made = 0, used = new Map(), list = [];
    if (F.made && rest.length) {
      // Ein knappes Zwischenprodukt würde sonst alles begrenzen: mit allen Eingängen, nur mit Rohstoffen und je einzeln rechnen
      const raws = rest.filter(([id]) => (C.IT.get(id) || {}).raw), sets = known ? [known.set.map((id) => [id, inputs.get(id) || 0]).filter((x) => x[1] > 1e-9)] : [rest];
      if (!known) { if (raws.length && raws.length < rest.length) sets.push(raws); if (rest.length > 1) rest.forEach((x) => { if (!raws.includes(x)) sets.push([x]); }); }
      let bk = null;
      sets.forEach((set) => {
        if (!set.length) return;
        const q = Object.assign(base(F, o), {planMode: 'input', planInputs: set.map((x) => x.join('='))});
        const r = known ? {rows: window.gwPlan(C.recipes, C.items, Object.assign({}, q, {planPick: known.pick})), pick: known.pick} : choose(C, q, true);
        const out = r.rows.find((x) => x.kind === 'total').rate, k = rank(C, r.rows, true);
        if (out > 1e-6 && (!bk || less(k, bk))) { bk = k; rows = r.rows; pick = r.pick; made = out; list = set; }
      });
    }
    let rate = direct + made;
    if (!(rate > 1e-6)) return null;
    // eigenes Wasser eingetragen: begrenzt Herstellung und Generatoren zusammen
    const wOf = (rs, rt) => rs.filter((r) => r.kind === 'raw' && r.itemId === WATER).reduce((a, r) => a + r.rate, 0) + rt * F.per * F.water * 60 / 1000;
    const w = wOf(rows, rate);
    let limitW = false, d2 = direct;
    if (w > haveW + 1e-6) {
      const f = haveW / w; limitW = true; d2 = direct * f; made *= f; rate *= f;
      if (made > 1e-9) rows = window.gwPlan(C.recipes, C.items, Object.assign(base(F, o), {planRate: made, planPick: pick, planInputs: list.map((x) => x.join('='))}));
    }
    rows.filter((r) => r.kind === 'raw' && r.supplied).forEach((r) => used.set(r.itemId, r.rate));
    if (d2 > 0) used.set(F.id, d2);
    if (inputs.has(WATER)) used.set(WATER, wOf(rows, rate));
    const t = rows.find((r) => r.kind === 'total');
    return result(C, F, rate, rows, pick, o, {direct: d2, used, set: list.map((x) => x[0]), limit: limitW ? C.nameOf(WATER) : made > 0 ? t.limitBy : F.name, all: false});
  };
  // Alle Eingänge zusammen ausnutzen: immer den besten Weg nehmen, das Verbrauchte abziehen, mit dem Rest weiter
  const mix = (C, inputs, paths, o) => {
    const left = new Map(inputs), parts = [], ok = paths.filter((x) => !x.locked.length && !x.hand.length && !x.extra.length && x.net > 1);
    for (let i = 0; i < 6; i++) {
      let best = null;
      ok.forEach((x) => { const r = fromInputs(C, x.F, left, o, {pick: x.pick, set: x.set}); if (r && !r.extra.length && r.net > 1 && (!best || r.net > best.net)) best = r; });
      if (!best) break;
      parts.push(best);
      best.used.forEach((v, id) => { if (left.has(id)) left.set(id, Math.max(0, left.get(id) - v)); });
    }
    return parts;
  };

  // Augmenter und Geysire. exist = heutige Kapazität in MW, sie wird mit verstärkt
  const boostOf = (o) => 1 + APA.plain * o.apa + APA.fed * o.apaFed;
  const matrixPlan = (C, o) => {
    if (!o.apaFed || !C.IT.has(MATRIX)) return null;
    const rows = window.gwPlan(C.recipes, C.items, Object.assign(base({id: MATRIX}, o), {planRate: APA.matrix * o.apaFed}));
    return {rows, mw: rows.find((r) => r.kind === 'total').mw + extractMW(rows, true), rate: APA.matrix * o.apaFed, locked: rows.some((r) => r.kind === 'step' && r.locked)};
  };
  const extras = (C, o) => {
    const geo = o.geo.reduce((a, n, i) => a + n * GEYSER[i], 0), apa = (o.apa + o.apaFed) * APA.mw, m = matrixPlan(C, o);
    return {geo, apa, B: boostOf(o), exist: o.exist || 0, matrix: m, need: m ? m.mw : 0};
  };
  // Nutzbarer Zuwachs: alles, was neu dazukommt, mit Verstärkung, minus Eigenbedarf
  const total = (gross, own, X) => { const add = gross + X.geo + X.apa, boost = (X.B - 1) * (add + X.exist); return {gross, geo: X.geo, apa: X.apa, boost, own, matrix: X.need, net: add + boost - own - X.need}; };

  // Ziel → Bedarf: Brennstoffmenge suchen, bis nach Abzug des Eigenbedarfs das Ziel übrig bleibt
  const forTarget = (C, F, target, o, X, pick) => {
    const at = (rate) => {
      const rows = F.made ? window.gwPlan(C.recipes, C.items, Object.assign(base(F, o), {planRate: rate, planPick: pick})) : [{kind: 'raw', itemId: F.id, item: F.name, rate, liquid: F.liquid, raw: F.raw, hand: !F.raw}].concat(EMPTY);
      return result(C, F, rate, rows, pick, o, {direct: 0, all: true});
    };
    const net = (r) => total(r.gross, r.factory + r.extract, X).net;
    if (total(0, 0, X).net >= target) return Object.assign(result(C, F, 0, EMPTY, pick, o, {direct: 0, all: true}), {enough: true});
    let hi = Math.max(1e-3, target / F.per), r = at(hi), i = 0;
    while (net(r) < target && i++ < 14) { hi *= 2; r = at(hi); }
    if (net(r) < target) return null;   // Herstellung braucht mehr Strom, als der Brennstoff liefert
    let lo = 0;
    for (let k = 0; k < 40 && hi - lo > 1e-7 * hi; k++) { const m = (lo + hi) / 2, x = at(m); if (net(x) < target) lo = m; else { hi = m; r = x; } }
    return r;
  };
  window.gwStrom = {setup, choose, base, fromInputs, mix, extras, total, forTarget, APA, GEYSER};
  if (!window.gwPU) return;

  // ---------- Oberfläche ----------
  const {fmt, mk, mwTxt, unitOf, byItem, surplusList, openPlan, gotoPlanner, freeOf} = window.gwPU;
  const KEY = 'gw-strom-v1', D0 = {mode: 'in', inputs: [], target: 10000, clock: 100, geo: [0, 0, 0], apa: 0, apaFed: 0, locked: false, cat: '', sel: ''};
  let S = JSON.parse(JSON.stringify(D0));
  const num = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
  let shown = null;   // gewählter Weg, für den Tab „Vorhaben“
  const clean = (raw) => {
    const o = raw && typeof raw === 'object' ? raw : {};
    return {mode: o.mode === 'ziel' ? 'ziel' : 'in', inputs: (Array.isArray(o.inputs) ? o.inputs : []).filter((x) => Array.isArray(x) && typeof x[0] === 'string' && x[1] >= 0).slice(0, 40).map((x) => [x[0], num(x[1], 0, 1e6, 0)]),
      target: num(o.target, 1, 1e7, D0.target), clock: num(o.clock, 1, 250, 100), geo: [0, 1, 2].map((i) => Math.round(num((o.geo || [])[i], 0, 99, 0))), apa: Math.round(num(o.apa, 0, 10, 0)), apaFed: Math.round(num(o.apaFed, 0, 10, 0)),
      locked: o.locked === true, cat: ['', 'kohle', 'treib', 'atom', 'bio'].includes(o.cat) ? o.cat : '', sel: typeof o.sel === 'string' ? o.sel : '', started: o.started === true};
  };
  try {
    S = clean(JSON.parse(localStorage.getItem(KEY) || '{}'));
  } catch (e) { /* Standard */ }
  const keep = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* egal */ } };
  const set = (ch) => { Object.assign(S, ch, {started: true}); keep(); dash.draw('stromplan'); };
  const button = (cls, txt, fn, id) => { const b = mk('button', cls, txt); b.type = 'button'; if (id) b.id = id; b.addEventListener('click', fn); return b; };
  const glyph = (id, name, cls) => window.gwPV.glyph(id, 'item', name, cls);
  const gw = (mw) => (mw < 0 ? '−' : '') + mwTxt(Math.abs(mw));
  let C = null, cRef = null;
  const ctx = () => {
    const r = dash.data('recipes'), i = dash.data('items'), w = dash.data('wiki');
    if (r.status !== 'ok' || i.status !== 'ok' || w.status !== 'ok') return null;
    if (cRef !== r.data) { cRef = r.data; C = setup(r.data, i.data, w.data[0] || {}); memo.key = ''; picks.clear(); }
    return C;
  };
  const over = (k) => { const r = dash.data('overview'); const x = r.status === 'ok' && r.data.find((y) => y.key === k); return x ? Number(x.value) * 1000 : 0; };
  const netz = () => over('gridGW') || over('capGW');   // Kraftwerke am Stromnetz
  const freeGeo = () => { const r = dash.data('nodes'), f = [0, 0, 0]; if (r.status === 'ok') r.data.forEach((n) => { if (n.k === 'g' && !n.o && n.p >= 0 && n.p <= 2) f[n.p]++; }); return f; };
  const opt = () => ({clock: S.clock / 100, locked: S.locked, geo: S.geo, apa: S.apa, apaFed: Math.min(S.apaFed, 10 - S.apa), exist: netz()});

  // Rechnen in Häppchen, damit die Oberfläche flüssig bleibt; je Einstellung gemerkt
  const memo = {key: '', list: [], mix: [], done: false}, picks = new Map();
  let job = 0;
  const compute = (o, X) => {
    const key = JSON.stringify([S.mode, S.mode === 'in' ? S.inputs : S.target, S.clock, S.locked, S.mode === 'in' ? 0 : [S.geo, S.apa, S.apaFed, o.exist]]);
    if (memo.key === key) return;
    Object.assign(memo, {key, list: [], mix: [], done: false});
    const my = ++job, inp = new Map();
    S.inputs.forEach(([id, v]) => inp.set(id, (inp.get(id) || 0) + v));
    const todo = S.mode === 'in' && !inp.size ? [] : C.fuels.slice();
    const step = () => {
      if (my !== job) return;
      const t0 = performance.now();
      while (todo.length && performance.now() - t0 < 25) {
        const F = todo.shift();
        try {
          let r;
          if (S.mode === 'in') r = fromInputs(C, F, inp, o);
          else {
            const pk = F.id + '|' + S.locked;
            if (F.made && !picks.has(pk)) picks.set(pk, choose(C, Object.assign(base(F, o), {planRate: 100}), false).pick);
            r = forTarget(C, F, S.target, o, X, picks.get(pk) || []);
          }
          if (r) memo.list.push(r);
        } catch (e) { console.error('Stromplan', F.id, e); }
      }
      if (todo.length) { setTimeout(step, 0); if (memo.list.length) paint(); return; }
      if (S.mode === 'in' && memo.list.length) memo.mix = mix(C, inp, memo.list, o);
      memo.done = true;
      paint();
    };
    setTimeout(step, 0);
  };
  const usable = (r) => !r.locked.length && !r.hand.length;
  const order = (a, b) => (usable(b) - usable(a)) || (S.mode === 'in' ? ((a.extra.length ? 1 : 0) - (b.extra.length ? 1 : 0)) || b.net - a.net : (a.rows === EMPTY ? 0 : score(a)) - (b.rows === EMPTY ? 0 : score(b)));
  const score = (r) => r.raws.reduce((a, x) => a + x.rate * ((C.IT.get(x.itemId) || {}).weight || 0), 0);

  // ---------- Eingänge wählen ----------
  let pop = null;
  const closePop = (focus) => { if (!pop) return; const p = pop; pop = null; p.el.remove(); p.b.setAttribute('aria-expanded', 'false'); if (focus) p.b.focus(); };
  document.addEventListener('pointerdown', (ev) => { if (pop && !pop.el.contains(ev.target) && !pop.b.contains(ev.target)) closePop(); });
  const setIn = (id, v) => { const l = S.inputs.slice(), i = l.findIndex((x) => x[0] === id); if (v == null) l.splice(i, 1); else if (i >= 0) l[i] = [id, v]; else l.push([id, v]); set({inputs: l}); };
  // Waren, aus denen über irgendeinen Weg Brennstoff wird
  let feed = null, feedRef = null;
  const feeds = () => {
    if (feedRef === cRef) return feed;
    feedRef = cRef; feed = new Set(C.fuels.map((f) => f.id));
    const recs = C.recipes.filter((r) => !/^Recipe_Unpackage/.test(r.id)).map((r) => [parse(r.outs)[0][0], parse(r.ins).map((x) => x[0])]);
    for (let ch = true; ch;) { ch = false; recs.forEach(([o, ins]) => { if (feed.has(o)) ins.forEach((i) => { if (!feed.has(i)) { feed.add(i); ch = true; } }); }); }
    return feed;
  };
  const adder = () => {
    const wrap = mk('span', 'gw-pk-addw'), b = button('gw-btn gw-pk-add', '+ Eingang', () => { if (pop) { closePop(); return; } show(); }, 'gw-st-add');
    b.setAttribute('aria-expanded', 'false');
    const show = () => {
      const el = mk('div', 'gw-pk-pop'), inp = mk('input'), list = mk('div', 'gw-pk-list'), have = new Set(S.inputs.map((x) => x[0]));
      inp.type = 'search'; inp.placeholder = 'Ware suchen'; inp.setAttribute('aria-label', 'Eingang suchen');
      const row = (id, v, sub) => { const n = C.nameOf(id), o = button('gw-pk-opt', '', () => { closePop(); setIn(id, v); }); o.append(glyph(id, n, 'sm'), mk('span', 'gw-pk-on', n), mk('span', 'gw-pk-osub', sub)); return o; };
      const group = (t, rows) => { if (rows.length) list.append(mk('div', 'gw-pk-grp', t), ...rows); }, u = (id) => unitOf((C.IT.get(id) || {}).liquid);
      const fill = () => {
        list.replaceChildren();
        const t = inp.value.trim().toLowerCase(), f = feeds();
        if (t) {
          const hit = C.items.filter((i) => f.has(i.id) && !have.has(i.id) && i.name.toLowerCase().includes(t)).slice(0, 40);
          group('Treffer', hit.map((i) => row(i.id, 600, '600' + u(i.id) + '/min')));
          if (!hit.length) list.append(mk('div', 'gw-pk-grp', 'Daraus wird kein Strom, oder die Ware ist schon eingetragen.'));
          return;
        }
        const fuel = new Set(C.fuels.map((x) => x.id)), sur = surplusList().filter(([id]) => f.has(id) && !have.has(id));
        group('Eure Überschüsse laut Soll, direkt verbrennbar', sur.filter(([id]) => fuel.has(id)).map(([id, v]) => row(id, v, fmt(v) + u(id) + ' übrig')));
        group('Rohstoffe', ['Desc_LiquidOil_C', 'Desc_Coal_C', 'Desc_Sulfur_C', 'Desc_NitrogenGas_C', 'Desc_OreUranium_C', WATER].filter((id) => C.IT.has(id) && !have.has(id)).map((id) => row(id, 600, '600' + u(id) + '/min')));
        group('Weitere Überschüsse', sur.filter(([id]) => !fuel.has(id)).map(([id, v]) => row(id, v, fmt(v) + u(id) + ' übrig')));
      };
      inp.addEventListener('input', fill);
      el.addEventListener('keydown', (ev) => {
        const o = Array.from(list.querySelectorAll('.gw-pk-opt')), i = o.indexOf(document.activeElement);
        if (ev.key === 'Escape') { ev.stopPropagation(); closePop(true); } else if (ev.key === 'ArrowDown') { ev.preventDefault(); if (o.length) o[Math.min(o.length - 1, i + 1)].focus(); } else if (ev.key === 'ArrowUp') { ev.preventDefault(); if (i <= 0) inp.focus(); else o[i - 1].focus(); } else if (ev.key === 'Enter' && ev.target === inp && o[0]) { ev.preventDefault(); o[0].click(); }
      });
      fill(); el.append(inp, list); wrap.append(el); pop = {el, b}; b.setAttribute('aria-expanded', 'true');
      const hr = b.closest('.gw-st').getBoundingClientRect(), pr = el.getBoundingClientRect(); if (pr.right > hr.right) el.style.left = Math.min(0, hr.right - pr.right) + 'px';
      inp.focus();
    };
    wrap.append(b);
    return wrap;
  };
  const number = (id, v, label, lo, hi, fn, step) => {
    const n = mk('input'); n.type = 'number'; n.min = lo; n.max = hi; n.step = step || '1'; n.value = v; n.id = id; n.setAttribute('aria-label', label);
    n.addEventListener('change', () => { const x = Number(n.value); if (n.value === '' || !Number.isFinite(x)) { n.value = v; return; } fn(Math.min(hi, Math.max(lo, step === 'any' ? Math.round(x * 100) / 100 : Math.round(x)))); });
    return n;
  };

  // ---------- Kopf: Modus, Eingänge oder Ziel, Zubehör ----------
  const head = (o, X) => {
    const box = mk('div', 'gw-st-head'), r1 = mk('div', 'gw-st-row'), seg = mk('div', 'gw-seg');
    seg.setAttribute('role', 'radiogroup'); seg.setAttribute('aria-label', 'Frage');
    [['in', 'Eingänge → Strom'], ['ziel', 'Ziel → Bedarf']].forEach(([v, t]) => { const l = mk('label'), i = mk('input'); i.type = 'radio'; i.name = 'gw-st-mode'; i.value = v; i.checked = S.mode === v; i.id = 'gw-st-m-' + v; i.addEventListener('change', () => set({mode: v, sel: ''})); l.append(i, mk('span', null, t)); seg.append(l); });
    r1.append(seg);
    if (window.gwVorhaben) { const v = window.gwVorhaben.stromButton(); v.classList.add('gw-st-vh'); r1.append(v); }
    if (S.mode === 'ziel') {
      const l = mk('label', 'gw-st-f', 'Ich will '); l.append(number('gw-st-target', S.target / 1000, 'Ziel in GW', 0.001, 10000, (v) => set({target: v * 1000}), 'any'), ' GW mehr'); r1.append(l);
      const q = mk('span', 'gw-tkrow'); [1, 5, 10, 25, 50].forEach((v) => { const b = button('gw-btn gw-btn-s', v + ' GW', () => set({target: v * 1000}), 'gw-st-q' + v); b.setAttribute('aria-pressed', String(S.target === v * 1000)); q.append(b); }); r1.append(q);
    }
    box.append(r1);
    if (S.mode === 'in') {
      const r = mk('div', 'gw-st-row'); r.append(mk('span', 'gw-pk-lbl', 'Eingänge'));
      S.inputs.forEach(([id, v]) => {
        const it = C.IT.get(id) || {name: id}, c = mk('span', 'gw-pk-io'), have = byItem('balance').get(id), x = button('gw-x', '×', () => setIn(id, null));
        x.setAttribute('aria-label', it.name + ' entfernen');
        c.append(glyph(id, it.name, 'sm'), number('gw-st-n-' + id, v, it.name + ' pro Minute', 0, 1e6, (n) => setIn(id, n), 'any'), mk('span', null, (it.liquid ? 'm³ ' : '') + it.name));
        if (have && !have.raw && v > Math.max(0, freeOf(id)) + 0.1) c.append(mk('span', 'gw-pk-note warn', freeOf(id) >= 0.1 ? 'nur ' + fmt(freeOf(id)) + ' frei' : have.net >= 0.1 ? 'schon für Projekte verplant' : 'ihr habt nichts übrig'));
        c.append(x); r.append(c);
      });
      if (!S.inputs.length) r.append(mk('span', 'lbl', 'Was habt ihr pro Minute?'));
      r.append(adder()); box.append(r);
    }
    const r3 = mk('div', 'gw-st-row gw-st-opts'), l1 = mk('label', 'gw-st-f', 'Generatoren mit ');
    l1.append(number('gw-st-clock', S.clock, 'Takt der Generatoren in Prozent', 1, 250, (v) => set({clock: v}), 'any'), ' %'); r3.append(l1);
    [100, 150, 200, 250].forEach((v) => { const b = button('gw-btn gw-btn-s', v + ' %', () => set({clock: v}), 'gw-st-c' + v); b.setAttribute('aria-pressed', String(S.clock === v)); r3.append(b); });
    const l2 = mk('label', 'gw-check'), c2 = mk('input'); c2.type = 'checkbox'; c2.checked = S.locked; c2.id = 'gw-st-locked'; c2.addEventListener('change', () => set({locked: c2.checked})); l2.append(c2, ' gesperrte Rezepte erlauben'); r3.append(l2);
    box.append(r3);
    const r4 = mk('div', 'gw-st-row gw-st-opts'), fg = freeGeo(), l3 = mk('span', 'gw-st-f', 'Geysire ');
    ['unrein', 'normal', 'rein'].forEach((t, i) => { l3.append(number('gw-st-g' + i, S.geo[i], 'Geysire ' + t, 0, 99, (v) => set({geo: S.geo.map((x, j) => (j === i ? v : x))})), mk('span', 'lbl', t + ' (' + fg[i] + ' frei)')); });
    const l4 = mk('span', 'gw-st-f', 'Alien Power Augmenter ');
    l4.append(number('gw-st-a0', S.apa, 'Augmenter ohne Matrix', 0, 10, (v) => set({apa: v, apaFed: Math.min(S.apaFed, 10 - v)})), mk('span', 'lbl', 'ohne'), number('gw-st-a1', S.apaFed, 'Augmenter mit Alien Power Matrix', 0, 10, (v) => set({apaFed: v, apa: Math.min(S.apa, 10 - v)})), mk('span', 'lbl', 'mit Matrix'),
      window.gwInfo('Jeder Augmenter liefert 500 MW und verstärkt das ganze Netz, auch eure heutigen Kraftwerke: um 10 %, mit 5 Alien Power Matrix pro Minute um 30 %. Einer kostet 10 Somersloops. Geysire schwanken, gerechnet wird mit dem Mittelwert (100, 200, 400 MW).'));
    r4.append(l3, l4); box.append(r4);
    return box;
  };

  // ---------- Liste der Wege ----------
  const CATS = [['', 'Alle'], ['treib', 'Treibstoff'], ['kohle', 'Kohle'], ['atom', 'Atomkraft'], ['bio', 'Biomasse']];
  const sumOf = (parts, X) => total(parts.reduce((a, r) => a + r.gross, 0), parts.reduce((a, r) => a + r.factory + r.extract, 0), X);
  const entries = (X) => {
    const l = memo.list.slice().sort(order).filter((r) => !S.cat || r.F.cat === S.cat).map((r) => ({id: r.F.id, parts: [r], T: sumOf([r], X)}));
    if (S.mode === 'in' && memo.mix.length > 1 && !S.cat) l.unshift({id: 'mix', parts: memo.mix, T: sumOf(memo.mix, X)});
    return l;
  };
  const listBox = (E, cur) => {
    const box = mk('div', 'gw-st-list'), f = mk('div', 'gw-st-row gw-st-cats'); f.setAttribute('role', 'group'); f.setAttribute('aria-label', 'Kraftwerke');
    CATS.forEach(([v, t]) => { const b = button('gw-btn gw-btn-s', t, () => set({cat: v, sel: ''}), 'gw-st-k-' + (v || 'alle')); b.setAttribute('aria-pressed', String(S.cat === v)); f.append(b); });
    box.append(f);
    const mx = Math.max(1, ...E.map((e) => (S.mode === 'in' ? e.T.net : score(e.parts[0]))));
    E.forEach((e) => {
      const r = e.parts[0], isMix = e.id === 'mix', b = button('gw-st-way', '', () => set({sel: e.id}), 'gw-st-w-' + e.id), t = mk('span', 'gw-st-t'), v = S.mode === 'in' ? e.T.net : score(r);
      b.setAttribute('aria-pressed', String(e === cur));
      b.dataset.key = e.id;
      t.append(mk('b', null, isMix ? 'Alles zusammen' : r.F.name));
      if (!isMix && r.locked.length) t.append(mk('span', 'gw-tag', 'gesperrt'));
      if (!isMix && r.hand.length) t.append(mk('span', 'gw-tag', 'von Hand sammeln'));
      t.append(mk('span', 'lbl', isMix ? e.parts.map((x) => x.F.name).join(' + ') : r.enough ? 'nicht nötig, Geysire und Augmenter reichen' : fmt(r.n) + '× ' + r.F.gen.name + ' · ' + fmt(r.rate) + unitOf(r.F.liquid) + '/min'));
      if (S.mode === 'in' && !isMix && r.extra.length) t.append(mk('span', 'warn', 'braucht dazu ' + r.extra.map((x) => fmt(x.rate) + unitOf(x.liquid) + ' ' + x.item).join(', ')));
      const big = mk('span', 'gw-st-v'); big.append(mk('b', e.T.net < 0 ? 'bad' : null, S.mode === 'in' ? gw(e.T.net) : fmt(r.machines + r.n)), mk('span', 'lbl', S.mode === 'in' ? 'nutzbar' : 'Gebäude'));
      const m = mk('span', 'gw-pv-meter'), i = mk('i'); i.style.width = Math.max(1, 100 * Math.max(0, v) / mx) + '%'; m.append(i);
      b.append(isMix ? glyph(r.F.id, r.F.name) : glyph(r.F.id, r.F.name), t, big, m);
      box.append(b);
    });
    if (S.mode === 'ziel' && E.length) box.append(mk('p', 'lbl', 'Balken: Rohstoffbedarf, seltene Rohstoffe zählen mehr. Der sparsamste Weg steht oben.'));
    if (!memo.done && !(S.mode === 'in' && !S.inputs.length)) box.append(mk('p', 'lbl', 'rechnet …'));
    else if (!E.length) box.append(mk('p', 'note', S.mode === 'in' ? (S.inputs.length ? 'Aus diesen Eingängen wird mit ' + (S.locked ? 'keinem' : 'euren freigeschalteten') + ' Rezepten kein Strom.' : 'Tragt oben ein, was ihr habt, zum Beispiel 600 m³ Crude Oil. Dann stehen hier alle Wege, daraus Strom zu machen.') : 'Kein Weg erreicht das Ziel.'));
    return box;
  };

  // ---------- Details ----------
  const line = (k, v, cls) => { const r = mk('div', 'gw-st-l' + (cls ? ' ' + cls : '')); r.append(mk('span', null, k), mk('b', null, v)); return r; };
  const sec = (t, ...kids) => { const s = mk('section'); s.append(mk('h4', null, t), ...kids.filter(Boolean)); return s; };
  const flow = (id, name, rate, liquid, note, cls) => { const r = mk('div', 'gw-pk-flow'); r.append(mk('b', null, fmt(rate) + unitOf(liquid)), mk('span', null, name)); if (note) r.append(mk('small', cls || null, note)); return r; };
  const details = (e, X) => {
    const box = mk('aside', 'gw-st-det'); box.setAttribute('aria-label', 'Details');
    if (!e) { box.append(mk('p', 'note', 'Links einen Weg wählen.')); return box; }
    const T = e.T, P = e.parts, cap = netz(), use = (over('gridMax') || over('consMax')), big = mk('div', 'gw-st-big');
    big.append(mk('b', T.net < 0 ? 'bad' : null, gw(T.net)), mk('span', 'lbl', ' nutzbarer Strom mehr'));
    const A = mk('section'); A.append(big);
    if (cap) { const after = cap + T.gross + T.geo + T.apa + T.boost, u = use + T.own + T.matrix; A.append(mk('div', 'lbl', 'Euer Netz: ' + gw(cap) + ' → ' + gw(after) + ' Kapazität bei höchstens ' + gw(u) + ' Verbrauch')); }
    const acts = mk('div', 'gw-pk-acts'), one = P.length === 1 ? P[0] : null;
    if (one && one.made > 1e-6 && one.F.made) acts.append(button('gw-btn gw-btn-s', one.F.name + ' im Produktionsplaner', () => {
      const p = {planItem: one.F.id, planRate: Math.round(one.made * 100) / 100, planMode: 'target', planPick: one.pick, planMore: [], planByp: true, planLocked: S.locked, planStep: [], planOC: false, planSloop: 'none',
        planInputs: S.mode === 'in' ? S.inputs.filter(([id, v]) => one.set.includes(id) && v > 0).map((x) => x.join('=')) : []};
      openPlan(p); gotoPlanner();
    }, 'gw-st-open'));
    A.append(acts); box.append(A);
    box.append(sec('Rechnung', line('Generatoren', '+' + gw(T.gross)), T.geo ? line('Geysire (Mittel)', '+' + gw(T.geo)) : null, T.apa ? line('Augmenter', '+' + gw(T.apa)) : null, T.boost ? line('Verstärkung des Netzes', '+' + gw(T.boost)) : null,
      P.some((r) => r.factory) ? line('Brennstoff herstellen', '−' + gw(P.reduce((a, r) => a + r.factory, 0))) : null, P.some((r) => r.extract > 0.05) ? line('Miner, Pumpen und Brunnen', '−' + gw(P.reduce((a, r) => a + r.extract, 0))) : null,
      T.matrix ? line('Alien Power Matrix herstellen', '−' + gw(T.matrix)) : null, line('Nutzbar', gw(T.net), 'sum')));
    const gen = P.filter((r) => r.n), cost = new Map();
    gen.forEach((r) => (r.F.gen.cost || []).forEach(([id, a]) => cost.set(id, (cost.get(id) || 0) + a * r.n)));
    if (gen.length) box.append(sec('Kraftwerke', ...gen.map((r) => { const d = mk('div'); d.append(mk('b', null, fmt(r.n) + '× ' + r.F.gen.name), mk('span', 'lbl', ' mit ' + r.F.name + ', ' + fmt(S.clock) + ' %' + (r.last < 0.999 ? ', das letzte ' + fmt(r.last * S.clock, 0) + ' %' : '') + (r.shards ? ' · ' + fmt(r.shards) + ' Shards' : '')), flow(r.F.id, r.F.name, r.rate, r.F.liquid, r.made > 1e-6 && r.direct > 1e-6 ? fmt(r.direct) + ' vorhanden, ' + fmt(r.made) + ' hergestellt' : r.direct ? 'vorhanden' : 'pro Minute')); if (r.water) d.append(flow(WATER, C.nameOf(WATER), r.water, true, 'für die Kraftwerke')); return d; })));
    if (S.mode === 'in') {
      const used = new Map(); P.forEach((r) => r.used.forEach((v, id) => used.set(id, (used.get(id) || 0) + v)));
      box.append(sec('Eure Eingänge', ...S.inputs.map(([id, v]) => { const u = used.get(id) || 0, it = C.IT.get(id) || {}; return flow(id, C.nameOf(id), u, it.liquid, u < 1e-6 ? 'wird nicht gebraucht' : v - u > 0.05 ? fmt(v - u) + ' bleiben' : 'ganz genutzt'); }),
        one && one.limit && S.inputs.length > 1 ? mk('div', 'lbl', 'Begrenzt durch ' + one.limit) : null));
    }
    const need = new Map(); P.forEach((r) => (S.mode === 'in' ? r.rows.filter((x) => x.kind === 'raw' && !x.supplied && !S.inputs.some((i) => i[0] === x.itemId)) : r.raws).forEach((x) => { const n = need.get(x.itemId) || {x, v: 0}; n.v += x.rate; need.set(x.itemId, n); }));
    if (need.size) box.append(sec(S.mode === 'in' ? 'Braucht dazu pro Minute' : 'Rohstoffe pro Minute', ...Array.from(need.values()).sort((a, b) => b.v - a.v).map(({x, v}) => { const f = byItem('balance').get(x.itemId), free = f && f.raw ? f.net : null; return flow(x.itemId, x.item, v, x.liquid, x.hand ? 'von Hand' : x.itemId === WATER ? '' : free != null ? (free >= v ? 'habt ihr übrig' : free > 0.5 ? 'ihr habt ' + fmt(free) + ' übrig' : 'nichts übrig') : '', free != null && free < v ? 'warn' : ''); })));
    const mach = P.filter((r) => r.machines);
    if (mach.length) box.append(sec('Fabrik für den Brennstoff', ...mach.map((r) => mk('div', null, (P.length > 1 ? r.F.name + ': ' : '') + fmt(r.machines) + ' Maschinen (' + r.mix + ')'))));
    const byp = P.flatMap((r) => r.byps), waste = P.map((r) => r.waste).filter(Boolean), lock = Array.from(new Set(P.flatMap((r) => r.locked)));
    if (byp.length || waste.length) box.append(sec('Bleibt übrig pro Minute', ...byp.map((x) => flow(x.itemId, x.item, x.rate, x.liquid)), ...waste.map((w) => flow('', w.name, w.rate, false, 'radioaktiv, muss gelagert oder weiterverarbeitet werden', 'warn'))));
    if (lock.length) box.append(mk('div', 'warn', 'Noch nicht freigeschaltet: ' + lock.join(', ')));
    if (X.matrix) box.append(mk('div', X.matrix.locked ? 'warn' : 'lbl', fmt(X.matrix.rate) + ' Alien Power Matrix/min nötig' + (X.matrix.locked ? ', das Rezept dafür ist noch gesperrt' : '')));
    if (S.apa + S.apaFed) { const st = byItem('storage').get('Desc_WAT1_C'), n = (S.apa + S.apaFed) * APA.sloops; box.append(mk('div', st && st.amount >= n ? 'lbl' : 'warn', fmt(n) + ' Somersloops für die Augmenter, im Lager ' + fmt(st ? st.amount : 0))); }
    if (cost.size) box.append(sec('Baukosten der Kraftwerke', ...Array.from(cost).map(([id, a]) => { const st = byItem('storage').get(id), h = st ? st.amount : 0; return flow(id, C.nameOf(id), a, false, h >= a ? 'im Lager' : 'es fehlen ' + fmt(a - h), h >= a ? '' : 'warn'); })));
    return box;
  };

  // ---------- Zeichnen ----------
  let root = null, bigWas = null, barWas = new Map();
  const paint = () => {
    if (!root || !root.isConnected || !C) return;
    const o = opt(), X = extras(C, o), E = entries(X);
    // Ohne eigene Wahl steht rechts immer der beste Weg, auch während noch gerechnet wird
    const cur = E.find((e) => e.id === S.sel) || E[0];
    shown = cur || null;
    const M = window.gwMotion, rects = M ? M.rects(root, '.gw-st-way') : null, act = document.activeElement, fid = act && root.contains(act) ? act.id : '', old = root.querySelector('.gw-st-list'), y = old ? old.scrollTop : 0;
    const body = root.querySelector('.gw-st-body');
    body.replaceChildren(listBox(E, cur), details(cur, X));
    body.firstChild.scrollTop = y;
    if (M) {   // Wege gleiten an ihren Platz, Balken wachsen, die große Zahl zählt mit
      M.flip(root, '.gw-st-way', rects);
      const now = new Map();
      root.querySelectorAll('.gw-st-way').forEach((e) => { const i = e.querySelector('.gw-pv-meter i'), v = parseFloat(i.style.width); now.set(e.dataset.key, v); M.bar(i, barWas.has(e.dataset.key) ? barWas.get(e.dataset.key) : barWas.size ? 1 : null, v); });
      if (now.size) barWas = now;
      const b = root.querySelector('.gw-st-big b'), t = b ? b.textContent : null;
      if (t != null) { if (bigWas != null && bigWas !== t) M.count(b, bigWas, t); bigWas = t; }
    }
    const f = fid && document.getElementById(fid); if (f && document.activeElement !== f) f.focus({preventScroll: true});
  };
  dash.draw('stromplan', (el) => {
    if (!ctx()) return;
    el.classList.remove('dash-skeleton');
    root = el;
    // Erster Besuch: mit dem größten direkt verbrennbaren Überschuss beginnen
    if (!S.started && !S.inputs.length) { const fuel = new Set(C.fuels.map((f) => f.id)), s = surplusList().find(([id]) => fuel.has(id)); S.inputs = s ? [s] : [['Desc_LiquidOil_C', 600]]; }
    const act = document.activeElement, fid = act && el.contains(act) ? act.id : '';
    pop = null;
    const o = opt(), X = extras(C, o), box = mk('div', 'gw-st' + (el.clientWidth < 760 ? ' schmal' : ''));
    box.append(head(o, X), mk('div', 'gw-st-body'));
    el.replaceChildren(box);
    const top = box.getBoundingClientRect().top + scrollY;
    box.style.setProperty('--st-h', Math.max(560, Math.floor(innerHeight - gwRand() - 14 - top)) + 'px');
    compute(o, X);
    paint();
    const f = fid && document.getElementById(fid); if (f) f.focus({preventScroll: true});
  });
  // Für den Tab „Vorhaben“: Einstellungen samt Kurzfassung mitnehmen und wieder öffnen
  window.gwStromTab = {
    clean,
    get: () => {
      const way = shown ? (shown.id === 'mix' ? shown.parts.map((x) => x.F.name).join(' + ') : shown.parts[0].F.name) : '';
      const n = S.mode === 'ziel' ? gw(S.target) + ' mehr' : 'Strom aus ' + (S.inputs.map(([id]) => (C ? C.nameOf(id) : id)).slice(0, 3).join(', ') || 'Eingängen');
      return {n: n + (S.mode === 'ziel' && way ? ' mit ' + way : ''), r: shown ? (S.mode === 'ziel' ? shown.parts.map((x) => fmt(x.n) + '× ' + x.F.gen.name).join(', ') : way + ': ' + gw(shown.T.net)) : '', s: JSON.parse(JSON.stringify(S))};
    },
    open: (s) => { S = Object.assign(clean(s), {started: true}); keep(); dash.draw('stromplan'); }
  };
  let rt = 0; window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => dash.draw('stromplan'), 150); });
})();
