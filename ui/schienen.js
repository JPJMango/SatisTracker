// Schienenplaner, Rechenkern ohne Oberfläche: Vorlagen für Stationen und Kreuzungen, Strecken, Signale, Prüfung, Vorschläge.
// Maße in Metern, y zeigt wie auf der Karte nach unten, Winkel in Grad (0 = Osten, im Uhrzeigersinn).
// Vorlagen sind für Rechtsverkehr gebaut, Linksverkehr spiegelt sie. Signale: Pfadsignal vor Weichen, Blocksignal dahinter,
// und immer dort, wo zwei Schienenstücke aneinanderstoßen.
(function (root) {
  const D = Math.PI / 180, {cos, sin, abs, max, min, hypot, sqrt, ceil, atan2, acos, PI} = Math;
  // Plattform und Wagen je 16 m, Doppelgleis 8 m und 37 % Steigung sind an echten Spielständen gemessen
  const M = {WAGEN: 16, GLEIS: 8, BREIT: 34, NEBEN: 24, STEIG: 40, RMIN: 17, R: 24, RW: 48, STUECK: 96, STEIL: 0.37, LUFT: 8};
  const norm = (a) => ((a % 360) + 540) % 360 - 180;
  const dir = (a, b) => atan2(b[1] - a[1], b[0] - a[0]) / D;

  // ---------- Gleisstück als Folge von Geraden und Bögen ----------
  const sLen = (d, r) => (abs(d) >= 2 * r ? 2 * r : 2 * r * sin(acos(1 - abs(d) / (2 * r))));
  function weg(x, y, h) {
    const p = [[x, y]]; h = h || 0;
    const W = {
      p,
      l(d) { if (d > 1e-6) { x += cos(h * D) * d; y += sin(h * D) * d; p.push([x, y]); } return W; },
      a(g, r) {
        const n = max(1, ceil(abs(g) / 7.5)), s = g > 0 ? 1 : -1, cx = x - s * r * sin(h * D), cy = y + s * r * cos(h * D), h0 = h;
        for (let i = 1; i <= n; i++) { h = h0 + g * i / n; x = cx + s * r * sin(h * D); y = cy - s * r * cos(h * D); p.push([x, y]); }
        return W;
      },
      // S-Kurve: d Meter nach rechts (+) oder links (−) versetzen
      s(d, r) {
        if (abs(d) < 1e-6) return W;
        const g = d > 0 ? 1 : -1, w = abs(d) >= 2 * r ? 90 : acos(1 - abs(d) / (2 * r)) / D;
        W.a(g * w, r);
        if (abs(d) > 2 * r) W.l(abs(d) - 2 * r);
        return W.a(-g * w, r);
      },
      bis(X) { return W.l((X - x) * cos(h * D)); }
    };
    return W;
  }

  // ---------- Vorlage: Gleise g, Signale s, Bahnsteige b, Anschlüsse o ----------
  const leer = () => ({g: [], s: [], b: [], o: []});
  const gl = (T, w, beide) => T.g.push({p: w.p || w, e: !beide});
  const sig = (T, x, y, h, t) => T.s.push({x, y, h, t});
  const dreh = (T, a, dx, dy) => {
    const c = cos(a * D), s = sin(a * D), f = (x, y) => [c * x - s * y + dx, s * x + c * y + dy], q = (o) => { const [x, y] = f(o.x, o.y); return Object.assign({}, o, {x, y, h: norm(o.h + a)}); };
    return {g: T.g.map((g) => ({p: g.p.map(([x, y]) => f(x, y)), e: g.e})), s: T.s.map(q), b: T.b.map(q), o: T.o.map(q)};
  };
  const spiegel = (T) => ({g: T.g.map((g) => ({p: g.p.map(([x, y]) => [x, -y]), e: g.e})), s: T.s.map((o) => Object.assign({}, o, {y: -o.y, h: norm(-o.h)})), b: T.b.map((o) => Object.assign({}, o, {y: -o.y, h: norm(-o.h)})), o: T.o.map((o) => Object.assign({}, o, {y: -o.y, h: norm(-o.h)}))});
  const dazu = (A, B) => { A.g.push(...B.g); A.s.push(...B.s); A.b.push(...B.b); return A; };
  // Weichenfächer: von (x, y) auf die Gleise y + dys, alle enden bei derselben Stelle; und zurück
  const auf = (T, x, y, dys) => { const xe = x + max(12, ...dys.map((d) => sLen(d, M.RW))); dys.forEach((d) => gl(T, weg(x, y).s(d, M.RW).bis(xe))); return xe; };
  const zu = (T, x, y, dys) => { const xe = x + max(12, ...dys.map((d) => sLen(d, M.RW))); dys.forEach((d) => gl(T, weg(x, y + d).bis(xe - sLen(d, M.RW)).s(-d, M.RW))); return xe; };
  // Parallele Gleise von x bis x + len, vorne Blocksignal, hinten Pfadsignal; n = Plattformen (0: nur Gleis)
  const gleise = (T, x, y, dys, len, n) => {
    dys.forEach((d) => {
      gl(T, weg(x, y + d).l(len)); sig(T, x, y + d, 0, 'b'); sig(T, x + len, y + d, 0, 'p');
      if (n) T.b.push({x: x + len - n * 8, y: y + d, h: 0, n});
    });
    return x + len;
  };
  const reihe = (n, von, um) => Array.from({length: n}, (_, i) => von + um * i);
  const klemm = (v, a, b, d) => { v = Math.round(Number(v)); return isFinite(v) ? max(a, min(b, v)) : d; };

  // Halt an der durchgehenden Strecke, eine Fahrtrichtung (Osten) ab (x, Y): Hauptgleis frei, daneben Wartegleise und Bahnsteige. Gibt das Ende zurück.
  function halt(T, x, Y, K, W, n) {
    const L = n * M.WAGEN + M.LUFT, N = M.NEBEN, x0 = x;
    let xa, xb, xe;
    if (W || K > 2) {
      const xq = auf(T, x, Y, [N]);
      let q = xq;
      if (W) { const w = reihe(W, 0, 8); q = zu(T, gleise(T, auf(T, q, Y + N, w), Y + N, w, L, 0), Y + N, w); }
      const s = reihe(K, 0, M.STEIG), qa = auf(T, q, Y + N, s), qe = zu(T, gleise(T, qa, Y + N, s, L, n), Y + N, s);
      xa = xq; xb = qe; xe = zu(T, qe, Y, [N]);
    } else {
      const s = reihe(K, N, M.STEIG);
      xa = auf(T, x, Y, s); xb = gleise(T, xa, Y, s, L, n); xe = zu(T, xb, Y, s);
    }
    gl(T, weg(x0, Y).bis(xa)); gl(T, weg(xa, Y).bis(xb)); gl(T, weg(xb, Y).bis(xe));
    sig(T, xa, Y, 0, 'b'); sig(T, xb, Y, 0, 'p');
    return xe;
  }
  const haltLen = (K, W, n) => halt(leer(), 0, 0, K, W, n);

  // Durchgangsbahnhof mit Wendebogen an beiden Enden (mit Wartegleisen: Großbahnhof)
  function durch(o) {
    const T = leer(), g = M.GLEIS / 2, Y = M.R, w = sLen(Y - g, M.RW), X = w + M.R + 12 + haltLen(o.K, o.W, o.n) / 2, xL = -X + w + M.R;
    gl(T, weg(-X, g).s(Y - g, M.RW).bis(xL)); gl(T, weg(xL, Y).l(12));
    const xe = halt(T, xL + 12, Y, o.K, o.W, o.n);
    gl(T, weg(xe, Y).l(12)); gl(T, weg(-xL, Y).a(-180, M.R)); gl(T, weg(-xL, Y).l(M.R).s(g - Y, M.RW));
    sig(T, -X, g, 0, 'p'); sig(T, X, g, 0, 'b');
    dazu(T, dreh(T, 180, 0, 0));
    T.o = [{x: X, y: 0, h: 0, n: 2}, {x: -X, y: 0, h: 180, n: 2}];
    return T;
  }
  // Endbahnhof als Schleife: hinein, laden, über den Bogen zurück. K = 0: reine Wendeschleife
  function schleife(o) {
    const T = leer(), g = M.GLEIS / 2, Y = M.R, L = o.n * M.WAGEN + M.LUFT;
    let x = sLen(Y - g, M.RW);
    gl(T, weg(0, g).s(Y - g, M.RW));
    const x1 = x;
    if (o.W) { const w = reihe(o.W, 0, 8); x = zu(T, gleise(T, auf(T, x, Y, w), Y, w, L, 0), Y, w); }
    if (o.K) { const s = reihe(o.K, 0, M.STEIG); x = zu(T, gleise(T, auf(T, x, Y, s), Y, s, L, o.n), Y, s); sig(T, x, Y, 0, 'b'); }
    gl(T, weg(x, Y).a(-180, M.R).l(x - x1).s(g - Y, M.RW));
    sig(T, 0, g, 0, o.K ? 'p' : 'b'); sig(T, 0, -g, 180, 'b');
    T.o = [{x: 0, y: 0, h: 180, n: 2}];
    return T;
  }
  function kopf(o) {
    const T = leer(), g = M.GLEIS / 2, L = o.n * M.WAGEN + M.LUFT, ys = reihe(o.K, -(o.K - 1) * M.STEIG / 2, M.STEIG);
    const xa = max(12, ...ys.map((y) => sLen(abs(y) + g, M.RW)));
    ys.forEach((y) => {
      gl(T, weg(0, g).s(y - g, M.RW).bis(xa)); gl(T, weg(xa, y, 180).bis(sLen(y + g, M.RW)).s(y + g, M.RW));
      gl(T, weg(xa, y).l(L), true); sig(T, xa, y, 0, 'b'); sig(T, xa, y, 180, 'p');
      T.b.push({x: xa + L - o.n * 8, y, h: 0, n: o.n});
    });
    sig(T, 0, g, 0, 'p'); sig(T, 0, -g, 180, 'b');
    T.o = [{x: 0, y: 0, h: 180, n: 2}];
    return T;
  }
  // Ein Gleis, ein Zug: ohne Weichen und Signale
  function pendel(o) {
    const T = leer(), L = o.n * M.WAGEN + M.LUFT;
    gl(T, weg(0, 0).l(L), true); T.b.push({x: L - o.n * 8, y: 0, h: 0, n: o.n});
    T.o = [{x: 0, y: 0, h: 180, n: 1}];
    return T;
  }
  function ringhalt(o) {
    const T = leer(), X = haltLen(o.K, o.W, o.n) / 2;
    halt(T, -X, 0, o.K, o.W, o.n); sig(T, -X, 0, 0, 'p'); sig(T, X, 0, 0, 'b');
    T.o = [{x: X, y: 0, h: 0, n: 1}, {x: -X, y: 0, h: 180, n: 1}];
    return T;
  }
  // Kreuzung mit rechten Winkeln, arme = Winkel der benutzten Seiten (3 oder 4)
  function kreuz(o) {
    const T = leer(), g = M.GLEIS / 2, r0 = M.R + g;
    o.arme.forEach((w) => {
      const c = cos(w * D), s = sin(w * D), h = w + 180, x = c * r0 + s * g, y = s * r0 - c * g;
      sig(T, x, y, norm(h), 'p'); sig(T, c * r0 - s * g, s * r0 + c * g, norm(w), 'b');
      o.arme.forEach((v) => {
        if (v === w) return;
        const t = norm(v - h), W = weg(x, y, h);
        gl(T, abs(t) < 1 ? W.l(2 * r0) : t > 0 ? W.a(90, M.R) : W.a(-90, r0 + g));
      });
      T.o.push({x: c * r0, y: s * r0, h: norm(w), n: 2});
    });
    return T;
  }
  function kreisel(o) {
    const T = leer(), g = M.GLEIS / 2, R = M.R, xe = sqrt(4 * R * R - (g + R) * (g + R)), b = atan2(g + R, xe) / D, st = [];
    o.arme.forEach((w) => {
      const A = dreh({g: [{p: weg(xe, -g, 180).a(90 - b, R).p, e: true}, {p: weg(R * cos(b * D), R * sin(b * D), b - 90).a(90 - b, R).p, e: true}],
        s: [{x: xe, y: -g, h: 180, t: 'p'}, {x: xe, y: g, h: 0, t: 'b'}], b: [], o: [{x: xe, y: 0, h: 0, n: 2}]}, w, 0, 0);
      dazu(T, A); T.o.push(...A.o); st.push(((w - b) % 360 + 360) % 360, ((w + b) % 360 + 360) % 360);
    });
    st.sort((p, q) => q - p);
    st.forEach((f, i) => { const z = i + 1 < st.length ? st[i + 1] : st[0] - 360; gl(T, weg(R * cos(f * D), R * sin(f * D), f - 90).a(z - f, R)); });
    return T;
  }
  // Bahnhof zwischen Wendekreiseln; am Streckenende genügt der hintere
  function kreiselhalt(o) {
    const T = leer(), g = M.GLEIS / 2, X = haltLen(o.K, 0, o.n) / 2, xe = kreisel({arme: [0]}).o[0].x, zug = o.n * M.WAGEN + M.LUFT;
    halt(T, -X, g, o.K, 0, o.n); sig(T, -X, g, 0, 'p'); sig(T, X, g, 0, 'b');
    dazu(T, dreh(T, 180, 0, 0));
    const seite = (s, arme) => { gl(T, weg(s * X, s * g, s > 0 ? 0 : 180).l(zug)); gl(T, weg(s * (X + zug), -s * g, s > 0 ? 180 : 0).l(zug)); const k = dreh(kreisel({arme}), 0, s * (X + zug + xe), 0); dazu(T, k); return k.o; };
    const re = seite(1, o.grad > 1 ? [0, 180] : [180]);
    if (o.grad > 1) { const li = seite(-1, [0, 180]); T.o = [re[0], li[1]]; } else T.o = [{x: -X, y: 0, h: 180, n: 2}];
    return T;
  }
  // Bahnhof neben der Strecke: Abzweig, Stichgleis (ein Zug passt dazwischen), Schleife
  function stich(o) {
    const T = kreuz({arme: [0, 180, 90]}), g = M.GLEIS / 2, r0 = M.R + g, zug = o.n * M.WAGEN + M.LUFT;
    gl(T, weg(-g, r0, 90).l(zug)); gl(T, weg(g, r0 + zug, -90).l(zug));
    dazu(T, dreh(schleife(o), 90, 0, r0 + zug));
    T.o.length = 2;
    return T;
  }

  // art: s Station, w Weiche oder Kreuzung, p Punkt; grad: erlaubte Zahl von Strecken; um: Zug kann hier umkehren
  const TYP = {
    schleife: {name: 'Wendeschleife', art: 's', grad: [0, 1], um: true, f: schleife, K: 2, W: 0, t: 'Hinein, laden und über die Schleife zurück. Eine Lok vorne reicht.'},
    warte: {name: 'Wendeschleife mit Wartegleisen', art: 's', grad: [0, 1], um: true, f: schleife, K: 2, W: 3, t: 'Mehrere Züge warten vor den Bahnsteigen, die Strecke bleibt frei.'},
    kopf: {name: 'Kopfbahnhof', art: 's', grad: [0, 1], um: true, lok2: true, f: kopf, K: 2, W: 0, t: 'Braucht wenig Platz. Der Zug wechselt am Bahnsteig die Richtung und braucht an beiden Enden eine Lok.'},
    kreiselend: {name: 'Bahnhof mit Wendekreisel', art: 's', grad: [0, 1], um: true, f: (o) => kreiselhalt(Object.assign({}, o, {grad: 1})), K: 1, W: 0, t: 'Hinter dem Bahnhof einmal um den Kreisel und zurück.'},
    pendel: {name: 'Pendelhalt', art: 's', grad: [0, 1], um: true, lok2: true, f: pendel, K: 1, W: 0, t: 'Ein Gleis für einen Zug, der hin und her fährt. Er braucht an beiden Enden eine Lok.'},
    durch: {name: 'Durchgangsbahnhof mit Wendebogen', art: 's', grad: [2, 2], um: true, f: durch, K: 1, W: 0, t: 'Durchfahrende Züge fahren am Bahnsteig vorbei. Umkehren geht an beiden Enden.'},
    gross: {name: 'Großbahnhof', art: 's', grad: [2, 2], um: true, f: durch, K: 3, W: 3, t: 'Je Richtung Wartegleise und mehrere Bahnsteige, freie Durchfahrt und Umkehr an beiden Enden.'},
    stich: {name: 'Stichbahnhof mit Schleife', art: 's', grad: [2, 2], um: true, f: stich, K: 2, W: 0, t: 'Liegt neben der Strecke und hält sie frei. Danach geht es in beide Richtungen weiter.'},
    kreiselhalt: {name: 'Bahnhof zwischen Wendekreiseln', art: 's', grad: [2, 2], um: true, f: (o) => kreiselhalt(Object.assign({}, o, {grad: 2})), K: 1, W: 0, t: 'An jedem Ende ein Kreisel zum Umkehren.'},
    ringhalt: {name: 'Halt am Einbahn-Ring', art: 's', grad: [2, 2], einbahn: true, f: ringhalt, K: 1, W: 0, t: 'Bahnsteig neben dem Ring, andere Züge fahren vorbei.'},
    punkt: {name: 'Streckenpunkt', art: 'p', grad: [0, 2], t: 'Nur ein Punkt, durch den die Strecke läuft.'},
    wende: {name: 'Wendeschleife ohne Bahnsteig', art: 'p', grad: [0, 1], um: true, f: (o) => schleife(Object.assign({}, o, {K: 0, W: 0})), t: 'Züge drehen am Streckenende um.'},
    wendekreisel: {name: 'Wendekreisel', art: 'p', grad: [1, 2], um: true, f: kreisel, t: 'Züge können hier umkehren oder weiterfahren.'},
    kreuz: {name: 'Kreuzung', art: 'w', grad: [3, 4], f: kreuz, t: 'Rechte Winkel, jede Richtung zu jeder. Mehrere Züge gleichzeitig, wenn sich ihre Wege nicht kreuzen.'},
    kreisel: {name: 'Kreisel', art: 'w', grad: [3, 4], um: true, f: kreisel, t: 'Leicht zu bauen, Umkehren möglich, bei viel Verkehr langsamer.'}
  };
  const ART = {
    zwei: {name: 'Zweigleisig', t: 'Ein Gleis je Richtung.'},
    eins: {name: 'Eingleisig', t: 'Beide Richtungen auf einem Gleis, Züge treffen sich in den Ausweichen.'},
    vier: {name: 'Viergleisig', t: 'Innen die schnellen, außen die langsamen Züge, dazwischen Überleitungen.'},
    einbahn: {name: 'Einbahn', t: 'Ein Gleis in eine Richtung, für Ringe.'}
  };

  // ---------- Mittellinie einer Strecke: Ecken mit Bögen ausrunden ----------
  function runden(P, R) {
    const Q = P.filter((p, i) => !i || hypot(p[0] - P[i - 1][0], p[1] - P[i - 1][1]) > 0.5), out = [Q[0]];
    let eng = Infinity;
    for (let i = 1; i < Q.length - 1; i++) {
      const a = Q[i - 1], b = Q[i], c = Q[i + 1], h = dir(a, b), t = norm(dir(b, c) - h);
      if (abs(t) < 0.5) { out.push(b); continue; }
      const l1 = hypot(b[0] - a[0], b[1] - a[1]) * (i === 1 ? 1 : 0.5), l2 = hypot(c[0] - b[0], c[1] - b[1]) * (i === Q.length - 2 ? 1 : 0.5);
      const f = Math.tan(min(abs(t), 179) / 2 * D), k = min(R * f, l1, l2), r = k / f;
      eng = min(eng, r);
      out.push(...weg(b[0] - cos(h * D) * k, b[1] - sin(h * D) * k, h).a(t, r).p);
    }
    if (Q.length > 1) out.push(Q[Q.length - 1]);
    return {p: out.filter((p, i) => !i || hypot(p[0] - out[i - 1][0], p[1] - out[i - 1][1]) > 0.05), r: eng};
  }
  function linie(p) {
    const S = [0]; for (let i = 1; i < p.length; i++) S.push(S[i - 1] + hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]));
    const len = S[S.length - 1], hs = p.map((q, i) => { const a = i ? dir(p[i - 1], q) : null, b = i < p.length - 1 ? dir(q, p[i + 1]) : null; return a == null ? b : b == null ? a : a + norm(b - a) / 2; });
    const bei = (s) => {
      s = max(0, min(len, s)); let i = 1; while (i < S.length - 1 && S[i] < s) i++;
      const f = (s - S[i - 1]) / ((S[i] - S[i - 1]) || 1);
      return {x: p[i - 1][0] + (p[i][0] - p[i - 1][0]) * f, y: p[i - 1][1] + (p[i][1] - p[i - 1][1]) * f, h: hs[i - 1] + norm(hs[i] - hs[i - 1]) * f};
    };
    const neben = (s, off) => { const q = bei(s); return [q.x - sin(q.h * D) * off, q.y + cos(q.h * D) * off, q.h]; };
    return {len, bei, neben, S};
  }
  // Länge einer weichen Verschiebung um d (kleinster Radius RW)
  const vLen = (d) => sqrt(6 * abs(d) * M.RW);

  function strecke(e, A, B, zug, seite, nr) {
    const u = (o, l) => [o.x + cos(o.h * D) * l, o.y + sin(o.h * D) * l], via = e.via || [], n1 = via[0] || [B.x, B.y], n2 = via[via.length - 1] || [A.x, A.y];
    const vor = (o, n) => max(M.R * 1.5, min(150, hypot(n[0] - o.x, n[1] - o.y) * 0.3));
    const C = runden([[A.x, A.y], u(A, vor(A, n1)), ...via, u(B, vor(B, n2)), [B.x, B.y]], 90), L = linie(C.p), g = M.GLEIS / 2, out = {g: [], s: [], len: L.len, r: C.r - g - (e.art === 'vier' || e.ueb ? 8 : 0), bei: L.bei, warn: []};
    const spur = (a, b, o1, o2, rueck, beide) => {
      const n = max(1, ceil((b - a) / 12)), ss = new Set([a, b]); for (let i = 1; i < n; i++) ss.add(a + (b - a) * i / n); L.S.forEach((s) => { if (s > a + 0.5 && s < b - 0.5) ss.add(s); });
      const p = [...ss].sort((x, y) => x - y).filter((s, i, q) => s === a || s === b || (s - q[i - 1] > 2 && b - s > 2)).map((s) => { const f = (s - a) / (b - a), v = o1 + (o2 - o1) * f * f * (3 - 2 * f), q = L.neben(s, v * seite); return [q[0], q[1]]; });
      out.g.push({p: rueck ? p.reverse() : p, e: !beide, k: nr});
    };
    const si = (s, o, rueck, t) => { const q = L.neben(s, o * seite); out.s.push({x: q[0], y: q[1], h: norm(q[2] + (rueck ? 180 : 0)), t, k: nr}); };
    const block = max(240, 2 * zug), luft = zug + 8;
    // je Richtung mit eigener Laufkoordinate: v(s) rechnet für die Gegenrichtung um
    const fahr = (rueck) => { const v = (s) => (rueck ? L.len - s : s); return {
      gl: (a, b, o1, o2) => (rueck ? spur(v(b), v(a), -o2, -o1, true) : spur(a, b, o1, o2)), si: (s, o, t) => si(v(s), rueck ? -o : o, rueck, t)}; };
    const bloecke = (F, a, b, o) => { for (let s = a + block; s < b - luft; s += block) F.si(s, o, 'b'); };
    if (L.len < 1) return out;
    if (e.art === 'einbahn') { const F = fahr(false); F.gl(0, L.len, 0, 0); bloecke(F, 0, L.len, 0); return out; }
    if (e.art === 'eins') {
      const v = vLen(g), stumpf = (o, frei) => (o.n === 1 ? 0 : (frei ? 16 : zug + M.LUFT) + v);
      const a = stumpf(A, A.frei), b = L.len - stumpf(B, B.frei), F = fahr(false), Z = fahr(true);
      if (b - a < 12) { out.warn.push('zu kurz für eine eingleisige Strecke'); F.gl(0, L.len, A.n === 1 ? 0 : g, B.n === 1 ? 0 : g); Z.gl(0, L.len, B.n === 1 ? 0 : g, A.n === 1 ? 0 : g); return out; }
      const doppel = (x, y) => { [[F, x, y], [Z, L.len - y, L.len - x]].forEach(([f, p, q]) => { f.gl(p, p + v, 0, g); f.gl(p + v, q - v, g, g); f.gl(q - v, q, g, 0); f.si(p + v, g, 'b'); f.si(q - v, g, 'p'); }); };
      if (a) { F.gl(0, a - v, g, g); F.gl(a - v, a, g, 0); F.si(a - v, g, 'p'); Z.gl(L.len - a, L.len - a + v, 0, g); Z.gl(L.len - a + v, L.len, g, g); Z.si(L.len - a + v, g, 'b'); }
      if (b < L.len) { const q = L.len - b; Z.gl(0, q - v, g, g); Z.gl(q - v, q, g, 0); Z.si(q - v, g, 'p'); F.gl(b, b + v, 0, g); F.gl(b + v, L.len, g, g); F.si(b + v, g, 'b'); }
      const lang = zug + M.LUFT + 2 * v, platz = max(0, Math.floor((b - a - 12) / (lang + 12))), nA = min(platz, e.aus == null ? Math.round((b - a) / 900) : e.aus);
      if (e.aus > platz) out.warn.push('Platz für höchstens ' + platz + (platz === 1 ? ' Ausweiche' : ' Ausweichen'));
      let x = a; const frei = (b - a - nA * lang) / (nA + 1);
      for (let i = 0; i < nA; i++) { spur(x, x + frei, 0, 0, false, true); x += frei; doppel(x, x + lang); x += lang; }
      spur(x, b, 0, 0, false, true);
      if (nA || a || b < L.len) { if (!a && !A.frei) { F.si(0, 0, 'p'); Z.si(L.len, 0, 'b'); } if (b === L.len && !B.frei) { Z.si(0, 0, 'p'); F.si(L.len, 0, 'b'); } }
      out.aus = nA;
      return out;
    }
    // zwei- und viergleisig
    const enden = [A, B].map((o) => (o.n === 1 ? vLen(g) : 0)), v = vLen(8);
    [fahr(false), fahr(true)].forEach((F, i) => {
      const e0 = enden[i], e1 = enden[1 - i], z0 = e0, z1 = L.len - e1;
      // Bahnhöfe dürfen nicht in einem Pfadblock liegen: vor dem Pendelhalt steht deshalb noch ein Blocksignal
      if (e0) { F.si(0, 0, 'p'); F.gl(0, e0, 0, g); F.si(e0, g, 'b'); }
      if (e1) { F.gl(z1, L.len, g, 0); F.si(z1, g, 'p'); F.si(L.len, 0, 'b'); }
      let x = z0;
      if (e.art === 'vier') {
        const a = z0 + luft, b = z1 - luft, m = (a + b) / 2, w = v + 12;
        if (b - a < 4 * w + 2 * luft) { if (!i) out.warn.push('zu kurz für vier Gleise'); F.gl(z0, z1, g, g); return; }
        F.gl(z0, a, g, g); F.si(a, g, 'p');
        F.gl(a, a + v, g, g); F.gl(a, a + v, g, g + 8); [g, g + 8].forEach((o) => { F.si(a + v, o, 'b'); F.gl(a + v, m - w, o, o); bloecke(F, a + v, m - w, o); F.si(m - w, o, 'p'); });
        F.gl(m - w, m - 12, g, g); F.gl(m - w, m - 12, g, g + 8); F.gl(m - w, m - 12, g + 8, g + 8); [g, g + 8].forEach((o) => F.gl(m - 12, m + 12, o, o));
        F.gl(m + 12, m + w, g, g); F.gl(m + 12, m + w, g + 8, g); F.gl(m + 12, m + w, g + 8, g + 8);
        [g, g + 8].forEach((o) => { F.si(m + w, o, 'b'); F.gl(m + w, b - v, o, o); bloecke(F, m + w, b - v, o); F.si(b - v, o, 'p'); });
        F.gl(b - v, b, g, g); F.gl(b - v, b, g + 8, g); F.si(b, g, 'b'); F.gl(b, z1, g, g);
        return;
      }
      const lang = zug + M.LUFT + 2 * v, platz = max(0, Math.floor((z1 - z0 - luft) / (lang + luft))), nU = min(platz, e.ueb || 0), frei = (z1 - z0 - nU * lang) / (nU + 1);
      if ((e.ueb || 0) > platz && !i) out.warn.push('Platz für höchstens ' + platz + (platz === 1 ? ' Überholgleis' : ' Überholgleise') + ' je Richtung');
      for (let k = 0; k < nU; k++) {
        F.gl(x, x + frei, g, g); bloecke(F, x, x + frei, g); x += frei; const y = x + lang;
        F.si(x, g, 'p'); F.gl(x, x + v, g, g); F.gl(x, x + v, g, g + 8);
        [g, g + 8].forEach((o) => { F.si(x + v, o, 'b'); F.gl(x + v, y - v, o, o); F.si(y - v, o, 'p'); });
        F.gl(y - v, y, g, g); F.gl(y - v, y, g + 8, g); F.si(y, g, 'b'); x = y;
      }
      F.gl(x, z1, g, g); bloecke(F, x, z1, g);
    });
    return out;
  }

  // ---------- Ganzes Netz ----------
  const ersatz = (typ, grad, einbahn, pendelnd) => {
    const t = TYP[typ] || TYP.punkt;
    if (t.art === 's') {
      if (einbahn && grad === 2) return 'ringhalt';
      if (grad <= 1) return t.grad[0] < 2 ? typ : typ === 'gross' ? 'warte' : typ === 'kreiselhalt' ? 'kreiselend' : 'schleife';
      return t.grad[1] === 2 && !t.einbahn ? typ : typ === 'warte' ? 'gross' : typ === 'kreiselend' ? 'kreiselhalt' : typ === 'schleife' || typ === 'kopf' ? 'stich' : 'durch';
    }
    if (grad >= 3) return t.art === 'w' ? typ : typ === 'wendekreisel' ? 'kreisel' : 'kreuz';
    if (t.art === 'w') return typ === 'kreisel' && grad ? 'wendekreisel' : 'punkt';
    return einbahn && grad === 2 ? 'punkt' : grad >= t.grad[0] && grad <= t.grad[1] ? typ : 'punkt';
  };
  const perm = (a) => (a.length < 2 ? [a] : a.flatMap((x, i) => perm([...a.slice(0, i), ...a.slice(i + 1)]).map((r) => [x, ...r])));
  const wahl = (n, k) => (k === 0 ? [[]] : n.flatMap((x, i) => wahl(n.slice(i + 1), k - 1).map((r) => [x, ...r])));
  const opt = (k, typ, wagen) => ({K: klemm(k.K, 1, 3, TYP[typ].K || 1), W: klemm(k.W, 0, 3, TYP[typ].W || 0), n: wagen});

  function netz(P) {
    const S = P.seite === 'l' ? -1 : 1, wagen = klemm(P.loks, 1, 4, 1) + klemm(P.wagen, 1, 12, 3), zug = wagen * M.WAGEN, warn = [], N = new Map(), G = [], Sg = [], B = [];
    P.k.forEach((k) => N.set(k.id, {k, e: []}));
    const E = P.s.filter((s) => N.has(s.a) && N.has(s.b) && s.a !== s.b);
    E.forEach((s) => { N.get(s.a).e.push({s, ende: 'a'}); N.get(s.b).e.push({s, ende: 'b'}); });
    N.forEach((n) => {
      const k = n.k, grad = n.e.length, ein = grad > 0 && n.e.every((x) => x.s.art === 'einbahn');
      const ziel = n.e.map((x) => { const v = x.s.via || [], o = N.get(x.ende === 'a' ? x.s.b : x.s.a).k; return dir([k.x, k.y], x.ende === 'a' ? v[0] || [o.x, o.y] : v[v.length - 1] || [o.x, o.y]); });
      n.typ = ersatz(k.typ, grad, ein); n.grad = grad;
      const t = TYP[n.typ];
      if (grad > 4) { warn.push({t: 'Zu viele Strecken an einem Punkt', id: k.id}); }
      if (grad >= 3 && n.e.some((x) => x.s.art === 'einbahn')) warn.push({t: 'Kreuzung mit Einbahn-Strecke: Weichen und Signale dort selbst prüfen', id: k.id});
      if (!t.f) {   // Streckenpunkt
        const r = k.rot != null ? k.rot : grad === 2 ? (ein && n.e[0].ende === 'a' ? dir([0, 0], [cos(ziel[0] * D) - cos(ziel[1] * D), sin(ziel[0] * D) - sin(ziel[1] * D)]) : dir([0, 0], [cos(ziel[1] * D) - cos(ziel[0] * D), sin(ziel[1] * D) - sin(ziel[0] * D)])) : grad ? ziel[0] + 180 : 0;
        n.rot = norm(r);
        const vorn = {x: k.x, y: k.y, h: n.rot, n: ein ? 1 : 2, frei: true}, hinten = {x: k.x, y: k.y, h: norm(n.rot + 180), n: ein ? 1 : 2, frei: true};
        // Nur eingleisige Strecken an diesem Punkt: ein Gleis genügt
        if (grad && n.e.every((x) => x.s.art === 'eins')) vorn.n = hinten.n = 1;
        const tausch = grad === 2 && abs(norm(ziel[0] - vorn.h)) + abs(norm(ziel[1] - hinten.h)) < abs(norm(ziel[1] - vorn.h)) + abs(norm(ziel[0] - hinten.h));
        n.o = grad === 2 ? (tausch ? [vorn, hinten] : [hinten, vorn]) : [hinten];
        return;
      }
      const o = Object.assign(opt(k, n.typ, wagen), {grad}), kr = t.f === kreuz || t.f === kreisel;
      let seiten = kr ? [0, 90, 180, 270] : t.grad[1] === 2 ? [0, 180] : [180];
      const g2 = min(grad, seiten.length), auswahl = wahl(seiten, g2).flatMap(perm);
      let best = null;
      const pruefe = (rot) => auswahl.forEach((a) => { const c = a.reduce((x, w, i) => x + norm(w + rot - ziel[i]) ** 2, 0); if (!best || c < best.c - 1e-6) best = {c, a, rot}; });
      if (k.rot != null) pruefe(k.rot);
      else if (!grad) best = {a: [], rot: 0};
      else if (kr) ziel.forEach((z) => { [0, 15, 30, 45, 60, 75].forEach((d) => pruefe(z + d)); });
      else if (grad === 1) pruefe(ziel[0] + 180);
      else pruefe(dir([0, 0], [cos(ziel[1] * D) - cos(ziel[0] * D), sin(ziel[1] * D) - sin(ziel[0] * D)]) + (k.flip ? 180 : 0));
      if (ein && t.einbahn) { const h = best.rot, raus = n.e.findIndex((x) => x.ende === 'a'), v = raus >= 0 ? ziel[raus] : h; if (abs(norm(v - h)) > 90) best = {rot: h + 180, a: best.a}; best.a = n.e.map((x) => (x.ende === 'a' ? 0 : 180)); if (raus < 0 || n.e.filter((x) => x.ende === 'a').length > 1) warn.push({t: 'Einbahn-Strecken laufen gegeneinander', id: k.id}); }
      n.rot = norm(best.rot);
      const arme = best.a.slice(0, g2);
      let T;
      if (kr) { o.arme = arme.map((w) => (S < 0 ? (360 - w) % 360 : w)); T = t.f(o); } else T = t.f(o);
      if (!kr && t.grad[1] < 2) { const xs = T.g.flatMap((g) => g.p.map((p) => p[0])), m = (min(...xs) + max(...xs)) / 2; T = dreh(T, 0, -m, 0); }
      if (S < 0) T = spiegel(T);
      const lokal = T; T = dreh(T, n.rot, k.x, k.y);
      n.o = arme.map((w) => T.o.find((_, i) => abs(norm(lokal.o[i].h - w)) < 1));
      T.g.forEach((g) => G.push(Object.assign(g, {n: k.id, z: k.z}))); T.s.forEach((s) => Sg.push(Object.assign(s, {n: k.id}))); T.b.forEach((b) => B.push(Object.assign(b, {kn: k.id, lok2: !!t.lok2})));
      n.r = max(...T.g.flatMap((g) => g.p.map((p) => hypot(p[0] - k.x, p[1] - k.y))));
    });
    const nm = (k) => k.name || (TYP[N.get(k.id).typ].art === 's' ? 'Station' : 'Punkt'), SE = [];
    let steil = 0;
    E.forEach((s) => {
      const a = N.get(s.a), b = N.get(s.b), A = a.o[a.e.findIndex((x) => x.s === s && x.ende === 'a')], Z = b.o[b.e.findIndex((x) => x.s === s && x.ende === 'b')];
      if (!A || !Z) return;
      const r = strecke(s, A, Z, zug, S, s.id), wo = nm(a.k) + ' – ' + nm(b.k), dz = abs((a.k.z || 0) - (b.k.z || 0)), st = a.k.z == null || b.k.z == null ? null : dz / max(1, r.len);
      r.g.forEach((g) => G.push(g)); Sg.push(...r.s); SE.push({s, len: r.len, st, bei: r.bei, aus: r.aus, r: r.r});
      r.warn.forEach((t) => warn.push({t: wo + ': ' + t, e: s.id}));
      if (r.r < M.RMIN) warn.push({t: wo + ': Kurve zu eng (' + Math.round(max(0, r.r)) + ' m, mindestens ' + M.RMIN + ' m)', e: s.id, hart: true});
      if (st != null) { steil = max(steil, st); if (st > M.STEIL) warn.push({t: wo + ': zu steil (' + Math.round(st * 100) + ' %, höchstens ' + M.STEIL * 100 + ' %)', e: s.id, hart: true}); }
      if (r.len < zug && !(A.frei || Z.frei)) warn.push({t: wo + ': kürzer als ein Zug (' + zug + ' m)', e: s.id});
    });
    const kn = [...N.values()].filter((n) => n.r);
    kn.forEach((a, i) => kn.forEach((b, j) => { if (j > i && hypot(a.k.x - b.k.x, a.k.y - b.k.y) < (a.r + b.r) * 0.8) warn.push({t: nm(a.k) + ' und ' + nm(b.k) + ' liegen zu dicht beieinander', id: b.k.id, hart: true}); }));
    // ---------- Kommt jeder Zug überall hin und wieder zurück? ----------
    const st = P.k.filter((k) => TYP[N.get(k.id).typ].art === 's'), von = (k) => {
      const da = new Set(), ges = new Set(), Q = [], los = (n, ausser) => n.e.forEach((x) => { if (x !== ausser && !(x.s.art === 'einbahn' && x.ende === 'b')) { const id = x.s.id + x.ende; if (!ges.has(id)) { ges.add(id); Q.push(x); } } });
      los(N.get(k.id));
      while (Q.length) { const x = Q.pop(), zi = N.get(x.ende === 'a' ? x.s.b : x.s.a), an = zi.e.find((y) => y.s === x.s && y.ende !== x.ende); da.add(zi.k.id); los(zi, TYP[zi.typ].um ? null : an); }
      return da;
    };
    if (st.length > 1) {
      const R = new Map(st.map((k) => [k.id, von(k)]));
      st.forEach((a, i) => st.forEach((b, j) => {
        if (j <= i) return;
        const hin = R.get(a.id).has(b.id), her = R.get(b.id).has(a.id);
        if (!hin && !her) warn.push({t: nm(a) + ' und ' + nm(b) + ' sind nicht verbunden', id: b.id, hart: true});
        else if (!hin || !her) warn.push({t: 'Von ' + nm(hin ? b : a) + ' kommt kein Zug zurück nach ' + nm(hin ? a : b), id: (hin ? b : a).id, hart: true});
      }));
    }
    P.k.forEach((k) => { const n = N.get(k.id); if (n.typ === 'punkt' && n.grad === 1) warn.push({t: 'Offenes Ende: hier fehlt eine Umkehr', id: k.id}); });
    if (st.some((k) => TYP[N.get(k.id).typ].lok2) && klemm(P.loks, 1, 4, 1) < 2) warn.push({t: 'Kopfbahnhof oder Pendelhalt: Der Zug braucht an beiden Enden eine Lok', id: st.find((k) => TYP[N.get(k.id).typ].lok2).id});
    // ---------- Summen ----------
    let len = 0, stueck = 0; const enden = new Map();
    G.forEach((g) => { let l = 0; for (let i = 1; i < g.p.length; i++) l += hypot(g.p[i][0] - g.p[i - 1][0], g.p[i][1] - g.p[i - 1][1]); g.l = l; len += l; stueck += max(1, ceil(l / M.STUECK - 0.01)); [g.p[0], g.p[g.p.length - 1]].forEach((q) => { const id = Math.round(q[0] / 2) + ',' + Math.round(q[1] / 2); enden.set(id, (enden.get(id) || 0) + 1); }); });
    // Weiche: hier treffen sich drei oder mehr Gleisenden (nahe Rasterzellen zusammenzählen)
    const pkt = []; G.forEach((g) => [g.p[0], g.p[g.p.length - 1]].forEach((q) => { const f = pkt.find((r) => abs(r[0] - q[0]) < 1 && abs(r[1] - q[1]) < 1); if (f) f[2]++; else pkt.push([q[0], q[1], 1]); }));
    return {g: G, s: Sg, b: B, n: N, e: SE, warn, seite: S, zug, wagen, enden: pkt,
      sum: {len, stueck, weichen: pkt.filter((q) => q[2] > 2).length, p: Sg.filter((s) => s.t === 'p').length, b: Sg.filter((s) => s.t === 'b').length, bahnhof: B.length, plattform: B.length * klemm(P.wagen, 1, 12, 3), leer: B.length * (klemm(P.loks, 1, 4, 1) - 1), steil}};
  }
  // Einzelne Vorlage für Vorschaubilder
  function vorlage(typ, P, k) {
    const t = TYP[typ], wagen = klemm(P.loks, 1, 4, 1) + klemm(P.wagen, 1, 12, 3); if (!t.f) return null;
    const T = t.f(Object.assign(opt(k || {}, typ, wagen), {arme: (t.art === 'w' ? ((k && k.grad) === 4 ? [0, 90, 180, 270] : [0, 180, 270]) : (k && k.grad) === 1 ? [180] : [0, 180])}));
    return P.seite === 'l' ? spiegel(T) : T;
  }

  // ---------- Vorschläge aus Start, Stationen und Ziel ----------
  const id = (() => { let n = 0; return () => 'n' + Date.now().toString(36) + (n++).toString(36); })();
  const entf = (a, b) => hypot(a.x - b.x, a.y - b.y);
  // kürzeste Reihenfolge, Anfang und Ende bleiben (ring: rundherum)
  function reihenfolge(L, ring) {
    const a = L.slice(); let besser = a.length > 3;
    while (besser) {
      besser = false;
      for (let i = 1; i < a.length - 1; i++) for (let j = i + 1; j < a.length - (ring ? 0 : 1); j++) {
        const n = a[(j + 1) % a.length];
        if (entf(a[i - 1], a[j]) + entf(a[i], n) < entf(a[i - 1], a[i]) + entf(a[j], n) - 0.5) { a.splice(i, j - i + 1, ...a.slice(i, j + 1).reverse()); besser = true; }
      }
    }
    return a;
  }
  function vorschlaege(P, fuehren) {
    const halte = P.k.filter((k) => (TYP[k.typ] || {}).art === 's'); if (halte.length < 2) return [];
    const via = fuehren || (() => []), neu = (k, typ) => ({id: k.id, name: k.name, x: k.x, y: k.y, z: k.z, typ, K: k.K}), out = [], L = reihenfolge(halte);
    const platz = (k) => { const i = halte.findIndex((h) => h.id === k.id); return i < 0 ? halte.length : i; };
    // Reihenfolge der Stationen im Plan bleibt, sonst wechselte mit jedem Vorschlag der Start
    const add = (key, name, t, k, s) => { k = k.slice().sort((a, b) => platz(a) - platz(b)); const p = Object.assign({}, P, {k, s}); out.push({key, name, t, k, s, sum: null, plan: p}); };
    const kante = (a, b, art, x) => Object.assign({id: id(), a: a.id, b: b.id, art, via: via(a, b)}, x);
    const kette = (typE, typM, art, x) => { const k = L.map((h, i) => neu(h, i && i < L.length - 1 ? typM : typE)); return [k, k.slice(1).map((b, i) => kante(k[i], b, art, x))]; };
    add('zwei', 'Zweigleisig', 'Ein Gleis je Richtung, viele Züge gleichzeitig.', ...kette('schleife', 'durch', 'zwei'));
    if (L.length > 2) {
      const a = L[0], z = L[L.length - 1], d = entf(a, z) || 1, ux = (z.x - a.x) / d, uy = (z.y - a.y) / d, haupt = [], k = [], s = [];
      L.slice(1, -1).map((h) => ({h, t: (h.x - a.x) * ux + (h.y - a.y) * uy, q: abs((h.y - a.y) * ux - (h.x - a.x) * uy)})).sort((p, q) => p.t - q.t).forEach((m) => {
        if (m.q < 450 || m.t < 450 || m.t > d - 450) haupt.push(neu(m.h, 'stich'));
        else {
          const nah = haupt.find((x) => x.zweig && abs(x.t - m.t) < 250 && x.zweig < 2);
          let w = nah; if (w) w.zweig++; else { w = {id: id(), x: a.x + ux * m.t, y: a.y + uy * m.t, z: a.z == null || z.z == null ? null : Math.round(a.z + (z.z - a.z) * m.t / d), typ: 'kreuz', t: m.t, zweig: 1}; haupt.push(w); }
          const e = neu(m.h, 'schleife'); k.push(e); s.push(kante(w, e, 'eins'));
        }
      });
      const lauf = [neu(a, 'schleife'), ...haupt, neu(z, 'schleife')];
      lauf.slice(1).forEach((b, i) => s.push(kante(lauf[i], b, 'zwei')));
      lauf.forEach((x) => { delete x.t; delete x.zweig; }); k.push(...lauf);
      add('misch', 'Mischverkehr', 'Zweigleisige Hauptstrecke, die Stationen liegen daneben.', k, s);
    }
    add('eins', 'Eingleisig mit Ausweichen', 'Spart Schienen, gut für wenige Züge.', ...kette('schleife', 'durch', 'eins'));
    {
      const R = reihenfolge(halte, true).map((h) => neu(h, 'ringhalt')), s = R.map((a, i) => kante(a, R[(i + 1) % R.length], 'einbahn'));
      if (R.length === 2) { const [a, b] = R, d = entf(a, b) || 1, v = min(300, max(120, d * 0.2)), nx = -(b.y - a.y) / d * v, ny = (b.x - a.x) / d * v; s[0].via = [[a.x + (b.x - a.x) * 0.3 - nx, a.y + (b.y - a.y) * 0.3 - ny], [a.x + (b.x - a.x) * 0.7 - nx, a.y + (b.y - a.y) * 0.7 - ny]]; s[1].via = [[a.x + (b.x - a.x) * 0.7 + nx, a.y + (b.y - a.y) * 0.7 + ny], [a.x + (b.x - a.x) * 0.3 + nx, a.y + (b.y - a.y) * 0.3 + ny]]; }
      add('ring', 'Einbahn-Ring', 'Alle fahren im Kreis, kein Gegenverkehr, dafür Umwege.', R, s);
    }
    if (L.length === 2) add('pendel', 'Pendelstrecke', 'Ein Zug fährt hin und her, Lok an beiden Enden.', ...kette('pendel', 'durch', 'eins', {aus: 0}));
    add('vier', 'Viergleisig', 'Schnelle und langsame Züge getrennt, braucht viel Platz.', ...kette('warte', 'gross', 'vier'));
    out.forEach((v) => { const n = netz(v.plan); v.sum = n.sum; v.warn = n.warn; delete v.plan; });
    return out;
  }

  // ---------- Weg um Hindernisse: feld(x, y) = Kosten je Meter (1 = frei) ----------
  // nah: so weit weg von den Enden darf der erste Knick frühestens liegen, davor steht der Bahnhof selbst
  function umweg(a, b, feld, nah) {
    nah = nah || 420;
    const d = entf(a, b), c = max(40, d / 110), rand = max(300, d * 0.35), x0 = min(a.x, b.x) - rand, y0 = min(a.y, b.y) - rand, W = ceil((abs(a.x - b.x) + 2 * rand) / c) + 1, H = ceil((abs(a.y - b.y) + 2 * rand) / c) + 1;
    const ix = (p) => Math.round((p.x - x0) / c) + Math.round((p.y - y0) / c) * W, s = ix(a), z = ix(b), kost = new Float64Array(W * H).fill(Infinity), her = new Int32Array(W * H).fill(-1), F = new Float32Array(W * H), heap = [];
    const push = (n) => { let i = heap.push(n) - 1; while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= n[0]) break; heap[i] = heap[p]; i = p; } heap[i] = n; };
    const pop = () => { const t = heap[0], n = heap.pop(); if (heap.length) { let i = 0; for (;;) { let q = 2 * i + 1; if (q >= heap.length) break; if (q + 1 < heap.length && heap[q + 1][0] < heap[q][0]) q++; if (heap[q][0] >= n[0]) break; heap[i] = heap[q]; i = q; } heap[i] = n; } return t; };
    const f = (i) => F[i] || (F[i] = feld(x0 + (i % W) * c, y0 + Math.floor(i / W) * c));
    kost[s] = 0; push([0, s]);
    while (heap.length) {
      const [k, i] = pop(); if (i === z) break; if (k > kost[i]) continue;
      const x = i % W, y = (i - x) / W;
      for (let dy = -1; dy < 2; dy++) for (let dx = -1; dx < 2; dx++) {
        const X = x + dx, Y = y + dy; if ((!dx && !dy) || X < 0 || Y < 0 || X >= W || Y >= H) continue;
        const j = X + Y * W, n = k + (dx && dy ? 1.4142 : 1) * (f(i) + f(j)) / 2;
        if (n < kost[j] - 1e-9) { kost[j] = n; her[j] = i; push([n, j]); }
      }
    }
    if (her[z] < 0) return [];
    const w = []; for (let i = z; i >= 0; i = her[i]) w.push([x0 + (i % W) * c, y0 + Math.floor(i / W) * c]);
    w.reverse(); w[0] = [a.x, a.y]; w[w.length - 1] = [b.x, b.y];
    const duenn = (p) => { if (p.length < 3) return p; const A = p[0], Z = p[p.length - 1], l = hypot(Z[0] - A[0], Z[1] - A[1]) || 1; let m = 0, q = 0; p.forEach((r, i) => { const v = abs((r[0] - A[0]) * (Z[1] - A[1]) - (r[1] - A[1]) * (Z[0] - A[0])) / l; if (v > m) { m = v; q = i; } }); return m < c * 1.1 ? [A, Z] : [...duenn(p.slice(0, q + 1)).slice(0, -1), ...duenn(p.slice(q))]; };
    return duenn(w).slice(1, -1).filter((p) => hypot(p[0] - a.x, p[1] - a.y) > nah && hypot(p[0] - b.x, p[1] - b.y) > nah).map((p) => p.map(Math.round));
  }

  root.gwGleis = {M, TYP, ART, netz, vorlage, vorschlaege, umweg, ersatz, id, norm, dir};
})(typeof window === 'undefined' ? globalThis : window);
