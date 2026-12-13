// Erweiterungen: Risiko-Radar, Weltraumlift-Countdown, Vergleich mit dem letzten Spielstand und Verlauf.
(function () {
  if (!window.dash || !window.gwPU) return;
  const {fmt, mk, planFor, surplusList, openPlan, gotoPlanner, byItem} = window.gwPU;
  const ovMap = () => {
    const r = dash.data('overview');
    return r.status === 'ok' ? new Map(r.data.map((x) => [x.key, x.value])) : new Map();
  };
  const f1 = (v) => gwFmt(v, Math.abs(v - Math.round(v)) < 1e-9 ? 0 : 1);
  const dur = (min) => {
    if (!Number.isFinite(min)) return 'nicht absehbar';
    if (min < 1) return 'unter 1 min';
    if (min < 90) return Math.round(min) + ' min';
    if (min < 48 * 60) return f1(Math.round(min / 6) / 10) + ' h';
    return f1(Math.round(min / 144) / 10) + ' Tagen';
  };
  const btn = (label, onClick, small) => {
    const b = mk('button', 'gw-btn' + (small ? ' gw-btn-s' : ''), label);
    b.type = 'button';
    b.addEventListener('click', onClick);
    return b;
  };
  const scrollTo = (id) => {
    const el = document.getElementById(id);
    if (!el) return;
    const d = el.closest('details');
    if (d) d.open = true;
    el.scrollIntoView({behavior: 'smooth', block: 'start'});
  };

  // ---------- Risiko-Radar ----------
  // Risiken berechnen; das Overlay nutzt dieselbe Liste
  function computeRisks() {
    const ov = ovMap();
    const bal = dash.data('balance').data;
    const stock = byItem('storage');
    const items = [];
    const ok = [];
    // Treibstoff der Kraftwerke
    const need = ov.get('fuelNeed') || 0, made = ov.get('fuelMade') || 0, margin = ov.get('fuelMargin');
    if (need > 0) {
      const m = margin != null ? margin : made - need;
      if (m < need * 0.02) {
        items.push({lvl: m < 0 ? 'crit' : 'warn', title: 'Treibstoff für die Kraftwerke ohne Reserve',
          text: 'Die Raffinerien stellen ' + f1(made) + ' m³/min Fuel her, die Kraftwerke brauchen ' + f1(need) + ' m³/min (Reserve ' + (m < 0 ? '−' : '+') + f1(Math.abs(m)) + ' m³/min). Stockt das Öl oder fällt eine Raffinerie aus, sinkt sofort die Stromleistung.',
          act: btn('Plan: +10 % Fuel', () => planFor([['Desc_LiquidFuel_C', Math.ceil(need * 0.1)]]), true)});
      } else ok.push('Treibstoff (' + f1(100 * m / need) + ' % Reserve)');
    }
    // Strom
    const cap = ov.get('capGW') || 0, cmax = ov.get('consMax') || 0;
    if (cap > 0) {
      if (cmax > cap * 0.9) {
        items.push({lvl: cmax > cap ? 'crit' : 'warn', title: 'Strom wird knapp, wenn alle Maschinen laufen',
          text: 'Maximaler Verbrauch ' + f1(cmax) + ' GW bei ' + f1(cap) + ' GW Kraftwerkskapazität. Laufen die stehenden Maschinen wieder an, kann die Sicherung fliegen.'});
      } else ok.push('Strom (' + Math.round(100 * (1 - cmax / cap)) + ' % Reserve bei Volllast)');
    }
    // Defizite mit knappem Lager
    const empty = bal.filter((r) => !r.raw && r.itemId && r.net <= -0.5).map((r) => {
      const s = (stock.get(r.itemId) || {}).amount || 0;
      return {r, min: s / -r.net, s};
    }).filter((x) => x.min < 120).sort((a, b) => a.min - b.min);
    empty.slice(0, 3).forEach(({r, min, s}) => {
      items.push({lvl: min < 30 ? 'crit' : 'warn', title: r.item + (s > 0 ? ': Lager in ≈ ' + dur(min) + ' leer' : ': fehlt, nichts im Lager'),
        text: 'Es fehlen ' + f1(-r.net) + ' pro Minute' + (s ? ', im Lager liegen noch ' + fmt(s) : ', im Lager liegt nichts') + '. Verbraucht von ' + (r.usedBy || '–') + '.',
        act: btn('planen', () => planFor([[r.itemId, Math.ceil(-r.net * 10) / 10]]), true)});
    });
    if (empty.length > 3) items.push({lvl: 'warn', title: (empty.length - 3) + ' weitere Defizite mit knappem Lager', text: 'Alle stehen unter „Wo die Fabrik stockt“.', act: btn('ansehen', () => scrollTo('defizite'), true)});
    // Volle Ausgänge
    const blocked = ov.get('blocked') || 0, machines = ov.get('machines') || 0;
    if (machines && blocked > machines * 0.15) {
      const sur = bal.filter((r) => !r.raw && r.net >= 1).sort((a, b) => b.net - a.net).slice(0, 3);
      items.push({lvl: 'info', title: fmt(blocked) + ' Maschinen stehen, weil ihr Ausgang voll ist',
        text: 'Die Überschüsse stauen sich zurück' + (sur.length ? ': ' + sur.map((r) => r.item + ' +' + f1(r.net) + '/min').join(', ') : '') + '. Der Planer zeigt, was ihr daraus bauen könnt.',
        act: btn('Überschüsse verplanen', () => {
          openPlan({planMode: 'input', planInputs: surplusList().map(([id, v]) => id + '=' + v), planMore: []});
          gotoPlanner();
        }, true)});
    }
    // Chancen
    const hd = ov.get('unclaimed') || 0;
    if (hd) items.push({lvl: 'info', title: hd + (hd === 1 ? ' Festplatte wartet' : ' Festplatten warten') + ' auf eure Wahl',
      text: 'Im MAM erforscht, aber noch kein Rezept gewählt. Der Festplatten-Berater sagt, welche Option mehr bringt.', act: btn('zum Berater', () => scrollTo('festplatten'), true)});
    const el = dash.data('elevator');
    if (el.status === 'ok' && el.data.length && el.data.every((p) => !(p.net > 0) && !(p.stock + p.delivered >= p.need))) {
      items.push({lvl: 'info', title: 'Weltraumlift Phase ' + el.data[0].phase + ': noch kein Teil in Produktion',
        text: 'Für ' + el.data.map((p) => p.need + ' ' + p.item).join(', ') + ' gibt es einen fertigen Plan.', act: btn('zum Countdown', () => scrollTo('weltraumlift'), true)});
    }
    const coupons = ov.get('coupons') || 0;
    if (coupons >= 10) items.push({lvl: 'info', title: coupons + ' Coupons ungenutzt', text: 'Im AWESOME Shop einlösen.'});
    const order = {crit: 0, warn: 1, info: 2};
    items.sort((a, b) => order[a.lvl] - order[b.lvl]);
    return {items, ok};
  }
  window.gwRisks = () => {
    const a = dash.data('overview'), b = dash.data('balance');
    if (a.status !== 'ok' || b.status !== 'ok') return [];
    try { return computeRisks().items.map(({lvl, title, text}) => ({lvl, title, text})); } catch (e) { return []; }
  };

  dash.draw('risks', (box) => {
    if (!gwReady(box, 'overview', 'balance')) return;
    const {items, ok} = computeRisks();
    box.replaceChildren();
    const list = mk('div', 'gw-radar-list');
    items.forEach((it) => {
      const c = mk('div', 'gw-risk lv-' + it.lvl);
      const head = mk('div', 'gw-risk-h');
      head.append(mk('span', 'gw-risk-tag', {crit: 'kritisch', warn: 'Achtung', info: 'Hinweis'}[it.lvl]), mk('b', null, it.title));
      if (it.act) head.append(it.act);
      c.append(head, mk('div', 'gw-risk-t', it.text));
      list.append(c);
    });
    if (!items.length) list.append(mk('p', 'note', 'Nichts Dringendes. Eure Fabrik läuft rund.'));
    box.append(list);
    if (ok.length) box.append(mk('p', 'note', 'Im grünen Bereich: ' + ok.join(' · ') + '.'));
  });

  // ---------- Weltraumlift-Countdown ----------
  let elevHours = 10;
  dash.draw('elevtitle', (el) => {
    const r = dash.data('elevator');
    if (r.status !== 'ok') return;
    el.textContent = r.data.length ? 'Weltraumlift: Phase ' + r.data[0].phase + ' – ' + r.data[0].phaseName : 'Weltraumlift';
  });
  dash.draw('elevator', (box) => {
    if (!gwReady(box, 'elevator', 'overview')) return;
    const rows = dash.data('elevator').data;
    box.replaceChildren();
    if (!rows.length) {
      box.append(mk('p', 'note', (ovMap().get('phase') || 0) >= 5 ? 'Alle fünf Phasen sind geliefert.' : 'Keine Phase in Arbeit gefunden.'));
      return;
    }
    const no = rows[0].phase;
    const parts = rows.map((p) => {
      const have = p.delivered + p.stock;
      const rem = Math.max(0, p.need - have);
      const rate = Math.max(0, p.net);
      return Object.assign({}, p, {have, rem, rate, min: rem <= 0 ? 0 : rate > 0 ? rem / rate : Infinity});
    });
    const open = parts.filter((p) => p.rem > 0);
    const eta = Math.max(0, ...parts.map((p) => p.min));
    const slow = parts.slice().sort((a, b) => b.min - a.min)[0];
    let sum;
    if (!open.length) sum = 'Alles da: die Teile liegen im Lager, sie müssen nur noch in den Weltraumlift.';
    else if (Number.isFinite(eta)) sum = 'Bei eurer jetzigen Produktion ist Phase ' + no + ' in ≈ ' + dur(eta) + ' fertig. Am längsten dauert ' + slow.item + '.';
    else sum = 'Nicht absehbar: ' + open.filter((p) => !(p.rate > 0)).map((p) => p.item).join(', ') + (open.filter((p) => !(p.rate > 0)).length === 1 ? ' wird' : ' werden') + ' noch nicht hergestellt.';
    box.append(mk('p', 'gw-elev-sum', sum));
    const list = mk('div', 'gw-elev');
    parts.forEach((p) => {
      const row = mk('div', 'gw-elev-row');
      const bar = mk('div', 'gw-elev-bar');
      const a = mk('i', 'dl');
      a.style.width = Math.min(100, 100 * p.delivered / p.need) + '%';
      const b = mk('i', 'st');
      b.style.left = Math.min(100, 100 * p.delivered / p.need) + '%';
      b.style.width = Math.max(0, Math.min(100, 100 * p.have / p.need) - Math.min(100, 100 * p.delivered / p.need)) + '%';
      bar.append(a, b);
      const nm = mk('span', 'gw-elev-n', p.item);
      nm.dataset.item = p.itemId;
      row.append(nm, bar,
        mk('span', 'gw-elev-v', fmt(Math.min(p.have, p.need)) + ' / ' + fmt(p.need)),
        mk('span', 'gw-elev-v', p.rate > 0 ? '+' + f1(p.rate) + '/min' : 'keine Produktion'),
        mk('span', 'gw-elev-v ' + (p.rem <= 0 ? 'ok' : Number.isFinite(p.min) ? '' : 'bad'), p.rem <= 0 ? 'da' : dur(p.min)));
      row.title = 'geliefert ' + fmt(p.delivered) + ' · im Lager ' + fmt(p.stock) + ' · fehlt ' + fmt(p.rem);
      list.append(row);
    });
    box.append(list);
    if (open.length) {
      const bar = mk('div', 'gw-gamebar');
      const sel = mk('select', 'dash-select');
      sel.setAttribute('aria-label', 'Ziel in Stunden');
      [2, 5, 10, 24, 48].forEach((h) => sel.append(new Option(h + ' Stunden', h)));
      sel.value = String(elevHours);
      sel.addEventListener('change', () => { elevHours = Number(sel.value); dash.draw('elevator'); });
      const goals = open.map((p) => [p.itemId, Math.ceil(Math.max(0, p.rem / (elevHours * 60) - p.rate) * 100) / 100]).filter((g) => g[1] > 0);
      const txt = mk('span', null, goals.length ? 'Für Phase ' + no + ' in ' + elevHours + ' Stunden braucht ihr zusätzlich: ' + goals.map(([id, v]) => f1(v) + ' ' + parts.find((p) => p.itemId === id).item + '/min').join(', ') + '.'
        : 'Eure Produktion schafft das schon in dieser Zeit.');
      const lab = mk('label', 'gw-check');
      lab.append('Fertig in ', sel);
      bar.append(txt, lab);
      if (goals.length) bar.append(btn('Plan dafür öffnen', () => planFor(goals)));
      box.append(bar);
    }
    box.append(mk('p', 'note', 'Kosten laut Satisfactory 1.0. Grün = schon im Weltraumlift, heller = liegt im Lager (Container und Dimensionslager). Produktion = Soll-Überschuss eurer Fabrik pro Minute. Der Plan legt gemeinsame Zwischenprodukte zusammen und nutzt passende Überschüsse.'));
  });

  // ---------- Seit dem letzten Spielstand, Verlauf ----------
  const app = window.gwApp || {};
  let hist = {key: null, data: null, busy: false, err: null};
  const KEYS = [['sinkPoints', 'Sink-Punkte'], ['machines', 'Produktionsmaschinen'], ['idle', 'Maschinen unter 50 %', true], ['capGW', 'GW Kraftwerkskapazität'],
    ['buildings', 'Bauteile'], ['beltKm', 'km Förderband'], ['alts', 'Alternativrezepte'], ['mam', 'MAM-Forschungen'], ['unclaimed', 'offene Festplatten', true], ['phase', 'Weltraumlift-Phasen']];

  function spark(label, pts, unit) {
    const W = 260, H = 54, P = 4;
    const wrap = mk('div', 'gw-spark');
    wrap.append(mk('div', 'lbl', label));
    if (pts.length < 2) return wrap;
    const x = d3.scaleLinear().domain(d3.extent(pts, (p) => p[0])).range([P, W - P]);
    const y = d3.scaleLinear().domain(d3.extent(pts, (p) => p[1])).nice().range([H - P, P]);
    const svg = d3.select(wrap).append('svg').attr('width', W).attr('height', H).attr('role', 'img')
      .attr('aria-label', label + ': von ' + fmt(pts[0][1]) + ' auf ' + fmt(pts[pts.length - 1][1]));
    svg.append('path').attr('d', d3.line().x((p) => x(p[0])).y((p) => y(p[1]))(pts)).attr('fill', 'none').attr('stroke', dash.colors[0]).attr('stroke-width', 1.8);
    svg.append('circle').attr('cx', x(pts[pts.length - 1][0])).attr('cy', y(pts[pts.length - 1][1])).attr('r', 3).attr('fill', dash.colors[0]);
    wrap.append(mk('div', 'gw-spark-v', fmt(pts[0][1]) + ' → ' + fmt(pts[pts.length - 1][1]) + (unit || '')));
    return wrap;
  }

  dash.draw('changes', (box) => {
    const sec = box.closest('#seit');
    if (!app.desktop) { if (sec) sec.hidden = true; return; }
    const s = dash.data('__save');
    if (s.status !== 'ok') return;
    const cur = s.data[0];
    const key = app.current() + '|' + cur.savedMs;
    if (hist.key !== key) {
      hist = {key, data: null, busy: true, err: null};
      box.replaceChildren(mk('span', 'lbl', 'Verlauf wird zusammengestellt …'));
      app.invoke('history', {path: app.current()}).then((d) => { if (hist.key === key) { hist.data = d; hist.busy = false; dash.draw('changes'); } })
        .catch((e) => { if (hist.key === key) { hist.err = String(e); hist.busy = false; dash.draw('changes'); } });
      return;
    }
    if (hist.busy) return;
    box.replaceChildren();
    if (hist.err) { box.append(mk('span', 'lbl', 'Verlauf nicht verfügbar: ' + hist.err)); return; }
    const list = (hist.data || []).slice().sort((a, b) => a.savedMs - b.savedMs);
    const meIdx = list.findIndex((h) => h.savedMs === cur.savedMs);
    const me = meIdx >= 0 ? list[meIdx] : null;
    const prev = meIdx > 0 ? list[meIdx - 1] : null;
    if (!me || !prev) {
      box.append(mk('p', 'note', 'Noch kein älterer Spielstand dieser Welt bekannt. Ab dem nächsten Autosave steht hier, was sich verändert hat; die App merkt sich jeden Stand.'));
      return;
    }
    const dh = (me.playSeconds - prev.playSeconds) / 3600;
    box.append(mk('p', 'note', 'Verglichen mit ' + prev.name + ' vom ' + new Date(prev.savedMs).toLocaleString('de-AT', {day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit'})
      + ' · ' + f1(Math.round(dh * 10) / 10) + ' h Spielzeit dazwischen.'));
    const chips = mk('div', 'gw-chips');
    KEYS.forEach(([k, label, invert]) => {
      const a = prev.metrics[k], b = me.metrics[k];
      if (a == null || b == null) return;
      const d = Math.round((b - a) * 10) / 10;
      if (!d) return;
      const good = invert ? d < 0 : d > 0;
      const c = mk('span', 'gw-chip ' + (good ? 'ok' : 'bad'));
      c.append(mk('b', null, (d > 0 ? '+' : '−') + fmt(Math.abs(d))), document.createTextNode(' ' + label));
      chips.append(c);
    });
    if (!chips.children.length) chips.append(mk('span', 'lbl', 'Keine Veränderung bei den Kennzahlen.'));
    box.append(chips);
    const sp = me.metrics.sinkPoints - prev.metrics.sinkPoints;
    if (dh > 0.05 && sp > 0) box.append(mk('p', 'note', '≈ ' + fmt(Math.round(sp / dh)) + ' Sink-Punkte pro Spielstunde.'));
    if (list.length >= 3) {
      const g = mk('div', 'gw-sparks');
      const pts = (k) => list.filter((h) => h.metrics[k] != null).map((h) => [h.playSeconds / 3600, h.metrics[k]]);
      g.append(spark('Sink-Punkte', pts('sinkPoints')), spark('Produktionsmaschinen', pts('machines')), spark('Kraftwerkskapazität', pts('capGW'), ' GW'), spark('Bauteile', pts('buildings')));
      box.append(mk('div', 'lbl', 'Verlauf über ' + list.length + ' Spielstände (waagerecht: Spielzeit)'), g);
    }
  });
})();
