// Förderung: Wie viele Miner, Pumpen oder Brunnen braucht eine Menge Rohstoff? Rechnet mit eurem höchsten Miner und den freien Knoten eurer Welt.
// gwPlan (planner.js) und der Stromplaner fragen hier nach. Ohne Spielstand gelten Miner Mk.2 und normale Knoten.
(function () {
  const PUR = [0.5, 1, 2], NAME = ['unrein', 'normal', 'rein'], MINER = {1: [60, 5], 2: [120, 15], 3: [240, 45]}, EXP = 1.321929;
  const WATER = 'Desc_Water_C', OIL = 'Desc_LiquidOil_C', GAS = 'Desc_NitrogenGas_C';
  const get = (id) => { const d = window.dash && window.dash.data ? window.dash.data(id) : null; return d && d.status === 'ok' && Array.isArray(d.data) ? d.data : null; };
  const memo = new WeakMap();
  // freie Knoten je Rohstoff: [unrein, normal, rein]; freie Gasbrunnen: Ausbeute je Druckerzeuger bei 100 %
  const world = () => {
    const nodes = get('nodes');
    if (!nodes) return null;
    if (memo.has(nodes)) return memo.get(nodes);
    const free = new Map(), wells = new Map();
    nodes.forEach((n) => {
      if (n.k === 'n' && n.r && n.p >= 0 && n.p <= 2) { if (!free.has(n.r)) free.set(n.r, [0, 0, 0]); if (!n.o) free.get(n.r)[n.p]++; }
      if (n.k === 's' && n.r && n.g != null) { const k = n.r + '|' + n.g, w = wells.get(k) || {r: n.r, sum: 0, n: 0, used: false}; w.sum += 60 * (PUR[n.p] || 1); w.n++; w.used = w.used || !!n.o; wells.set(k, w); }
    });
    const v = {free, wells: Array.from(wells.values()).filter((w) => !w.used).sort((a, b) => b.sum - a.sum)};
    memo.set(nodes, v);
    return v;
  };
  const built = () => { let m = 0; (get('machines') || []).forEach((x) => { const r = /^Build_MinerMk([123])_C$/.exec(x.t || ''); if (r) m = Math.max(m, Number(r[1])); }); return m; };
  const settings = (p) => {
    const w = Number(p.planMiner), c = Number(p.planMinerClock), t = Number(p.planNode);
    return {mk: w >= 1 && w <= 3 ? Math.round(w) : built() || 2, clock: c >= 1 && c <= 250 ? c / 100 : 1, node: p.planNode === '' || p.planNode == null || !(t >= 0 && t <= 2) ? null : Math.round(t)};
  };
  // Ergebnis: {n: Anzahl, name: Text dazu, mw: Strom, lack: Zahl ohne freien Knoten} oder null, wenn der Rohstoff nicht gefördert wird
  const need = (id, rate, p) => {
    if (!(rate > 1e-9)) return {n: 0, name: '', mw: 0, lack: 0};
    const s = settings(p || {}), W = world(), T = window.gwBeltTiers, top = (liq) => { const l = T && T.list(liq); return l && l.length ? l[l.length - 1][0] : Infinity; };
    const mwOf = (parts, base) => parts.reduce((a, c) => a + base * Math.pow(c, EXP), 0);
    if (id === WATER) { const per = 120 * s.clock, x = rate / per, n = Math.ceil(x - 1e-9); return {n, name: 'Wasserpumpe', mw: mwOf([s.clock * (x - n + 1)], 20) + (n - 1) * 20 * Math.pow(s.clock, EXP), lack: 0}; }
    if (id === GAS) {
      const l = W ? W.wells.filter((w) => w.r === id) : [];
      let left = rate, n = 0, src = 0, mw = 0;
      while (left > 1e-9) { const w = l[n], sum = (w ? w.sum : 480) * s.clock, f = Math.min(1, left / sum); mw += 150 * Math.pow(s.clock * f, EXP); left -= sum * f; src += w ? w.n : 6; n++; if (n > 500) break; }
      return {n, name: 'Ressourcenbrunnen (' + src + ' Quellen)', mw, lack: W ? Math.max(0, n - l.length) : 0};
    }
    const oil = id === OIL, base = oil ? [120, 40] : MINER[s.mk], cap = top(oil), per = PUR.map((f) => Math.min(cap, base[0] * f * s.clock)), clk = PUR.map((f) => Math.min(s.clock, cap / (base[0] * f)));
    const stock = s.node != null ? [0, 1, 2].map((i) => (i === s.node ? Infinity : 0)) : W ? (W.free.get(id) || [0, 0, 0]).slice() : [0, Infinity, 0], used = [0, 0, 0];
    let left = rate, mw = 0, lack = 0;
    for (let i = 2; i >= 0 && left > 1e-9; i--) {
      const n = Math.min(stock[i], Math.ceil(left / per[i] - 1e-9));
      if (!(n > 0)) continue;
      used[i] = n;
      const got = Math.min(left, n * per[i]), last = got / per[i] - (n - 1);
      mw += (n - 1) * base[1] * Math.pow(clk[i], EXP) + base[1] * Math.pow(clk[i] * last, EXP);
      left -= got;
    }
    if (left > 1e-9) { const x = left / per[1]; lack = Math.ceil(x - 1e-9); mw += (lack - 1) * base[1] * Math.pow(clk[1], EXP) + base[1] * Math.pow(clk[1] * (x - lack + 1), EXP); }
    const parts = [2, 1, 0].filter((i) => used[i]).map((i) => used[i] + ' ' + NAME[i]);
    if (lack) parts.push(lack + ' ohne freien Knoten');
    return {n: used[0] + used[1] + used[2] + lack, name: (oil ? 'Ölpumpe' : 'Miner Mk.' + s.mk) + (s.clock !== 1 ? ' mit ' + String(Math.round(s.clock * 1000) / 10).replace('.', ',') + ' %' : '') + ' (' + (parts.length === 1 && !lack ? NAME[[2, 1, 0].find((i) => used[i])] : parts.join(', ')) + ')', mw, lack};
  };
  window.gwFoerder = {need, built, world, settings};
})();
