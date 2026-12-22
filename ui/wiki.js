// Wiki: Waren und Gebäude mit allen Werten zum Nachschlagen. Zahlen aus den Spieldaten 1.0,
// dazu, was eure Fabrik laut Spielstand damit macht. Warennamen in der ganzen App führen hierher.
(function () {
  if (!window.dash) return;
  const KEY = 'gw-wiki-v1';
  const S = {page: 'i:Desc_OreIron_C', cat: 'alle', q: ''};
  try { Object.assign(S, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { /* Standard */ }
  S.q = '';
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify({page: S.page, cat: S.cat})); } catch (e) { /* egal */ } };
  const T = window.__TAURI__;

  const mk = (tag, cls, txt) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (txt != null) e.textContent = txt;
    return e;
  };
  const btn = (cls, txt, fn, title) => {
    const b = mk('button', cls, txt);
    b.type = 'button';
    if (title) b.title = title;
    b.addEventListener('click', fn);
    return b;
  };
  // Zahl ohne unnötige Nachkommastellen: 30 · 7,5 · 0,25 · 1,875
  const num = (v) => {
    const r = Math.round(v * 1000) / 1000;
    const d = Number.isInteger(r) ? 0 : Number.isInteger(r * 10) ? 1 : Number.isInteger(r * 100) ? 2 : 3;
    return gwFmt(r, d);
  };
  const rows = (id) => { const r = dash.data(id); return r.status === 'ok' && Array.isArray(r.data) ? r.data : []; };
  const PURITY = [['unrein', 0.5], ['normal', 1], ['rein', 2]];

  // ---------- Daten ----------
  let IX = null, SRC = null;
  function index() {
    const w = dash.data('wiki');
    if (w.status !== 'ok' || !Array.isArray(w.data) || !w.data[0]) return null;
    if (IX && SRC === w.data[0]) return IX;
    const W = SRC = w.data[0];
    const push = (m, k, v) => { if (!m.has(k)) m.set(k, []); m.get(k).push(v); };
    const items = new Map(W.items.map((i) => [i.id, i]));
    const blds = new Map(W.buildings.map((b) => [b.id, b]));
    const byOut = new Map(), byIn = new Map(), byM = new Map(), costBy = new Map(), projBy = new Map(), fuelBy = new Map(), extBy = new Map();
    W.recipes.forEach((r) => {
      r.outs.forEach(([i]) => push(byOut, i, r));
      r.ins.forEach(([i]) => push(byIn, i, r));
      if (r.m) push(byM, r.m, r);
    });
    W.buildings.forEach((b) => {
      b.cost.forEach(([i, a]) => push(costBy, i, {b, a}));
      if (b.gen) b.gen.fuels.forEach((f) => push(fuelBy, f, b));
      if (b.ext) b.ext.res.forEach((r) => push(extBy, r, b));
    });
    W.costs.forEach((c) => c.c.forEach(([i, a]) => push(projBy, i, {n: c.n, a})));
    const byName = new Map();
    W.items.forEach((i) => byName.set(i.name, {id: i.id}));
    W.recipes.forEach((r) => {
      const p = r.outs[0] && r.outs[0][0];
      if (!p) return;
      [r.name, r.name.replace(/^Alternate: /, '')].forEach((n) => { if (!byName.has(n)) byName.set(n, {id: p, rec: r.id}); });
    });
    // ein Muster für alle Namen, längste zuerst („Steel Pipe“ vor „Steel“); Vorprüfung über das erste Wort
    const names = [...byName.keys()].filter((n) => n.length >= 3).sort((a, b) => b.length - a.length);
    const esc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // Bindestrich zählt zum Wort: in „Fuel-Powered Generator“ nicht „Fuel“ verlinken
    const rx = new RegExp('(?<![\\p{L}\\p{N}-])(' + names.map(esc).join('|') + ')(?![\\p{L}\\p{N}-])', 'gu');
    const first = new Set(names.map((n) => tokens(n)[0]).filter(Boolean));
    IX = {W, items, blds, byOut, byIn, byM, costBy, projBy, fuelBy, extBy, byName, rx, first};
    return IX;
  }
  const tokens = (t) => t.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const nameOf = (id) => {
    const x = IX && (IX.items.get(id) || IX.blds.get(id));
    if (x) return x.name;
    return String(id).replace(/^(Desc_|BP_ItemDescriptor|BP_EquipmentDescriptor|BP_)/, '').replace(/_C$/, '').replace(/([a-z])([A-Z])/g, '$1 $2');
  };
  const perMin = (r, amt) => amt * 60 / r.time;
  const stdOf = (id) => {
    const rs = (IX.byOut.get(id) || []).filter((r) => !r.alt);
    return rs.find((r) => r.name === nameOf(id)) || rs.find((r) => r.outs[0][0] === id) || rs[0] || null;
  };
  const catOf = (e) => (e.k ? (e.k === 'storage' ? 'logistic' : e.k) : e.raw ? 'raw' : e.liquid ? 'fluid' : 'part');
  const pageOf = (id) => (IX && IX.blds.has(id) ? 'b:' : 'i:') + id;
  const wikiUrl = (name) => 'https://satisfactory.wiki.gg/wiki/' + encodeURIComponent(name.replace(/ /g, '_'));

  // ---------- Bausteine ----------
  // Eigenes Piktogramm (symbole.js) im Farbton wie im Planer. Sind die Spiel-Icons an, steht deren Bild davor und dieses blendet sich aus.
  function sym(id, cls) {
    const e = window.gwSym && gwSym.el(id);
    if (!e) return null;
    const w = mk('span', 'gw-wic' + (cls ? ' ' + cls : ''));
    w.setAttribute('aria-hidden', 'true');
    if (window.gwPV) w.style.setProperty('--pv-h', gwPV.hueOf(id));
    w.append(e);
    return w;
  }
  const withSym = (el, id, cls) => { const s = sym(id, cls); if (s) el.prepend(s); return el; };
  function link(id, label) {
    const b = btn('gw-wlink', label || nameOf(id), () => go(pageOf(id)));
    if (IX.items.has(id)) b.dataset.item = id;
    return withSym(b, id);
  }
  function amountList(pairs, r) {
    const w = mk('span', 'gw-wamts');
    pairs.forEach(([id, a], i) => {
      if (i) w.append(mk('span', 'sep', ' + '));
      const liq = (IX.items.get(id) || {}).liquid;
      w.append(mk('span', 'v', num(r ? perMin(r, a) : a) + (liq ? ' m³' : '') + ' '), link(id));
    });
    return w;
  }
  function table(heads, list, cls, keys) {
    const tw = mk('div', 'tw');
    const t = mk('table', 'stack-wk gw-wtab' + (cls ? ' ' + cls : ''));
    const th = mk('thead'), hr = mk('tr');
    heads.forEach(([h, c]) => hr.append(mk('th', c || null, h)));
    th.append(hr);
    const tb = mk('tbody');
    list.forEach((cells, n) => {
      const tr = mk('tr');
      if (keys && keys[n]) tr.dataset.recipe = keys[n];
      cells.forEach((c, i) => {
        const td = mk('td', heads[i][1] || null);
        td.dataset.label = heads[i][0];
        if (c instanceof Node) td.append(c); else td.textContent = c == null ? '' : String(c);
        tr.append(td);
      });
      tb.append(tr);
    });
    t.append(th, tb);
    tw.append(t);
    return tw;
  }
  function section(title, n, body) {
    const s = mk('section', 'gw-wsec');
    const h = mk('h3', null, title);
    if (n != null) h.append(mk('span', 'gw-wn', String(n)));
    s.append(h, body);
    return s;
  }
  const pill = (txt, cls) => mk('span', 'pill' + (cls ? ' ' + cls : ''), txt);
  const fact = (val, lbl) => { const p = mk('span', 'pill'); p.append(mk('b', null, val), document.createTextNode(' ' + lbl)); return p; };
  const mwTxt = (v) => gwFmt(v, v < 10 && !Number.isInteger(v) ? 1 : 0) + ' MW';
  const unlockCell = (r, have) => {
    const w = mk('span', 'gw-wunl');
    w.append(document.createTextNode(r.u || '–'));
    if (have && have.has(r.id)) w.append(mk('span', 'ok', ' ✓'));
    return w;
  };
  function recipeName(r) {
    const w = mk('span', 'gw-wrec');
    w.append(document.createTextNode(r.name.replace(/^Alternate: /, '')));
    if (r.alt) w.append(mk('span', 'gw-walt', 'Alt'));
    return w;
  }
  const machineCell = (r) => (r.m ? link(r.m) : mk('span', null, 'Werkbank'));
  const powerOf = (r) => {
    if (r.vp) return gwFmt(r.vp[0], 0) + '–' + gwFmt(r.vp[1], 0) + ' MW';
    const b = r.m && IX.blds.get(r.m);
    return b && b.mw ? mwTxt(b.mw) : '–';
  };

  // ---------- Was eure Fabrik damit macht ----------
  function factoryBox(itemId) {
    const bal = rows('balance').find((b) => b.itemId === itemId);
    const st = rows('storage').find((s) => s.itemId === itemId);
    const M = rows('machines');
    const outR = new Set((IX.byOut.get(itemId) || []).map((r) => r.id));
    const inR = new Set((IX.byIn.get(itemId) || []).map((r) => r.id));
    const makers = M.filter((m) => m.r && outR.has(m.r)), users = M.filter((m) => m.r && inR.has(m.r));
    if (!bal && !st && !makers.length && !users.length) return null;
    const box = mk('div', 'gw-wfab');
    const facts = mk('div', 'gw-wfacts');
    const liq = (IX.items.get(itemId) || {}).liquid ? ' m³' : '';
    if (bal) {
      if (bal.produced) facts.append(fact(num(bal.produced) + liq, '/min hergestellt'));
      if (bal.consumed) facts.append(fact(num(bal.consumed) + liq, '/min verbraucht'));
      const net = bal.net || 0;
      if (bal.produced || bal.consumed) facts.append(Object.assign(fact((net > 0 ? '+' : net < 0 ? '−' : '') + num(Math.abs(net)) + liq, 'Bilanz'), {className: 'pill ' + (net < -0.05 ? 'bad' : net > 0.05 ? 'ok' : '')}));
    }
    if (st && st.amount) facts.append(fact(gwFmt(st.amount), 'im Lager'));
    box.append(mk('div', 'lbl', 'In eurer Fabrik'), facts);
    const acts = mk('div', 'gw-wacts');
    if (makers.length) acts.append(btn('gw-btn', makers.length + ' Hersteller auf der Karte', () => showOnMap(makers, nameOf(itemId) + ': Hersteller')));
    if (users.length) acts.append(btn('gw-btn', users.length + ' Verbraucher auf der Karte', () => showOnMap(users, nameOf(itemId) + ': Verbraucher')));
    if (stdOf(itemId) && window.gwPU && gwPU.planFor) {
      const need = bal && bal.net < -0.05 ? Math.ceil(-bal.net * 10) / 10 : 10;
      acts.append(btn('gw-btn', 'Planen', () => gwPU.planFor([[itemId, need]]), need + '/min im Planer'));
    }
    if (acts.childElementCount) box.append(acts);
    return box;
  }
  function showOnMap(list, label) {
    if (!window.gwNav) return;
    gwNav.show('karte');
    setTimeout(() => { if (window.gwArea && gwArea.mark) gwArea.mark(list, label); }, 80);
  }

  // ---------- Seite: Ware ----------
  function itemPage(it) {
    const out = [];
    const makes = (IX.byOut.get(it.id) || []).slice().sort((a, b) => (a.alt - b.alt) || a.name.localeCompare(b.name));
    const uses = (IX.byIn.get(it.id) || []).slice().sort((a, b) => (a.alt - b.alt) || nameOf(a.outs[0][0]).localeCompare(nameOf(b.outs[0][0])));
    const ext = (IX.extBy.get(it.id) || []).slice().sort((a, b) => a.name.localeCompare(b.name));
    const fuel = IX.fuelBy.get(it.id) || [];
    const costs = (IX.costBy.get(it.id) || []).slice().sort((a, b) => b.a - a.a);
    const proj = IX.projBy.get(it.id) || [];
    const have = new Set(rows('recipes').filter((r) => r.unlocked).map((r) => r.id));
    // Kopf
    const kind = it.raw ? 'Rohstoff' : it.liquid ? 'Flüssigkeit' : 'Bauteil';
    const pills = mk('div', 'gw-wpills');
    pills.append(pill(kind + (it.raw && it.liquid ? ', flüssig' : ''), 'k'));
    if (!it.liquid) pills.append(fact(gwFmt(it.stack), 'pro Stapel'));
    if (it.sink) pills.append(fact(gwFmt(it.sink), it.sink === 1 ? 'Sink-Punkt' : 'Sink-Punkte'));
    if (it.mj) pills.append(fact(gwFmt(it.mj), 'MJ Energie'));
    if (it.world) pills.append(fact(gwFmt(it.world) + (it.liquid ? ' m³' : ''), '/min auf der Karte möglich'));
    if (it.rad) pills.append(pill('radioaktiv', 'bad'));
    out.push(pills);
    // Kurz
    const std = stdOf(it.id);
    const prods = [...new Set(uses.filter((r) => !r.alt && r.m !== 'Desc_Converter_C').map((r) => nameOf(r.outs[0][0])))];
    const parts = [];
    if (it.raw && ext.length) {
      const rates = ext.filter((b) => b.ext.purity).map((b) => b.ext.rate);
      parts.push('Wird gefördert mit ' + ext.map((b) => b.name).sort().join(', ') + (rates.length ? ': ' + num(Math.min(...rates) * 0.5) + ' bis ' + num(Math.max(...rates) * 2) + (it.liquid ? ' m³' : '') + '/min je Vorkommen bei 100 %.' : '.'));
    } else if (std) {
      parts.push('Standard: ' + std.ins.map(([i]) => nameOf(i)).join(' + ') + (std.m ? ' im ' + nameOf(std.m) : '') + (makes.length > 1 ? ', dazu ' + (makes.length - 1) + (makes.length === 2 ? ' weiteres Rezept.' : ' weitere Rezepte.') : '.'));
    }
    if (uses.length) parts.push('Zutat in ' + uses.length + (uses.length === 1 ? ' Rezept' : ' Rezepten') + (prods.length ? ', z. B. für ' + prods.slice(0, 3).join(', ') : '') + '.');
    if (fuel.length) parts.push('Brennstoff für ' + fuel.map((b) => b.name).join(', ') + '.');
    if (costs.length) parts.push('Baustoff für ' + costs.length + (costs.length === 1 ? ' Gebäude.' : ' Gebäude.'));
    if (!parts.length && it.sink) parts.push('Nur für den AWESOME Sink oder als Teil eines Projekts.');
    if (parts.length) out.push(mk('p', 'gw-wlead', parts.join(' ')));
    const fab = factoryBox(it.id);
    if (fab) out.push(fab);
    // Gewinnung
    if (ext.length) {
      const fixed = ext.filter((b) => !b.ext.purity), pur = ext.filter((b) => b.ext.purity);
      const u = it.liquid ? ' m³' : '';
      const list = pur.map((b) => [link(b.id)].concat(PURITY.map(([, f]) => num(b.ext.rate * f) + u)));
      fixed.forEach((b) => list.push([link(b.id), '–', num(b.ext.rate) + u, '–']));
      const body = mk('div');
      body.append(table([['Gebäude'], ['unrein', 'r'], ['normal', 'r'], ['rein', 'r']], list));
      body.append(mk('p', 'note', 'Pro Minute bei 100 %. Mit Power Shards bis 250 %.'));
      out.push(section('Gewinnung', null, body));
    }
    // Herstellung
    if (makes.length) {
      out.push(section('Herstellung', makes.length, table([['Rezept'], ['Maschine'], ['Zutaten /min'], ['Ergebnis /min'], ['Strom', 'r'], ['Freischaltung']],
        makes.map((r) => [recipeName(r), machineCell(r), amountList(r.ins, r), amountList(r.outs, r), powerOf(r), unlockCell(r, have)]), '', makes.map((r) => r.id))));
    }
    // Verwendung
    if (uses.length) {
      out.push(section('Verwendung', uses.length, table([['Ergebnis'], ['Rezept'], ['Maschine'], ['braucht /min', 'r']],
        uses.map((r) => {
          const a = r.ins.find(([i]) => i === it.id);
          return [link(r.outs[0][0]), recipeName(r), machineCell(r), num(perMin(r, a ? a[1] : 0)) + (it.liquid ? ' m³' : '')];
        }))));
    }
    // Brennstoff
    if (fuel.length && it.mj) {
      out.push(section('Als Brennstoff', null, table([['Kraftwerk'], ['Leistung', 'r'], ['Verbrauch /min', 'r'], ['Laufzeit je ' + (it.liquid ? 'm³' : 'Stück'), 'r']],
        fuel.map((b) => [link(b.id), mwTxt(b.gen.mw), num(b.gen.mw / it.mj * 60) + (it.liquid ? ' m³' : ''), num(it.mj / b.gen.mw) + ' s']))));
    }
    // Baukosten
    if (costs.length) {
      const w = mk('div', 'gw-wchips');
      costs.forEach(({b, a}) => { const c = mk('span', 'gw-wchip'); c.append(link(b.id), mk('span', 'v', '× ' + num(a))); w.append(c); });
      out.push(section('Baukosten in Gebäuden', costs.length, w));
    }
    // Projekte
    if (proj.length) {
      const w = mk('div', 'gw-wchips');
      proj.forEach(({n, a}) => { const c = mk('span', 'gw-wchip'); c.append(mk('span', null, n), mk('span', 'v', '× ' + gwFmt(a))); w.append(c); });
      out.push(section('Meilensteine, MAM, Weltraumlift', proj.length, w));
    }
    return out;
  }

  // ---------- Seite: Gebäude ----------
  const KIND = {machine: 'Maschine', power: 'Kraftwerk', extract: 'Förderung', logistic: 'Logistik', storage: 'Lager', special: 'Sonderbau'};
  function bldPage(b) {
    const out = [];
    const recs = (IX.byM.get(b.id) || []).slice().sort((a, c) => (a.alt - c.alt) || a.name.localeCompare(c.name));
    const pills = mk('div', 'gw-wpills');
    pills.append(pill(KIND[b.k] || 'Gebäude', 'k'));
    if (b.gen) pills.append(fact(mwTxt(b.gen.mw), 'Leistung'));
    else if (b.mw) pills.append(fact(mwTxt(b.mw), 'Strom'));
    const vp = recs.filter((r) => r.vp);
    if (vp.length) pills.append(fact(gwFmt(Math.min(...vp.map((r) => r.vp[0])), 0) + '–' + gwFmt(Math.max(...vp.map((r) => r.vp[1])), 0) + ' MW', 'je nach Rezept'));
    (b.vals || []).forEach(([l, v]) => pills.append(fact(v, l)));
    if (b.ext && !b.ext.purity) pills.append(fact(num(b.ext.rate) + ' m³/min', 'Förderung'));
    if (b.u) pills.append(pill(b.u));
    out.push(pills);
    // Kurz
    const parts = [];
    if (recs.length) parts.push(recs.length + (recs.length === 1 ? ' Rezept' : ' Rezepte') + ', ' + recs.filter((r) => !r.alt).length + ' davon Standard.');
    if (b.gen) parts.push('Verbrennt ' + b.gen.fuels.map(nameOf).join(', ') + (b.gen.water ? '; braucht ' + num(b.gen.mw * b.gen.water * 60 / 1000) + ' m³ Wasser/min.' : '.'));
    if (b.ext) parts.push('Fördert ' + b.ext.res.map(nameOf).join(', ') + '.');
    if (b.mw && b.exp) parts.push('Strom steigt mit dem Takt hoch ' + gwFmt(b.exp, 2) + '.');
    if (parts.length) out.push(mk('p', 'gw-wlead', parts.join(' ')));
    // eure Fabrik
    const mine = rows('machines').filter((m) => m.b === b.name);
    if (mine.length) {
      const box = mk('div', 'gw-wfab');
      const facts = mk('div', 'gw-wfacts');
      facts.append(fact(gwFmt(mine.length), mine.length === 1 ? 'gebaut' : 'gebaut'));
      const p = mine.reduce((s, m) => s + (m.p || 0), 0) / mine.length;
      if (b.k === 'machine') facts.append(fact(Math.round(100 * p) + ' %', 'läuft im Schnitt'));
      const mwSum = mine.reduce((s, m) => s + (m.mw || 0), 0), gen = mine.reduce((s, m) => s + (m.gen || 0), 0);
      if (gen) facts.append(fact(mwTxt(gen), 'Leistung')); else if (mwSum) facts.append(fact(mwTxt(mwSum), 'Strom'));
      const acts = mk('div', 'gw-wacts');
      acts.append(btn('gw-btn', 'Auf der Karte', () => showOnMap(mine, b.name)));
      box.append(mk('div', 'lbl', 'In eurer Fabrik'), facts, acts);
      out.push(box);
    }
    if (b.ext && b.ext.purity) {
      const u = b.ext.res.some((r) => (IX.items.get(r) || {}).liquid) ? ' m³' : '';
      out.push(section('Förderung pro Minute', null, table([['Takt'], ['unrein', 'r'], ['normal', 'r'], ['rein', 'r']],
        [['100 %'].concat(PURITY.map(([, f]) => num(b.ext.rate * f) + u)), ['250 %'].concat(PURITY.map(([, f]) => num(b.ext.rate * f * 2.5) + u))])));
    }
    if (b.gen) {
      out.push(section('Brennstoffe', b.gen.fuels.length, table([['Brennstoff'], ['Verbrauch /min', 'r'], ['Laufzeit je Stück', 'r']],
        b.gen.fuels.map((f) => { const it = IX.items.get(f) || {}; return [link(f), it.mj ? num(b.gen.mw / it.mj * 60) + (it.liquid ? ' m³' : '') : '–', it.mj ? num(it.mj / b.gen.mw) + ' s' : '–']; }))));
    }
    if (recs.length) {
      out.push(section('Rezepte', recs.length, table([['Rezept'], ['Ergebnis /min'], ['Zutaten /min'], ['Freischaltung']],
        recs.map((r) => [recipeName(r), amountList(r.outs, r), amountList(r.ins, r), unlockCell(r, new Set(rows('recipes').filter((x) => x.unlocked).map((x) => x.id)))]), '', recs.map((r) => r.id))));
    }
    if (b.cost.length) out.push(section('Baukosten', null, amountList(b.cost)));
    return out;
  }

  // ---------- Anzeige ----------
  const CATS_I = [['alle', 'Alle'], ['raw', 'Rohstoffe'], ['part', 'Bauteile'], ['fluid', 'Flüssigkeiten'], ['fuel', 'Treibstoffe']];
  const CATS_B = [['machine', 'Maschinen'], ['power', 'Strom'], ['extract', 'Förderung'], ['logistic', 'Logistik'], ['special', 'Sonstiges']];
  const GROUPS = [['raw', 'Rohstoffe'], ['part', 'Bauteile'], ['fluid', 'Flüssigkeiten'], ['machine', 'Maschinen'], ['power', 'Strom'], ['extract', 'Förderung'], ['logistic', 'Logistik'], ['special', 'Sonstiges']];
  let UI = null;

  function go(page) {
    S.page = page;
    save();
    if (window.gwNav) gwNav.note();
    renderPage();
    renderList(true);
    if (UI) {
      const top = UI.page.getBoundingClientRect().top;
      if (top < 0) UI.page.scrollIntoView({block: 'start'});
    }
  }

  function entries() {
    const q = S.q.trim().toLowerCase();
    const all = IX.W.items.map((i) => ({id: i.id, name: i.name, cat: catOf(i), fuel: i.mj > 0, page: 'i:' + i.id}))
      .concat(IX.W.buildings.map((b) => ({id: b.id, name: b.name, cat: catOf(b), page: 'b:' + b.id})));
    let list = all.filter((e) => S.cat === 'alle' || (S.cat === 'fuel' ? e.fuel : e.cat === S.cat));
    if (q) {
      list = list.filter((e) => e.name.toLowerCase().includes(q))
        .sort((a, b) => a.name.toLowerCase().indexOf(q) - b.name.toLowerCase().indexOf(q) || a.name.localeCompare(b.name));
    } else list.sort((a, b) => a.name.localeCompare(b.name));
    return list;
  }

  function renderList(keepScroll) {
    if (!UI || !IX) return;
    const box = UI.list;
    const sc = box.scrollTop;
    box.replaceChildren();
    const list = entries();
    const item = (e) => {
      const b = btn('gw-wli', null, () => go(e.page));
      if (e.cat !== 'machine' && !e.page.startsWith('b:')) b.dataset.item = e.id;
      b.append(mk('span', null, e.name));
      withSym(b, e.id);
      if (e.page === S.page) b.setAttribute('aria-current', 'true');
      return b;
    };
    if (!list.length) box.append(mk('p', 'gw-cempty', 'Nichts gefunden.'));
    else if (S.cat === 'alle' && !S.q.trim()) {
      GROUPS.forEach(([c, t]) => {
        const g = list.filter((e) => e.cat === c);
        if (!g.length) return;
        box.append(mk('div', 'gw-wgh', t));
        g.forEach((e) => box.append(item(e)));
      });
    } else list.forEach((e) => box.append(item(e)));
    UI.count.textContent = list.length + (list.length === 1 ? ' Eintrag' : ' Einträge');
    if (window.gwDecorate) gwDecorate(box);
    if (keepScroll) box.scrollTop = sc;
    const cur = box.querySelector('[aria-current]');
    if (cur && !keepScroll) cur.scrollIntoView({block: 'nearest'});
  }

  function renderPage() {
    if (!UI || !IX) return;
    const pg = UI.page;
    pg.replaceChildren();
    const [t, id] = [S.page.slice(0, 1), S.page.slice(2)];
    const ent = t === 'b' ? IX.blds.get(id) : IX.items.get(id);
    if (!ent) { pg.append(mk('p', 'note', 'Diesen Eintrag gibt es nicht.')); return; }
    const head = mk('div', 'gw-whead');
    const h = mk('h3', 'gw-wtitle', ent.name);
    if (t === 'i') h.dataset.item = ent.id;
    withSym(h, ent.id, 'gross');
    head.append(h);
    const ext = mk('a', 'gw-wext', 'satisfactory.wiki.gg ↗');
    ext.href = wikiUrl(ent.en || ent.name);   // das Wiki kennt nur englische Namen
    ext.target = '_blank';
    ext.rel = 'noopener noreferrer';
    ext.title = 'Seite im Satisfactory-Wiki öffnen';
    ext.addEventListener('click', (ev) => {
      // Desktop-App: im Standardbrowser öffnen
      if (T && T.core && T.core.invoke) { ev.preventDefault(); T.core.invoke('plugin:opener|open_url', {url: ext.href}).catch(() => {}); }
    });
    head.append(ext);
    pg.append(head);
    (t === 'b' ? bldPage(ent) : itemPage(ent)).forEach((n) => pg.append(n));
    if (window.gwDecorate) gwDecorate(pg);
    requestAnimationFrame(flash);
  }

  dash.draw('wiki', {
    mount: (el) => {
      el.replaceChildren();
      const side = mk('div', 'gw-wside');
      const search = mk('input', 'dash-select gw-wsearch');
      search.type = 'search';
      search.placeholder = 'Suchen …';
      search.setAttribute('aria-label', 'Wiki durchsuchen');
      search.value = S.q;
      search.addEventListener('input', () => { S.q = search.value; renderList(); });
      search.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') { const first = UI.list.querySelector('.gw-wli'); if (first) first.click(); }
      });
      const cats = mk('div', 'gw-wcats');
      const chip = ([c, t]) => {
        const b = btn('gw-btn gw-chip', t, () => { S.cat = c; save(); cats.querySelectorAll('.gw-chip').forEach((x) => x.classList.toggle('on', x === b)); renderList(); });
        b.classList.toggle('on', S.cat === c);
        return b;
      };
      const r1 = mk('div', 'row'), r2 = mk('div', 'row');
      r1.append(mk('span', 'lbl', 'Waren'), ...CATS_I.map(chip));
      r2.append(mk('span', 'lbl', 'Gebäude'), ...CATS_B.map(chip));
      cats.append(r1, r2);
      const count = mk('div', 'gw-wcount');
      const list = mk('div', 'gw-wlist');
      list.setAttribute('role', 'list');
      side.append(search, cats, count, list);
      const page = mk('article', 'gw-wpage');
      page.setAttribute('aria-live', 'polite');
      el.append(side, page);
      UI = {el, search, list, page, count};
      return UI;
    },
    update: () => {
      if (!index()) { if (UI) UI.page.replaceChildren(mk('p', 'note', 'Lädt …')); return; }
      if (!IX.items.has(S.page.slice(2)) && !IX.blds.has(S.page.slice(2))) S.page = 'i:Desc_OreIron_C';
      renderList(true);
      renderPage();
    }
  });

  // ---------- Warennamen überall: Klick öffnet das Wiki ----------
  // Die aktuelle Seite bleibt stehen, das Wiki geht daneben auf (nav.js, showBeside)
  function open(id, rec, from) {
    if (!index()) return;
    const page = pageOf(id);
    if (window.gwNav) gwNav.showBeside('wiki', from);
    flashRec = rec || null;
    go(page);
  }
  // Nach dem Zeichnen: die gesuchte Rezeptzeile kurz hervorheben
  let flashRec = null;
  function flash() {
    if (!flashRec || !UI) return;
    const tr = UI.page.querySelector('tr[data-recipe="' + CSS.escape(flashRec) + '"]');
    flashRec = null;
    if (!tr) return;
    tr.classList.add('gw-wflash');
    tr.scrollIntoView({block: 'center', behavior: (window.gwMotion ? gwMotion.calm() : window.matchMedia('(prefers-reduced-motion: reduce)').matches) ? 'auto' : 'smooth'});
    setTimeout(() => tr.classList.remove('gw-wflash'), 2200);
  }
  const SKIP = 'button, a, input, select, textarea, label, summary, [role=button], tr[tabindex], .gw-planview, .gw-wiki, .gw-mtools, svg';
  const eligible = (el) => !el.closest(SKIP) && !(el.parentElement && el.parentElement.closest(SKIP));
  function mark(root) {
    if (!root || !root.querySelectorAll) return;
    root.querySelectorAll('[data-item]').forEach((el) => { if (!el.classList.contains('gw-wl') && eligible(el)) el.classList.add('gw-wl'); });
  }
  const NOLINK = 'button, a, input, select, textarea, label, summary, svg, script, style, [data-item], .gw-wl, .gw-info-pop, .tip, .gw-sechead, [contenteditable="true"]';
  function wikify(root) {
    if (!root || !root.closest || !root.closest('[data-wikify]') || !index()) return;
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => {
        const p = n.parentElement;
        if (!p || p.closest(NOLINK)) return NodeFilter.FILTER_REJECT;
        const t = n.nodeValue;
        if (t.length < 3 || !tokens(t).some((w) => IX.first.has(w))) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    const todo = [];
    for (let n = walk.nextNode(); n; n = walk.nextNode()) todo.push(n);
    todo.forEach((node) => {
      const t = node.nodeValue;
      const frag = document.createDocumentFragment();
      let last = 0, hit = false, m;
      IX.rx.lastIndex = 0;
      while ((m = IX.rx.exec(t))) {
        const e = IX.byName.get(m[1]);
        if (!e) continue;
        if (m.index > last) frag.append(t.slice(last, m.index));
        const sp = mk('span', 'gw-wl', m[1]);
        sp.dataset.item = e.id;
        if (e.rec) sp.dataset.rec = e.rec;
        frag.append(sp);
        last = m.index + m[1].length;
        hit = true;
      }
      if (!hit) return;
      if (last < t.length) frag.append(t.slice(last));
      node.replaceWith(frag);
    });
  }
  const dec = window.gwDecorate;
  window.gwDecorate = (root) => { if (dec) dec(root); mark(root); wikify(root); };
  // Erfassungsphase: ein Klick auf einen Namen öffnet nur das Wiki, nicht auch noch die Zeile darunter
  document.addEventListener('click', (ev) => {
    const el = ev.target.closest && ev.target.closest('.gw-wl[data-item]');
    if (!el || ev.button !== 0 || ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.altKey) return;
    if (window.getSelection && String(window.getSelection())) return;
    ev.preventDefault();
    ev.stopPropagation();
    open(el.dataset.item, el.dataset.rec, el);
  }, true);
  window.gwWiki = {
    open,
    page: () => S.page,
    show: (page) => { if (index()) go(page); else { S.page = page; save(); } },
    nameOf: (page) => { const e = index() && (page.startsWith('b:') ? IX.blds : IX.items).get(page.slice(2)); return e ? e.name : 'Wiki'; }
  };
})();
