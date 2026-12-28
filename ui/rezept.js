// Gemeinsame Bausteine für Rezepte in Planer, Alternativrezepten und Festplatten: Zutaten → Maschine → Ergebnis mit Bildern,
// Eckdaten, Wirkung auf den Plan und der Status (freigeschaltet, auf welcher Festplatte). Rechnet nichts Eigenes am Plan.
(function () {
  if (!window.dash || !window.gwPU || !window.gwPV) return;
  const {mk, fmt, unitOf, mwTxt} = gwPU;
  let rSrc = null, rMap = new Map(), iSrc = null, iMap = new Map(), aSrc = null, aMap = new Map();
  const byId = (name, src, map) => { const d = dash.data(name); if (d.status !== 'ok') return [src, map]; return d.data === src ? [src, map] : [d.data, new Map(d.data.map((x) => [x.id, x]))]; };
  const rec = (id) => { [rSrc, rMap] = byId('recipes', rSrc, rMap); return rMap.get(id); };
  const item = (id) => { [iSrc, iMap] = byId('items', iSrc, iMap); return iMap.get(id) || {id, name: id}; };
  const alt = (id) => { [aSrc, aMap] = byId('alternates', aSrc, aMap); return aMap.get(id); };
  const zahl = (v) => fmt(v >= 100 ? Math.round(v) : Math.round(v * 100) / 100);
  // Wie viele Maschinen mit 100 % Takt stecken in einer Menge pro Minute? Ohne Menge: eine Maschine
  const mal = (r, ware, rate) => { const o = r.outs.find((x) => x[0] === ware) || r.outs[0]; return rate > 0 ? rate / (o[1] * 60 / r.time) : 1; };

  // o: {ware, rate} Menge im Plan, {gegen} Rezept-id zum Vergleich: was dort nicht vorkommt, ist als „neu“ markiert
  function fluss(id, o) {
    o = o || {};
    const r = rec(id);
    if (!r) return null;
    const n = mal(r, o.ware, o.rate), g = o.gegen && o.gegen !== id ? rec(o.gegen) : null, w = mk('span', 'gw-rz-fluss');
    const teil = ([i, a], neu) => {
      const it = item(i), t = mk('span', 'gw-rz-ware' + (neu ? ' neu' : '')), x = mk('span', 'gw-rz-t');
      const z = mk('b', null, zahl(a * 60 / r.time * n) + unitOf(it.liquid));
      if (neu) z.append(mk('small', null, 'neu'));
      x.append(z, mk('span', null, it.name));
      t.append(gwPV.glyph(i, 'item', it.name, 'sm'), x);
      return t;
    };
    const rein = mk('span', 'gw-rz-seite'), raus = mk('span', 'gw-rz-seite'), m = mk('span', 'gw-rz-masch');
    r.ins.forEach((x) => rein.append(teil(x, g && !g.ins.some((y) => y[0] === x[0]))));
    r.outs.forEach((x) => raus.append(teil(x, g && !g.outs.some((y) => y[0] === x[0]))));
    if (!r.ins.length) rein.append(mk('span', 'lbl', 'nichts'));
    m.append(gwPV.glyph(r.machineId, 'mach', r.machine));
    w.append(rein, m, raus);
    return w;
  }
  // Eckdaten als kleine Marken; g: Vergleichsrezept, dessen Zutaten wegfallen
  function daten(id, o) {
    o = o || {};
    const r = rec(id);
    if (!r) return null;
    const w = mk('span', 'gw-rz-daten'), add = (t, tip) => { const s = mk('span', null, t); if (tip) s.title = tip; w.append(s); }, out = r.outs.find((x) => x[0] === o.ware) || r.outs[0];
    if (o.rate > 0) add(fmt(Math.ceil(mal(r, o.ware, o.rate) - 1e-9)) + '× ' + r.machine, 'Maschinen für diesen Schritt bei 100 % Takt'); else add(r.machine);
    add(zahl(out[1] * 60 / r.time) + unitOf(item(out[0]).liquid) + '/min je Maschine', 'bei 100 % Takt');
    add(zahl(r.time) + ' s', 'Dauer eines Durchgangs');
    if (r.mw) add(mwTxt(r.mw), 'Strom je Maschine bei 100 % Takt');
    const g = o.gegen && o.gegen !== id ? rec(o.gegen) : null, weg = g ? g.ins.filter((x) => !r.ins.some((y) => y[0] === x[0])) : [];
    if (weg.length) { const s = mk('span', 'weg', 'ohne '); weg.forEach(([i]) => s.append(gwPV.glyph(i, 'item', item(i).name, 'sm'))); s.title = 'Fällt weg: ' + weg.map(([i]) => item(i).name).join(', '); w.append(s); }
    return w;
  }
  // Dasselbe als Text, für den Tooltip der kleinen Karten
  function text(id, o) {
    o = o || {};
    const r = rec(id);
    if (!r) return '';
    const n = mal(r, o.ware, o.rate), l = (xs) => xs.map(([i, a]) => zahl(a * 60 / r.time * n) + unitOf(item(i).liquid) + ' ' + item(i).name).join(', ') || 'nichts';
    const g = o.gegen && o.gegen !== id ? rec(o.gegen) : null, weg = g ? g.ins.filter((x) => !r.ins.some((y) => y[0] === x[0])) : [], out = r.outs.find((x) => x[0] === o.ware) || r.outs[0];
    return ['Zutaten/min: ' + l(r.ins), 'Ergebnis/min: ' + l(r.outs),
      'Maschine: ' + (o.rate > 0 ? fmt(Math.ceil(n - 1e-9)) + '× ' : '') + r.machine + ' · ' + zahl(out[1] * 60 / r.time) + unitOf(item(out[0]).liquid) + '/min je Maschine · ' + zahl(r.time) + ' s' + (r.mw ? ' · ' + mwTxt(r.mw) : '')]
      .concat(weg.length ? ['Fällt weg: ' + weg.map(([i]) => item(i).name).join(', ')] : []).join('\n');
  }
  const PC = {'Freigeschaltet': 's0', 'Jetzt wählbar': 's1', 'Per Festplatte erreichbar': 's2', 'Noch gesperrt': 's3'};
  // Status nur, solange das Rezept fehlt: sagt, wie man daran kommt
  function status(id) {
    const a = alt(id);
    if (!a || a.status === 'Freigeschaltet') return null;
    const s = mk('span', 'pill ' + (PC[a.status] || ''), a.status + (a.status === 'Jetzt wählbar' && a.drive != null ? ' (Festplatte ' + a.drive + ')' : ''));
    if (a.note) s.title = a.note;
    return s;
  }
  // Wirkung auf den ganzen Plan: Rohstoffe oder Ausgabe, Maschinen, Strom. sc und base aus gwPlanAlt.score
  function wirkung(sc, base, inMode) {
    const w = mk('span', 'gw-rz-wirk');
    const eins = (name, a, b, tiefGut, prozent, txt) => {
      const d = a - b, rel = Math.abs(b) > 1e-9 ? d / b * 100 : Math.abs(a) < 1e-9 ? 0 : Infinity, null0 = prozent ? Math.abs(rel) < 0.5 : Math.abs(d) < 0.5;
      const s = mk('span', null0 ? '' : (d < 0) === tiefGut ? 'ok' : 'bad'), z = null0 ? 'gleich' : (d > 0 ? '+' : '−') + (prozent ? (isFinite(rel) ? fmt(Math.abs(Math.round(rel))) + ' %' : 'neu') : fmt(Math.abs(Math.round(d))));
      s.append(mk('b', null, z), mk('small', null, name)); s.title = name + ' im ganzen Plan: ' + txt(b) + ' → ' + txt(a); w.append(s);
    };
    if (inMode) eins('Ausgabe', sc.out, base.out, false, true, (v) => zahl(v) + '/min'); else eins('Rohstoffe', sc.raw, base.raw, true, true, (v) => fmt(Math.round(v)) + ' Punkte');
    eins('Maschinen', sc.machines, base.machines, true, false, (v) => fmt(v));
    eins('Strom', sc.mw, base.mw, true, true, mwTxt);
    if (sc.hand > base.hand + 1e-6) { const s = mk('span', 'bad'); s.append(mk('b', null, '!'), mk('small', null, 'Zulieferung')); s.title = 'Braucht mehr Waren, die der Plan nicht herstellen kann'; w.append(s); }
    return w;
  }
  window.gwRezept = {fluss, daten, text, status, wirkung};
})();
