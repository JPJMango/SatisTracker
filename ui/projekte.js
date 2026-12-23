// Projekte: gespeicherte Pläne mit Status. Alle „geplanten“ zusammen ergeben den Gesamtbedarf; was ein Projekt an Überschuss nutzt, steht den anderen nicht mehr zur Verfügung.
// Gespeichert wird in planstore.js (window.gwProjekte), hier wird gerechnet (window.gwPlanung) und gezeichnet.
(function () {
  if (!window.dash || !window.gwPU || !window.gwProjekte) return;
  const G = window.gwProjekte, {fmt, mk, mwTxt, unitOf, byItem, syncCtl} = window.gwPU;
  const itemOf = (id) => { const r = dash.data('items'); return (r.status === 'ok' && r.data.find((i) => i.id === id)) || {id, name: id}; };

  // ---------- Rechnen ----------
  let cKey = null, cache = new Map();
  const plans = () => {   // geplante Projekte mit Ergebnis, je Stand einmal gerechnet
    const p = dash.params(), key = JSON.stringify([dash.gen || 0, dash.data('recipes').status, p.planBelt, p.planPipe, p.planMiner, p.planMinerClock, p.planNode]);
    if (key !== cKey) { cKey = key; cache = new Map(); }
    return G.list().map((x) => {
      const k = JSON.stringify(x.params);
      if (!cache.has(k)) { const rows = G.rowsFor(Object.assign({}, x.params, {planBelt: p.planBelt, planPipe: p.planPipe, planMiner: p.planMiner, planMinerClock: p.planMinerClock, planNode: p.planNode})); if (!rows) return Object.assign({rows: null}, x); cache.set(k, rows); }
      return Object.assign({rows: cache.get(k)}, x);
    });
  };
  // Nutzung vorhandener Waren und Ausgabe je Ware: Map Ware → {use, made, by: [[Projekt, Menge]], from: [[Projekt, Menge]]}
  const flows = (list) => {
    const m = new Map(), at = (id) => { if (!m.has(id)) m.set(id, {use: 0, made: 0, by: [], from: []}); return m.get(id); };
    list.forEach((p) => {
      if (!p.rows) return;
      p.rows.forEach((r) => {
        if (r.kind === 'raw' && r.supplied) { const v = Math.min(r.rate, r.avail), a = at(r.itemId); if (v > 1e-6) { a.use += v; a.by.push([p.name, v]); } }
        if (r.kind === 'out' && r.rate > 1e-6) { const a = at(r.itemId); a.made += r.rate; a.from.push([p.name, r.rate]); }
      });
    });
    return m;
  };
  let oKey = '', oMap = new Map();
  // Sicht des offenen Plans: alle anderen geplanten Projekte
  const others = () => {
    const key = G.ver() + '|' + G.openId() + '|' + (dash.gen || 0) + '|' + dash.data('recipes').status;
    if (key !== oKey) { oKey = key; oMap = flows(plans().filter((p) => p.st === 'geplant' && p.id !== G.openId())); }
    return oMap;
  };
  window.gwPlanung = {
    // Projekte bedienen sich zuerst bei den Projekten, die die Ware herstellen, erst dann am Überschuss der Fabrik
    free: (id, net) => { const o = others().get(id); return o ? net - Math.max(0, o.use - o.made) : net; },
    offers: () => Array.from(others()).filter(([, o]) => o.made - o.use >= 0.1).map(([id, o]) => ({id, rate: Math.floor((o.made - o.use) * 10) / 10, from: o.from.map((x) => x[0]).join(', ')})),
    flows, plans
  };

  const toast = (t) => { if (window.gwApp && gwApp.toast) gwApp.toast(t); };
  const button = (cls, txt, fn, id) => { const b = mk('button', cls, txt); b.type = 'button'; if (id) b.id = id; b.addEventListener('click', fn); return b; };
  const saveNew = () => { try { const p = G.saveNew(); toast(p ? 'Projekt „' + p.name + '“ gespeichert.' : 'Speichern ging nicht (Speicher voll oder gesperrt).'); } catch (e) { toast(e.message); } };

  // ---------- Leiste im Planer ----------
  const vh = (el) => { if (window.gwVorhaben) el.append(window.gwVorhaben.planButton()); };
  dash.draw('planprojekt', (el) => {
    const id = G.openId(), p = id && G.list().find((x) => x.id === id);
    if (!p) { el.replaceChildren(button('gw-btn', 'Als Projekt speichern', saveNew, 'gw-pj-neu')); vh(el); return; }
    const dirty = G.dirty(), n = button('gw-linkbtn gw-pj-name', p.name, () => { if (window.gwNav) gwNav.show('projekte'); }, 'gw-pj-zeig');
    n.title = 'Zu den Projekten';
    el.replaceChildren(mk('span', 'lbl', 'Projekt '), n);
    if (dirty) el.append(button('gw-btn', 'Speichern', () => { const s = G.saveOpen(); toast(s ? '„' + s.name + '“ gespeichert.' : 'Speichern ging nicht.'); }, 'gw-pj-speichern'), button('gw-btn', 'Als neues', saveNew, 'gw-pj-neu'));
    vh(el);
  });

  // ---------- Tab ----------
  const ST = [['idee', 'Idee'], ['geplant', 'Geplant'], ['gebaut', 'Gebaut']];
  const flow = (v, name, note, cls) => { const r = mk('div', 'gw-pk-flow'); r.append(mk('b', null, v), mk('span', null, name)); if (note) r.append(mk('small', cls || null, note)); return r; };
  const sec = (t, ...k) => { const s = mk('section'); s.append(mk('h4', null, t), ...k.filter(Boolean)); return s; };
  let ren = null, sure = null;
  const card = (p) => {
    const c = mk('article', 'gw-pj-card ' + p.st), top = mk('div', 'gw-pj-top'), t = p.rows && p.rows.find((r) => r.kind === 'total'), outs = p.rows ? p.rows.filter((r) => r.kind === 'out') : [];
    c.dataset.key = p.id;
    if (outs[0]) top.append(window.gwPV.glyph(outs[0].itemId, 'item', outs[0].item));
    if (ren === p.id) {
      const i = mk('input'); i.type = 'text'; i.value = p.name; i.maxLength = 60; i.id = 'gw-pj-ren'; i.setAttribute('aria-label', 'Neuer Name');
      const ok = () => { if (ren !== p.id) return; ren = null; G.rename(p.id, i.value); };
      i.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') ok(); if (ev.key === 'Escape') { ren = null; dash.draw('projekte'); } }); i.addEventListener('blur', ok);
      top.append(i);
    } else { const h = mk('h3', null, p.name); if (p.id === G.openId()) h.append(mk('span', 'gw-tag on', 'im Planer offen')); top.append(h); }
    const seg = mk('div', 'gw-seg'); seg.setAttribute('role', 'radiogroup'); seg.setAttribute('aria-label', 'Status von ' + p.name);
    ST.forEach(([v, n]) => { const l = mk('label'), i = mk('input'); i.type = 'radio'; i.name = 'gw-pj-' + p.id; i.value = v; i.checked = p.st === v; i.id = 'gw-pj-' + p.id + '-' + v; i.addEventListener('change', () => G.setStatus(p.id, v)); l.append(i, mk('span', null, n)); seg.append(l); });
    top.append(seg); c.append(top);
    c.append(mk('div', null, outs.map((o) => fmt(o.rate) + unitOf(o.liquid) + ' ' + o.item + '/min').join(' + ') || 'Kann nicht berechnet werden.'));
    if (t) c.append(mk('div', 'lbl', fmt(t.machines) + ' Maschinen · ' + mwTxt(t.mw)));
    const a = mk('div', 'gw-pk-acts');
    a.append(button('gw-btn gw-btn-s', 'Im Planer öffnen', () => G.open(p.id), 'gw-pj-o-' + p.id), button('gw-btn gw-btn-s', 'Umbenennen', () => { ren = p.id; dash.draw('projekte'); const i = document.getElementById('gw-pj-ren'); if (i) { i.focus(); i.select(); } }), button('gw-btn gw-btn-s', 'Kopieren', () => { try { G.copy(p.id); } catch (e) { toast(e.message); } }),
      button('gw-btn gw-btn-s', sure === p.id ? 'Wirklich löschen?' : 'Löschen', () => { if (sure === p.id) { sure = null; G.remove(p.id); return; } sure = p.id; dash.draw('projekte'); setTimeout(() => { if (sure === p.id) { sure = null; dash.draw('projekte'); } }, 4000); }, 'gw-pj-l-' + p.id));
    c.append(a);
    return c;
  };
  const totals = (list) => {
    const box = mk('aside', 'gw-st-det'), F = flows(list), bal = byItem('balance'), stock = byItem('storage'), figs = mk('div', 'gw-pk-figs'), raw = new Map(), mach = new Map();
    box.setAttribute('aria-label', 'Gesamtbedarf');
    let n = 0, mw = 0, sh = 0, sl = 0;
    list.forEach((p) => (p.rows || []).forEach((r) => {
      if (r.kind === 'total') { n += r.machines; mw += r.mw; sh += r.shards; sl += r.sloops; }
      if (r.kind === 'step') { const m = mach.get(r.machineId) || {name: r.machine, n: 0}; m.n += r.machines; mach.set(r.machineId, m); }
      if (r.kind === 'raw' && r.raw) { const v = r.supplied ? Math.max(0, r.rate - r.avail) : r.rate; if (v > 1e-6) { const x = raw.get(r.itemId) || {r, v: 0}; x.v += v; raw.set(r.itemId, x); } }
    }));
    const digs = Array.from(raw.values()).sort((a, b) => b.v - a.v).map((x) => Object.assign({d: window.gwFoerder ? window.gwFoerder.need(x.r.itemId, x.v, dash.params()) : {n: 0, mw: 0}}, x)), dig = digs.reduce((a, x) => a + x.d.mw, 0);
    [[fmt(n), 'Maschinen'], [mwTxt(mw + dig), 'Strom mit Förderung'], [fmt(list.length), list.length === 1 ? 'Projekt geplant' : 'Projekte geplant']].forEach(([v, l]) => { const s = mk('span'); s.append(mk('b', null, v), ' ' + l); figs.append(s); });
    box.append(sec('Alles Geplante zusammen', figs));
    if (!list.length) { box.append(mk('p', 'note', 'Setzt ein Projekt auf „Geplant“, dann zählt es hier mit.')); return box; }
    const ov = (k) => { const r = dash.data('overview'), x = r.status === 'ok' && r.data.find((y) => y.key === k); return x ? Number(x.value) * 1000 : 0; }, cap = ov('gridGW') || ov('capGW'), spare = cap - (ov('gridMax') || ov('consMax'));
    if (cap) { const ok = spare >= mw + dig, l = mk('div', ok ? 'ok' : 'bad', ok ? 'Euer Netz reicht: ' + mwTxt(spare) + ' Reserve bei Volllast.' : 'Strom reicht nicht: ' + mwTxt(Math.max(0, spare)) + ' Reserve, es fehlen ' + mwTxt(mw + dig - spare) + '. '); if (!ok) l.append(button('gw-btn gw-btn-s', 'Stromplaner', () => gwNav.show('stromplaner'))); box.lastChild.append(l); }
    // Vorhandenes: Bedarf aller Projekte gegen Überschuss und Lieferung anderer Projekte
    const use = Array.from(F).filter(([, x]) => x.use > 1e-6).map(([id, x]) => { const net = Math.max(0, (bal.get(id) || {net: 0}).net), have = net + x.made; return {id, x, net, have, miss: x.use - have}; }).sort((a, b) => b.miss - a.miss);
    if (use.length) box.append(sec('Vorhandenes, das sie nutzen', ...use.map((u) => {
      const it = itemOf(u.id), bad = u.miss > 0.1, r = flow(fmt(u.x.use) + unitOf(it.liquid), it.name, bad ? 'es fehlen ' + fmt(u.miss) : -u.miss < 0.15 ? 'ganz verplant' : fmt(-u.miss) + ' bleiben frei', bad ? 'bad' : 'ok');
      r.title = u.x.by.map(([p, v]) => p + ': ' + fmt(v)).join(', ');
      const w = mk('div'); w.append(r); if (bad || u.x.by.length > 1 || u.x.made) w.append(mk('div', 'lbl gw-pj-by', u.x.by.map(([p, v]) => p + ' ' + fmt(v)).join(', ') + ' · da: ' + fmt(u.net) + (u.x.made ? ' + ' + fmt(u.x.made) + ' aus ' + u.x.from.map((y) => y[0]).join(', ') : '')));
      return w;
    })));
    if (digs.length) box.append(sec('Neu zu fördern pro Minute', ...digs.map((x) => flow(fmt(x.v) + unitOf(x.r.liquid), x.r.item, x.d.n ? '≈ ' + x.d.n + '× ' + x.d.name : '', x.d.lack ? 'warn' : ''))));
    const made = Array.from(F).filter(([, x]) => x.made > 1e-6);
    if (made.length) box.append(sec('Kommt heraus pro Minute', ...made.map(([id, x]) => { const it = itemOf(id), rest = x.made - x.use; return flow(fmt(x.made) + unitOf(it.liquid), it.name, x.use > 1e-6 && rest < x.made ? (rest > 0.1 ? fmt(rest) + ' nach Abzug eurer Projekte' : 'ganz für eure Projekte') : ''); })));
    const B = dash.data('wiki'), blds = B.status === 'ok' && B.data[0] ? new Map((B.data[0].buildings || []).map((b) => [b.id, b])) : new Map(), cost = new Map();
    mach.forEach((m, id) => ((blds.get(id) || {}).cost || []).forEach(([i, a]) => cost.set(i, (cost.get(i) || 0) + a * m.n)));
    box.append(sec('Maschinen', mk('div', null, Array.from(mach.values()).sort((a, b) => b.n - a.n).map((m) => m.n + '× ' + m.name).join(', ')), sh || sl ? mk('div', 'lbl', fmt(sh) + ' Power Shards, ' + fmt(sl) + ' Somersloops') : null));
    if (cost.size) box.append(sec('Baumaterial für die Maschinen', ...Array.from(cost).map(([id, a]) => { const h = (stock.get(id) || {amount: 0}).amount; return {id, a, m: a - h}; }).sort((a, b) => b.m - a.m).map((c) => flow(fmt(c.a), itemOf(c.id).name, c.m > 0 ? 'es fehlen ' + fmt(c.m) : 'im Lager', c.m > 0 ? 'warn' : ''))));
    return box;
  };
  dash.draw('projekte', (el) => {
    if (dash.data('recipes').status !== 'ok' || dash.data('items').status !== 'ok') return;
    el.classList.remove('dash-skeleton');
    const act = document.activeElement, fid = act && el.contains(act) ? act.id : '', old = window.gwMotion && gwMotion.rects ? gwMotion.rects(el, '.gw-pj-card') : null, oldL = el.querySelector('.gw-st-list'), y = oldL ? oldL.scrollTop : 0;
    const l = plans(), box = mk('div', 'gw-st gw-pj' + (el.clientWidth < 760 ? ' schmal' : '')), head = mk('div', 'gw-st-head'), row = mk('div', 'gw-st-row'), body = mk('div', 'gw-st-body'), left = mk('div', 'gw-st-list');
    row.append(mk('span', 'lbl', 'Nur „Geplant“ zählt zum Gesamtbedarf. Steht die Fabrik, setzt das Projekt auf „Gebaut“, dann kommt es aus dem Spielstand.'), button('gw-btn', G.openId() ? 'Neuen Plan im Planer' : 'Plan im Planer speichern', () => { if (G.openId()) { gwNav.show('planer'); G.setOpen(null); dash.setParams({}); syncCtl(); } else saveNew(); }, 'gw-pj-add'));
    head.append(row);
    const rank = {geplant: 0, idee: 1, gebaut: 2};
    l.sort((a, b) => rank[a.st] - rank[b.st] || b.t - a.t).forEach((p) => left.append(card(p)));
    if (!l.length) left.append(mk('p', 'note', 'Noch kein Projekt. Rechnet im Produktionsplaner einen Plan und drückt dort „Als Projekt speichern“. Mehrere Projekte teilen sich dann eure Überschüsse, ohne sie doppelt zu verplanen.'));
    body.append(left, totals(l.filter((p) => p.st === 'geplant')));
    box.append(head, body); el.replaceChildren(box); left.scrollTop = y;
    box.style.setProperty('--st-h', Math.max(560, Math.floor(innerHeight - gwRand() - 14 - box.getBoundingClientRect().top - scrollY)) + 'px');
    if (old) gwMotion.flip(el, '.gw-pj-card', old);
    const f = fid && document.getElementById(fid); if (f) f.focus({preventScroll: true});
  });
  let rt = 0; window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => dash.draw('projekte'), 150); });
})();
