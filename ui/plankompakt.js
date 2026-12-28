// Produktionsplaner, Ansicht „Kompakt“: Ein- und Ausgänge, Kette, Details und fertige Pläne passen zusammen auf einen Bildschirm.
// Gleiche Daten wie die anderen Ansichten (dash.data('plan')). Umgeschaltet wird in planviews.js, die Rezeptsuche steht in planalt.js.
(function () {
  if (!window.dash || !window.gwPU || !window.gwPlanAlt) return;
  const {planRows: planOffen, fmt, unitOf, mwTxt, mk, colorMap, beltTxt, byItem, surplusList, usefulSurplus, stockTxt, itemList, isIngredient, syncCtl, lockedLine, goBack, getBack, select, freeOf} = window.gwPU;
  const {search, score, withPick, pickList} = window.gwPlanAlt;
  // gwKette zeichnet die Kette auch für andere Planzeilen (Dashboard-Fenster); solange gelten diese statt des offenen Plans
  let fremd = null;
  const planRows = (kind) => (fremd ? fremd.filter((r) => r.kind === kind) : planOffen(kind));
  const NS = 'http://www.w3.org/2000/svg';
  const round = (v) => Math.round(v * 100) / 100;
  const pairs = (k) => (dash.params()[k] || []).map((x) => String(x).split('=')).map(([id, v]) => [id, Number(v) || 0]);
  const save = (k, l) => dash.setParams({[k]: l.map(([id, v]) => id + '=' + round(v))});
  const mainId = () => dash.params().planItem || 'Desc_ComputerSuper_C';
  const inMode = () => dash.params().planMode === 'input';
  const btn = (cls, txt, fn, id) => { const b = mk('button', cls, txt); b.type = 'button'; if (id) b.id = id; b.addEventListener('click', fn); return b; };
  const itemOf = (id) => { const r = dash.data('items'); return (r.status === 'ok' && r.data.find((i) => i.id === id)) || {id, name: id}; };
  const net = (id) => { const b = byItem('balance').get(id); if (!b || b.raw || !(b.net >= 1)) return 0; const f = Math.floor(freeOf(id) * 10) / 10; return f >= 1 ? f : 0; };
  // Förderung, die ihr heute übrig habt, und was andere Projekte liefern werden
  const dug = (id) => { const b = byItem('balance').get(id); if (!b || !b.raw || !(b.net >= 1)) return 0; const f = Math.floor(freeOf(id) * 10) / 10; return f >= 1 ? f : 0; };
  const fromProjects = () => (window.gwPlanung ? window.gwPlanung.offers() : []);

  // ---------- Ein- und Ausgänge ändern ----------
  const setInput = (id, v) => { const l = pairs('planInputs').filter((x) => x[0] !== id); if (v != null) l.push([id, v]); save('planInputs', l); };
  // Weiteres Endprodukt; gibt es die Ware schon als Ziel, wächst dessen Menge
  const addOutput = (id, v) => {
    if (id === mainId() && !inMode()) { dash.setParams({planRate: round((Number(dash.params().planRate) || 0) + v)}); syncCtl(); return; }
    if (id === mainId()) return;
    const l = pairs('planMore'), e = l.find((x) => x[0] === id);
    if (e) e[1] += v; else l.push([id, v]);
    save('planMore', l);
  };
  // Erstes Endprodukt entfernen: das nächste rückt nach. Im Eingangsmodus bekommt es dann, was die Eingänge hergeben.
  const dropMain = () => {
    const [next, ...rest] = pairs('planMore');
    if (!next) return;
    dash.setParams({planItem: next[0], planRate: next[1] > 0 ? next[1] : 1, planMore: rest.map(([id, v]) => id + '=' + v)});
    syncCtl();
  };
  const changeMain = () => { const i = document.querySelector('#planer .gw-pick .gw-combo-in'); if (i) { i.scrollIntoView({block: 'nearest'}); i.focus(); } };
  const scale = (f) => {
    dash.setParams({planRate: round((Number(dash.params().planRate) || 2) * f), planMore: pairs('planMore').map(([id, v]) => id + '=' + round(v * f))});
    syncCtl();
  };

  // ---------- „+ Eingang“ / „+ Endprodukt“ ----------
  let openPop = null;
  const closePop = (focus) => { if (!openPop) return; const {pop, b} = openPop; openPop = null; pop.remove(); b.setAttribute('aria-expanded', 'false'); if (focus) b.focus(); };
  document.addEventListener('pointerdown', (ev) => { if (openPop && !openPop.pop.contains(ev.target) && !openPop.b.contains(ev.target)) closePop(); });
  const adder = (kind) => {
    const isIn = kind === 'in';
    const wrap = mk('span', 'gw-pk-addw');
    const b = btn('gw-btn gw-pk-add', isIn ? '+ Eingang' : '+ Endprodukt', () => { if (openPop && openPop.b === b) { closePop(); return; } closePop(); show(); }, 'gw-pk-add-' + kind);
    b.setAttribute('aria-expanded', 'false');
    const show = () => {
      const pop = mk('div', 'gw-pk-pop'), inp = mk('input'), list = mk('div', 'gw-pk-list');
      inp.type = 'search'; inp.placeholder = 'Ware suchen'; inp.setAttribute('aria-label', isIn ? 'Eingang suchen' : 'Endprodukt suchen');
      pop.append(inp, list);
      const taken = new Set(pairs(isIn ? 'planInputs' : 'planMore').map((x) => x[0]).concat([mainId()], isIn ? pairs('planMore').map((x) => x[0]) : []));
      const bal = byItem('balance'), need = new Map();
      planRows('step').concat(planRows('raw')).forEach((r) => need.set(r.itemId, (need.get(r.itemId) || 0) + r.rate));
      const row = (id, v, sub) => {
        const it = itemOf(id), o = btn('gw-pk-opt', '', () => { closePop(); if (isIn) setInput(id, v); else addOutput(id, v); });
        o.append(window.gwPV.glyph(id, 'item', it.name, 'sm'), mk('span', 'gw-pk-on', it.name), mk('span', 'gw-pk-osub', sub));
        return o;
      };
      const group = (t, rows) => { if (rows.length) list.append(mk('div', 'gw-pk-grp', t), ...rows); };
      const u = (id) => unitOf(itemOf(id).liquid);
      const fill = () => {
        list.replaceChildren();
        const t = inp.value.trim();
        if (t) {
          const all = window.gwText.filter((isIn ? dash.data('items').data.filter((i) => i.raw || i.producible || isIngredient(i.id)) : (itemList() || {list: []}).list)
            .filter((i) => !taken.has(i.id)), t, window.gwText.ware).slice(0, 40);
          group('Treffer', all.map(({x: i, en}) => { const v = isIn ? round(need.get(i.id) || net(i.id) || 60) : 10; const o = row(i.id, v, fmt(v) + u(i.id) + '/min'); if (en) o.querySelector('.gw-pk-on').append(' ', window.gwText.marke(window.gwText.en(i.id))); return o; }));
          if (!all.length) list.append(mk('div', 'gw-pk-grp', 'Keine Ware gefunden.'));
          return;
        }
        if (isIn) {
          const sur = surplusList().filter(([id]) => !taken.has(id));
          group('Eure Überschüsse für diesen Plan', sur.filter(([id]) => need.has(id)).map(([id, v]) => row(id, v, fmt(v) + u(id) + ' übrig, ' + fmt(need.get(id)) + ' gebraucht')));
          group('Eure Förderung, noch übrig', planRows('raw').filter((r) => !taken.has(r.itemId) && dug(r.itemId)).map((r) => row(r.itemId, dug(r.itemId), fmt(dug(r.itemId)) + u(r.itemId) + ' übrig, ' + fmt(r.rate) + ' gebraucht')));
          group('Aus euren anderen Projekten', fromProjects().filter((x) => !taken.has(x.id)).map((x) => row(x.id, x.rate, fmt(x.rate) + u(x.id) + ' aus „' + x.from + '“')));
          group('Braucht der Plan', planRows('raw').concat(planRows('step')).filter((r) => !taken.has(r.itemId) && !r.supplied && !net(r.itemId) && !dug(r.itemId))
            .map((r) => row(r.itemId, r.rate, fmt(r.rate) + u(r.itemId) + '/min')));
        } else {
          const def = Array.from(bal.values()).filter((r) => !r.raw && r.net <= -0.5 && !taken.has(r.itemId) && (itemList() || {byId: new Map()}).byId.has(r.itemId)).sort((a, c) => a.net - c.net);
          group('Fehlt eurer Fabrik', def.map((r) => row(r.itemId, Math.ceil(-r.net * 10) / 10, fmt(Math.ceil(-r.net * 10) / 10) + u(r.itemId) + '/min fehlen')));
          group('Entsteht in diesem Plan', planRows('step').filter((s) => !taken.has(s.itemId)).sort((a, c) => c.level - a.level).map((s) => row(s.itemId, round(s.perMachine), '+' + fmt(s.perMachine) + u(s.itemId) + ' je Maschine')));
          const made = Array.from(bal.values()).filter((r) => !r.raw && r.produced > 0 && !taken.has(r.itemId) && !need.has(r.itemId) && r.net > -0.5 && (itemList() || {byId: new Map()}).byId.has(r.itemId)).sort((a, c) => a.item.localeCompare(c.item));
          group('Stellt ihr schon her, verdoppeln', made.map((r) => row(r.itemId, r.produced, fmt(r.produced) + u(r.itemId) + '/min')));
        }
        if (!list.children.length) list.append(mk('div', 'gw-pk-grp', 'Oben nach einer Ware suchen.'));
      };
      inp.addEventListener('input', fill);
      pop.addEventListener('keydown', (ev) => {
        const o = Array.from(list.querySelectorAll('.gw-pk-opt')), i = o.indexOf(document.activeElement);
        if (ev.key === 'Escape') { ev.stopPropagation(); closePop(true); } else if (ev.key === 'ArrowDown') { ev.preventDefault(); if (o.length) o[Math.min(o.length - 1, i + 1)].focus(); } else if (ev.key === 'ArrowUp') { ev.preventDefault(); if (i <= 0) inp.focus(); else o[i - 1].focus(); } else if (ev.key === 'Enter' && ev.target === inp && o[0]) { ev.preventDefault(); o[0].click(); }
      });
      fill();
      wrap.append(pop);
      openPop = {pop, b};
      b.setAttribute('aria-expanded', 'true');
      const host = b.closest('.gw-pk'), hr = host.getBoundingClientRect(), pr = pop.getBoundingClientRect();
      if (pr.right > hr.right) pop.style.left = Math.min(0, hr.right - pr.right) + 'px';
      inp.focus();
    };
    wrap.append(b);
    return wrap;
  };

  // Ein Ein- oder Ausgang: Menge direkt ändern, Hinweis, entfernen
  const chip = (o) => {
    const c = mk('span', 'gw-pk-io' + (o.cls ? ' ' + o.cls : ''));
    c.append(window.gwPV.glyph(o.id, 'item', o.name, 'sm'));
    if (o.set) {
      const n = mk('input');
      n.type = 'number'; n.min = '0'; n.step = 'any'; n.value = round(o.v); n.id = 'gw-pk-n-' + o.k + '-' + o.id;
      n.setAttribute('aria-label', o.name + ' pro Minute, ' + (o.k === 'in' ? 'Eingang' : 'Endprodukt'));
      n.addEventListener('change', () => { const v = Number(n.value); if (n.value !== '' && v >= 0 && (v > 0 || !o.main)) o.set(v); else n.value = round(o.v); });
      c.append(n);
    } else c.append(mk('b', null, fmt(o.v)));
    c.append(mk('span', 'gw-pk-ion', (o.liquid ? 'm³ ' : '') + o.name));
    if (o.note) c.append(mk('span', 'gw-pk-note ' + (o.nc || ''), o.note));
    if (o.act) c.append(btn('gw-linkbtn', o.act[0], o.act[1]));
    if (o.del) { const x = btn('gw-x', '×', o.del); x.setAttribute('aria-label', o.name + ' entfernen'); c.append(x); }
    return c;
  };
  const canUse = (id) => { const o = fromProjects().find((x) => x.id === id); return Math.max(0, freeOf(id)) + (o ? o.rate : 0); };
  let allIn = false;
  const strips = () => {
    const box = mk('div', 'gw-pk-strips'), im = inMode();
    const raws = new Map(planRows('raw').map((r) => [r.itemId, r])), outs = planRows('out'), goals = new Set(outs.map((o) => o.itemId)), steps = planRows('step');
    const inRow = mk('div', 'gw-pk-strip'), outRow = mk('div', 'gw-pk-strip');
    inRow.append(mk('span', 'gw-pk-lbl', im ? 'Eingänge' : 'Vorhanden'));
    const chips = [];
    pairs('planInputs').forEach(([id, v]) => {
      const it = itemOf(id), r = raws.get(id), have = byItem('balance').get(id), o = {k: 'in', id, name: it.name, liquid: it.liquid, v, set: (n) => setInput2(id, n), del: () => setInput(id, null)};
      if (goals.has(id)) { o.note = 'ist Endprodukt, zählt nicht'; o.nc = 'warn'; }
      else if (!r) o.note = 'wird nicht gebraucht';
      else if (r.left < -1e-6) { o.note = fmt(-r.left) + ' fehlen'; o.nc = 'bad'; o.act = ['auf ' + fmt(Math.ceil(r.rate * 100) / 100) + ' erhöhen', () => setInput2(id, Math.ceil(r.rate * 100) / 100)]; }
      else if (have && !have.raw && v > canUse(id) + 0.1) { const f = canUse(id); o.note = f >= 0.1 ? (have.net - f > 0.1 ? 'nur ' + fmt(f) + ' frei, den Rest nutzen andere Projekte' : 'ihr habt nur ' + fmt(f) + ' übrig') : have.net >= 0.1 ? 'schon für andere Projekte verplant' : 'ihr habt nichts übrig'; o.nc = 'warn'; }
      else if (r.left > 1e-6) o.note = fmt(r.left) + ' bleiben';
      chips.push(o);
    });
    // Viele Eingänge: Auffälliges zuerst, den Rest einklappen, damit die Kette ihren Platz behält
    const many = chips.length > 5, rank = (o) => ({bad: 0, warn: 1}[o.nc] != null ? {bad: 0, warn: 1}[o.nc] : 2);
    (many && !allIn ? chips.slice().sort((a, b) => rank(a) - rank(b)).slice(0, 4) : chips).forEach((o) => inRow.append(chip(o)));
    if (many) inRow.append(btn('gw-linkbtn', allIn ? 'weniger zeigen' : (chips.length - 4) + ' weitere', () => { allIn = !allIn; dash.draw('plankompakt'); }, 'gw-pk-inmehr'));
    if (!pairs('planInputs').length) inRow.append(mk('span', 'gw-pk-note', im ? 'Noch nichts eingetragen.' : 'Nichts, alles aus Rohstoffen.'));
    inRow.append(adder('in'));
    outRow.append(mk('span', 'gw-pk-lbl', 'Endprodukte'));
    outs.forEach((o) => {
      const main = o.itemId === mainId(), have = byItem('balance').get(o.itemId), t = planRows('total')[0] || {};
      const n = main ? 0 : steps.filter((x) => x.forGoals.length > 1 && x.forGoals.includes(o.item)).length;
      outRow.append(chip({k: 'out', id: o.itemId, name: o.item, liquid: o.liquid, v: o.rate, main, cls: main ? 'main' : '',
        set: main && im ? null : (v) => { if (main) { dash.setParams({planRate: v}); syncCtl(); } else save('planMore', pairs('planMore').map((x) => (x[0] === o.itemId ? [x[0], v] : x))); },
        note: main && im ? (t.limitBy ? 'Maximum, begrenzt durch ' + t.limitBy : pairs('planInputs').length ? 'eure Eingänge passen nicht dazu' : 'erst Eingänge eintragen') : have && have.produced > 0 ? 'zu euren ' + fmt(have.produced) + '/min' : n ? 'teilt ' + n + (n === 1 ? ' Zwischenprodukt' : ' Zwischenprodukte') : '', nc: main && im && !t.limitBy ? 'bad' : '',
        act: main && !pairs('planMore').length ? ['ändern', changeMain] : null,
        del: main ? (pairs('planMore').length ? dropMain : null) : () => save('planMore', pairs('planMore').filter((x) => x[0] !== o.itemId))}));
    });
    outRow.append(adder('out'));
    box.append(inRow, outRow);
    return box;
  };
  // Menge ändern, ohne die Reihenfolge der Eingänge zu verschieben
  const setInput2 = (id, v) => save('planInputs', pairs('planInputs').map((x) => (x[0] === id ? [id, v] : x)));

  // ---------- Kette ----------
  let sel = null, full = false;
  const pickSel = () => {
    const all = planRows('step').concat(planRows('raw'), planRows('byp'));
    if (all.some((x) => x.key === sel)) return;
    const steps = planRows('step'), s = steps.find((x) => x.itemId !== mainId() && x.options.filter((o) => o.unlocked).length > 1) || steps[0] || all[0];
    sel = s ? s.key : null; full = false;
  };
  const choose = (key) => { sel = key; full = false; if (/^(step|byp):/.test(key)) select(key); dash.draw('plankompakt'); };
  const layout = () => {
    const cols = [], N = new Map();
    planRows('raw').concat(planRows('step')).forEach((r) => { const n = {r, y: 0}; (cols[r.level] = cols[r.level] || []).push(n); N.set(r.key, n); });
    const C = cols.filter(Boolean), E = planRows('edge').filter((e) => N.has(e.from) && N.has(e.to)).map((e) => ({e, a: N.get(e.from), b: N.get(e.to)}));
    const seat = () => C.forEach((c) => c.forEach((n, i) => { n.y = i - (c.length - 1) / 2; }));
    seat();
    for (let k = 0; k < 8; k++) {   // Nachbarn nah zusammen: abwechselnd nach Abnehmern und Lieferanten ordnen
      (k % 2 ? C : C.slice().reverse()).forEach((c) => {
        c.forEach((n) => { const ys = E.filter((x) => (k % 2 ? x.b : x.a) === n).map((x) => (k % 2 ? x.a : x.b).y); n.m = ys.length ? ys.reduce((a, b) => a + b, 0) / ys.length : n.y; });
        c.sort((a, b) => a.m - b.m);
      });
      seat();
    }
    return {C, N, E};
  };
  // Letzter Stand der Kette: daraus gleiten die Schritte beim nächsten Zeichnen an ihren neuen Platz
  let was = {pos: new Map(), txt: new Map(), w: 0}, figWas = new Map();
  const animate = (g, N, w) => {
    const M = window.gwMotion, now = {pos: new Map(), txt: new Map(), w};
    N.forEach((n, key) => { now.pos.set(key, [n.px, n.py]); now.txt.set(key, n.el.querySelector('b').textContent); });
    const old = was; was = now;
    if (!M || M.calm() || (old.w && old.w !== w)) return;   // Fensterbreite geändert: nicht gleiten
    const known = Array.from(now.pos.keys()).filter((k) => old.pos.has(k)).length, fresh = known < now.pos.size / 3;   // andere Kette: von links nach rechts aufbauen
    let moved = false;
    N.forEach((n, key) => {
      const a = old.pos.get(key), b = now.pos.get(key);
      if (fresh || !a) { moved = true; n.el.animate([{opacity: 0, transform: 'translateX(-14px) scale(.94)'}, {opacity: 1, transform: 'none'}], {duration: 300, delay: fresh ? b[0] / w * 420 : 60, easing: M.EASE, fill: 'backwards'}); return; }
      if (Math.abs(a[0] - b[0]) > 1 || Math.abs(a[1] - b[1]) > 1) { moved = true; n.el.animate([{transform: `translate(${a[0] - b[0]}px,${a[1] - b[1]}px)`}, {transform: 'none'}], {duration: 380, easing: M.EASE}); }
      if (old.txt.get(key) !== now.txt.get(key)) M.count(n.el.querySelector('b'), old.txt.get(key), now.txt.get(key));
    });
    if (moved) g.querySelector('svg').animate([{opacity: 0}, {opacity: 0, offset: 0.35}, {opacity: 1}], {duration: fresh ? 700 : 460, easing: 'ease-out'});
  };
  const drawGraph = (g) => {
    const {C, N, E} = layout(), w = g.clientWidth, hh = g.clientHeight, goals = new Set(planRows('out').map((o) => o.itemId)), CM = colorMap(fremd || dash.data('plan').data);
    if (!C.length || !w) { g.replaceChildren(mk('p', 'note', 'Noch kein Fertigungsschritt.')); return; }
    const rows = Math.max(...C.map((c) => c.length)), cw = Math.max(82, (w - 12) / C.length), rh = Math.min(96, Math.max(46, (hh - 12) / rows));
    const bw = Math.min(150, cw - Math.max(10, cw * 0.15)), bh = Math.min(58, rh - 5), big = bw >= 108 && bh >= 54;
    const W = Math.max(w, cw * C.length + 12), T = Math.max(hh, rh * rows + 12), svg = document.createElementNS(NS, 'svg'), mx = Math.max(1, ...E.map((x) => x.e.rate));
    g.classList.toggle('dicht', bw < 90);
    svg.setAttribute('width', W); svg.setAttribute('height', T); svg.setAttribute('aria-hidden', 'true');
    C.forEach((c, i) => c.forEach((n) => { n.px = 6 + i * cw + (cw - bw) / 2; n.py = T / 2 + n.y * rh - bh / 2; }));
    E.forEach(({e, a, b}) => {
      const p = document.createElementNS(NS, 'path');
      let d;
      if (e.ret) { const x1 = a.px + bw / 2, x2 = b.px + bw / 2, y1 = a.py + bh, y2 = b.py + bh, y = Math.min(T - 3, Math.max(y1, y2) + 26); d = `M${x1} ${y1}C${x1} ${y} ${x2} ${y} ${x2} ${y2}`; }   // Nebenprodukt läuft zurück
      else { const x1 = a.px + bw, y1 = a.py + bh / 2, x2 = b.px, y2 = b.py + bh / 2, m = Math.max(10, (x2 - x1) / 2); d = `M${x1} ${y1}C${x1 + m} ${y1} ${x2 - m} ${y2} ${x2} ${y2}`; }
      p.setAttribute('d', d); p.style.stroke = CM.get(e.itemId) || 'var(--color-fg-muted)'; p.setAttribute('stroke-width', 1.5 + 4 * Math.sqrt(e.rate / mx));
      if (e.ret) p.setAttribute('stroke-dasharray', '2 4'); else if (e.liquid) p.setAttribute('stroke-dasharray', '7 4');
      const an = e.from === sel || e.to === sel;
      if (an) p.setAttribute('class', 'an');
      svg.append(p);
      // Waren auf dem Band: Punkte laufen in Flussrichtung, viel Durchsatz läuft schneller
      const f = document.createElementNS(NS, 'path');
      f.setAttribute('d', d); f.setAttribute('class', 'lauf' + (an ? ' an' : ''));
      f.style.animationDuration = (2.6 - 1.7 * Math.sqrt(e.rate / mx)).toFixed(2) + 's';
      svg.append(f);
    });
    g.replaceChildren(svg, ...Array.from(N.values()).map((n) => {
      const r = n.r, raw = r.kind === 'raw', goal = !raw && goals.has(r.itemId);
      const cls = 'gw-pk-nd' + (raw ? ' raw' : '') + (goal ? ' goal' : '') + (r.locked ? ' locked' : ''), b = fremd ? mk('div', cls) : btn(cls, '', () => choose(r.key), 'gw-pk-k-' + r.key.replace(/\W/g, '-'));
      b.style.cssText = `left:${n.px}px;top:${n.py}px;width:${bw}px;height:${bh}px`;
      b.style.setProperty('--pk-c', CM.get(r.itemId) || 'var(--color-fg-muted)');
      if (!fremd) b.setAttribute('aria-pressed', String(r.key === sel));
      b.title = r.item + (raw ? ', ' + fmt(r.rate) + unitOf(r.liquid) + '/min' : ', ' + fmt(r.machines) + '× ' + r.machine + (r.locked ? ', Rezept gesperrt' : ''));
      const s = mk('span');
      s.append(mk('b', null, raw ? fmt(r.rate, 0) + unitOf(r.liquid) : fmt(r.machines) + '×'), document.createTextNode(' ' + r.item));
      if (big) s.append(mk('small', null, raw ? (r.supplied ? 'vorhanden' : r.hand ? 'zuliefern' : 'pro Minute') : r.locked ? 'Rezept gesperrt' : r.machine));
      if (big && window.gwBild) { const im = gwBild.el(r.itemId); if (im) s.lastChild.append(im); }   // rechts neben der Maschine
      b.append(s);
      n.el = b;
      if (!raw && !goal && net(r.itemId)) { const i = mk('i'); i.title = 'Überschuss in eurer Fabrik'; b.append(i); }
      return b;
    }));
    if (!fremd) animate(g, N, w);
  };
  window.gwKette = (g, rows) => { const s = sel; fremd = rows; sel = null; try { drawGraph(g); } finally { fremd = null; sel = s; } };

  // ---------- Details ----------
  const details = () => {
    const box = mk('aside', 'gw-pk-det');
    box.setAttribute('aria-label', 'Details zum gewählten Schritt');
    const s = planRows('step').concat(planRows('raw'), planRows('byp')).find((x) => x.key === sel);
    if (!s) { box.append(mk('p', 'note', 'Ware in der Kette anklicken.')); return box; }
    if (full) {   // die ausführliche Seitenleiste der bisherigen Ansicht, unverändert
      box.classList.add('full');
      const d = mk('div', 'gw-pk-full');
      d.dataset.draw = 'plandetail';
      box.append(btn('gw-btn gw-btn-s', '← Kurzfassung', () => { full = false; dash.draw('plankompakt'); }, 'gw-pk-kurz'), d);
      return box;
    }
    const id = s.itemId, it = itemOf(id), u = unitOf(it.liquid), step = s.kind === 'step', p = dash.params(), inp = pairs('planInputs').find((x) => x[0] === id), goal = planRows('out').some((o) => o.itemId === id), over = net(id);
    const A = mk('section'), head = mk('div', 'gw-pk-dh'), ht = mk('div');
    ht.append(mk('h3', null, s.item), mk('span', 'lbl', fmt(s.rate) + u + '/min' + (s.kind === 'byp' ? ' bleiben übrig' : '')));
    head.append(window.gwPV.glyph(id, 'item', s.item, 'lg'), ht);
    A.append(head);
    if (step) { const l = mk('div'); l.append(mk('b', null, fmt(s.machines) + '× ' + s.machine), mk('span', 'lbl', ' · ' + mwTxt(s.mw) + (s.shards ? ' · ' + s.shards + ' Shards' : '') + (s.sloops ? ' · ' + s.sloops + ' Sloops' : ''))); A.append(l); }
    else if (s.kind === 'raw') A.append(mk('div', s.dig && s.dig.lack ? 'warn' : null, s.supplied ? 'Ist als vorhanden eingetragen.' + (s.dig && s.dig.n ? ' Für den Rest: ≈ ' + s.dig.n + '× ' + s.dig.name : '') : s.extractors != null ? '≈ ' + s.extractors + '× ' + s.extractor : s.extractor));
    const st = byItem('storage').get(id);
    if (st && s.kind !== 'byp') A.append(mk('div', 'lbl', stockTxt(st.amount, s.rate)));
    const acts = mk('div', 'gw-pk-acts');
    if (s.kind !== 'byp' && !goal) {
      if (inp) acts.append(btn('gw-btn gw-btn-s', step || !it.raw ? 'Ganz selbst herstellen' : 'Eingang entfernen', () => setInput(id, null), 'gw-pk-a1'));
      else if (over) acts.append(btn('gw-btn gw-btn-s', 'Überschuss nutzen (' + fmt(over) + ')', () => setInput(id, over), 'gw-pk-a1'));
      else acts.append(btn('gw-btn gw-btn-s', it.raw ? 'Als Eingang vorgeben' : 'Haben wir schon', () => setInput(id, s.rate), 'gw-pk-a1'));
    }
    if (step && !(goal && inMode() && id === mainId())) acts.append(btn('gw-btn gw-btn-s', '+1 Maschine (' + fmt(s.perMachine) + u + '/min mehr)', () => addOutput(id, s.perMachine), 'gw-pk-a2'));
    if (s.kind === 'byp') {
      const t = planRows('total')[0];
      if (t && t.reusable.includes(s.item)) acts.append(btn('gw-btn gw-btn-s', 'Im Plan wiederverwenden', () => { dash.setParams({planByp: true}); syncCtl(); }, 'gw-pk-a3'));
    }
    if (step || s.kind === 'byp') acts.append(btn('gw-linkbtn', s.kind === 'byp' ? 'Was tun damit?' : 'Alle Details', () => { full = true; select(sel); dash.draw('plankompakt'); }, 'gw-pk-mehr'));
    A.append(acts);
    if (step && window.gwTakt) A.append(window.gwTakt.editor(s, 'k'));
    box.append(A);
    if (!step) return box;
    const B = mk('section'), rc = dash.data('recipes'), item = dash.data('items'), base = score(dash.data('plan').data);
    B.append(mk('h4', null, 'Rezept'));
    const ok = (o) => o.unlocked || p.planLocked || o.id === s.recipeId;
    s.options.filter(ok).forEach((o, i) => {
      const cur = o.id === s.recipeId, b = btn('gw-pk-rec', '', () => { if (!cur) dash.setParams({planPick: withPick(pickList(dash.params()), id, o.id)}); }, 'gw-pk-r' + i);
      b.setAttribute('aria-pressed', String(cur));
      const kopf = mk('span'), wie = {ware: id, rate: s.rate, gegen: s.recipeId}; kopf.append(mk('b', null, o.name.replace(/^Alt(ernate)?: /, ''))); if (o.std) kopf.append(mk('span', 'gw-tag', 'Standard'));
      b.append(...[kopf, gwRezept.fluss(o.id, wie), gwRezept.daten(o.id, wie)].filter(Boolean));
      const e = mk('span', 'gw-pk-eff');
      if (cur) e.textContent = o.unlocked ? 'aktiv' : 'aktiv, noch gesperrt';
      else {
        e.append(gwRezept.wirkung(score(window.gwPlan(rc.data, item.data, Object.assign({}, p, {planPick: withPick(pickList(p), id, o.id)}))), base, inMode()));
      }
      b.append(e);
      B.append(b);
    });
    const no = s.options.filter((o) => !ok(o)).length;
    if (no) B.append(mk('div', 'lbl', no === 1 ? '1 weiteres ist gesperrt' : no + ' weitere sind gesperrt'));
    const D = mk('section');
    [['Rein pro Minute', s.ins], ['Raus pro Minute', s.outs]].forEach(([t, l]) => {
      D.append(mk('h4', null, t));
      l.forEach((x) => { const r = mk('div', 'gw-pk-flow'); r.append(mk('b', null, fmt(x.rate) + unitOf(x.liquid)), mk('span', null, x.name), mk('small', null, beltTxt(x.lines, x.liquid, x.rate))); D.append(r); });
    });
    box.append(B, D);
    return box;
  };

  // ---------- Fertige Pläne ----------
  let vKey = '', vList = [], vJob = 0;
  const sig = (rows) => rows.filter((r) => r.kind === 'step').map((r) => r.itemId + r.recipeId).sort().join() + '|' + rows.filter((r) => r.kind === 'raw' && r.supplied).map((r) => r.itemId).sort().join();
  const variants = (redraw) => {
    const p = dash.params(), rc = dash.data('recipes').data, it = dash.data('items').data;
    const key = JSON.stringify(Object.assign({}, p, {planPick: 0})) + rc.length + '|' + (window.gwProjekte ? gwProjekte.ver() + '|' + gwProjekte.openId() : '');
    if (key === vKey) return;
    vKey = key; vList = [];
    const my = ++vJob, base = Object.assign({}, p);
    const put = (n, q, rows) => {
      const same = vList.find((v) => sig(v.rows) === sig(rows));
      if (same) { if (!same.n.includes(n)) same.n += ' = ' + n; } else vList.push({n, q, rows});
    };
    const goals = inMode() ? [['out', 'Meiste Ausgabe'], ['machines', 'Klein bauen'], ['mw', 'Strom sparen']] : [['raw', 'Rohstoffe sparen'], ['machines', 'Klein bauen'], ['mw', 'Strom sparen']];
    const jobs = [() => put('Standard', {planPick: []}, window.gwPlan(rc, it, Object.assign({}, base, {planPick: []})))]
      .concat(goals.map(([g, n]) => () => { const f = search(g, base, []); if (f) put(n, {planPick: f.picks}, f.rows); }));
    if (!inMode()) jobs.push(() => {
      const use = usefulSurplus(base);
      if (!use.length) return;
      const q = {planPick: pickList(base), planInputs: (base.planInputs || []).concat(use.map(([id, v]) => id + '=' + v))};
      vList.push({n: use.length === 1 ? '1 Überschuss nutzen' : use.length + ' Überschüsse nutzen', q, rows: window.gwPlan(rc, it, Object.assign({}, base, q)), more: true});
    });
    const step = () => { if (my !== vJob) return; const j = jobs.shift(); if (!j) return; j(); redraw(); setTimeout(step, 0); };
    setTimeout(step, 30);
  };
  const planStrip = () => {
    const box = mk('div', 'gw-pk-plans');
    box.setAttribute('role', 'group');
    box.setAttribute('aria-label', 'Fertige Pläne');
    const draw = () => {
      if (!box.isConnected && box.childElementCount) return;
      const r = dash.data('plan'), now = r.status === 'ok' ? sig(r.data) : '';
      const tile = (n, rows, on, fn, id) => {
        const t = rows.find((x) => x.kind === 'total'), b = btn('gw-pk-plan', '', fn, id);
        b.setAttribute('aria-pressed', String(on));
        b.append(mk('b', null, n), mk('span', null, (inMode() ? fmt(t.rate) + '/min · ' : '') + fmt(t.machines) + ' Masch. · ' + mwTxt(t.mw)));
        return b;
      };
      const l = vList.map((v, i) => { const on = !v.more && sig(v.rows) === now; return tile(v.n, v.rows, on, () => { if (!on) dash.setParams(v.q); }, 'gw-pk-p' + i); });
      if (vList.length && r.status === 'ok' && !vList.some((v) => !v.more && sig(v.rows) === now)) l.unshift(tile('Euer Plan', r.data, true, () => {}, 'gw-pk-peigen'));
      box.replaceChildren(...(l.length ? l : [mk('span', 'lbl', 'Pläne werden verglichen …')]));
    };
    return {box, draw};
  };

  // ---------- Hinweise ----------
  const notes = () => {
    const box = mk('div', 'gw-pk-notes'), t = planRows('total')[0], goals = new Set(planRows('out').map((o) => o.itemId));
    if (planRows('step').some((s) => !goals.has(s.itemId) && net(s.itemId))) { const s = mk('span'); s.append(mk('i', 'gw-pk-dot'), ' davon habt ihr laut Soll Überschuss'); box.append(s); }
    const hand = planRows('raw').filter((r) => r.hand);
    if (hand.length) box.append(mk('span', 'warn', 'Zuliefern: ' + hand.map((r) => fmt(r.rate) + unitOf(r.liquid) + ' ' + r.item).join(', ')));
    const byp = planRows('byp');
    if (byp.length) {
      const s = mk('span', null, 'Bleibt übrig: ');
      byp.forEach((b, i) => { if (i) s.append(', '); s.append(btn('gw-linkbtn', fmt(b.rate) + unitOf(b.liquid) + ' ' + b.item, () => choose(b.key))); });
      box.append(s);
    }
    if (t && t.reusable.length) box.append(btn('gw-btn gw-btn-s', t.reusable.join(' und ') + ' im Plan wiederverwenden', () => { dash.setParams({planByp: true}); syncCtl(); }, 'gw-pk-byp'));
    if (t && t.reused.length) { const s = mk('span', 'ok', 'Wiederverwendet: ' + t.reused.map((x) => fmt(x.rate) + unitOf(x.liquid) + ' ' + x.item).join(', ') + ' '); s.append(btn('gw-linkbtn', 'aus', () => { dash.setParams({planByp: false}); syncCtl(); }, 'gw-pk-bypaus')); box.append(s); }
    const lk = lockedLine();
    if (lk) box.append(lk);
    return box;
  };

  // ---------- Zusammensetzen ----------
  dash.draw('plankompakt', (el) => {
    if (el.hidden) return;
    const r = dash.data('plan');
    if (r.status === 'loading' || dash.data('items').status !== 'ok') return;
    el.classList.remove('dash-skeleton');
    if (r.status !== 'ok') { el.replaceChildren(mk('p', 'note', 'Der Plan konnte nicht berechnet werden.')); return; }
    const act = document.activeElement, keep = act && el.contains(act) ? act.id : '';
    openPop = null;
    pickSel();
    const w = el.clientWidth;
    el.classList.toggle('schmal', w < 860);
    el.classList.toggle('klein', w < 560);
    const t = planRows('total')[0], top = mk('div', 'gw-pk-top'), figs = mk('div', 'gw-pk-figs'), raws = planRows('raw').filter((x) => x.raw).reduce((a, x) => a + x.rate, 0);
    [[fmt(t.machines), 'Maschinen', t.mix], [mwTxt(t.mw), 'Strom', 'Fertigung ohne Miner und Pumpen'], [fmt(Math.round(raws * 10) / 10), 'Rohstoffe/min', 'Flüssigkeiten in m³ mitgezählt']].forEach(([v, l, ti]) => { const s = mk('span'); s.title = ti; s.append(mk('b', null, v), ' ' + l); figs.append(s); });
    const end = mk('span', 'gw-pk-end');
    if (getBack()) end.append(btn('gw-btn gw-btn-s gw-back', '← zurück zu ' + getBack().label, goBack, 'gw-pk-back'));
    if (!inMode()) { const h = btn('gw-btn gw-btn-s', 'Halbieren', () => scale(0.5), 'gw-pk-halb'), d = btn('gw-btn gw-btn-s', 'Verdoppeln', () => scale(2), 'gw-pk-doppelt'); end.append(h, d); }
    end.append(btn('gw-btn gw-btn-s', 'Als To-dos', () => { const b = document.querySelector('.gw-plan-todo'); if (b) b.click(); }, 'gw-pk-todo'));
    top.append(figs, end);
    const body = mk('div', 'gw-pk-body'), g = mk('div', 'gw-pk-g'), ps = planStrip(), foot = mk('div', 'gw-pk-foot');
    body.append(g, details());
    foot.append(ps.box, notes());
    el.replaceChildren(top, strips(), body, foot);
    const z = el.currentCSSZoom || 1;
    el.style.setProperty('--pk-h', Math.max(560, Math.floor((innerHeight - gwRand() - 14) / z - (el.getBoundingClientRect().top + scrollY) / z)) + 'px');
    ps.draw();
    variants(() => { ps.draw(); });
    drawGraph(g);
    if (full) dash.draw('plandetail');
    figs.querySelectorAll('b').forEach((b, i) => { const t0 = figWas.get(i), t1 = b.textContent; figWas.set(i, t1); if (t0 != null && window.gwMotion) gwMotion.count(b, t0, t1); });
    const f = keep && document.getElementById(keep);
    if (f) f.focus({preventScroll: true});
  });
  let rt = 0;
  window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => dash.draw('plankompakt'), 150); });
})();
