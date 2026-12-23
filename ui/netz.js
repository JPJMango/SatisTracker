// Tab „Strom“: Stand des Stromnetzes aus dem letzten Spielstand. Was wird verbraucht, was hängt an Leistung am Netz, was ist frei,
// reicht es, wenn alles läuft, und welche Kraftwerke oder Maschinen haben noch keinen Anschluss.
// Datensatz grids: {nets: [{id, gens, users, capMW, readyMW, usedMW, maxMW, bats, batMWh}], offUsers: [{name, count, maxMW}]}
(function () {
  const {mk, fmt} = window.gwPU;
  const mwTxt = (v) => (Math.abs(v) >= 1000 ? (Math.round(v / 100) / 10).toLocaleString('de-AT', {minimumFractionDigits: 1, maximumFractionDigits: 1}) + ' GW' : fmt(Math.round(v)) + ' MW');
  const row = (id) => { const r = dash.data(id); return r.status === 'ok' ? r.data : []; };
  const btn = (t, fn) => { const b = mk('button', 'gw-btn gw-btn-s', t); b.type = 'button'; b.addEventListener('click', fn); return b; };
  const pct = (v, max) => Math.max(0, Math.min(100, max ? 100 * v / max : 0)) + '%';

  // Werte für ein Netz; ältere Daten ohne Netze: alles zusammen aus den Kennzahlen
  function read() {
    const g = dash.data('grids'), G = g.status === 'ok' && g.data && !Array.isArray(g.data) ? g.data : null;
    if (G && G.nets && G.nets.length) return G;
    const ov = (k) => { const x = row('overview').find((y) => y.key === k); return x ? Number(x.value) * 1000 : 0; }, cap = ov('capGW');
    return cap || ov('consMax') ? {nets: [{id: 0, gens: 0, users: 0, capMW: cap, readyMW: cap, usedMW: ov('consSnap'), maxMW: ov('consMax'), bats: 0, batMWh: 0}], offUsers: [], alt: true} : null;
  }
  const show = (list) => {
    const xs = list.map((m) => m.x), ys = list.map((m) => m.y);
    gwNav.show('karte');
    setTimeout(() => { if (window.gwMainMap) gwMainMap.fit([Math.min(...xs) - 40, Math.max(...xs) + 40, Math.min(...ys) - 40, Math.max(...ys) + 40], 0.9, false, true); }, 120);
  };

  // Balken: Verbrauch, darüber hinaus bis zur Volllast, Ende der Leistung als Strich
  function meter(n) {
    const top = Math.max(n.capMW, n.maxMW) || 1, over = n.maxMW > n.capMW, w = mk('div', 'gw-nz-m');
    const bar = mk('div', 'gw-nz-bar'), cap = mk('i', 'cap'), max = mk('i', 'max' + (over ? ' bad' : '')), use = mk('i', 'use'), mark = mk('i', 'mark');
    cap.style.width = pct(n.capMW, top); max.style.width = pct(n.maxMW, top); use.style.width = pct(n.usedMW, top); mark.style.left = pct(n.capMW, top);
    bar.append(cap, max, use, mark);
    bar.setAttribute('role', 'img');
    bar.setAttribute('aria-label', 'Verbrauch ' + mwTxt(n.usedMW) + ', Volllast ' + mwTxt(n.maxMW) + ', Kraftwerke am Netz ' + mwTxt(n.capMW));
    const leg = mk('div', 'gw-nz-leg');
    [['use', 'Verbrauch'], ['max' + (over ? ' bad' : ''), 'bei Volllast'], ['mark', 'Kraftwerke am Netz']].forEach(([c, t]) => { const s = mk('span'); s.append(mk('i', c), t); leg.append(s); });
    w.append(bar, leg);
    return w;
  }
  const tile = (label, value, note, cls) => { const t = mk('div', 'gw-nz-t' + (cls ? ' ' + cls : '')); t.append(mk('span', 'lbl', label), mk('b', null, value), mk('small', null, note || '')); return t; };
  const alarm = (lvl, title, text, act) => { const a = mk('div', 'gw-nz-a ' + lvl), d = mk('div'); d.append(mk('b', null, title), mk('span', null, text)); a.append(d); if (act) a.append(act); return a; };

  dash.draw('stromnetz', (el) => {
    if (!gwReady(el, 'overview')) return;
    const G = read();
    el.replaceChildren();
    if (!G) { el.append(mk('p', 'note', 'In diesem Spielstand gibt es noch keinen Strom.')); return; }
    const sum = (k) => G.nets.reduce((a, n) => a + n[k], 0), all = {capMW: sum('capMW'), readyMW: sum('readyMW'), usedMW: sum('usedMW'), maxMW: sum('maxMW'), bats: sum('bats'), batMWh: sum('batMWh')};
    const free = all.readyMW - all.usedMW, rest = all.capMW - all.maxMW, S = row('__save')[0] || {};
    const when = S.savedMs ? 'Stand: ' + new Date(S.savedMs).toLocaleString('de-AT', {day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit'}) + ' Uhr, letzter Spielstand' : 'Stand: letzter Spielstand';
    const tiles = mk('div', 'gw-nz-ts');
    tiles.append(
      tile('Verbrauch', mwTxt(all.usedMW), 'So viel erzeugen eure Kraftwerke auch gerade'),
      tile('Möglich', mwTxt(all.readyMW), all.capMW - all.readyMW > all.capMW * 0.01 + 1 ? mwTxt(all.capMW - all.readyMW) + ' fallen wegen fehlendem Brennstoff aus' : 'Alle Kraftwerke am Netz haben Brennstoff'),
      tile('Frei', mwTxt(Math.max(0, free)), all.readyMW ? Math.round(100 * Math.max(0, free) / all.readyMW) + ' % der möglichen Leistung' : '', free < all.readyMW * 0.1 ? 'bad' : 'ok'),
      tile('Wenn alles läuft', mwTxt(all.maxMW), rest < 0 ? 'Es fehlen ' + mwTxt(-rest) : mwTxt(rest) + ' Reserve', rest < 0 ? 'bad' : rest < all.capMW * 0.1 ? 'warn' : ''));
    if (all.bats) tiles.append(tile('Stromspeicher', fmt(all.batMWh, 1) + ' MWh', all.bats + ' Speicher, voll wären ' + fmt(all.bats * 100) + ' MWh'));
    el.append(mk('p', 'gw-nz-when', when), tiles, meter(all));

    const al = mk('div', 'gw-nz-as'), off = row('power').filter((p) => p.off), M = row('machines').filter((m) => m.ng);
    if (free < 0) al.append(alarm('bad', 'Das Netz ist überlastet', 'Verbrauch und mögliche Leistung passen nicht zusammen, die Sicherung fliegt.'));
    else if (rest < 0) al.append(alarm('bad', 'Bei Volllast fliegt die Sicherung', 'Gerade reicht der Strom, weil viele Maschinen stehen. Laufen alle, fehlen ' + mwTxt(-rest) + '.', btn('Stromplaner', () => gwNav.show('stromplaner'))));
    if (off.length) {
      const n = off.reduce((a, p) => a + p.off, 0), mw = off.reduce((a, p) => a + p.offMW, 0), gens = M.filter((m) => m.gen);
      const after = rest < 0 && mw + rest >= 0 ? ' Angeschlossen und mit Brennstoff würden sie auch die Volllast decken.' : '';
      al.append(alarm('warn', fmt(n) + (n === 1 ? ' Kraftwerk ohne Anschluss: ' : ' Kraftwerke ohne Anschluss: ') + mwTxt(mw), off.map((p) => fmt(p.off) + '× ' + p.name).join(', ') + ' hängen an keiner Leitung und zählen oben nicht mit.' + after, gens.length ? btn('Auf der Karte', () => show(gens)) : null));
    }
    if (G.offUsers.length) {
      const n = G.offUsers.reduce((a, u) => a + u.count, 0), us = M.filter((m) => !m.gen);
      al.append(alarm('info', fmt(n) + ' Verbraucher ohne Strom', G.offUsers.slice(0, 6).map((u) => fmt(u.count) + '× ' + u.name).join(', ') + (G.offUsers.length > 6 ? ' und weitere' : '') + '.', us.length ? btn('Auf der Karte', () => show(us)) : null));
    }
    if (al.childElementCount) el.append(al);

    // Mehrere getrennte Netze einzeln
    if (G.nets.length > 1) {
      const t = mk('table'), h = mk('tr'), b = mk('tbody'), th = mk('thead');
      ['Netz', 'Kraftwerke', 'Verbraucher', 'Verbrauch', 'Möglich', 'Frei', 'Wenn alles läuft'].forEach((x, i) => h.append(mk('th', i ? 'r' : null, x)));
      th.append(h);
      G.nets.forEach((n, i) => {
        const r = mk('tr'), f = n.readyMW - n.usedMW;
        [['Netz ' + (i + 1)], [fmt(n.gens), 'r'], [fmt(n.users), 'r'], [mwTxt(n.usedMW), 'r'], [mwTxt(n.readyMW), 'r'], [f < 0 ? '−' + mwTxt(-f) : mwTxt(f), 'r' + (f < 0 ? ' bad' : '')], [mwTxt(n.maxMW), 'r' + (n.maxMW > n.capMW ? ' bad' : '')]].forEach(([x, c]) => r.append(mk('td', c, x)));
        b.append(r);
      });
      t.append(th, b);
      const w = mk('div', 'gw-nz-tab');
      w.append(t);
      el.append(mk('h3', null, fmt(G.nets.length) + ' getrennte Netze'), w);
    }
  });
})();
