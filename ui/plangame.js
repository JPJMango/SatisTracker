// Produktionsplaner: Abgleich mit dem Spielstand und Defizite der Fabrik. Hilfen aus planui.js (window.gwPU).
(function () {
  if (!window.dash || !window.gwPU) return;
  const {planRows, fmt, pct, mk, byItem, surplusList, usefulSurplus, addInputs, stockTxt, inputIds, planFor} = window.gwPU;
  let defAll = false;

  const gameRows = () => {
    const bal = byItem('balance'), sto = byItem('storage');
    const seen = new Map();
    const put = (id, name, rate, role) => { if (!seen.has(id)) seen.set(id, {id, name, rate, role}); };
    planRows('out').forEach((o) => put(o.itemId, o.item, o.rate, 'Endprodukt'));
    planRows('step').sort((a, b) => b.level - a.level).forEach((x) => put(x.itemId, x.item, x.rate, 'Zwischenprodukt'));
    planRows('raw').filter((r) => !r.raw && r.supplied).forEach((r) => put(r.itemId, r.item, r.rate, 'Eingang'));
    return Array.from(seen.values()).map((x) => Object.assign(x, {b: bal.get(x.id), st: sto.get(x.id)})).filter((x) => x.b || x.st);
  };

  dash.draw('plangamesum', (el) => {
    const b = dash.data('balance');
    if (b.status !== 'ok' || dash.data('plan').status !== 'ok') { el.textContent = '—'; return; }
    const rows = gameRows();
    const made = rows.filter((x) => x.b && x.b.produced > 0).length;
    const ins = inputIds();
    const free = rows.filter((x) => x.b && x.b.net >= 1 && x.role !== 'Endprodukt' && !ins.has(x.id)).length;
    const short = rows.filter((x) => x.b && x.b.net <= -0.5).length;
    const parts = [made + (made === 1 ? ' Ware stellt ihr schon her' : ' Waren stellt ihr schon her')];
    if (free) parts.push(free + (free === 1 ? ' Überschuss nutzbar' : ' Überschüsse nutzbar'));
    if (short) parts.push(short + ' schon knapp');
    el.textContent = parts.join(' · ');
  });

  dash.draw('plangame', (box) => {
    const b = dash.data('balance'), r = dash.data('plan');
    if (b.status === 'loading' || r.status === 'loading') return;
    if (b.status !== 'ok' || r.status !== 'ok') { box.replaceChildren(mk('span', 'lbl', 'Die Daten aus dem Spielstand fehlen.')); return; }
    const p = dash.params(), inMode = p.planMode === 'input';
    const ins = inputIds();
    box.replaceChildren();
    const bar = mk('div', 'gw-gamebar');
    if (inMode) {
      const goalIds = new Set(planRows('out').map((o) => o.itemId));
      const all = surplusList().filter(([id]) => !ins.has(id) && !goalIds.has(id));
      bar.append(mk('span', null, all.length ? 'Eure Fabrik hat ' + all.length + ' Überschüsse. Als Eingänge eingetragen zeigt „Was eure Eingänge sonst hergeben“, was ihr nur aus Resten bauen könnt.' : 'Alle Überschüsse eurer Fabrik sind schon eingetragen.'));
      if (all.length) {
        const a = mk('button', 'gw-btn', 'Alle ' + all.length + ' Überschüsse als Eingänge');
        a.type = 'button';
        a.addEventListener('click', () => addInputs(all));
        bar.append(a);
      }
    } else {
      const use = usefulSurplus(p);
      bar.append(mk('span', null, use.length ? use.length + ' Überschüsse eurer Fabrik passen zu diesem Plan: ' + use.map(([id, v]) => fmt(v) + ' ' + ((byItem('balance').get(id) || {}).item || id)).join(', ') + ' pro Minute. Der Plan nutzt sie zuerst und stellt nur den Rest her.'
        : 'Keiner der Überschüsse eurer Fabrik wird für diesen Plan gebraucht' + (ins.size ? ', außer denen, die schon eingetragen sind.' : '.')));
      if (use.length) {
        const a = mk('button', 'gw-btn', 'Passende Überschüsse nutzen');
        a.type = 'button';
        a.addEventListener('click', () => addInputs(use));
        bar.append(a);
      }
    }
    box.append(bar);
    const rows = gameRows().sort((a, c) => (a.role === 'Endprodukt' ? 0 : 1) - (c.role === 'Endprodukt' ? 0 : 1) || Math.abs((c.b || {}).net || 0) - Math.abs((a.b || {}).net || 0));
    if (!rows.length) { box.append(mk('p', 'note', 'Keine Ware aus diesem Plan kommt in eurer Fabrik oder eurem Lager vor.')); return; }
    const tw = mk('div', 'tw');
    const tbl = mk('table', 'gw-gametbl stack-md');
    const head = mk('tr');
    ['Ware', 'im Plan/min', 'eure Fabrik: hergestellt', 'verbraucht', 'Bilanz', 'Lager', ''].forEach((h, i) => head.append(mk('th', i > 0 && i < 6 ? 'r' : null, h)));
    const thead = mk('thead'); thead.append(head);
    const tb = mk('tbody');
    rows.forEach((x) => {
      const u = x.b ? (x.b.unit === 'm³/min' ? ' m³' : '') : '';
      const act = mk('span');
      if (ins.has(x.id) && x.role !== 'Endprodukt') act.append(mk('span', 'lbl', 'als Eingang eingetragen'));
      else if (x.b && x.b.net >= 1 && x.role !== 'Endprodukt') {
        const bt = mk('button', 'gw-btn gw-btn-s', 'als Eingang');
        bt.type = 'button';
        bt.setAttribute('aria-label', 'Überschuss ' + x.name + ' als Eingang nutzen');
        bt.addEventListener('click', () => addInputs([[x.id, Math.floor(x.b.net * 10) / 10]]));
        act.append(bt);
      } else if (x.b && x.b.net <= -0.5 && x.role === 'Endprodukt') {
        const cover = x.rate / -x.b.net;
        act.append(mk('span', cover >= 0.999 ? 'ok' : 'warn', cover >= 0.999 ? 'Plan deckt das Defizit' : 'Plan deckt ' + pct(cover) + ' des Defizits'));
      } else if (x.b && x.b.net <= -0.5) act.append(mk('span', 'bad', 'fehlt euch schon'));
      tb.append(gwRow(x.id, [{t: x.name, cls: x.role === 'Endprodukt' ? 'pick' : ''}, {t: fmt(x.rate) + u, cls: 'r'},
        {t: x.b ? fmt(x.b.produced) + u : '–', cls: 'r'}, {t: x.b ? fmt(x.b.consumed) + u : '–', cls: 'r'},
        {t: x.b ? (x.b.net > 0 ? '+' : x.b.net < 0 ? '−' : '±') + fmt(Math.abs(x.b.net)) + u : '–', cls: 'r' + (x.b ? (x.b.net >= 1 ? ' ok' : x.b.net <= -0.5 ? ' bad' : '') : '')},
        {t: x.st ? stockTxt(x.st.amount, x.rate) : '–', cls: 'r'}, act]));
    });
    tbl.append(thead, tb);
    tw.append(tbl);
    box.append(tw, mk('p', 'note', 'Soll-Werte eurer Fabrik beim Speichern, bei eingestellter Taktung. Bilanz = hergestellt minus verbraucht. „Reicht“ heißt: so lange deckt das Lager allein den Bedarf dieses Plans. '
      + (inMode ? 'Im Modus „Eingänge → Maximum“ begrenzen eingetragene Überschüsse die Menge.' : 'Eingetragene Überschüsse nutzt der Plan zuerst; was fehlt, stellt er selbst her.')));
  });

  // ---------- Defizite der Fabrik: direkt planen ----------
  dash.draw('deficits', (box) => {
    const b = dash.data('balance');
    if (b.status === 'loading') return;
    box.classList.remove('dash-skeleton');
    if (b.status !== 'ok') { box.replaceChildren(mk('span', 'lbl', '—')); return; }
    const pr = dash.data('production');
    const stock = byItem('storage');
    const idleBy = new Map();
    if (pr.status === 'ok') pr.data.forEach((r) => (r.missingIds || '').split(',').filter(Boolean).forEach((id) => {
      if (!idleBy.has(id)) idleBy.set(id, []);
      idleBy.get(id).push(r);
    }));
    const idleN = (id) => (idleBy.get(id) || []).reduce((a, x) => a + x.idle, 0);
    const def = b.data.filter((r) => !r.raw && r.itemId && r.net <= -0.5).sort((a, c) => (idleN(c.itemId) - idleN(a.itemId)) || (a.net - c.net));
    const f1 = (v) => gwFmt(v, Math.abs(v - Math.round(v)) < 1e-9 ? 0 : 1);
    if (!def.length) { box.replaceChildren(mk('p', 'note', 'Keine Ware wird mehr verbraucht als hergestellt.')); return; }
    const goal = (r) => [r.itemId, Math.ceil(-r.net * 10) / 10];
    const bar = mk('div', 'gw-gamebar');
    bar.append(mk('span', null, def.length + ' Waren werden laut Soll mehr verbraucht als hergestellt. Ein gemeinsamer Plan legt gleiche Zwischenprodukte zusammen.'));
    const all = mk('button', 'gw-btn', 'Ein Plan für alle ' + def.length + ' Defizite');
    all.type = 'button';
    all.addEventListener('click', () => planFor(def.map(goal)));
    bar.append(all);
    const grid = mk('div', 'gw-sugg');
    const LIM = 8;
    def.slice(0, defAll ? def.length : LIM).forEach((r) => {
      const c = mk('div', 'gw-cmpo');
      const top = mk('div', 'gw-cmpt');
      top.append(mk('span', 'gw-cmpn', r.item));
      const bt = mk('button', 'gw-btn gw-btn-s', 'planen');
      bt.type = 'button';
      bt.setAttribute('aria-label', 'Plan für ' + f1(-r.net) + ' ' + r.item + ' pro Minute');
      bt.addEventListener('click', () => planFor([goal(r)]));
      top.append(bt);
      const u = r.unit === 'm³/min' ? ' m³' : '';
      const st = mk('div', 'gw-cmps');
      st.append(mk('span', 'bad', '−' + f1(-r.net) + u + '/min'), mk('span', null, 'hergestellt ' + f1(r.produced) + u + ' · verbraucht ' + f1(r.consumed) + u));
      c.append(top, st);
      if (r.usedBy) c.append(mk('div', 'gw-cmps', 'verbraucht von ' + r.usedBy));
      const idle = idleBy.get(r.itemId) || [];
      if (idle.length) c.append(mk('div', 'gw-cmps warn', 'deshalb stehen: ' + idle.map((x) => x.idle + '× ' + x.recipe).join(', ')));
      const s0 = stock.get(r.itemId);
      if (s0) c.append(mk('div', 'gw-cmps', stockTxt(s0.amount, -r.net)));
      grid.append(c);
    });
    box.replaceChildren(bar, grid);
    if (def.length > LIM) {
      const t = mk('button', 'gw-btn gw-btn-s', defAll ? 'weniger zeigen' : 'alle ' + def.length + ' zeigen');
      t.type = 'button';
      t.addEventListener('click', () => { defAll = !defAll; dash.draw('deficits'); });
      box.append(t);
    }
    box.append(mk('p', 'note', 'Zuerst die Waren, wegen denen Maschinen stehen. „planen“ öffnet den Produktionsplaner mit der fehlenden Menge als Ziel. Überschüsse eurer Fabrik, die der Plan brauchen kann, werden als Eingänge eingetragen und zuerst genutzt. Oben im Planer führt „zurück“ zum vorherigen Plan.'));
  });

})();
