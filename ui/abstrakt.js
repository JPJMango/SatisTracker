// Abstrakte Bilder der Fabrik für den Umschalter der Seiten (ansichten.js). Jedes beantwortet eine Frage:
// Mosaik: wo steht wie viel still? · Blasen: welcher Bedarf ist gedeckt? · Kreis: woraus entsteht was? · Fluss: wohin geht der Strom? · Flächen: was füllt das Lager?
(function () {
  if (!window.dash || !window.gwPU || !window.d3) return;
  const {mk, fmt, byItem} = window.gwPU, NS = 'http://www.w3.org/2000/svg', f1 = (v) => gwFmt(v, Math.abs(v - Math.round(v)) < 0.05 ? 0 : 1);
  const sv = (t, a, txt) => { const e = document.createElementNS(NS, t); Object.entries(a || {}).forEach(([k, v]) => e.setAttribute(k, v)); if (txt != null) e.textContent = txt; return e; };
  const wiki = (id, el) => window.gwWiki && gwWiki.open(id, null, el);
  const legend = (l, note) => { const d = mk('div', 'gw-ab-leg'); l.forEach(([c, t]) => { const s = mk('span'); s.append(mk('i', c), t); d.append(s); }); if (note) d.append(mk('span', 'lbl', note)); return d; };
  // Klickbare Form in einer Grafik: auch mit Tab und Enter erreichbar
  const klick = (g, label, fn) => { g.setAttribute('tabindex', '0'); g.setAttribute('role', 'button'); g.setAttribute('aria-label', label); g.addEventListener('click', () => fn(g)); g.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); fn(g); } }); };
  const kurz = (s, n) => (s.length <= n ? s : n < 3 ? '' : s.slice(0, n - 1).trimEnd() + '…');

  // ---------- Mosaik: jede Maschine ein Feld ----------
  const mosaik = (el) => {
    const M = dash.data('machines'), by = new Map();
    if (M.status !== 'ok') return;
    M.data.forEach((m) => { if (m.k === 'prod' && m.r) { const k = m.r + '|' + m.t; if (!by.has(k)) by.set(k, []); by.get(k).push(m); } });
    const box = mk('div', 'gw-ab-mos');
    dash.data('production').data.slice().sort((a, b) => b.machines - a.machines).forEach((r) => {
      const why = /^Fehlt/.test(r.reason) ? 'bad' : r.reason === 'Ausgang voll' ? 'warn' : 'aus', g = mk('div', 'gw-ab-grp'), f = mk('div', 'gw-ab-felder'), h = mk('span', 'gw-wl', r.recipe); h.dataset.item = r.outputId;
      (by.get(r.id) || []).sort((a, b) => b.p - a.p).forEach((m) => { const i = mk('i', m.p >= 0.5 ? 'ok' : m.ng ? 'aus' : why); if (m.p >= 0.5) i.style.opacity = (0.4 + 0.6 * Math.min(1, m.p)).toFixed(2); f.append(i); });
      const t = (r.machines - r.idle) + ' von ' + r.machines + ' laufen' + (r.idle && r.reason ? ' · meist: ' + r.reason : ''); f.setAttribute('role', 'img'); f.setAttribute('aria-label', r.recipe + ': ' + t); g.title = t;
      const n = r.machines; f.style.setProperty('--n', Math.max(3, Math.min(20, Math.ceil(Math.sqrt(n * 1.6)))));
      g.append(h, f); box.append(g);
    });
    el.replaceChildren(legend([['ok', 'läuft (kräftiger = besser ausgelastet)'], ['bad', 'Zutat fehlt'], ['warn', 'Ausgang voll'], ['aus', 'angehalten, ohne Strom oder unklar']], 'Ein Feld = eine Maschine'), box);
    if (window.gwDecorate) gwDecorate(box);
  };

  // ---------- Blasen: Größe = Menge, Füllstand = gedeckter Bedarf ----------
  const blasen = (el) => {
    const W = Math.max(320, el.clientWidth), H = Math.max(420, Math.min(680, innerHeight - 270)), rows = dash.data('balance').data.filter((r) => r.itemId && Math.max(r.produced, r.consumed) > 0);
    const root = d3.pack().size([W, H]).padding(4)(d3.hierarchy({c: rows}, (d) => d.c).sum((d) => (d.itemId ? Math.max(d.produced, d.consumed) ** 0.8 : 0)).sort((a, b) => b.value - a.value));
    const svg = sv('svg', {viewBox: '0 0 ' + W + ' ' + H, class: 'gw-ab-blasen', width: W, height: H});
    root.leaves().forEach((n) => {
      const r = n.data, p = r.consumed > 0 ? Math.min(1, r.produced / r.consumed) : 1, late = window.gwGeradeGenug && gwGeradeGenug(r.itemId), cls = r.net > -0.5 ? 'ok' : late ? 'warn' : 'bad', u = r.unit === 'm³/min' ? ' m³/min' : '/min';
      const g = sv('g', {class: cls, transform: 'translate(' + n.x.toFixed(1) + ',' + n.y.toFixed(1) + ')'}), R = n.r, y = R - 2 * R * p, w = Math.sqrt(Math.max(0, R * R - y * y));
      g.append(sv('circle', {r: R, class: 'g'}));
      // Füllung bis zur Höhe y: Kreisabschnitt statt Maske
      g.append(p >= 0.999 ? sv('circle', {r: R, class: 'v'}) : sv('path', {class: 'v', d: 'M' + -w + ' ' + y + 'A' + R + ' ' + R + ' 0 ' + (p > 0.5 ? 1 : 0) + ' 0 ' + w + ' ' + y + 'Z'}), sv('circle', {r: R, class: 'r'}));
      const pct = r.consumed > 0 ? Math.round(100 * r.produced / r.consumed) : null, txt = r.item + ': hergestellt ' + f1(r.produced) + u + ', verbraucht ' + f1(r.consumed) + u + (pct == null ? ', kein Bedarf' : ', ' + fmt(pct) + ' % gedeckt') + (cls === 'warn' ? '. Gerade genug da, fehlt erst bei Volllast' : '');
      g.append(sv('title', {}, txt));
      if (R > 19) {
        // Name auf bis zu zwei Zeilen, darunter der Saldo
        const s = Math.max(10, Math.min(15, R / 3.6)), max = Math.floor(1.75 * R / (s * 0.56)), z = [''];
        if (r.item.length <= max || R < 30) z[0] = r.item; else r.item.split(' ').forEach((t) => { if (!z[z.length - 1]) z[z.length - 1] = t; else if (z.length > 1 || (z[0] + ' ' + t).length <= max) z[z.length - 1] += ' ' + t; else z.push(t); });
        const y0 = R > 26 ? -2 - (z.length - 1) * s * 0.55 : 4; z.forEach((t, i) => g.append(sv('text', {y: y0 + i * s * 1.1, 'font-size': s}, kurz(t, max))));
        if (R > 26) g.append(sv('text', {y: y0 + (z.length - 1) * s * 1.1 + s * 1.05, 'font-size': s * 0.85, class: 'k'}, (r.net > 0 ? '+' : r.net < 0 ? '−' : '±') + f1(Math.abs(r.net))));
      }
      klick(g, txt, (x) => wiki(r.itemId, x)); svg.append(g);
    });
    el.replaceChildren(legend([['ok', 'gedeckt oder Überschuss'], ['warn', 'fehlt erst bei Volllast'], ['bad', 'zu wenig']], 'Größe = Menge pro Minute · Füllstand = gedeckter Bedarf · Zahl = Saldo'), svg);
  };

  // ---------- Kreis: woraus entsteht was ----------
  let pick = null;
  const kreis = (el) => {
    const pr = dash.data('production'), rc = dash.data('recipes'), bal = byItem('balance'); if (pr.status !== 'ok' || rc.status !== 'ok') return;
    const R = new Map(rc.data.map((r) => [r.id, r])), inn = new Map(), out = new Map(), add = (m, a, b) => { if (!m.has(a)) m.set(a, new Set()); m.get(a).add(b); };
    pr.data.forEach((p) => { const r = R.get(p.recipeId); if (r) r.outs.forEach(([o]) => r.ins.forEach(([i]) => { if (i !== o) { add(inn, o, i); add(out, i, o); } })); });
    // Stufe = längster Weg vom Rohstoff; Kreisläufe (Wasser, verpackte Waren) brechen nach ein paar Runden ab
    const ids = [...new Set([...inn.keys(), ...out.keys()])].filter((i) => bal.has(i)), lv = new Map(ids.map((i) => [i, 0]));
    for (let k = 0; k < 14; k++) ids.forEach((i) => { if (!bal.get(i).raw) lv.set(i, Math.min(14, 1 + Math.max(-1, ...[...(inn.get(i) || [])].filter((j) => lv.has(j) && !(inn.get(j) || new Set()).has(i)).map((j) => lv.get(j))))); });
    ids.sort((a, b) => lv.get(a) - lv.get(b) || bal.get(a).item.localeCompare(bal.get(b).item, 'de'));
    if (!ids.length) { el.replaceChildren(mk('p', 'note', 'Keine laufenden Rezepte im Spielstand.')); return; }
    if (!ids.includes(pick)) pick = ids.slice().sort((a, b) => ((window.gwGeradeGenug && gwGeradeGenug(a)) - (window.gwGeradeGenug && gwGeradeGenug(b))) || (bal.get(a).raw - bal.get(b).raw) || bal.get(a).net - bal.get(b).net)[0];
    const S = 760, C = S / 2, r0 = 214, pos = new Map(ids.map((i, k) => { const a = 2 * Math.PI * k / ids.length - Math.PI / 2; return [i, [C + r0 * Math.cos(a), C + r0 * Math.sin(a), a]]; }));
    const wrap = mk('div', 'gw-ab-kreis'), svg = sv('svg', {viewBox: '0 0 ' + S + ' ' + S}), side = mk('aside'), lines = [], nodes = new Map();
    out.forEach((to, i) => to.forEach((o) => { const a = pos.get(i), b = pos.get(o); if (!a || !b) return; const p = sv('path', {d: 'M' + a[0].toFixed(1) + ' ' + a[1].toFixed(1) + 'Q' + (C + (a[0] + b[0] - 2 * C) * 0.12).toFixed(1) + ' ' + (C + (a[1] + b[1] - 2 * C) * 0.12).toFixed(1) + ' ' + b[0].toFixed(1) + ' ' + b[1].toFixed(1)}); lines.push([p, i, o]); svg.append(p); }));
    // alle Vorstufen bzw. alles, was daraus wird
    const weit = (m, s) => { const q = [s], seen = new Set(); while (q.length) (m.get(q.pop()) || []).forEach((x) => { if (x !== s && !seen.has(x) && pos.has(x)) { seen.add(x); q.push(x); } }); return seen; };
    const show = (id) => {
      const A = weit(inn, id), B = weit(out, id);
      lines.forEach(([p, i, o]) => p.setAttribute('class', (o === id || A.has(o)) && (i === id ? false : A.has(i)) ? 'rein' + (o === id ? ' nah' : '') : (i === id || B.has(i)) && B.has(o) ? 'raus' + (i === id ? ' nah' : '') : ''));
      nodes.forEach((g, i) => { g.classList.toggle('sel', i === id); g.classList.toggle('rein', A.has(i)); g.classList.toggle('raus', B.has(i) && !A.has(i)); g.classList.toggle('weg', i !== id && !A.has(i) && !B.has(i)); });
      const b = bal.get(id), u = b.unit === 'm³/min' ? ' m³/min' : '/min', h = mk('h3'), w = mk('span', 'gw-wl', b.item); w.dataset.item = id; h.append(w);
      const list = (t, s, c) => { const d = mk('div'); d.append(mk('h4', c, t)); const l = [...(s || [])].filter((x) => pos.has(x)); if (!l.length) d.append(mk('p', 'lbl', 'nichts')); else { const f = mk('div', 'gw-ab-wahl'); l.sort((x, y) => bal.get(x).net - bal.get(y).net).forEach((x) => { const q = mk('button', 'gw-btn gw-btn-s' + (bal.get(x).net <= -0.5 ? ' knapp' : ''), bal.get(x).item); q.type = 'button'; q.title = 'Saldo ' + f1(bal.get(x).net) + '/min'; q.addEventListener('click', () => { pick = x; show(x); const n = side.querySelector('h3'); n.tabIndex = -1; n.focus(); }); f.append(q); }); d.append(f); } return d; };
      const knapp = [...A].filter((x) => bal.get(x).net <= -0.5).map((x) => bal.get(x).item);
      side.replaceChildren(h, mk('p', b.net <= -0.5 ? 'bad' : b.net >= 0.5 ? 'ok' : null, 'Saldo ' + (b.net > 0 ? '+' : b.net < 0 ? '−' : '±') + f1(Math.abs(b.net)) + u), list('Wird gemacht aus', inn.get(id), 'rein'), list('Geht direkt in', out.get(id), 'raus'), mk('p', 'lbl', 'Insgesamt ' + A.size + ' Vorstufen, ' + B.size + ' Waren hängen davon ab.' + (knapp.length ? ' Knapp in der Kette davor: ' + knapp.join(', ') + '.' : '')));
    };
    ids.forEach((i) => {
      const [x, y, a] = pos.get(i), b = bal.get(i), left = Math.cos(a) < 0, g = sv('g', {class: b.net <= -0.5 ? 'knapp' : b.raw ? 'roh' : ''}), deg = a * 180 / Math.PI;
      g.append(sv('circle', {cx: x, cy: y, r: 5}), sv('text', {transform: 'translate(' + (C + (r0 + 11) * Math.cos(a)).toFixed(1) + ',' + (C + (r0 + 11) * Math.sin(a)).toFixed(1) + ') rotate(' + (left ? deg + 180 : deg).toFixed(1) + ')', 'text-anchor': left ? 'end' : 'start', dy: '.35em'}, b.item));
      klick(g, b.item, () => { pick = i; show(i); }); g.addEventListener('pointerenter', () => show(i)); g.addEventListener('focus', () => show(i)); nodes.set(i, g); svg.append(g);
    });
    svg.addEventListener('pointerleave', () => show(pick));
    wrap.append(svg, side); show(pick);
    el.replaceChildren(legend([['rein', 'wird dafür gebraucht'], ['raus', 'entsteht daraus'], ['bad', 'fehlt laut Soll']], 'Zeigen hebt die Kette hervor, Klicken hält sie fest'), wrap);
  };

  // ---------- Fluss: Kraftwerke → Netz → Verbraucher ----------
  const fluss = (el) => {
    const P = dash.data('power').data, src = P.filter((p) => p.kind === 'Erzeugung').map((p) => [p.name, p.count - (p.off || 0), p.capacityMW - (p.offMW || 0), 'q']).filter((p) => p[2] > 0), use = P.filter((p) => p.kind !== 'Erzeugung' && p.runningMW > 0).map((p) => [p.name, p.count, p.runningMW, 'v']).sort((a, b) => (a[0] === 'Sonstige') - (b[0] === 'Sonstige') || b[2] - a[2]);
    const cap = src.reduce((a, s) => a + s[2], 0), used = use.reduce((a, s) => a + s[2], 0), T = Math.max(cap, used);
    if (!T) { el.replaceChildren(mk('p', 'note', 'Keine Kraftwerke am Netz.')); return; }
    if (cap - used > 1) use.push(['Frei', 0, cap - used, 'frei']); if (used - cap > 1) src.push(['Fehlt', 0, used - cap, 'bad']);
    const W = Math.max(560, el.clientWidth), gap = 9, H = Math.max(380, use.length * 34), lw = Math.min(260, W * 0.29), svg = sv('svg', {viewBox: '0 0 ' + W + ' ' + H, width: W, height: H, class: 'gw-ab-fluss', role: 'img', 'aria-label': 'Strom: ' + src.map((s) => s[0] + ' ' + f1(s[2] / 1000) + ' GW').join(', ') + ' möglich. Verbrauch: ' + use.map((s) => s[0] + ' ' + f1(s[2] / 1000) + ' GW').join(', ')});
    const h = H - gap * (Math.max(src.length, use.length) - 1), k = h / T, mid = (W) / 2, my = (H - h) / 2, mw = (v) => (v >= 1000 ? f1(v / 1000) + ' GW' : fmt(Math.round(v)) + ' MW');
    const side = (l, x, dir) => {
      // schmale Ströme bekommen Platz für ihre Schrift
      const min = 17, hs = l.map((s) => Math.max(1.5, s[2] * k)), slot = hs.map((v) => Math.max(min, v)), sum = slot.reduce((a, v) => a + v, 0), g = l.length > 1 ? Math.min(gap, Math.max(0, (H - sum) / (l.length - 1))) : 0; let y = Math.max(0, (H - sum - g * (l.length - 1)) / 2), m = my;
      l.forEach((s, i) => {
        const b = hs[i], y0 = y + (slot[i] - b) / 2, x1 = mid + dir * 7, c = (x + x1) / 2, m1 = m + s[2] * k, e = sv('g', {class: s[3]});
        e.append(sv('path', {d: 'M' + x + ' ' + y0 + 'C' + c + ' ' + y0 + ' ' + c + ' ' + m + ' ' + x1 + ' ' + m + 'L' + x1 + ' ' + m1 + 'C' + c + ' ' + m1 + ' ' + c + ' ' + (y0 + b) + ' ' + x + ' ' + (y0 + b) + 'Z'}), sv('rect', {x: dir < 0 ? x - 5 : x, y: y0, width: 5, height: b}));
        const t = sv('text', {x: x + dir * 12, y: y + slot[i] / 2, dy: '.35em', 'text-anchor': dir < 0 ? 'end' : 'start'}); t.append(sv('tspan', {class: 'n'}, mw(s[2])), sv('tspan', {}, '  ' + kurz(s[0], Math.floor((lw - 92 - (s[1] ? 14 + 7 * fmt(s[1]).length : 0)) / 6.4)) + (s[1] ? ' (' + fmt(s[1]) + ')' : ''))); e.append(t, sv('title', {}, s[0] + ': ' + mw(s[2]) + ' · ' + f1(100 * s[2] / T) + ' %')); svg.append(e); y += slot[i] + g; m = m1;
      });
    };
    side(src, lw, -1); side(use, W - lw, 1);
    svg.append(sv('rect', {x: mid - 7, y: my, width: 14, height: h, rx: 3, class: 'netz'}));
    const box = mk('div', 'gw-ab-scroll'); box.append(svg);
    el.replaceChildren(legend([['q', 'mögliche Leistung am Netz'], ['v', 'Verbrauch beim Speichern'], ['frei', 'noch frei']], 'Breite = Leistung'), box);
  };

  // ---------- Flächen: was füllt das Lager ----------
  const flaechen = (el, rest) => {
    const all = dash.data('storage').data, bal = byItem('balance'), sum = all.reduce((a, d) => a + d.amount, 0), big = all.filter((d) => d.amount >= sum * 0.004), kl = all.slice().filter((d) => !big.includes(d)), W = Math.max(320, el.clientWidth), H = Math.max(420, Math.min(660, innerHeight - 260));
    const L = big.concat(kl.length ? [{item: kl.length + ' weitere Waren', amount: kl.reduce((a, d) => a + d.amount, 0), rest: 1}] : []), root = d3.treemap().size([W, H]).paddingInner(3).round(true)(d3.hierarchy({c: L}, (d) => d.c).sum((d) => d.amount || 0).sort((a, b) => b.value - a.value)), box = mk('div', 'gw-ab-fl'); box.style.height = H + 'px';
    root.leaves().forEach((n) => {
      const d = n.data, w = n.x1 - n.x0, h = n.y1 - n.y0, r = bal.get(d.itemId), net = r ? r.net : 0, cls = d.rest ? '' : net >= 0.5 ? 'plus' : net <= -0.5 ? 'minus' : '', b = mk(d.rest ? 'div' : 'button', 'gw-ab-f ' + cls);
      b.style.cssText = 'left:' + n.x0 + 'px;top:' + n.y0 + 'px;width:' + w + 'px;height:' + h + 'px'; b.title = d.item + ': ' + fmt(d.amount) + ' (' + f1(100 * d.amount / sum) + ' %)' + (net >= 0.5 ? ' · +' + f1(net) + '/min' : net <= -0.5 ? ' · reicht ' + rest(d.amount, net) : ''); b.setAttribute('aria-label', b.title);
      if (w > 62 && h > 74 && !d.rest) b.append(window.gwPV.glyph(d.itemId, 'item', d.item)); if (w > 46 && h > 30) b.append(mk('b', null, fmt(d.amount))); if (w > 58 && h > 46) b.append(mk('span', null, d.item));
      if (!d.rest) { b.type = 'button'; b.addEventListener('click', () => wiki(d.itemId, b)); } box.append(b);
    });
    el.replaceChildren(legend([['plus', 'wird mehr'], ['minus', 'wird weniger'], ['gleich', 'bleibt gleich']], 'Fläche = Stückzahl · Verlauf laut Soll-Bilanz'), box);
  };

  window.gwAbstrakt = {mosaik, blasen, kreis, fluss, flaechen};
})();
