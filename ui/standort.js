// Ausbau, Ansicht „Fabrik planen“: Produkt und Menge wählen, dann sucht die App Rohstoffknoten in der Umgebung und schlägt einen Standort,
// die Knoten je Rohstoff und Module mit Maschinen vor. Der Rechenweg (window.gwStandort: quellen, belegen, orte, module) kommt ohne Oberfläche aus.
// Der umgekehrte Weg (Vorkommen eintragen, was lässt sich daraus bauen) steht in ausbau.js.
(function () {
  const WATER = 'Desc_Water_C', OIL = 'Desc_LiquidOil_C';
  const MULT = [0.5, 1, 2], MINER = {1: 60, 2: 120, 3: 240};
  const EXTRA = 80;      // Meter, die ein zusätzlicher Knoten „kostet“ (Miner, Anschluss): lieber ein reiner Knoten als drei unreine nebenan
  const weit = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, (a.z == null || b.z == null ? 0 : a.z - b.z));

  // ---------- Rechenweg ----------
  // Förderstellen aus den Knoten (gwNodes.rows()): Erz und Öl je Knoten, Brunnen als Ganzes. o: {mk, clock, belt, pipe}; cap = Menge pro Minute,
  // die ein Förderer dort schafft, höchstens so viel wie das beste Band oder Rohr trägt. Wasser fehlt absichtlich: Pumpen brauchen keinen Knoten.
  function quellen(rows, o) {
    const out = [];
    rows.forEach((r) => {
      if (!r.res || r.res === WATER) return;
      if (r.k === 'n' && r.pur >= 0) {
        const oil = r.res === OIL;
        out.push({key: 'n:' + Math.round(r.x) + ':' + Math.round(r.y), art: 'n', res: r.res, x: r.x, y: r.y, z: r.z, pur: r.pur, occ: !!r.o, e: r.e, rows: [r],
          cap: Math.min(oil ? o.pipe : o.belt, (oil ? 120 : MINER[o.mk]) * MULT[r.pur] * o.clock)});
      } else if (r.k === 'c') {
        const sats = r.sats.filter((s) => s.pur >= 0);
        if (sats.length) out.push({key: 'w:' + Math.round(r.x) + ':' + Math.round(r.y), art: 'w', res: r.res, x: r.x, y: r.y, z: r.z, pur: -1, occ: !!r.o || r.sats.some((s) => s.o), e: r.e, rows: r.sats,
          cap: sats.reduce((a, s) => a + Math.min(o.pipe, 60 * MULT[s.pur] * o.clock), 0)});
      }
    });
    return out;
  }
  // Bedarf (Map Rohstoff → Menge) an einem Ort aus freien Förderstellen decken: nahe und ergiebige zuerst, danach fällt weg, was nicht nötig ist
  function belegen(ort, by, bedarf, R) {
    const picks = [], miss = new Map(), avail = new Map();
    let len = 0, frac = 0;
    bedarf.forEach((need, res) => {
      const pool = (by.get(res) || []).map((s) => ({s, d: weit(s, ort)})).filter((x) => x.d <= R), take = [];
      avail.set(res, pool.reduce((a, x) => a + x.s.cap, 0));
      let left = need;
      while (left > 1e-6 && pool.length) {
        let b = 0, bs = Infinity;
        for (let i = 0; i < pool.length; i++) { const v = (pool[i].d + EXTRA) / Math.min(pool[i].s.cap, left); if (v < bs) { bs = v; b = i; } }
        const x = pool.splice(b, 1)[0];
        take.push(x);
        left -= x.s.cap;
      }
      take.sort((a, b) => b.d - a.d);
      for (let i = 0; i < take.length;) { if (left + take[i].s.cap <= 1e-6) { left += take[i].s.cap; take.splice(i, 1); } else i++; }
      let rest = need;
      take.reverse().forEach((x) => { x.use = Math.min(rest, x.s.cap); rest -= x.use; len += x.d + EXTRA; picks.push(x); });
      if (left > 1e-6) { miss.set(res, left); frac += left / need; }
    });
    return {ort, picks, miss, avail, len, frac};
  }
  const besser = (a, b) => (Math.abs(a.frac - b.frac) > 1e-6 ? a.frac < b.frac : a.wert < b.wert);
  // Bis zu drei Standorte, bester zuerst. start: null (überall) oder {x, y, z, r}; R: Umkreis in m um den Start, sonst um den Standort
  // nah: Orte eurer Fabrik (Inseln); bei sonst gleich guten Stellen gewinnt die nähere
  function orte(src, bedarf, start, R, skip, nah) {
    const inR = (s) => !start || Math.max(0, Math.hypot(s.x - start.x, s.y - start.y) - (start.r || 0)) <= R;
    const free = src.filter((s) => bedarf.has(s.res) && !s.occ && !(skip && skip.has(s.key)) && inR(s)), by = new Map();
    free.forEach((s) => { if (!by.has(s.res)) by.set(s.res, []); by.get(s.res).push(s); });
    const rad = start ? Infinity : R;
    const zurFabrik = (o) => (nah && nah.length ? Math.min(...nah.map((i) => Math.max(0, Math.hypot(o.x - i.x, o.y - i.y) - (i.r || 0)))) : 0);
    const an = (o) => { const e = belegen(o, by, bedarf, rad); e.wert = e.len + (start ? 0.25 * Math.max(0, Math.hypot(o.x - start.x, o.y - start.y) - (start.r || 0)) : 0.05 * zurFabrik(o)); return e; };
    const cand = free.map((s) => ({x: s.x, y: s.y, z: s.z}));
    if (start) cand.push({x: start.x, y: start.y, z: start.z});
    if (!cand.length) return [];
    const list = cand.map(an).sort((a, b) => (besser(a, b) ? -1 : besser(b, a) ? 1 : 0)), out = [];
    for (const e0 of list) {
      if (out.length >= 3) break;
      if (out.some((o) => weit(o.ort, e0.ort) < 400)) continue;
      // Mitte der gewählten Knoten suchen (kürzeste Summe der Wege), solange es besser wird
      let e = e0;
      for (let i = 0; i < 12 && e.picks.length > 1; i++) {
        let sx = 0, sy = 0, sz = 0, sw = 0;
        e.picks.forEach((p) => { const w = 1 / Math.max(5, p.d); sx += p.s.x * w; sy += p.s.y * w; sz += p.s.z * w; sw += w; });
        const n = an({x: sx / sw, y: sy / sw, z: sz / sw});
        if (!besser(n, e)) break;
        e = n;
      }
      const sig = (q) => q.picks.map((p) => p.s.key).sort().join();
      if (out.some((o) => weit(o.ort, e.ort) < 400 || sig(o) === sig(e))) continue;
      // ein weiterer Vorschlag, dem mehr fehlt als dem besten, hilft niemandem
      if (out.length && e.frac > out[0].frac + 1e-6) break;
      out.push(e);
    }
    return out.sort((a, b) => (besser(a, b) ? -1 : besser(b, a) ? 1 : 0));
  }
  // Module: je Schritt eines. Trägt ein Band oder Rohr die Menge nicht, wird das Modul in gleiche Teile zerlegt, die je eine Leitung versorgt.
  function module(rows) {
    const steps = rows.filter((r) => r.kind === 'step').sort((a, b) => a.level - b.level || b.machines - a.machines), nr = new Map(steps.map((s, i) => [s.key, i + 1]));
    return steps.map((s, i) => {
      const n = Math.min(s.machines, Math.max(1, ...s.ins.concat(s.outs).map((x) => (x.lines || [1]).length)));
      const to = rows.filter((e) => e.kind === 'edge' && e.from === s.key), ziel = to.map((e) => nr.get(e.to)).filter(Boolean).sort((a, b) => a - b);
      return {nr: i + 1, s, n, ziel: Array.from(new Set(ziel)), ende: to.some((e) => String(e.to).startsWith('out:'))};
    });
  }
  window.gwStandort = {quellen, belegen, orte, module, mode: () => {}};

  if (!window.dash || !window.gwPU || !window.gwPV || !document.getElementById('gw-so')) return;

  // ---------- Zustand ----------
  const {mk, fmt, mwTxt, unitOf} = window.gwPU;
  const KEY = 'gw-standort-v1', PLAN = {planMode: 'target', planPick: [], planLocked: false, planInputs: [], planMore: [], planOC: false, planClock: 100, planEven: false, planSloop: 'none', planSplit: 'auto', planByp: false, planStep: []};
  const S = {mode: '', item: 'Desc_ModularFrame_C', rate: 10, ort: '', pt: null, r: 1000, mk: 0, clock: 100, rz: 'std', skip: []};
  try {
    const o = JSON.parse(localStorage.getItem(KEY) || '{}') || {};
    ['mode', 'item', 'ort', 'rz'].forEach((k) => { if (typeof o[k] === 'string') S[k] = o[k]; });
    if (Number(o.rate) > 0 && Number(o.rate) <= 1e5) S.rate = Number(o.rate);
    if ([0, 500, 1000, 2000].includes(o.r)) S.r = o.r;
    if ([0, 1, 2, 3].includes(o.mk)) S.mk = o.mk;
    if (Number(o.clock) >= 1 && Number(o.clock) <= 250) S.clock = Number(o.clock);
    if (o.pt && Number.isFinite(o.pt.x) && Number.isFinite(o.pt.y)) S.pt = {x: o.pt.x, y: o.pt.y};
    if (Array.isArray(o.skip)) S.skip = o.skip.filter((x) => typeof x === 'string').slice(0, 600);
  } catch (e) { /* Standard */ }
  if (!['std', 'raw', 'machines'].includes(S.rz)) S.rz = 'std';
  // Wer schon Vorkommen eingetragen hat, landet weiter dort
  if (!['ziel', 'vorkommen'].includes(S.mode)) { S.mode = 'ziel'; try { if ((JSON.parse(localStorage.getItem('gw-ausbau-v1') || '{}').rows || []).length) S.mode = 'vorkommen'; } catch (e) { /* Standard */ } }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* egal */ } };
  const rowsOf = (id) => { const d = dash.data(id); return d.status === 'ok' && Array.isArray(d.data) ? d.data : []; };
  const $ = (id) => document.getElementById(id);
  const button = (cls, txt, fn) => { const b = mk('button', cls, txt); b.type = 'button'; b.addEventListener('click', fn); return b; };
  const m = (v) => (v >= 995 ? gwFmt(v / 1000, 1) + ' km' : fmt(Math.round(v)) + ' m');
  const zahl = (v) => fmt(v >= 100 ? Math.round(v) : Math.round(v * 10) / 10);
  const nameOf = (id) => gwNodes.resName(id);
  const isleName = (i) => (window.gwIsles ? gwIsles.label(i) : 'Insel ' + i.id);

  // ---------- Umschalter im Kopf ----------
  const sec = $('ausbau'), box = $('gw-so'), alt = sec.querySelector('.gw-ausbau');
  const bar = mk('div', 'gw-mv-sw');
  bar.setAttribute('role', 'group');
  bar.setAttribute('aria-label', 'Womit anfangen');
  [['ziel', 'Produkt wählen'], ['vorkommen', 'Vorkommen eintragen']].forEach(([id, t]) => { const b = button('', t, () => mode(id)); b.dataset.v = id; bar.append(b); });
  sec.querySelector('.gw-sechead').append(bar);
  const showMode = () => { box.hidden = S.mode !== 'ziel'; alt.hidden = S.mode === 'ziel'; bar.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === S.mode))); };
  function mode(id) { if (id) { S.mode = id; save(); showMode(); if (id === 'ziel') drawAll(); else dash.draw('ausbau'); } return S.mode; }
  window.gwStandort.mode = mode;
  const zu = () => box.hidden || sec.hidden;

  // ---------- Rechnen ----------
  let E = null, eKey = '', wahl = 0, timer = 0, soon = false, halt = null;   // halt: gewählter Standort, der eine Änderung an den Knoten übersteht
  const ortVon = () => {
    if (S.ort === 'pt') return S.pt ? {x: S.pt.x, y: S.pt.y, z: null, r: 0} : null;
    if (S.ort.startsWith('i:')) { const i = rowsOf('islands').find((q) => 'i:' + q.id === S.ort); return i ? {x: i.x, y: i.y, z: i.z, r: i.r} : null; }
    if (S.ort.startsWith('p:')) { const n = S.ort.slice(2), p = (window.gwLive && gwLive.player && gwLive.player(n)) || rowsOf('players').find((q) => q.name === n); return p ? {x: p.x, y: p.y, z: p.z, r: 0} : null; }
    return null;
  };
  const foerder = () => { const p = dash.params(), t = window.gwBeltTiers; t.set(p); const top = (l) => { const a = t.list(l); return a[a.length - 1][0]; };
    return {mk: S.mk || gwFoerder.built() || 2, clock: S.clock / 100, belt: top(false), pipe: top(true)}; };
  function rechne() {
    const rc = dash.data('recipes'), it = dash.data('items'), rows = window.gwNodes ? gwNodes.rows() : [];
    if (rc.status !== 'ok' || it.status !== 'ok') return null;
    const p = dash.params(), base = Object.assign({}, PLAN, {planItem: S.item, planRate: S.rate, planBelt: p.planBelt, planPipe: p.planPipe}), F = foerder(), start = ortVon();
    const key = JSON.stringify([dash.gen, S.item, S.rate, start, S.r, S.rz, S.skip, F, gwNodes.live()]);
    if (E && key === eKey) return E;
    const plan = JSON.stringify([dash.gen, base, S.rz]);
    let pr = E && E.plan === plan ? {rows: E.rows, picks: E.picks} : null;
    if (!pr) {
      if (S.rz !== 'std') pr = window.gwPlanAlt && gwPlanAlt.search(S.rz, base, []);
      if (!pr) pr = {rows: window.gwPlan(rc.data, it.data, base), picks: []};
    }
    const bedarf = new Map(), hand = [];
    let wasser = 0;
    pr.rows.forEach((r) => { if (r.kind !== 'raw') return; if (r.itemId === WATER) wasser = r.rate; else if (r.raw) bedarf.set(r.itemId, r.rate); else hand.push(r); });
    const src = quellen(rows, F), R = S.r || Infinity, skip = new Set(S.skip);
    E = {plan, rows: pr.rows, picks: pr.picks, bedarf, hand, wasser, src, F, start, R, skip, orte: orte(src, bedarf, start, R, skip, rowsOf('islands')), unbekannt: rows.filter((r) => r.k === 'n' && !r.res).length, nodes: rows.length};
    eKey = key;
    wahl = halt == null ? 0 : Math.max(0, Math.min(halt, E.orte.length - 1));
    if (halt == null) soon = true;
    return E;
  }
  const cur = () => (E && E.orte[Math.min(wahl, E.orte.length - 1)]) || null;
  const naechste = (list, o, r) => { let b = null, d = Infinity; list.forEach((x) => { const v = Math.max(0, Math.hypot(x.x - o.x, x.y - o.y) - (r ? x.r || 0 : 0)); if (v < d) { d = v; b = x; } }); return b ? {x: b, d} : null; };
  const drawOut = () => ['somap', 'soinfo', 'somod'].forEach((n) => dash.draw(n));
  const drawAll = () => { dash.draw('soctl'); drawOut(); };
  const changed = () => { save(); clearTimeout(timer); timer = setTimeout(drawOut, 200); };
  const toggle = (k) => { S.skip = S.skip.includes(k) ? S.skip.filter((x) => x !== k) : S.skip.concat(k); save(); halt = wahl; drawOut(); halt = null; };

  // ---------- Eingaben ----------
  const fld = (t, el, info) => { const l = mk('label', 'gw-sofld'), s = mk('span', 'lbl', t); if (info) s.append(gwInfo(info)); l.append(s, el); return l; };
  const sel = (opts, val, label, fn) => { const s = mk('select', 'dash-select'); s.setAttribute('aria-label', label); opts.forEach(([v, t]) => s.append(new Option(t, v))); s.value = String(val); if (s.selectedIndex < 0) s.selectedIndex = 0; s.addEventListener('change', () => fn(s.value)); return s; };
  const num = (val, max, label, fn) => { const i = mk('input'); i.type = 'number'; i.min = '0'; i.max = max; i.step = 'any'; i.value = val; i.setAttribute('aria-label', label); i.addEventListener('input', () => { const v = Number(i.value); if (v > 0 && v <= max) fn(v); }); return i; };
  dash.draw('soctl', (el) => {
    if (zu() || !gwReady(el, 'recipes', 'items')) return;
    const act = document.activeElement;
    if (act && el.contains(act) && act.tagName === 'INPUT') return;   // nicht unter den Fingern neu aufbauen
    const cmb = gwPU.itemCombo(S.item, (id) => { S.item = id; changed(); setTimeout(() => dash.draw('soctl'), 200); }, 'Was wollt ihr herstellen?').wrap;
    const places = [['', 'überall, beste Stelle']].concat(S.pt ? [['pt', 'Punkt auf der Karte']] : [], rowsOf('players').map((p) => ['p:' + p.name, 'Spieler ' + p.name]), rowsOf('islands').map((i) => ['i:' + i.id, isleName(i)]));
    if (!places.some((x) => x[0] === S.ort)) S.ort = '';
    const pf = mk('div', 'gw-sofld');
    pf.append(mk('span', 'lbl', 'Herstellen'), cmb);
    const row = mk('div', 'gw-sorow'), more = mk('div', 'gw-sorow gw-sofein');
    const rate = num(S.rate, 100000, 'Menge pro Minute', (v) => { S.rate = v; changed(); });
    rate.id = 'gw-so-rate';
    row.append(pf, fld('pro Minute', rate),
      fld('Wo', sel(places, S.ort, 'Wo bauen', (v) => { S.ort = v; changed(); }), 'Ein Klick auf die Karte setzt den Ort auch frei.'),
      fld('Umkreis', sel([[500, '500 m'], [1000, '1 km'], [2000, '2 km'], [0, 'ganze Karte']], S.r, 'Umkreis', (v) => { S.r = Number(v); changed(); })));
    more.append(fld('Miner', sel([[0, 'beste gebaute (Mk.' + (gwFoerder.built() || 2) + ')'], [1, 'Mk.1'], [2, 'Mk.2'], [3, 'Mk.3']], S.mk, 'Miner-Stufe', (v) => { S.mk = Number(v); changed(); })),
      fld('Takt %', num(S.clock, 250, 'Takt der Förderer in Prozent', (v) => { S.clock = Math.max(1, v); changed(); })),
      fld('Rezepte', sel([['std', 'Standard'], ['raw', 'Rohstoffe sparen'], ['machines', 'klein bauen']], S.rz, 'Rezepte', (v) => { S.rz = v; changed(); }), 'Nur freigeschaltete Rezepte. „Rohstoffe sparen“ und „klein bauen“ nehmen passende Alternativrezepte.'));
    el.replaceChildren(row, more);
  });

  // ---------- Karte ----------
  const ALLES = new Set(['found', 'prod', 'extract', 'power', 'storage', 'special', 'belt', 'rail', 'player']);
  const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  // Was auf Karte und Liste steht: alles zum Bedarf im Umkreis (bei „überall“ um den Standort)
  const umgebung = (o) => E.src.filter((s) => E.bedarf.has(s.res) && (E.start ? Math.max(0, Math.hypot(s.x - E.start.x, s.y - E.start.y) - (E.start.r || 0)) <= E.R : !o || Math.hypot(s.x - o.ort.x, s.y - o.ort.y) <= E.R));
  const reinheit = (s) => (s.art === 'w' ? 'Brunnen, ' + s.rows.length + ' Quellen' : gwNodes.PUR[s.pur]);
  let KARTE = null;
  dash.draw('somap', {
    mount: (el) => (KARTE = gwMap.mount(el, {
      label: 'Karte mit Standort und Rohstoffknoten',
      height: (W) => Math.max(340, Math.min(620, Math.round(W * 0.78))),
      layers: () => ALLES, bahn: true,
      start: () => null,
      overlay: (ctx, sx, sy, k) => {
        if (!E) return;
        const o = cur(), fg = css('--color-fg'), bg = css('--color-bg'), ppm = (sx(1000) - sx(0)) / 1000, mid = E.start || (o && o.ort), r0 = Math.max(4.5, Math.min(8, 3 * Math.sqrt(k)));
        if (mid && E.R < Infinity) {
          ctx.strokeStyle = fg; ctx.globalAlpha = 0.45; ctx.lineWidth = 1.2; ctx.setLineDash([5, 5]);
          ctx.beginPath(); ctx.arc(sx(mid.x), sy(mid.y), (E.R + (E.start ? E.start.r || 0 : 0)) * ppm, 0, Math.PI * 2); ctx.stroke();
          ctx.setLineDash([]); ctx.globalAlpha = 1;
        }
        const used = new Set(o ? o.picks.map((p) => p.s.key) : []);
        if (o) o.picks.forEach((p) => {
          ctx.beginPath(); ctx.moveTo(sx(o.ort.x), sy(o.ort.y)); ctx.lineTo(sx(p.s.x), sy(p.s.y));
          ctx.strokeStyle = bg; ctx.lineWidth = 5; ctx.stroke(); ctx.strokeStyle = gwNodes.colorOf(p.s.res); ctx.lineWidth = 2.4; ctx.stroke();
        });
        umgebung(o).forEach((s) => {
          const x = sx(s.x), y = sy(s.y), on = used.has(s.key), col = gwNodes.colorOf(s.res), r = on ? r0 * 1.25 : r0;
          ctx.globalAlpha = on ? 1 : s.occ || E.skip.has(s.key) ? 0.45 : 0.85;
          if (on) { ctx.beginPath(); ctx.arc(x, y, r * 1.75, 0, Math.PI * 2); ctx.fillStyle = bg; ctx.fill(); ctx.strokeStyle = fg; ctx.lineWidth = 1.6; ctx.stroke(); }
          ctx.beginPath(); gwNodes.shapePath(ctx, s.pur, x, y, r);
          if (s.occ || on) { ctx.fillStyle = col; ctx.fill(); } else { ctx.fillStyle = bg; ctx.fill(); ctx.strokeStyle = col; ctx.lineWidth = 2; ctx.stroke(); }
        });
        ctx.globalAlpha = 1;
        if (o) {
          // liegt ein Knoten direkt am Standort, rückt die Fabrik darüber, damit beide zu sehen sind
          const x = sx(o.ort.x), y0 = sy(o.ort.y), y = o.picks.some((p) => Math.hypot(sx(p.s.x) - x, sy(p.s.y) - y0) < 24) ? y0 - 30 : y0;
          ctx.beginPath(); ctx.moveTo(x - 10, y + 9); ctx.lineTo(x - 10, y - 3); ctx.lineTo(x - 3.5, y + 1); ctx.lineTo(x - 3.5, y - 3); ctx.lineTo(x + 3, y + 1); ctx.lineTo(x + 3, y - 10); ctx.lineTo(x + 10, y - 10); ctx.lineTo(x + 10, y + 9); ctx.closePath();
          ctx.lineJoin = 'round'; ctx.strokeStyle = bg; ctx.lineWidth = 5; ctx.stroke(); ctx.fillStyle = fg; ctx.fill();
        }
      },
      onPick: (x, y, hit) => {
        if (hit && hit.src) { if (!hit.src.occ) toggle(hit.src.key); return; }
        S.pt = {x, y}; S.ort = 'pt'; if (!S.r) S.r = 1000;
        save(); drawAll();
      }
    })),
    update: (el, st) => {
      if (zu()) return;
      const e = rechne(), o = cur();
      $('gw-sogrid').hidden = !e || !e.bedarf.size;
      if (!e || !e.bedarf.size) return;
      const fresh = gwMap.update(el, st);
      if (!st.P) return;
      const list = umgebung(o), used = new Set(o ? o.picks.map((p) => p.s.key) : []);
      st.setExtra(list.map((s) => ({x: s.x, y: s.y, z: s.z, r: 5, always: true, cat: 'so', src: s, label: nameOf(s.res) + ' · ' + reinheit(s),
        sub: s.occ ? 'belegt' : zahl(s.cap) + '/min möglich · ' + (used.has(s.key) ? 'genutzt, Klick lässt ihn weg' : e.skip.has(s.key) ? 'weggelassen, Klick nimmt ihn wieder' : 'frei')})));
      if (fresh || soon) {
        soon = false;
        const P = o ? o.picks.map((p) => p.s).concat([o.ort]) : E.start ? [E.start] : [];
        if (P.length) st.fit([Math.min(...P.map((p) => p.x)) - 160, Math.max(...P.map((p) => p.x)) + 160, Math.min(...P.map((p) => p.y)) - 160, Math.max(...P.map((p) => p.y)) + 160], 0.85, fresh, true);
      }
    },
    unmount: (el, st) => { if (st.ro) st.ro.disconnect(); }
  });

  // ---------- Standort und Knoten ----------
  const offen = new Set();
  const kopf = (o) => {
    const w = mk('div', 'gw-sokopf');
    if (E.orte.length > 1) {
      const t = mk('div', 'gw-mv-sw');
      t.setAttribute('role', 'group'); t.setAttribute('aria-label', 'Standort');
      E.orte.forEach((x, i) => { const b = button('', 'Standort ' + (i + 1), () => { wahl = i; soon = true; drawOut(); }); b.setAttribute('aria-pressed', String(x === o)); t.append(b); });
      w.append(t);
    }
    const miss = o ? o.miss : E.bedarf, h = mk('p', 'gw-sostand ' + (miss.size ? 'bad' : 'ok'));
    h.append(mk('b', null, miss.size ? 'Es fehlt: ' : 'Alle Rohstoffe da'));
    if (miss.size) h.append(Array.from(miss).map(([id, v]) => nameOf(id) + ' ' + zahl(v) + '/min').join(', '));
    w.append(h);
    if (o && miss.size) {
      const f = Math.min(...Array.from(E.bedarf).map(([id, v]) => (o.avail.get(id) || 0) / v)), r = Math.floor(S.rate * f * 10) / 10;
      if (r > 0) w.append(button('gw-btn gw-btn-s gw-so-max', 'Mit ' + zahl(r) + '/min rechnen', () => { S.rate = r; save(); const i = $('gw-so-rate'); if (i) i.value = r; drawOut(); }));
    }
    if (o) {
      const facts = mk('div', 'gw-sofakt'), add = (t, tip) => { const s = mk('span', 'pill', t); if (tip) s.title = tip; facts.append(s); };
      add('X ' + fmt(Math.round(o.ort.x)) + ' · Y ' + fmt(Math.round(o.ort.y)), 'Mitte zwischen den Knoten');
      const i = naechste(rowsOf('islands'), o.ort, true), b = naechste(rowsOf('mappoints').filter((p) => p.cat === 'station'), o.ort);
      if (i) add(i.d < 1 ? 'auf ' + isleName(i.x) : m(i.d) + ' bis ' + isleName(i.x), 'nächste Insel eurer Fabrik');
      if (b) add(m(b.d) + ' bis ' + b.x.label, 'nächster Bahnhof');
      facts.append(gwInfo('Der Standort ist die Stelle mit den kürzesten Wegen zu den Knoten (Luftlinie mit Höhe). Gelände, Wasser und Klippen kennt die App nicht: Schaut vor Ort, wo Platz ist.'));
      w.append(facts);
    }
    return w;
  };
  const zeile = (s, o, use) => {
    const li = mk('li', use != null ? 'an' : s.occ ? 'belegt' : ''), sw = mk('span', 'gw-kn-sw'), weg = E.skip.has(s.key), ref = o ? o.ort : E.start;
    sw.append(gwNodes.symbol(s.pur, gwNodes.colorOf(s.res), s.occ || use != null));
    const n = button('gw-linkbtn', reinheit(s), () => { if (KARTE) KARTE.fit([s.x - 60, s.x + 60, s.y - 60, s.y + 60], 0.8, false, true); });
    n.title = 'Hinzoomen';
    const dz = ref && ref.z != null ? Math.round(s.z - ref.z) : 0;
    li.append(sw, n, mk('span', 'd', ref ? m(Math.hypot(s.x - ref.x, s.y - ref.y)) + (Math.abs(dz) >= 5 ? (dz > 0 ? ' ↑' : ' ↓') + Math.abs(dz) + ' m' : '') : ''),
      mk('span', 'c', use != null ? zahl(use) + ' von ' + zahl(s.cap) : zahl(s.cap)), mk('span', 's', use != null ? 'genutzt' : s.occ ? 'belegt' : weg ? 'weggelassen' : 'frei'));
    if (s.occ) li.title = s.e ? s.e.b + ' steht darauf' : 'schon belegt';
    else if (use != null || weg) { const x = button('gw-x', weg ? '+' : '×', () => toggle(s.key)); x.title = weg ? 'Wieder nehmen' : 'Weglassen'; x.setAttribute('aria-label', x.title + ': ' + nameOf(s.res) + ' ' + reinheit(s)); li.append(x); }
    return li;
  };
  const rohstoff = (id, need, o, all) => {
    const g = mk('div', 'gw-sores'), h = mk('div', 'gw-soreskopf'), picks = o ? o.picks.filter((p) => p.s.res === id) : [], miss = o ? o.miss.get(id) || 0 : need, used = new Set(picks.map((p) => p.s.key));
    const ref = o ? o.ort : E.start, near = (s) => (ref ? weit(s, ref) : 0), rest = all.filter((s) => s.res === id && !used.has(s.key)).sort((a, b) => a.occ - b.occ || near(a) - near(b));
    const frei = rest.filter((s) => !s.occ).length, zuB = rest.length - frei, it = rowsOf('items').find((x) => x.id === id) || {};
    h.append(gwPV.glyph(id, 'item', nameOf(id), 'sm'), mk('b', null, nameOf(id)), mk('span', 'lbl', zahl(need) + unitOf(it.liquid) + '/min'), mk('span', 'gw-sozahl ' + (miss > 0 ? 'bad' : 'ok'), miss > 0 ? 'es fehlen ' + zahl(miss) : picks.length === 1 ? '1 Förderstelle' : picks.length + ' Förderstellen'));
    g.append(h);
    if (miss > 0) {
      // wo läge der nächste? Nur Knoten, die nicht schon in der Umgebung liegen
      const inA = new Set(all.map((s) => s.key)), n = ref && naechste(E.src.filter((s) => s.res === id && !s.occ && !inA.has(s.key)), ref);
      g.append(mk('p', 'gw-sofehlt', n ? 'Nächste freie Stelle außerhalb: ' + m(n.d) + ' (' + reinheit(n.x) + ', ' + zahl(n.x.cap) + '/min)' : 'Keine weitere freie Stelle auf der Karte.'));
    }
    const ul = mk('ul', 'gw-soliste');
    const auf = offen.has(id), kurz = !auf && picks.length > 8 ? 6 : picks.length, extra = rest.filter((s) => E.skip.has(s.key)), sonst = rest.filter((s) => !E.skip.has(s.key));
    picks.slice(0, kurz).forEach((p) => ul.append(zeile(p.s, o, p.use)));
    extra.concat(auf ? sonst.slice(0, 40) : []).forEach((s) => ul.append(zeile(s, o)));
    if (ul.children.length) g.append(ul);
    if (sonst.length || kurz < picks.length || (auf && picks.length > 8)) { const b = button('gw-linkbtn gw-somehr', auf ? 'Weniger zeigen' : (kurz < picks.length ? picks.length - kurz + ' weitere genutzt' + (sonst.length ? ', ' : '') : 'In der Umgebung noch ') + [frei ? frei + ' frei' : '', zuB ? zuB + ' belegt' : ''].filter(Boolean).join(', '), () => { if (auf) offen.delete(id); else offen.add(id); dash.draw('soinfo'); }); b.setAttribute('aria-expanded', String(auf)); g.append(b); }
    return g;
  };
  dash.draw('soinfo', (el) => {
    if (zu()) return;
    const e = rechne();
    if (!e || !e.bedarf.size) { el.replaceChildren(); return; }
    const o = cur(), all = umgebung(o), f = document.createDocumentFragment();
    f.append(kopf(o));
    e.bedarf.forEach((need, id) => f.append(rohstoff(id, need, o, all)));
    if (e.wasser) {
      const n = o && naechste(rowsOf('machines').filter((x) => x.t === 'Build_WaterPump_C'), o.ort), g = mk('div', 'gw-sores'), h = mk('div', 'gw-soreskopf'), k = Math.ceil(e.wasser / (120 * e.F.clock) - 1e-9);
      h.append(gwPV.glyph(WATER, 'item', nameOf(WATER), 'sm'), mk('b', null, nameOf(WATER)), mk('span', 'lbl', zahl(e.wasser) + ' m³/min'), mk('span', 'gw-sozahl warn', k + (k === 1 ? ' Pumpe' : ' Pumpen')));
      g.append(h, mk('p', 'gw-sofehlt', 'Gewässer stehen nicht im Spielstand.' + (n ? ' Eure nächste Pumpe: ' + m(n.d) + '.' : '')));
      f.append(g);
    }
    if (e.hand.length) f.append(mk('p', 'gw-sofehlt', 'Selbst hinbringen: ' + e.hand.map((r) => r.item + ' ' + zahl(r.rate) + '/min').join(', ')));
    if (!e.nodes) f.append(mk('p', 'gw-sofehlt', 'Dieser Spielstand nennt keine Knoten.'));
    if (e.unbekannt) f.append(mk('p', 'gw-sofehlt', e.unbekannt + ' Knoten mit unbekanntem Rohstoff zählen nicht mit.'));
    const a = mk('div', 'gw-pk-acts');
    a.append(button('gw-btn', 'Im Planer öffnen', () => { gwPU.openPlan(Object.assign({}, PLAN, {planItem: S.item, planRate: S.rate, planPick: e.picks})); gwPU.gotoPlanner(); }));
    if (o && o.picks.length) {
      const b = button('gw-btn', 'Auf der großen Karte markieren', () => {
        const rows = o.picks.flatMap((p) => p.s.rows);
        gwNodes.mark(rows, true);
        const sp = gwNav.split();
        if (sp.on && sp.left !== 'karte' && sp.right !== 'karte') gwNav.openSide('karte', sp.left === 'ausbau' ? 'r' : 'l'); else gwNav.show('karte');
        const hin = (n) => { const st = window.gwMainMap; if (!st || !st.W || !st.P) { if (n < 30) setTimeout(() => hin(n + 1), 100); return; }
          ['node', 'well'].forEach((v) => { const c = $('karte').querySelector('.gw-layer[value=' + v + ']'); if (c && !c.checked && o.picks.some((p) => (p.s.art === 'w') === (v === 'well'))) { c.checked = true; c.dispatchEvent(new Event('change', {bubbles: true})); } });
          const X = rows.map((r) => r.x), Y = rows.map((r) => r.y); st.fit([Math.min(...X) - 60, Math.max(...X) + 60, Math.min(...Y) - 60, Math.max(...Y) + 60], 0.8, false, true); };
        hin(0);
      });
      b.title = 'Die Markierung bleibt auch über neue Spielstände';
      a.append(b);
    }
    f.append(a);
    el.replaceChildren(f);
  });

  // ---------- Module ----------
  dash.draw('somod', (el) => {
    if (zu()) return;
    const e = rechne();
    if (!e) { el.replaceChildren(); return; }
    const t = e.rows.find((r) => r.kind === 'total') || {}, L = module(e.rows), h = mk('div', 'gw-auresh'), g = mk('div', 'gw-somods');
    if (!L.length) { el.replaceChildren(mk('p', 'note', 'Dafür gibt es noch kein freigeschaltetes Rezept.')); return; }
    h.append(mk('h3', null, 'Module'), mk('span', 'lbl', fmt(t.machines) + ' Maschinen · ' + mwTxt(t.mw) + ' ohne Förderung'),
      gwInfo('Jedes Modul stellt eine Ware her und lässt sich einzeln bauen und erweitern. Reicht ein Band oder Rohr nicht, steht dort, in wie viele gleiche Module es sich teilt.'));
    L.forEach((x) => {
      const s = x.s, c = mk('article', 'gw-somod'), top = mk('div', 'gw-somodk'), an = [x.ende ? 'Endprodukt' : '', x.ziel.length ? 'für Modul ' + x.ziel.join(', ') : ''].filter(Boolean).join(' · ');
      top.append(mk('span', 'gw-sonr', String(x.nr)), mk('b', null, s.item));
      if (s.locked) top.append(mk('span', 'gw-tag', 'Rezept gesperrt'));
      if (an) top.append(mk('span', 'lbl', an));
      const gr = s.groups.map((q) => q.n + '× ' + (Math.abs(q.clock - 1) < 1e-4 ? '100' : fmt(Math.round(q.clock * 1000) / 10)) + ' %').join(' + ');
      c.append(top, gwRezept.fluss(s.recipeId, {ware: s.itemId, rate: s.rate}) || '', mk('div', 'gw-somodm', s.machines + ' ' + s.machine + (x.n > 1 ? ' in ' + x.n + ' gleichen Modulen' : '') + ' · ' + mwTxt(s.mw)), mk('div', 'lbl', 'Takt ' + gr));
      g.append(c);
    });
    el.replaceChildren(h, g);
  });

  showMode();
  if (gwNodes && window.gwLive && gwLive.on) { let v = false; gwLive.on(() => { if (gwNodes.live() !== v) { v = gwNodes.live(); if (!zu()) drawOut(); } }); }
})();
