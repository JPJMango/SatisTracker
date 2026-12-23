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
    // Tab zeigen, in dem das Ziel liegt, und dorthin scrollen
    if (window.gwNav) gwNav.show(id);
  };

  // Reicht eine Ware gerade, obwohl die Soll-Rechnung ein Defizit zeigt? Ja, wenn ihre Maschinen mit vollem Ausgang stehen
  // und keine andere Maschine auf sie wartet.
  const nowOk = window.gwGeradeGenug = (id) => {
    const p = dash.data('production');
    if (p.status !== 'ok') return false;
    if (p.data.some((r) => r.idle > 0 && (r.missingIds || '').split(',').includes(id))) return false;
    return p.data.some((r) => r.outputId === id && r.idle > 0 && r.reason === 'Ausgang voll');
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
    // Je Brennstoff zählt, was nach allen anderen Verbrauchern übrig bleibt (ältere Spielstände im Verlauf: nur die Summe)
    const fu = dash.data('fuels');
    (fu.status === 'ok' ? fu.data : []).forEach((f) => {
      if (f.net >= f.need * 0.02) { ok.push(f.item + ' für Kraftwerke (' + f1(f.net) + ' ' + f.unit + ' übrig)'); return; }
      const short = f.net <= -0.5, late = nowOk(f.itemId);
      items.push({lvl: short && !late ? 'crit' : late ? 'info' : 'warn', title: f.item + (short ? ' reicht nicht für die Kraftwerke' : ' für die Kraftwerke ohne Reserve') + (late ? ', wenn alles läuft' : ''),
        text: 'Die Kraftwerke brauchen ' + f1(f.need) + ' ' + f.unit + '. Hergestellt werden ' + f1(f.made) + ', der Rest geht an andere Maschinen, ' + (short ? 'es fehlen ' + f1(-f.net) : 'übrig bleibt praktisch nichts') + '.'
          + (late ? ' Gerade ist genug da: Maschinen für ' + f.item + ' stehen mit vollem Ausgang.' : ' Fällt eine Maschine aus, sinkt die Stromleistung.'),
        act: btn('Plan: +10 %', () => planFor([[f.itemId, Math.ceil(f.need * 0.1 + Math.max(0, -f.net))]]), true)});
    });
    // Strom
    // nur was am Stromnetz hängt; ältere Spielstände im Verlauf kennen das nicht
    const cap = (ov.has('gridGW') ? ov.get('gridGW') : ov.get('capGW')) || 0, cmax = (ov.has('gridMax') ? ov.get('gridMax') : ov.get('consMax')) || 0;
    if (cap > 0) {
      if (cmax > cap * 0.9) {
        items.push({lvl: cmax > cap ? 'crit' : 'warn', title: 'Strom wird knapp, wenn alle Maschinen laufen',
          text: 'Maximaler Verbrauch ' + f1(cmax) + ' GW bei ' + f1(cap) + ' GW Kraftwerken am Netz. Laufen die stehenden Maschinen wieder an, kann die Sicherung fliegen.',
          act: btn('ansehen', () => gwNav.show('strom'), true)});
      } else ok.push('Strom (' + Math.round(100 * (1 - cmax / cap)) + ' % Reserve bei Volllast)');
    }
    // Defizite mit knappem Lager
    const empty = bal.filter((r) => !r.raw && r.itemId && r.net <= -0.5).map((r) => {
      const s = (stock.get(r.itemId) || {}).amount || 0;
      return {r, min: s / -r.net, s, late: nowOk(r.itemId)};
    }).filter((x) => x.min < 120).sort((a, b) => a.late - b.late || a.min - b.min);
    empty.slice(0, 3).forEach(({r, min, s, late}) => {
      items.push({lvl: late ? 'info' : min < 30 ? 'crit' : 'warn', title: late ? r.item + ' reicht nicht, wenn alle Maschinen laufen' : r.item + (s > 0 ? ': Lager in ≈ ' + dur(min) + ' leer' : ': fehlt, nichts im Lager'),
        text: (late ? 'Gerade ist genug da, die Maschinen dafür stehen mit vollem Ausgang. Bei Volllast: ' : '') + 'Es fehlen ' + f1(-r.net) + ' pro Minute' + (s ? ', im Lager liegen noch ' + fmt(s) : ', im Lager liegt nichts') + '. Verbraucht von ' + (r.usedBy || '–') + '.',
        act: btn('planen', () => planFor([[r.itemId, Math.ceil(-r.net * 10) / 10]]), true)});
    });
    if (empty.length > 3) items.push({lvl: empty.slice(3).every((x) => x.late) ? 'info' : 'warn', title: (empty.length - 3) + ' weitere Defizite mit knappem Lager', text: 'Alle stehen unter „Wo die Fabrik stockt“.', act: btn('ansehen', () => scrollTo('defizite'), true)});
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
      if (it.text) head.append(gwInfo(it.text));
      if (it.act) head.append(it.act);
      c.append(head);
      list.append(c);
    });
    if (!items.length) list.append(mk('p', 'note', 'Nichts Dringendes.'));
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
    // Soll-Rate, aber die Maschinen stehen: dazusagen
    const pr = dash.data('production');
    if (pr.status === 'ok') parts.forEach((p) => { const l = pr.data.filter((x) => x.outputId === p.itemId); p.halt = p.rem > 0 && p.rate > 0 && l.length > 0 && l.reduce((a, x) => a + x.actual, 0) < 0.05 * l.reduce((a, x) => a + x.nominal, 0); });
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
        mk('span', 'gw-elev-v', p.halt ? 'steht gerade' : p.rate > 0 ? '+' + f1(p.rate) + '/min' : 'keine Produktion'),
        mk('span', 'gw-elev-v ' + (p.rem <= 0 ? 'ok' : Number.isFinite(p.min) ? '' : 'bad'), p.rem <= 0 ? 'da' : dur(p.min)));
      row.title = 'geliefert ' + fmt(p.delivered) + ' · im Lager ' + fmt(p.stock) + ' · fehlt ' + fmt(p.rem) + (p.halt ? ' · Zeit gilt, wenn die Maschinen laufen (' + f1(p.rate) + '/min)' : '');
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
    box.append(gwNote('Grün geliefert, hell im Lager.', 'Kosten laut Satisfactory 1.0. Grün = schon im Weltraumlift, heller = liegt im Lager (Container und Dimensionslager). Produktion = Soll-Überschuss eurer Fabrik pro Minute. Der Plan legt gemeinsame Zwischenprodukte zusammen und nutzt passende Überschüsse.'));
  });

  // ---------- Seit dem letzten Spielstand, Verlauf ----------
  const KEYS = [['sinkPoints', 'Sink-Punkte'], ['machines', 'Produktionsmaschinen'], ['idle', 'Maschinen unter 50 %', true], ['capGW', 'GW Kraftwerkskapazität'],
    ['buildings', 'Bauteile'], ['beltKm', 'km Förderband'], ['alts', 'Alternativrezepte'], ['mam', 'MAM-Forschungen'], ['unclaimed', 'offene Festplatten', true], ['phase', 'Weltraumlift-Phasen']];

  dash.draw('changes', (box) => {
    const sec = box.closest('#seit');
    const h = window.gwHistory ? window.gwHistory('changes') : {state: 'error', err: 'fehlt'};
    if (h.state === 'busy') { box.replaceChildren(mk('span', 'lbl', 'Verlauf wird zusammengestellt …')); return; }
    box.replaceChildren();
    if (h.state === 'error') { box.append(mk('span', 'lbl', 'Verlauf nicht verfügbar: ' + h.err)); return; }
    // Browser-Version mit nur einem Stand: Abschnitt ganz weglassen
    if (sec) sec.hidden = !(window.gwApp || {}).desktop && h.list.length < 2;
    const cur = h.cur;
    const list = h.list;
    const meIdx = list.findIndex((h) => h.savedMs === cur.savedMs);
    const me = meIdx >= 0 ? list[meIdx] : null;
    const prev = meIdx > 0 ? list[meIdx - 1] : null;
    if (!me || !prev) {
      box.append(gwNote('Noch kein älterer Spielstand bekannt.', 'Ab dem nächsten Autosave steht hier, was sich verändert hat. Die App merkt sich jeden Stand.'));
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
    const go = mk('div', 'gw-chips');
    [['verlauf', 'Verlauf als Diagramme'], ['vergleich', 'Genauer vergleichen']].forEach(([id, t]) => {
      const bt = mk('button', 'gw-btn', t + ' →');
      bt.type = 'button';
      bt.addEventListener('click', () => window.gwNav && gwNav.show(id));
      go.append(bt);
    });
    box.append(go);
  });
})();
