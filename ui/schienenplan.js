// Schienen-Leitfaden auf der großen Karte: Bahnhöfe, einfache Linien und je Punkt eine Kreuzungsart als Merkhilfe.
// Kein Bauplan: die Linien zeigen nur, was womit verbunden ist. Gespeichert wird je Welt auf diesem Gerät.
(function () {
  const G = window.gwGleis, TYP = G.TYP, KEY = 'gw-schienen-v2', MAXK = 80;
  const mk = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
  const btn = (c, x, f, tip) => { const b = mk('button', c, x); b.type = 'button'; if (tip) b.title = tip; b.addEventListener('click', f); return b; };
  const toast = (t) => { if (window.gwApp && gwApp.toast) gwApp.toast(t); };
  const VIEL = ['', 'wenig Züge', 'mittel', 'viele Züge'];

  // ---------- Daten: {seite, welten: {Name: {k: eigene Punkte, s: Linien [a, b], w: {Punkt: Kreuzungsart}}}} ----------
  const text = (v, n) => String(v == null ? '' : v).slice(0, n), hat = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const sauber = (o) => {
    o = o && typeof o === 'object' ? o : {}; const W = {k: [], s: [], w: {}}, ids = new Set();
    (Array.isArray(o.k) ? o.k : []).slice(0, MAXK).forEach((k) => { if (!k || !isFinite(k.x) || !isFinite(k.y) || k.x == null || k.y == null || typeof k.id !== 'string' || ids.has(k.id)) return; ids.add(k.id); W.k.push({id: k.id.slice(0, 40), x: Number(k.x), y: Number(k.y), art: k.art === 'x' ? 'x' : 'b', name: text(k.name, 60)}); });
    (Array.isArray(o.s) ? o.s : []).slice(0, 300).forEach((s) => { if (Array.isArray(s) && typeof s[0] === 'string' && typeof s[1] === 'string' && s[0] !== s[1]) W.s.push([s[0], s[1]]); });
    Object.entries(o.w && typeof o.w === 'object' ? o.w : {}).slice(0, 500).forEach(([k, v]) => { if (hat(TYP, v)) W.w[k] = v; });
    return W;
  };
  const A = {seite: 'r', welten: new Map()};
  try { const o = JSON.parse(localStorage.getItem(KEY) || '{}'); A.seite = o.seite === 'l' ? 'l' : 'r'; Object.entries(o.welten || {}).slice(0, 40).forEach(([n, w]) => A.welten.set(n, sauber(w))); } catch (e) { /* leer anfangen */ }
  const welt = () => { const s = dash.data('__save'); return (s.status === 'ok' && s.data[0] && s.data[0].session) || 'Spielstand'; };
  const P = () => { const n = welt(); if (!A.welten.has(n)) A.welten.set(n, sauber()); return A.welten.get(n); };
  const sichern = () => { try { localStorage.setItem(KEY, JSON.stringify({seite: A.seite, welten: Object.fromEntries(A.welten)})); } catch (e) { toast('Der Leitfaden konnte nicht gespeichert werden.'); } };
  let zurueck = [];
  const aendern = (f) => { zurueck.push([welt(), JSON.stringify(P())]); if (zurueck.length > 40) zurueck.shift(); f(P()); neu(); };
  const undo = () => { const z = zurueck.pop(); if (!z) return; A.welten.set(z[0], sauber(JSON.parse(z[1]))); neu(); };

  // Bahnhöfe aus dem Spielstand plus eigene Punkte; der Ort ist die Kennung, Namen ändern sich
  let st = null, el = null, pan = null, knopf = null, an = false, mod = null, wahl = null, zieh = null, maus = null, K = [], quelle = null;
  const punkte = () => {
    const d = dash.data('mappoints'), roh = d.status === 'ok' ? d.data : [];
    if (!quelle || quelle.roh !== roh) quelle = {roh, k: roh.filter((p) => p.cat === 'station').map((p) => ({id: 'b' + p.x + ',' + p.y, x: p.x, y: p.y, art: 'b', echt: true, name: String(p.label || '').replace(/^Bahnhof:? ?/, '') || 'Bahnhof'}))};
    K = quelle.k.concat(P().k); return K;
  };
  const punkt = (id) => K.find((k) => k.id === id), linien = () => P().s.filter((s) => punkt(s[0]) && punkt(s[1]));
  const grad = (k) => linien().filter((s) => s.includes(k.id)).length, rat = (k) => G.vorschlag(grad(k), k.art === 'b'), typ = (k) => P().w[k.id] || rat(k);
  const neu = () => { punkte(); if (wahl && (wahl.k ? !punkt(wahl.k) : !linien().some((s) => s.join() === wahl.s))) wahl = null; sichern(); panel(); if (st) st.request(); };
  const id = () => 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

  const verbinde = (a, b) => {
    if (a === b) return;
    if (P().s.some((s) => s.includes(a) && s.includes(b))) { toast('Schon verbunden.'); return; }
    aendern((p) => p.s.push([a, b]));
  };
  const neuerBahnhof = (x, y, von) => {
    if (P().k.length >= MAXK) { toast('Mehr als ' + MAXK + ' eigene Punkte gehen nicht.'); return; }
    const k = {id: id(), x: Math.round(x), y: Math.round(y), art: 'b', name: 'Bahnhof ' + (K.filter((q) => q.art === 'b').length + 1)};
    aendern((p) => { p.k.push(k); if (von) p.s.push([von, k.id]); }); wahl = {k: k.id}; panel(); st.request();
  };
  const loesche = () => {
    if (!wahl) return; const w = wahl;
    if (w.s) { aendern((p) => { p.s = p.s.filter((s) => s.join() !== w.s); }); return; }
    const k = punkt(w.k); if (!k || k.echt) return;
    aendern((p) => {   // Kreuzung mitten auf einer Linie: Linie wieder schließen
      const n = p.s.filter((s) => s.includes(k.id)).map((s) => (s[0] === k.id ? s[1] : s[0]));
      p.k = p.k.filter((q) => q.id !== k.id); p.s = p.s.filter((s) => !s.includes(k.id)); delete p.w[k.id];
      if (n.length === 2 && !p.s.some((s) => s.includes(n[0]) && s.includes(n[1]))) p.s.push(n);
    });
  };

  // ---------- Bild einer Kreuzungsart ----------
  const NS = 'http://www.w3.org/2000/svg', svg = (t, a) => { const e = document.createElementNS(NS, t); Object.entries(a).forEach(([k, v]) => e.setAttribute(k, v)); return e; };
  function bild(id, gross) {
    const T = G.vorlage(id, A.seite), P2 = T.g.flatMap((g) => g.p), xs = P2.map((p) => p[0]), ys = P2.map((p) => p[1]).concat(T.b.flatMap((b) => [b.y - 17, b.y + 17])), r = 12;
    const x0 = Math.min(...xs) - r, y0 = Math.min(...ys) - r, w = Math.max(...xs) + r - x0, h = Math.max(...ys) + r - y0, d = Math.max(w / (gross ? 280 : 130), h / (gross ? 130 : 62));
    const s = svg('svg', {viewBox: [x0, y0, w, h].join(' '), 'aria-hidden': 'true', class: 'gw-gl-bild'}), pf = (g) => 'M' + g.p.map((p) => p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join('L'), zug = (L, c, b) => s.append(svg('path', {d: L.map(pf).join(''), class: c, 'stroke-width': (b * d).toFixed(2)}));
    T.b.forEach((b) => s.append(svg('rect', {x: b.x - b.n * 8, y: b.y - 13, width: b.n * 16, height: 26, transform: 'rotate(' + b.h + ' ' + b.x + ' ' + b.y + ')', class: 'steig'})));
    zug(T.g.filter((g) => !g.hoch), 'gl', gross ? 2 : 1.5);
    T.g.filter((g) => g.hoch).forEach((g) => { zug([g], 'rand', gross ? 7 : 4.5); zug([g], 'gl hoch', gross ? 2.6 : 1.9); });
    if (gross) T.s.forEach((q) => { const a = q.h * Math.PI / 180, o = 5 * d * (A.seite === 'l' ? -1 : 1), x = q.x - Math.sin(a) * o, y = q.y + Math.cos(a) * o, z = 3 * d; s.append(q.t === 'p' ? svg('rect', {x: x - z, y: y - z, width: 2 * z, height: 2 * z, class: 'pf'}) : svg('circle', {cx: x, cy: y, r: z, class: 'bk'})); });
    return s;
  }

  // ---------- Karte ----------
  let F = null; const farben = () => { if (!F) { const c = getComputedStyle(document.documentElement), v = (n, d) => c.getPropertyValue(n).trim() || d; F = {weg: v('--gw-gl-weg', '#6A5AD0'), fg: v('--color-fg', '#222'), mu: v('--color-fg-muted', '#777'), bg: v('--color-bg', '#fff'), font: getComputedStyle(document.body).fontFamily}; } return F; };
  window.addEventListener('gw-theme', () => setTimeout(() => { F = null; if (an) st.request(); }, 60));
  if (window.matchMedia) matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { F = null; if (an) st.request(); });
  function draw(ctx, sx, sy) {
    if (!an || !st) return;
    punkte(); const C = farben(); ctx.lineCap = ctx.lineJoin = 'round';
    // eure gebauten Schienen blass darunter
    const L = dash.data('maplines'); if (L.status === 'ok') { ctx.beginPath(); L.data.forEach((l) => { if (l.cat === 'rail') { ctx.moveTo(sx(l.x1), sy(l.y1)); ctx.lineTo(sx(l.x2), sy(l.y2)); } }); ctx.strokeStyle = C.mu; ctx.globalAlpha = 0.6; ctx.lineWidth = 1.5; ctx.stroke(); ctx.globalAlpha = 1; }
    linien().forEach((s) => { const a = punkt(s[0]), b = punkt(s[1]), w = wahl && wahl.s === s.join(); ctx.beginPath(); ctx.moveTo(sx(a.x), sy(a.y)); ctx.lineTo(sx(b.x), sy(b.y)); ctx.strokeStyle = C.bg; ctx.lineWidth = w ? 12 : 8; ctx.stroke(); ctx.strokeStyle = C.weg; ctx.lineWidth = w ? 7 : 4; ctx.stroke(); });
    const von = zieh && zieh.los ? punkt(zieh.k) : mod === 'linie' && wahl ? punkt(wahl.k) : null;
    if (von && maus) { ctx.setLineDash([7, 6]); ctx.beginPath(); ctx.moveTo(sx(von.x), sy(von.y)); ctx.lineTo(...maus); ctx.strokeStyle = C.weg; ctx.lineWidth = 3; ctx.stroke(); ctx.setLineDash([]); }
    const voll = [];
    K.forEach((k) => {
      const x = sx(k.x), y = sy(k.y), r = k.art === 'b' ? 9 : 6, w = wahl && wahl.k === k.id; if (x < -150 || y < -40 || x > st.W + 40 || y > st.H + 40) return;
      if (w) { ctx.beginPath(); ctx.arc(x, y, r + 5, 0, 7); ctx.strokeStyle = C.weg; ctx.lineWidth = 2.5; ctx.stroke(); }
      ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fillStyle = k.echt ? C.weg : C.bg; ctx.fill(); ctx.strokeStyle = k.echt ? C.bg : C.weg; ctx.lineWidth = 2.5; ctx.stroke();
    });
    // Namen zuletzt: rechts vom Punkt, sonst links, und nie über einem anderen Punkt
    const orte = K.map((k) => [sx(k.x), sy(k.y), k.id]);
    K.slice().sort((a, b) => (wahl && wahl.k === b.id ? 1 : 0) - (wahl && wahl.k === a.id ? 1 : 0)).forEach((k) => {
      const x = sx(k.x), y = sy(k.y), r = k.art === 'b' ? 9 : 6, t = typ(k); if (x < -150 || y < -40 || x > st.W + 40 || y > st.H + 40) return;
      const z1 = k.name, z2 = t ? TYP[t].name + (P().w[k.id] ? ' ✓' : '') : ''; ctx.font = '600 12px ' + C.font; const b1 = z1 ? ctx.measureText(z1).width : 0; ctx.font = '11px ' + C.font; const q = [x + r + 6, y - (z1 && z2 ? 16 : 9), Math.max(b1, ctx.measureText(z2).width) + 10, z1 && z2 ? 32 : 18];
      const eng = () => voll.some((b) => b[0] < q[0] + q[2] && q[0] < b[0] + b[2] && b[1] < q[1] + q[3] && q[1] < b[1] + b[3]) || orte.some((o) => o[2] !== k.id && o[0] > q[0] - 11 && o[0] < q[0] + q[2] + 11 && o[1] > q[1] - 11 && o[1] < q[1] + q[3] + 11);
      if (!z1 && !z2) return; if (eng()) { q[0] = x - r - 6 - q[2]; if (eng()) return; } voll.push(q);
      ctx.globalAlpha = 0.92; ctx.fillStyle = C.bg; ctx.fillRect(...q); ctx.globalAlpha = 1; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      if (z1) { ctx.font = '600 12px ' + C.font; ctx.fillStyle = C.fg; ctx.fillText(z1, q[0] + 5, q[1] + 9); } if (z2) { ctx.font = '11px ' + C.font; ctx.fillStyle = C.mu; ctx.fillText(z2, q[0] + 5, q[1] + (z1 ? 23 : 9)); }
    });
  }
  const beiPunkt = (mx, my) => { let b = 16, t = null; K.forEach((k) => { const [x, y] = st.toScreen(k.x, k.y), d = Math.hypot(x - mx, y - my); if (d < b) { b = d; t = k; } }); return t; };
  const beiLinie = (mx, my) => { let b = 9, t = null; linien().forEach((s) => { const p = punkt(s[0]), q = punkt(s[1]), [ax, ay] = st.toScreen(p.x, p.y), [bx, by] = st.toScreen(q.x, q.y), dx = bx - ax, dy = by - ay, f = Math.max(0, Math.min(1, ((mx - ax) * dx + (my - ay) * dy) / (dx * dx + dy * dy || 1))), d = Math.hypot(ax + dx * f - mx, ay + dy * f - my); if (d < b) { b = d; t = {s: s.join(), x: p.x + (q.x - p.x) * f, y: p.y + (q.y - p.y) * f}; } }); return t; };

  function maushoeren() {
    const auf = (t, f) => el.addEventListener(t, (ev) => { if (an && ev.target === st.canvas) f(ev); }, true), ort = (ev) => { const r = st.canvas.getBoundingClientRect(); return [ev.clientX - r.left, ev.clientY - r.top]; };
    const extra = (ev) => st.space || ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.altKey; let ab = null, sperr = false;
    auf('pointerdown', (ev) => { ab = null; sperr = false; if (ev.button || extra(ev)) return; ab = ort(ev); const k = beiPunkt(...ab); if (!k || mod) return; zieh = {k: k.id}; sperr = true; st.canvas.setPointerCapture(ev.pointerId); ev.stopPropagation(); });
    ['mousedown', 'touchstart'].forEach((t) => auf(t, (ev) => { if (sperr) { ev.stopPropagation(); ev.preventDefault(); } }));
    auf('dblclick', (ev) => { if (mod || beiPunkt(...ort(ev)) || beiLinie(...ort(ev))) { ev.stopPropagation(); ev.preventDefault(); } });
    auf('pointermove', (ev) => {
      maus = ort(ev);
      if (zieh) { ev.stopPropagation(); if (!zieh.los && Math.hypot(maus[0] - ab[0], maus[1] - ab[1]) > 6) zieh.los = true; if (zieh.los) st.request(); return; }
      if (ev.buttons) return; const t = beiPunkt(...maus) || beiLinie(...maus); if (mod) st.request();
      if (t || mod) { ev.stopPropagation(); st.canvas.style.cursor = mod ? 'crosshair' : 'pointer'; if (st.hideTip) st.hideTip(); }
    });
    // Von einem Bahnhof wegziehen: auf einen anderen Punkt verbindet, auf eine Linie setzt dort eine Kreuzung, ins Freie einen neuen Bahnhof
    const ziel = (von, m) => { const k = beiPunkt(...m), l = !k && beiLinie(...m); if (k) { if (k.id !== von) verbinde(von, k.id); } else if (l && !linien().find((s) => s.join() === l.s).includes(von)) kreuze(l, von); else neuerBahnhof(...st.toWorld(...m), von); };
    auf('pointerup', (ev) => { if (!zieh) return; ev.stopPropagation(); const z = zieh; zieh = null; if (z.los) { ab = null; ziel(z.k, ort(ev)); } });
    auf('pointercancel', () => { zieh = null; st.request(); });
    auf('click', (ev) => {
      if (extra(ev)) return; ev.stopPropagation(); const m = ort(ev); if (!ab || Math.hypot(m[0] - ab[0], m[1] - ab[1]) > 5) return;
      if (mod === 'bahnhof') { mod = null; neuerBahnhof(...st.toWorld(...m)); return; }
      if (mod === 'linie' && wahl && wahl.k) { const v = wahl.k; mod = null; ziel(v, m); panel(); return; }
      const k = beiPunkt(...m), l = k ? null : beiLinie(...m); wahl = k ? {k: k.id} : l ? {s: l.s, x: l.x, y: l.y} : null; panel(); st.request();
    });
  }
  function kreuze(l, von) {
    const k = {id: id(), x: Math.round(l.x), y: Math.round(l.y), art: 'x', name: ''};
    aendern((p) => { const s = p.s.find((q) => q.join() === l.s); p.s = p.s.filter((q) => q !== s); p.k.push(k); p.s.push([s[0], k.id], [k.id, s[1]]); if (von) p.s.push([von, k.id]); });
    wahl = {k: k.id}; panel(); st.request();
  }
  window.addEventListener('keydown', (ev) => {
    const sec = document.getElementById('karte');
    if (!an || !sec || sec.hidden || document.querySelector('dialog[open], .gw-sx-in') || (ev.target.closest && ev.target.closest('input:not([type=checkbox]), textarea, select, [contenteditable="true"]'))) return;
    const k = ev.key.toLowerCase(); let da = true;
    if ((ev.ctrlKey || ev.metaKey) && !ev.shiftKey && !ev.altKey && k === 'z') undo(); else if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
    else if (k === 'escape') { if (mod) mod = null; else if (wahl) wahl = null; else { zeige(false); ev.preventDefault(); ev.stopImmediatePropagation(); return; } panel(); st.request(); }
    else if (k === 'delete' && wahl) loesche(); else da = false;
    if (da) { ev.preventDefault(); ev.stopImmediatePropagation(); }
  }, true);

  // ---------- Bedienfeld ----------
  // Ausschnitt neben das Bedienfeld legen, auf schmalen Fenstern darüber
  const passe = (L, r) => {
    if (!L.length || !st.W) return;
    const xs = L.map((k) => k.x), ys = L.map((k) => k.y), x0 = Math.min(...xs) - r, x1 = Math.max(...xs) + r, y0 = Math.min(...ys) - r, y1 = Math.max(...ys) + r, schmal = st.W < 700;
    const li = schmal ? 0 : 346, re = schmal ? 0 : st.W - st.rightEdge(300), un = schmal ? st.H * 0.46 + 8 : 0, b = Math.max(160, st.W - li - re), h = Math.max(120, st.H - 48 - un), m = Math.min(b / (x1 - x0), h / (y1 - y0)), X = (x0 + x1) / 2 - (li + b / 2) / m, Y = (y0 + y1) / 2 - (48 + h / 2) / m;
    st.fit([X, X + st.W / m, Y, Y + st.H / m], 1, false, true);
  };
  const waehle = (k) => { wahl = {k: k.id}; passe([k], 700); panel(); };
  function panel() {
    if (!pan) return;
    knopf.setAttribute('aria-pressed', String(an)); pan.hidden = !an; el.classList.toggle('gw-gl-an', an); if (!an) return;
    const oben = pan.scrollTop, f = document.activeElement, merk = pan.contains(f) ? f.dataset.f || f.textContent : null, T = [], k = wahl && wahl.k && punkt(wahl.k);
    const kopf = mk('div', 'gw-gl-kopf'), zu = btn('gw-gl-zu', '✕', () => zeige(false), 'Schließen'); zu.setAttribute('aria-label', 'Schienen schließen');
    kopf.append(mk('h3', null, 'Schienen'), gwInfo('Merkhilfe, kein Bauplan: Die Linien zeigen nur, was womit verbunden ist. Von einem Bahnhof zum nächsten ziehen verbindet beide, ins Freie ziehen setzt einen neuen Bahnhof, auf eine Linie ziehen eine Kreuzung. '
      + 'Vorgeschlagen wird die Kreuzung, bei der sich am wenigsten Wege kreuzen, denn dort warten Züge am seltensten. Das ist eine Faustregel und nicht im Spiel gemessen.', 'Hilfe'), zu); T.push(kopf);
    if (mod) T.push(mk('p', 'gw-gl-tipp', mod === 'bahnhof' ? 'Klick auf die Karte setzt den Bahnhof.' : 'Klick auf den nächsten Bahnhof verbindet ihn.'));
    if (k) {
      const r = rat(k), t = typ(k), z = mk('div', 'gw-gl-zeile'); z.append(btn('gw-btn', '← Alle', () => { wahl = mod = null; panel(); st.request(); }));
      if (k.echt || k.art === 'x') z.append(mk('b', null, k.name || 'Kreuzung')); else { const i = mk('input'); i.type = 'text'; i.maxLength = 60; i.value = k.name; i.dataset.f = 'name'; i.setAttribute('aria-label', 'Name'); i.addEventListener('change', () => aendern((p) => { p.k.find((q) => q.id === k.id).name = i.value.trim() || k.name; })); z.append(i); }
      T.push(z);
      if (t) { const g = mk('div', 'gw-gl-gross'); g.append(bild(t, true), mk('b', null, TYP[t].name), mk('span', null, TYP[t].t)); T.push(g); }
      T.push(mk('h4', null, 'Kreuzungsart'));
      const g = mk('div', 'gw-gl-typen'); Object.entries(TYP).forEach(([id, x]) => { const b = btn('gw-gl-typ', null, () => aendern((p) => { p.w[k.id] = id; }), x.t); b.dataset.typ = b.dataset.f = id; b.setAttribute('aria-pressed', String(P().w[k.id] === id)); b.append(bild(id), mk('span', null, x.name), mk('small', null, VIEL[x.v])); if (id === r) b.append(mk('em', null, 'Vorschlag')); g.append(b); }); T.push(g);
      const u = mk('div', 'gw-gl-zeile'); u.append(btn('gw-btn', 'Linie ziehen', () => { mod = 'linie'; panel(); st.request(); })); if (P().w[k.id]) u.append(btn('gw-btn', 'Zurück zum Vorschlag', () => aendern((p) => { delete p.w[k.id]; }))); if (!k.echt) u.append(btn('gw-btn', 'Löschen', loesche, 'Entf')); T.push(u);
    } else if (wahl && wahl.s) {
      const [a, b] = linien().find((s) => s.join() === wahl.s).map(punkt), w = wahl, z = mk('div', 'gw-gl-zeile'); T.push(mk('b', null, (a.name || 'Kreuzung') + ' – ' + (b.name || 'Kreuzung')));
      z.append(btn('gw-btn', 'Kreuzung hier', () => kreuze(w)), btn('gw-btn', 'Linie löschen', loesche, 'Entf'), btn('gw-btn', '← Alle', () => { wahl = null; panel(); st.request(); })); T.push(z);
    } else {
      const offen = G.verbinde(K, linien()), z = mk('div', 'gw-gl-zeile'), v = btn('gw-btn', 'Linien vorschlagen', () => aendern((p) => p.s.push(...offen)), 'Verbindet alle Bahnhöfe auf kurzem Weg, eure Linien bleiben'); v.disabled = !offen.length; z.append(v, btn('gw-btn', 'Bahnhof dazu', () => { mod = 'bahnhof'; panel(); })); T.push(z);
      T.push(K.length ? mk('p', 'note', 'Bahnhof anklicken und Kreuzung wählen. Ziehen verbindet.') : mk('p', 'note', 'Noch kein Bahnhof im Spielstand. Setze einen mit „Bahnhof dazu“.'));
      const l = mk('div', 'gw-gl-liste'); K.forEach((q) => { const t = typ(q), b = btn('', null, () => waehle(q)); b.append(mk('b', null, q.name || 'Kreuzung'), mk('span', null, t ? TYP[t].name + (P().w[q.id] ? ' ✓' : ' (Vorschlag)') : 'keine Kreuzung nötig')); l.append(b); }); T.push(l);
    }
    const u = mk('div', 'gw-gl-zeile gw-gl-fuss'), s = btn('gw-btn', A.seite === 'r' ? 'Rechtsverkehr' : 'Linksverkehr', () => { A.seite = A.seite === 'r' ? 'l' : 'r'; neu(); }, 'Zwischen Rechts- und Linksverkehr wechseln'), r = btn('gw-btn', 'Rückgängig', undo, 'Strg+Z'); s.dataset.f = 'seite'; r.disabled = !zurueck.length; u.append(s, r);
    if (k) { const l = mk('div', 'gw-gl-leg'); [['bk', 'Blocksignal'], ['pf', 'Pfadsignal'], ['bs', 'Bahnsteig']].forEach(([c, t]) => { const x = mk('span'); x.append(mk('i', c), document.createTextNode(t)); l.append(x); }); T.push(l); }
    T.push(u); pan.replaceChildren(...T); pan.scrollTop = oben;
    if (merk) { const e = [...pan.querySelectorAll('button, input')].find((x) => (x.dataset.f || x.textContent) === merk); if (e) e.focus({preventScroll: true}); }
  }
  function zeige(ja) {
    an = ja == null ? !an : !!ja; zieh = mod = wahl = null; if (an) { punkte(); if (window.gwArea) gwArea.setTool('pan'); } else st.canvas.style.cursor = '';
    panel(); if (an) passe(K, 350); else knopf.focus(); st.request();
  }
  function attach(e, s) {
    el = e; st = s; const bar = el.querySelector('.gw-mtools'), g = mk('div', 'seg'), i = svg('svg', {viewBox: '0 0 16 16', 'aria-hidden': 'true'});
    i.append(svg('path', {d: 'M5 1.500 3 14.500M11 1.500l2 13M4.600 4.500h6.800M4.200 8h7.600M3.700 11.500h8.600', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.500', 'stroke-linecap': 'round'}));
    knopf = btn('gw-gl-knopf', null, () => zeige(), 'Schienen: Linien und Kreuzungen als Merkhilfe'); knopf.append(i, mk('span', 'tl', 'Schienen')); knopf.setAttribute('aria-pressed', 'false'); g.append(knopf); if (bar) bar.append(g);
    pan = mk('div', 'gw-gl'); pan.hidden = true; pan.setAttribute('role', 'region'); pan.setAttribute('aria-label', 'Schienen'); el.append(pan); maushoeren();
  }
  window.gwSchienen = {attach, draw, zeige, offen: () => an, stand: () => { punkte(); return JSON.parse(JSON.stringify({seite: A.seite, punkte: K.map((k) => Object.assign({}, k, {typ: typ(k)})), linien: linien(), wahl: P().w})); }};
})();
