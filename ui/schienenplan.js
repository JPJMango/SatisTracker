// Schienenplaner auf der großen Karte: Punkte setzen, Vorschläge wählen, Stationen, Kreuzungen und Strecken ändern.
// Gerechnet wird in schienen.js (gwGleis). Der Plan ist eine Bauvorlage und liegt nur auf diesem Gerät.
(function () {
  const G = window.gwGleis, KEY = 'gw-schienen-v1', MAXP = 30, MAXK = 60;
  const mk = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
  const btn = (c, x, f, tip) => { const b = mk('button', c, x); b.type = 'button'; if (tip) b.title = tip; b.addEventListener('click', f); return b; };
  const fmt = (v, d) => gwFmt(v, d == null ? 0 : d), km = (m) => (m < 1000 ? fmt(Math.round(m)) + ' m' : fmt(m / 1000, 1) + ' km');
  const zahl = (v, a, b, d) => { v = Number(v); return isFinite(v) ? Math.max(a, Math.min(b, v)) : d; };
  const TYP = G.TYP, ART = G.ART, LAGE = 200000;

  // ---------- Pläne: laden, prüfen, speichern, zurücknehmen ----------
  const leer = (name) => ({id: G.id(), name, seite: 'r', loks: 1, wagen: 3, k: [], s: []});
  const sauber = (o) => {
    const P = leer(String((o && o.name) || 'Strecke').slice(0, 60)); if (!o || typeof o !== 'object') return P;
    if (typeof o.id === 'string') P.id = o.id.slice(0, 40);
    P.seite = o.seite === 'l' ? 'l' : 'r'; P.loks = Math.round(zahl(o.loks, 1, 4, 1)); P.wagen = Math.round(zahl(o.wagen, 1, 12, 3));
    const ort = (v) => zahl(v, -LAGE, LAGE, NaN), ids = new Set();
    (Array.isArray(o.k) ? o.k : []).slice(0, MAXK).forEach((k) => {
      if (!k || typeof k.id !== 'string' || ids.has(k.id) || !isFinite(ort(k.x)) || !isFinite(ort(k.y)) || !Object.prototype.hasOwnProperty.call(TYP, k.typ)) return;
      ids.add(k.id);
      const n = {id: k.id, x: ort(k.x), y: ort(k.y), z: k.z == null || !isFinite(k.z) ? null : zahl(k.z, -2000, 5000, null), typ: k.typ, name: String(k.name || '').slice(0, 60)};
      if (k.K != null) n.K = Math.round(zahl(k.K, 1, 3, 1)); if (k.W != null) n.W = Math.round(zahl(k.W, 0, 3, 0)); if (k.rot != null && isFinite(k.rot)) n.rot = G.norm(Number(k.rot)); if (k.flip) n.flip = 1; if (k.zf) n.zf = 1;
      P.k.push(n);
    });
    (Array.isArray(o.s) ? o.s : []).slice(0, 150).forEach((s) => {
      if (!s || !ids.has(s.a) || !ids.has(s.b) || s.a === s.b || !Object.prototype.hasOwnProperty.call(ART, s.art)) return;
      const n = {id: String(s.id || G.id()), a: s.a, b: s.b, art: s.art, via: (Array.isArray(s.via) ? s.via : []).slice(0, 30).filter((v) => Array.isArray(v) && isFinite(ort(v[0])) && isFinite(ort(v[1]))).map((v) => [ort(v[0]), ort(v[1])])};
      if (s.aus != null) n.aus = Math.round(zahl(s.aus, 0, 20, 0)); if (s.ueb) n.ueb = Math.round(zahl(s.ueb, 0, 10, 0));
      P.s.push(n);
    });
    return P;
  };
  let A = {plaene: [], cur: null, verlauf: 'direkt'};
  try { const o = JSON.parse(localStorage.getItem(KEY) || '{}'); A.plaene = (Array.isArray(o.plaene) ? o.plaene : []).slice(0, MAXP).map(sauber); A.cur = o.cur; if (['direkt', 'frei', 'schiene'].includes(o.verlauf)) A.verlauf = o.verlauf; } catch (e) { /* leer anfangen */ }
  if (!A.plaene.length) A.plaene.push(leer('Strecke 1'));
  const P = () => A.plaene.find((p) => p.id === A.cur) || A.plaene[0];
  const toast = (t) => { if (window.gwApp && gwApp.toast) gwApp.toast(t); };
  let voll = false, uhr = 0;
  const jetzt = () => { clearTimeout(uhr); uhr = 0; try { localStorage.setItem(KEY, JSON.stringify(A)); voll = false; } catch (e) { if (!voll) toast('Der Schienenplan konnte nicht gespeichert werden.'); voll = true; } };
  const sichern = () => { clearTimeout(uhr); uhr = setTimeout(jetzt, 250); };
  window.addEventListener('pagehide', () => { if (uhr) jetzt(); });
  let zurueck = [];
  const merk = () => { const p = P(); zurueck.push(JSON.stringify(p)); if (zurueck.length > 60) zurueck.shift(); };
  const undo = () => { const s = zurueck.pop(); if (!s) return; const o = sauber(JSON.parse(s)), i = A.plaene.findIndex((p) => p.id === o.id); if (i < 0) { zurueck = []; return; } A.plaene[i] = o; A.cur = o.id; wahl = null; von = null; neu(); };

  // ---------- Zustand ----------
  let st = null, el = null, pan = null, knopf = null, an = false, mod = 'wahl', wahl = null, von = null, N = null, maus = null, zieh = null, vor = null, vorKey = '', raster = null;
  const knoten = (id) => P().k.find((k) => k.id === id), kante = (id) => P().s.find((s) => s.id === id);
  const grad = (id) => P().s.filter((s) => s.a === id || s.b === id).length;
  const darf = (k) => grad(k.id) < (TYP[k.typ].art === 's' ? 2 : 4);
  const name = (k) => k.name || (TYP[N && N.n.get(k.id) ? N.n.get(k.id).typ : k.typ].name);
  const rechne = () => { N = G.netz(P()); vor = null; };
  const neu = () => { rechne(); sichern(); panel(); if (st) st.request(); };
  const aendern = (f) => { merk(); f(P()); neu(); };

  // Höhe aus dem Spielstand: nächstes Gebäude, Gleis oder Vorkommen in höchstens 120 m
  const punkte = () => (dash.data('mappoints').status === 'ok' ? dash.data('mappoints').data : []), linien = () => (dash.data('maplines').status === 'ok' ? dash.data('maplines').data : []);
  const hoehe = (x, y) => {
    let b = 120, z = null;
    punkte().forEach((p) => { if (p.z == null || p.cat === 'player' || p.cat === 'crate') return; const d = Math.hypot(p.x - x, p.y - y); if (d < b) { b = d; z = p.z; } });
    linien().forEach((l) => { if (l.cat !== 'rail') return; const d = Math.hypot((l.x1 + l.x2) / 2 - x, (l.y1 + l.y2) / 2 - y); if (d < b) { b = d; z = l.z; } });
    return z;
  };
  const bahnhof = (x, y, r) => { let b = r, t = null; punkte().forEach((p) => { if (p.cat !== 'station') return; const d = Math.hypot(p.x - x, p.y - y); if (d < b) { b = d; t = p; } }); return t; };

  // Raster für den Verlauf: 40-m-Felder mit Gebäuden oder Schienen
  const felder = () => {
    const pd = punkte(), ld = linien(); if (raster && raster.pd === pd && raster.ld === ld) return raster;
    const bau = new Set(), gleis = new Set(), Z = 40, id = (x, y) => Math.floor(x / Z) + ',' + Math.floor(y / Z);
    pd.forEach((p) => { if (['prod', 'extract', 'power', 'storage', 'special', 'found'].includes(p.cat)) bau.add(id(p.x, p.y)); });
    ld.forEach((l) => { if (l.cat !== 'rail') return; const n = Math.max(1, Math.ceil(Math.hypot(l.x2 - l.x1, l.y2 - l.y1) / 25)); for (let i = 0; i <= n; i++) { const x = l.x1 + (l.x2 - l.x1) * i / n, y = l.y1 + (l.y2 - l.y1) * i / n; for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) gleis.add(id(x + a * Z, y + b * Z)); } });
    raster = {pd, ld, bau, gleis, id}; return raster;
  };
  const fuehren = () => {
    if (A.verlauf === 'direkt') return null;
    const F = felder(), s = A.verlauf === 'schiene';
    return (a, b) => G.umweg(a, b, (x, y) => { const i = F.id(x, y); return s && F.gleis.has(i) ? 0.35 : F.bau.has(i) ? 6 : 1; });
  };

  // ---------- Zeichnen ----------
  const farbe = (n, d) => getComputedStyle(document.documentElement).getPropertyValue(n).trim() || d;
  let FB = null; const farben = () => { if (!FB) FB = {bk: farbe('--gw-gl-block', '#1D9E75'), pf: farbe('--gw-gl-pfad', '#EF9F27'), bs: farbe('--gw-gl-steig', '#85B7EB'), weg: farbe('--gw-gl-weg', '#7F6FE0'), bad: farbe('--color-bad', '#c0392b'), fg: farbe('--color-fg', '#222'), bg: farbe('--color-bg', '#fff')}; return FB; };
  window.addEventListener('gw-theme', () => { FB = null; setTimeout(() => { FB = null; if (st && an) st.request(); }, 60); });
  function zeichne(ctx, sx, sy) {
    if (!an || !N || !st) return;
    const C = farben(), m = st.ppm(), p = P(), fein = m > 0.12, W = st.W, H = st.H, sieht = (x, y, r) => x > -r && y > -r && x < W + r && y < H + r;
    ctx.lineJoin = ctx.lineCap = 'round';
    const hart = new Set(N.warn.filter((w) => w.hart).map((w) => w.e || w.id));
    const linie = (pts) => { let q0 = null; pts.forEach((q, i) => { const x = sx(q[0]), y = sy(q[1]); if (q0 && i < pts.length - 1 && Math.abs(x - q0[0]) + Math.abs(y - q0[1]) < 1.5) return; if (q0) ctx.lineTo(x, y); else ctx.moveTo(x, y); q0 = [x, y]; }); };
    // Auswahl unterlegen
    if (wahl && wahl.s) { ctx.strokeStyle = C.weg; ctx.globalAlpha = 0.3; ctx.lineWidth = Math.max(10, 22 * m); ctx.beginPath(); N.g.forEach((g) => { if (g.k === wahl.s) linie(g.p); }); ctx.stroke(); ctx.globalAlpha = 1; }
    [[(g) => !hart.has(g.k || g.n), C.weg], [(g) => hart.has(g.k || g.n), C.bad]].forEach(([f, c]) => {
      ctx.beginPath(); N.g.forEach((g) => { if (f(g)) linie(g.p); });
      if (fein) { ctx.strokeStyle = C.bg; ctx.lineWidth = Math.max(3.4, 3.4 * m); ctx.stroke(); }
      ctx.strokeStyle = c; ctx.lineWidth = fein ? Math.max(1.5, 1.6 * m) : 2.6; ctx.stroke();
    });
    if (m > 0.25) {
      N.b.forEach((b) => { const x = sx(b.x), y = sy(b.y); if (!sieht(x, y, b.n * 16 * m)) return; ctx.save(); ctx.translate(x, y); ctx.rotate(b.h * Math.PI / 180); const L = 16 * m, w = G.M.BREIT * m; ctx.lineWidth = 1; ctx.strokeStyle = C.fg; for (let i = 0; i < b.n; i++) { const leer = b.lok2 && p.loks > 1 ? i === 0 || (i < b.n - 1 && i >= b.n - p.loks + 1) : i < b.n - 1 && i >= b.n - p.loks; ctx.fillStyle = i === b.n - 1 ? C.bs : leer ? C.fg : C.bg; ctx.globalAlpha = leer ? 0.18 : 0.75; const x0 = (i - b.n / 2) * L; ctx.fillRect(x0, -w / 2, L - 0.8, w); ctx.globalAlpha = 1; ctx.strokeRect(x0, -w / 2, L - 0.8, w); } ctx.strokeStyle = C.weg; ctx.lineWidth = Math.max(1.5, 1.6 * m); ctx.beginPath(); ctx.moveTo(-b.n * L / 2, 0); ctx.lineTo(b.n * L / 2, 0); ctx.stroke(); ctx.restore(); });
    }
    if (m > 0.55) {
      ctx.fillStyle = C.fg;
      N.g.forEach((g) => { if (!g.e || g.l < 30 || g.p.length < 2) return; const i = Math.floor(g.p.length / 2), a = g.p[i - 1], b = g.p[i], x = sx((a[0] + b[0]) / 2), y = sy((a[1] + b[1]) / 2); if (!sieht(x, y, 9)) return; const h = Math.atan2(b[1] - a[1], b[0] - a[0]), r = Math.min(7, 3 + m * 2); ctx.beginPath(); ctx.moveTo(x + Math.cos(h) * r, y + Math.sin(h) * r); ctx.lineTo(x + Math.cos(h + 2.5) * r, y + Math.sin(h + 2.5) * r); ctx.lineTo(x + Math.cos(h - 2.5) * r, y + Math.sin(h - 2.5) * r); ctx.fill(); });
    }
    if (m > 0.4) {
      const r = Math.min(6, 2 + m * 2);
      N.s.forEach((s) => { const w = s.h * Math.PI / 180, o = 3.4 * N.seite, x = sx(s.x - Math.sin(w) * o), y = sy(s.y + Math.cos(w) * o); if (!sieht(x, y, 9)) return; ctx.fillStyle = s.t === 'p' ? C.pf : C.bk; ctx.strokeStyle = C.bg; ctx.lineWidth = 1; ctx.beginPath(); if (s.t === 'p') ctx.rect(x - r, y - r, 2 * r, 2 * r); else ctx.arc(x, y, r, 0, 7); ctx.fill(); ctx.stroke(); });
    }
    // Vorschau der nächsten Strecke
    if (mod !== 'wahl' && von && maus && knoten(von)) { const k = knoten(von); ctx.setLineDash([6, 5]); ctx.strokeStyle = C.weg; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(sx(k.x), sy(k.y)); ctx.lineTo(maus[0], maus[1]); ctx.stroke(); ctx.setLineDash([]); }
    if (wahl && wahl.s && kante(wahl.s)) (kante(wahl.s).via || []).forEach((v) => { ctx.beginPath(); ctx.rect(sx(v[0]) - 5, sy(v[1]) - 5, 10, 10); ctx.fillStyle = C.bg; ctx.fill(); ctx.strokeStyle = C.weg; ctx.lineWidth = 2; ctx.stroke(); });
    const belegt = [];
    p.k.forEach((k) => {
      const x = sx(k.x), y = sy(k.y), t = N.n.get(k.id).typ, station = TYP[t].art === 's', an2 = (wahl && wahl.k === k.id) || von === k.id, r = station ? 8 : 5.5; if (!sieht(x, y, 80)) return;
      if (an2) { ctx.beginPath(); ctx.arc(x, y, r + 5, 0, 7); ctx.strokeStyle = C.weg; ctx.lineWidth = 2; ctx.stroke(); }
      ctx.beginPath(); if (TYP[t].art === 'w') { ctx.moveTo(x, y - 7); ctx.lineTo(x + 7, y); ctx.lineTo(x, y + 7); ctx.lineTo(x - 7, y); ctx.closePath(); } else ctx.arc(x, y, r, 0, 7);
      ctx.fillStyle = hart.has(k.id) ? C.bad : station ? C.weg : C.bg; ctx.fill(); ctx.strokeStyle = station ? C.bg : C.weg; ctx.lineWidth = 2; ctx.stroke();
      if (!k.name && !an2) return;
      ctx.font = '600 12px ' + (getComputedStyle(document.body).fontFamily || 'sans-serif'); const w = ctx.measureText(name(k)).width, q = [x + r + 7, y - 8, w + 8, 17];
      if (!an2 && belegt.some((b) => b[0] < q[0] + q[2] && q[0] < b[0] + b[2] && b[1] < q[1] + q[3] && q[1] < b[1] + b[3])) return; belegt.push(q);
      ctx.globalAlpha = 0.88; ctx.fillStyle = C.bg; ctx.fillRect(...q); ctx.globalAlpha = 1; ctx.fillStyle = C.fg; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText(name(k), q[0] + 4, y + 1);
    });
  }

  // ---------- Treffer ----------
  const beiKnoten = (mx, my, ohne) => { let b = 15, t = null; P().k.forEach((k) => { if (k.id === ohne) return; const [x, y] = st.toScreen(k.x, k.y), d = Math.hypot(x - mx, y - my); if (d < b) { b = d; t = k; } }); return t; };
  const beiVia = (mx, my) => { const s = wahl && wahl.s && kante(wahl.s); if (!s) return -1; return (s.via || []).findIndex((v) => { const [x, y] = st.toScreen(v[0], v[1]); return Math.hypot(x - mx, y - my) < 11; }); };
  const abstand = (p, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], f = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(a[0] + dx * f - p[0], a[1] + dy * f - p[1]); };
  const beiKante = (mx, my) => { const w = st.toWorld(mx, my), r = 9 / st.ppm(); let b = r, t = null; N.g.forEach((g) => { if (!g.k) return; for (let i = 1; i < g.p.length; i++) { const d = abstand(w, g.p[i - 1], g.p[i]); if (d < b) { b = d; t = g.k; } } }); return t && kante(t); };
  // Stelle im Knick-Verlauf, an der ein neuer Zwischenpunkt eingefügt wird
  const stelle = (s, x, y) => { const a = knoten(s.a), b = knoten(s.b), L = [[a.x, a.y], ...(s.via || []), [b.x, b.y]]; let bi = 0, bd = Infinity; for (let i = 1; i < L.length; i++) { const d = abstand([x, y], L[i - 1], L[i]); if (d < bd) { bd = d; bi = i - 1; } } return bi; };

  // ---------- Setzen ----------
  const artNeu = (a, b) => { const p = P(), an3 = p.s.filter((s) => [a, b].includes(s.a) || [a, b].includes(s.b)); return an3.length ? an3[0].art === 'vier' ? 'zwei' : an3[0].art : 'zwei'; };
  const verbinde = (a, b) => {
    if (a.id === b.id) return false;
    if (P().s.some((s) => (s.a === a.id && s.b === b.id) || (s.a === b.id && s.b === a.id))) { toast('Diese Punkte sind schon verbunden.'); return false; }
    const zu = [a, b].find((k) => !darf(k));
    if (zu) { toast(name(zu) + ' hat keinen freien Anschluss. Klick auf die Strecke daneben setzt eine Kreuzung.'); return false; }
    P().s.push({id: G.id(), a: a.id, b: b.id, art: artNeu(a.id, b.id), via: (fuehren() || (() => []))(a, b)}); return true;
  };
  function setze(mx, my) {
    const p = P(), k0 = beiKnoten(mx, my), quelle = von && knoten(von);
    if (k0) {
      if (quelle && quelle !== k0) { merk(); if (!verbinde(quelle, k0)) zurueck.pop(); }
      von = k0.id; wahl = {k: k0.id}; neu(); return;
    }
    if (p.k.length >= MAXK) { toast('Mehr als ' + MAXK + ' Punkte passen nicht in einen Plan.'); return; }
    let [x, y] = st.toWorld(mx, my).map(Math.round); const s = beiKante(mx, my);
    if (quelle && !darf(quelle)) { toast(name(quelle) + ' hat keinen freien Anschluss. Klick auf die Strecke daneben setzt eine Kreuzung.'); return; }
    merk();
    const k = {id: G.id(), x, y, z: hoehe(x, y), typ: 'punkt', name: ''};
    if (s) {   // Strecke teilen: wird zur Kreuzung, sobald eine dritte Strecke dazukommt
      const i = stelle(s, x, y), via = s.via || [], a = knoten(s.a), b = knoten(s.b); k.typ = mod === 'station' ? 'durch' : 'kreuz';
      if (k.z == null && a.z != null && b.z != null) k.z = Math.round((a.z + b.z) / 2);
      if (mod === 'station') k.name = 'Station ' + (p.k.filter((q) => TYP[q.typ].art === 's').length + 1);
      p.k.push(k); p.s.push(Object.assign({}, s, {id: G.id(), a: k.id, via: via.slice(i)})); s.b = k.id; s.via = via.slice(0, i);
    } else {
      if (mod === 'station') {
        const b = bahnhof(x, y, 14 / st.ppm()); k.typ = 'schleife';
        if (b) { k.x = b.x; k.y = b.y; k.z = b.z; k.name = String(b.label || '').replace(/^Bahnhof:? ?/, ''); }
        if (!k.name) k.name = 'Station ' + (p.k.filter((q) => TYP[q.typ].art === 's').length + 1);
      }
      p.k.push(k);
    }
    if (quelle && !(s && (s.a === quelle.id || s.b === quelle.id))) verbinde(quelle, k);
    von = k.id; wahl = {k: k.id}; neu();
  }
  const loesche = () => {
    if (!wahl) return;
    if (wahl.via != null && kante(wahl.s)) { const w = wahl; aendern(() => kante(w.s).via.splice(w.via, 1)); wahl = {s: w.s}; neu(); return; }
    const w = wahl; wahl = null; if (von === w.k) von = null;
    aendern((p) => {
      if (w.s) { p.s = p.s.filter((s) => s.id !== w.s); return; }
      // Punkt mitten auf einer Strecke: die beiden Hälften wieder verbinden
      const E = p.s.filter((s) => s.a === w.k || s.b === w.k); p.k = p.k.filter((k) => k.id !== w.k); p.s = p.s.filter((s) => !E.includes(s));
      if (E.length === 2) { const o = (s) => (s.a === w.k ? s.b : s.a), hin = (s) => (s.b === w.k ? s.via || [] : (s.via || []).slice().reverse()), [e, f] = E[1].b === w.k && E[0].a === w.k ? [E[1], E[0]] : E; if (o(e) !== o(f) && !p.s.some((s) => [s.a, s.b].includes(o(e)) && [s.a, s.b].includes(o(f)))) p.s.push(Object.assign({}, e, {a: o(e), b: o(f), via: [...hin(e), ...hin(f).slice().reverse()]})); }
    });
  };

  // ---------- Maus auf der Karte: nur solange der Planer offen ist, Schieben und Zoomen bleibt der Karte ----------
  const ort = (ev) => { const r = st.canvas.getBoundingClientRect(); return [ev.clientX - r.left, ev.clientY - r.top]; };
  const halt = (ev) => { ev.stopPropagation(); ev.preventDefault(); };
  function maushoeren() {
    const auf = (t, f) => el.addEventListener(t, (ev) => { if (an && ev.target === st.canvas) f(ev); }, true);
    let ab = null, sperr = false;
    auf('pointerdown', (ev) => {
      ab = null; sperr = false; if (ev.button || st.space || ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.altKey) return;
      const [mx, my] = ort(ev), k = beiKnoten(mx, my), v = beiVia(mx, my), s = !k && v < 0 && mod === 'wahl' ? beiKante(mx, my) : null;
      ab = [mx, my];
      if (k) zieh = {k: k.id}; else if (v >= 0) zieh = {s: wahl.s, via: v}; else if (s && wahl && wahl.s === s.id) zieh = {s: s.id, neu: true}; else return;
      zieh.start = [mx, my]; sperr = true; st.canvas.setPointerCapture(ev.pointerId); ev.stopPropagation();
    });
    auf('mousedown', (ev) => { if (sperr) halt(ev); });
    auf('touchstart', (ev) => { if (sperr) halt(ev); });
    auf('dblclick', (ev) => { halt(ev); });
    auf('pointermove', (ev) => {
      const [mx, my] = maus = ort(ev);
      if (zieh) {
        ev.stopPropagation(); if (!zieh.los && Math.hypot(mx - zieh.start[0], my - zieh.start[1]) < 4) return;
        const [x, y] = st.toWorld(mx, my).map(Math.round);
        if (!zieh.los) { zieh.los = true; merk(); if (zieh.neu) { const s = kante(zieh.s); s.via = s.via || []; zieh.via = stelle(s, ...st.toWorld(...zieh.start)); s.via.splice(zieh.via, 0, [x, y]); } }
        if (zieh.k) { const k = knoten(zieh.k); k.x = x; k.y = y; wahl = {k: k.id}; } else { kante(zieh.s).via[zieh.via] = [x, y]; wahl = {s: zieh.s, via: zieh.via}; }
        rechne(); st.request(); return;
      }
      if (ev.buttons) return;
      const ziel = beiKnoten(mx, my) || beiVia(mx, my) >= 0 || beiKante(mx, my); st.canvas.style.cursor = mod !== 'wahl' ? 'crosshair' : ziel ? 'pointer' : '';
      if (mod !== 'wahl' || ziel) { ev.stopPropagation(); if (st.hideTip) st.hideTip(); }
      if (von) st.request();
    });
    const ende = (ev) => {
      if (!zieh) return; ev.stopPropagation(); const z = zieh; zieh = null;
      if (z.los) { if (z.k) { const k = knoten(z.k), h = k.zf ? k.z : hoehe(k.x, k.y); k.z = h; } ab = null; neu(); }
    };
    auf('pointerup', ende); auf('pointercancel', ende);
    auf('click', (ev) => {
      if (st.space || ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.altKey) return;
      ev.stopPropagation(); const [mx, my] = ort(ev); if (!ab || Math.hypot(mx - ab[0], my - ab[1]) > 5) return;
      if (mod !== 'wahl') { setze(mx, my); return; }
      const k = beiKnoten(mx, my), v = beiVia(mx, my), s = k || v >= 0 ? null : beiKante(mx, my);
      wahl = k ? {k: k.id} : v >= 0 ? {s: wahl.s, via: v} : s ? {s: s.id} : null; panel(); st.request();
    });
  }
  // Tasten vor denen der Karte (area.js), aber nur bei offenem Planer
  window.addEventListener('keydown', (ev) => {
    const sec = document.getElementById('karte');
    if (!an || !sec || sec.hidden || document.querySelector('dialog[open], .gw-sx-in')) return;
    if (ev.target.closest && ev.target.closest('input:not([type=checkbox]), textarea, select, [contenteditable="true"]')) return;
    const k = ev.key.toLowerCase(); let da = true;
    if ((ev.ctrlKey || ev.metaKey) && !ev.shiftKey && !ev.altKey && k === 'z') undo();
    else if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
    else if (k === 'escape') { if (von) { von = null; st.request(); } else if (mod !== 'wahl') { mod = 'wahl'; panel(); } else if (wahl) { wahl = null; panel(); st.request(); } else zeige(false); }
    else if ((k === 'delete' || k === 'backspace') && wahl) loesche(); else da = false;
    if (da) { ev.preventDefault(); ev.stopImmediatePropagation(); }
  }, true);

  // ---------- Bedienfeld ----------
  const NS = 'http://www.w3.org/2000/svg', svgE = (t, a) => { const e = document.createElementNS(NS, t); Object.entries(a).forEach(([k, v]) => e.setAttribute(k, v)); return e; };
  function bild(T) {
    const xs = [], ys = []; T.g.forEach((g) => g.p.forEach((p) => { xs.push(p[0]); ys.push(p[1]); })); T.b.forEach((b) => { [-1, 1].forEach((s) => { const h = Math.abs(Math.sin(b.h * Math.PI / 180)) > 0.5; xs.push(b.x + s * (h ? 17 : 0)); ys.push(b.y + s * (h ? 0 : 17)); }); });
    const x0 = Math.min(...xs) - 8, y0 = Math.min(...ys) - 8, w = Math.max(...xs) + 8 - x0, h = Math.max(...ys) + 8 - y0, s = svgE('svg', {viewBox: [x0, y0, w, h].join(' '), 'aria-hidden': 'true', class: 'gw-gl-bild'}), d = Math.max(w / 150, h / 60);
    T.b.forEach((b) => s.append(svgE('rect', {x: b.x - b.n * 8, y: b.y - 17, width: b.n * 16, height: 34, transform: 'rotate(' + b.h + ' ' + b.x + ' ' + b.y + ')', class: 'steig'})));
    s.append(svgE('path', {d: T.g.map((g) => 'M' + g.p.map((p) => p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join('L')).join(''), 'stroke-width': (1.3 * d).toFixed(2)}));
    return s;
  }
  const feld = (t, e) => { const l = mk('label', 'gw-gl-feld'); l.append(mk('span', null, t), e); return l; };
  const auswahl = (opts, v, f, t) => { const s = mk('select', 'dash-select'); s.setAttribute('aria-label', t); opts.forEach(([a, b]) => s.append(new Option(b, a))); s.value = String(v); s.addEventListener('change', () => f(s.value)); return s; };
  const nummer = (v, a, b, f, t) => { const i = mk('input'); i.type = 'number'; i.min = a; i.max = b; i.value = v == null ? '' : v; i.setAttribute('aria-label', t); i.addEventListener('change', () => f(i.value === '' ? null : Math.round(zahl(i.value, a, b, a)))); return i; };
  const seg = (opts, v, f, t) => { const d = mk('div', 'gw-gl-seg'); d.setAttribute('role', 'group'); d.setAttribute('aria-label', t); opts.forEach(([a, b, tip]) => { const x = btn('gw-btn', b, () => f(a), tip); x.dataset.v = a; x.setAttribute('aria-pressed', String(a === v)); d.append(x); }); return d; };
  // Ausschnitt so wählen, dass nichts hinter dem Bedienfeld oder den Ebenen liegt
  const passe = (x0, x1, y0, y1) => {
    if (!st || !st.W) return;
    const quer = st.W < 700, li = quer ? 0 : 346, re = quer ? 0 : st.W - st.rightEdge(300), un = quer ? st.H * 0.46 + 8 : 0, ob = 48;
    const b = Math.max(160, st.W - li - re), h = Math.max(120, st.H - ob - un), m = Math.min(b / (x1 - x0), h / (y1 - y0)), X = (x0 + x1) / 2 - (li + b / 2) / m, Y = (y0 + y1) / 2 - (ob + h / 2) / m;
    st.fit([X, X + st.W / m, Y, Y + st.H / m], 1, false, true);
  };
  const zeigeOrt = (id, e) => { const k = id && knoten(id), n = N.e.find((x) => x.s.id === e), o = k || (n && n.bei(n.len / 2)); if (!o) return; wahl = k ? {k: k.id} : {s: e}; const r = k ? Math.max(260, (N.n.get(k.id).r || 0) * 1.3) : Math.max(260, n.len * 0.6); passe(o.x - r, o.x + r, o.y - r, o.y + r); panel(); };

  function vorschlagsliste() {
    const p = P(), halte = p.k.filter((k) => TYP[k.typ].art === 's'), box = mk('section', 'gw-gl-teil'); box.append(mk('h4', null, 'Vorschläge'));
    if (halte.length < 2) { box.append(mk('p', 'note', 'Setze Start und Ziel auf die Karte, dazu alle Stationen. Danach stehen hier fertige Vorschläge.')); return box; }
    box.append(feld('Verlauf', auswahl([['direkt', 'Direkt'], ['frei', 'Um Gebäude herum'], ['schiene', 'An Schienen entlang']], A.verlauf, (v) => { A.verlauf = v; vor = null; sichern(); panel(); }, 'Verlauf der Strecken')));
    const key = A.verlauf + p.id; if (!vor || vorKey !== key) { vor = G.vorschlaege(p, fuehren()); vorKey = key; }
    const l = mk('div', 'gw-gl-vor');
    vor.forEach((v) => {
      const b = btn('gw-gl-karte', null, () => { merk(); p.k = v.k.map((k) => Object.assign({}, k)); p.s = v.s.map((s) => Object.assign({}, s, {via: (s.via || []).map((x) => x.slice())})); wahl = null; von = null; mod = 'wahl'; const fr = G.netz(p); if (!fr.warn.length) toast(v.name + ' übernommen.'); neu(); }, v.t + ' Ersetzt die Strecken im Plan, Strg+Z nimmt es zurück.'), h = v.warn.filter((w) => w.hart).length;
      b.dataset.key = v.key; b.append(mk('b', null, v.name), mk('span', null, km(v.sum.len) + ' Gleis · ' + v.sum.weichen + ' Weichen · ' + (v.sum.p + v.sum.b) + ' Signale'));
      if (h) { const w = mk('span', 'bad', h + (h === 1 ? ' Problem' : ' Probleme')); w.title = v.warn.filter((x) => x.hart).map((x) => x.t).join('\n'); b.append(w); }
      l.append(b);
    });
    box.append(l); return box;
  }
  function knotenteil(k) {
    const box = mk('section', 'gw-gl-teil gw-gl-wahl'), n = N.n.get(k.id), t = TYP[n.typ], p = P(), kopf = mk('div', 'gw-gl-zeile');
    const i = mk('input'); i.type = 'text'; i.maxLength = 60; i.value = k.name || ''; i.placeholder = t.name; i.setAttribute('aria-label', 'Name'); i.addEventListener('change', () => aendern(() => { k.name = i.value.trim(); }));
    kopf.append(i, btn('gw-btn', 'Löschen', loesche, 'Punkt löschen (Entf)')); box.append(kopf);
    const L = Object.entries(TYP).filter(([, x]) => n.grad >= x.grad[0] && n.grad <= x.grad[1] && !!x.einbahn === !!(t.einbahn && t.art === 's') || x === t), g = mk('div', 'gw-gl-typen'); g.setAttribute('role', 'group'); g.setAttribute('aria-label', 'Art');
    L.forEach(([id, x]) => { const b = btn('gw-gl-typ', null, () => aendern(() => { k.typ = id; delete k.K; delete k.W; }), x.t); b.dataset.typ = id; b.setAttribute('aria-pressed', String(id === n.typ)); const T = G.vorlage(id, p, {grad: n.grad}); if (T) b.append(bild(T)); b.append(mk('span', null, x.name)); g.append(b); });
    box.append(mk('p', 'note', t.t), g);
    const z = mk('div', 'gw-gl-zeile');
    if (t.K && n.typ !== 'pendel') z.append(feld('Bahnsteige', nummer(k.K == null ? t.K : k.K, 1, 3, (v) => aendern(() => { k.K = v || 1; }), 'Bahnsteige')));
    if (['schleife', 'warte', 'durch', 'gross', 'stich', 'ringhalt'].includes(n.typ)) z.append(feld('Wartegleise', nummer(k.W == null ? t.W : k.W, 0, 3, (v) => aendern(() => { k.W = v || 0; }), 'Wartegleise')));
    z.append(feld('Höhe (m)', nummer(k.z, -500, 3000, (v) => aendern(() => { k.z = v; if (v == null) delete k.zf; else k.zf = 1; }), 'Höhe in Metern')));
    box.append(z);
    if (t.f) {
      const d = mk('div', 'gw-gl-zeile'), um = (w) => aendern(() => { k.rot = G.norm(Math.round(n.rot + w)); });
      d.append(mk('span', 'note', 'Drehen'), btn('gw-btn', '−15°', () => um(-15), 'Gegen den Uhrzeigersinn'), btn('gw-btn', '+15°', () => um(15), 'Im Uhrzeigersinn'));
      if (n.typ === 'stich') d.append(btn('gw-btn', 'Andere Seite', () => aendern(() => { if (k.rot != null) k.rot = G.norm(k.rot + 180); else if (k.flip) delete k.flip; else k.flip = 1; }), 'Bahnhof auf die andere Seite der Strecke legen'));
      if (k.rot != null) d.append(btn('gw-btn', 'Automatisch', () => aendern(() => { delete k.rot; }), 'Wieder nach den Strecken ausrichten'));
      box.append(d);
    }
    if (darf(k)) box.append(btn('gw-btn', 'Von hier weiterbauen', () => { mod = 'station'; von = k.id; panel(); st.request(); }));
    return box;
  }
  function kantenteil(s) {
    const box = mk('section', 'gw-gl-teil gw-gl-wahl'), n = N.e.find((x) => x.s.id === s.id), kopf = mk('div', 'gw-gl-zeile');
    kopf.append(mk('b', null, name(knoten(s.a)) + ' – ' + name(knoten(s.b))), btn('gw-btn', 'Löschen', loesche, wahl.via != null ? 'Zwischenpunkt löschen (Entf)' : 'Strecke löschen (Entf)')); box.append(kopf);
    if (n) box.append(mk('p', 'note', km(n.len) + (n.st == null ? '' : ' · ' + fmt(n.st * 100, 1) + ' % Steigung')));
    box.append(seg(Object.entries(ART).map(([a, x]) => [a, x.name, x.t]), s.art, (v) => aendern(() => { s.art = v; delete s.aus; delete s.ueb; }), 'Art der Strecke'));
    const z = mk('div', 'gw-gl-zeile');
    if (s.art === 'eins') z.append(feld('Ausweichen', nummer(s.aus == null ? (n && n.aus) || 0 : s.aus, 0, 20, (v) => aendern(() => { s.aus = v || 0; }), 'Ausweichen')));
    if (s.art === 'zwei') z.append(feld('Überholgleise je Richtung', nummer(s.ueb || 0, 0, 10, (v) => aendern(() => { s.ueb = v || 0; }), 'Überholgleise je Richtung')));
    if (s.art === 'einbahn') z.append(btn('gw-btn', 'Richtung drehen', () => aendern(() => { [s.a, s.b] = [s.b, s.a]; s.via = (s.via || []).slice().reverse(); })));
    if ((s.via || []).length) z.append(btn('gw-btn', 'Gerade ziehen', () => { wahl = {s: s.id}; aendern(() => { s.via = []; }); }, 'Alle Zwischenpunkte entfernen'));
    if (z.childNodes.length) box.append(z);
    box.append(mk('p', 'note', 'Strecke ziehen biegt sie.'));
    return box;
  }
  function summe() {
    const s = N.sum, box = mk('section', 'gw-gl-teil'); if (!N.g.length) return box;
    box.append(mk('h4', null, 'Material'));
    const l = mk('div', 'gw-gl-zahlen'), z = (v, t, tip) => { const d = mk('span'); d.append(mk('b', null, v), document.createTextNode(' ' + t)); if (tip) d.title = tip; l.append(d); };
    z(fmt(s.stueck), 'Schienen', km(s.len) + ' Gleis in Stücken von höchstens ' + G.M.STUECK + ' m'); z(km(s.len), 'Gleis'); z(fmt(s.weichen), 'Weichen'); z(fmt(s.b), 'Blocksignale'); z(fmt(s.p), 'Pfadsignale'); z(fmt(s.bahnhof), s.bahnhof === 1 ? 'Bahnhof' : 'Bahnhöfe'); z(fmt(s.plattform), 'Frachtplattformen'); if (s.leer) z(fmt(s.leer), s.leer === 1 ? 'leere Plattform' : 'leere Plattformen', 'Platz für die weiteren Loks eines Zugs'); if (s.steil) z(fmt(s.steil * 100, 1) + ' %', 'größte Steigung', 'Gleichmäßig zwischen den Höhen der Punkte gerechnet, höchstens ' + G.M.STEIL * 100 + ' %');
    box.append(l);
    const ohne = P().k.filter((k) => k.z == null).length; if (ohne) box.append(mk('p', 'note', 'Höhe unbekannt bei ' + ohne + (ohne === 1 ? ' Punkt' : ' Punkten') + ': Steigung dort nicht geprüft. Die Höhe lässt sich am Punkt eintragen.'));
    const w = dash.data('wiki'), W = w.status === 'ok' && w.data[0], c = new Map();
    if (W && s.bahnhof) { [['Desc_TrainStation_C', s.bahnhof], ['Desc_TrainDockingStation_C', s.plattform], ['Desc_TrainPlatformEmpty_C', s.leer]].forEach(([id, n]) => { const b = W.buildings.find((x) => x.id === id); ((n && b && b.cost) || []).forEach(([i, m]) => c.set(i, (c.get(i) || 0) + m * n)); });
      const nm = new Map(W.items.map((x) => [x.id, x.name])); if (c.size) box.append(mk('p', 'note', 'Bahnhöfe und Plattformen: ' + [...c].map(([i, m]) => fmt(m) + ' ' + (nm.get(i) || i)).join(', '))); }
    return box;
  }
  let fokus = null;
  function panel() {
    if (!pan) return;
    knopf.setAttribute('aria-pressed', String(an)); pan.hidden = !an; el.classList.toggle('gw-gl-an', an); if (!an) return;
    const p = P(), oben = pan.scrollTop, akt = pan.contains(document.activeElement) ? document.activeElement.getAttribute('aria-label') || document.activeElement.textContent : null;
    const kopf = mk('div', 'gw-gl-kopf'); kopf.append(mk('h3', null, 'Schienenplaner'), gwInfo('Station oder Punkt wählen und auf die Karte klicken: Jeder Klick verlängert die Strecke, Esc beendet sie. Klick auf eine Strecke setzt dort eine Kreuzung oder Station. Punkte lassen sich ziehen, eine ausgewählte Strecke lässt sich biegen. '
      + 'Es ist eine Bauvorlage: Im Spiel baut die App nichts. Gelände, Wasser und Klippen kennt sie nicht, prüft den Verlauf also vor Ort. Die Signale folgen der Regel: Pfadsignal vor Weichen, Blocksignal dahinter.', 'Anleitung'), btn('gw-gl-zu', '✕', () => zeige(false), 'Schließen'));
    kopf.querySelector('.gw-gl-zu').setAttribute('aria-label', 'Schienenplaner schließen');
    const pl = mk('div', 'gw-gl-zeile'), nm = mk('input'); nm.type = 'text'; nm.maxLength = 60; nm.value = p.name; nm.setAttribute('aria-label', 'Name des Plans'); nm.addEventListener('change', () => { p.name = nm.value.trim() || p.name; neu(); });
    if (A.plaene.length > 1) pl.append(auswahl(A.plaene.map((x) => [x.id, x.name]), p.id, (v) => { A.cur = v; wahl = von = null; zurueck = []; neu(); blick(); }, 'Plan')); 
    pl.append(nm, btn('gw-btn', 'Neu', () => { if (A.plaene.length >= MAXP) { toast('Höchstens ' + MAXP + ' Pläne.'); return; } const n = leer('Strecke ' + (A.plaene.length + 1)); n.seite = p.seite; n.loks = p.loks; n.wagen = p.wagen; A.plaene.push(n); A.cur = n.id; wahl = von = null; zurueck = []; mod = 'station'; neu(); }, 'Neuer Plan'));
    const weg = btn('gw-btn', 'Plan löschen', () => { if (weg.dataset.sicher || !p.k.length) { A.plaene = A.plaene.filter((x) => x !== p); if (!A.plaene.length) A.plaene.push(leer('Strecke 1')); A.cur = A.plaene[0].id; wahl = von = null; zurueck = []; neu(); } else { weg.dataset.sicher = '1'; weg.textContent = 'Wirklich löschen?'; } });
    const wz = mk('div', 'gw-gl-zeile'); wz.append(seg([['wahl', 'Bearbeiten', 'Auswählen, ziehen, biegen'], ['station', 'Station', 'Stationen setzen und verbinden'], ['punkt', 'Punkt', 'Streckenpunkte und Kreuzungen setzen']], mod, (v) => { mod = v; von = v !== 'wahl' && wahl && wahl.k && darf(knoten(wahl.k)) ? wahl.k : null; panel(); st.request(); }, 'Werkzeug'));
    const zr = btn('gw-btn', 'Rückgängig', undo, 'Letzte Änderung zurücknehmen (Strg+Z)'); zr.disabled = !zurueck.length; wz.append(zr);
    const zug = mk('div', 'gw-gl-zeile'); zug.append(seg([['r', 'Rechtsverkehr'], ['l', 'Linksverkehr']], p.seite, (v) => aendern(() => { p.seite = v; }), 'Verkehr'), feld('Loks', nummer(p.loks, 1, 4, (v) => aendern(() => { p.loks = v || 1; }), 'Loks je Zug')), feld('Wagen', nummer(p.wagen, 1, 12, (v) => aendern(() => { p.wagen = v || 1; }), 'Wagen je Zug')));
    const teile = [kopf, pl, wz, zug], k = wahl && wahl.k && knoten(wahl.k), s = wahl && wahl.s && kante(wahl.s);
    if (k) teile.push(knotenteil(k)); else if (s) teile.push(kantenteil(s)); else if (wahl) wahl = null;
    if (N.warn.length) { const b = mk('section', 'gw-gl-teil gw-gl-warn'); b.append(mk('h4', null, 'Prüfen')); N.warn.slice().sort((a, c) => (c.hart ? 1 : 0) - (a.hart ? 1 : 0)).slice(0, 12).forEach((w) => b.append(btn(w.hart ? 'bad' : '', w.t, () => zeigeOrt(w.id, w.e), 'Auf der Karte zeigen'))); teile.push(b); }
    else if (N.e.length) teile.push(mk('p', 'gw-gl-ok', 'Alle Stationen sind verbunden, jeder Zug kommt wieder zurück.'));
    teile.push(vorschlagsliste(), summe());
    const leg = mk('div', 'gw-gl-leg'); [['bk', 'Blocksignal'], ['pf', 'Pfadsignal'], ['bs', 'Bahnhof']].forEach(([c, t]) => { const x = mk('span'); x.append(mk('i', c), document.createTextNode(t)); leg.append(x); });
    const fuss = mk('div', 'gw-gl-zeile'); fuss.append(weg); teile.push(leg, fuss);
    pan.replaceChildren(...teile); pan.scrollTop = oben;
    if (akt) { const f = [...pan.querySelectorAll('button, input, select')].find((x) => (x.getAttribute('aria-label') || x.textContent) === akt); if (f) f.focus({preventScroll: true}); }
  }
  const blick = () => { const k = P().k; if (!k.length || !st || !st.W) return; const xs = k.map((q) => q.x), ys = k.map((q) => q.y), r = 300; passe(Math.min(...xs) - r, Math.max(...xs) + r, Math.min(...ys) - r, Math.max(...ys) + r); };
  function zeige(ja) {
    an = ja == null ? !an : !!ja; zieh = null; von = null; wahl = null; mod = an && !P().k.length ? 'station' : 'wahl';
    if (an) { rechne(); if (window.gwArea && gwArea.setTool) gwArea.setTool('pan'); } if (st) st.canvas.style.cursor = '';
    panel(); if (an) blick(); else if (knopf) knopf.focus(); if (st) st.request();
  }
  function attach(e, s) {
    el = e; st = s; const bar = el.querySelector('.gw-mtools'), g = mk('div', 'seg');
    knopf = btn('gw-gl-knopf', null, () => zeige(), 'Schienen, Stationen und Kreuzungen planen'); const i = svgE('svg', {viewBox: '0 0 16 16', 'aria-hidden': 'true'}); i.append(svgE('path', {d: 'M5 1.500 3 14.500M11 1.500l2 13M4.600 4.500h6.800M4.200 8h7.600M3.700 11.500h8.600', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.500', 'stroke-linecap': 'round'}));
    knopf.append(i, mk('span', 'tl', 'Schienen')); knopf.setAttribute('aria-pressed', 'false'); g.append(knopf); if (bar) bar.append(g);
    pan = mk('div', 'gw-gl'); pan.hidden = true; pan.setAttribute('role', 'region'); pan.setAttribute('aria-label', 'Schienenplaner'); el.append(pan);
    maushoeren(); if (an) { rechne(); panel(); }
  }
  window.gwSchienen = {attach, draw: zeichne, zeige, offen: () => an, plan: () => JSON.parse(JSON.stringify(P())), netz: () => N, setzen: (o) => { merk(); const i = A.plaene.indexOf(P()), n = sauber(o); n.id = A.plaene[i].id; A.plaene[i] = n; wahl = von = null; neu(); }, blick};
})();
