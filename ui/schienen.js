// Schienen-Leitfaden, Vorlagen: Gleisbilder der Kreuzungsarten mit Signalen, dazu Vorschläge für Linien und Kreuzungen.
// Maße in Metern, y zeigt wie auf der Karte nach unten, Winkel in Grad (0 = Osten, im Uhrzeigersinn).
// Gebaut für Rechtsverkehr, Linksverkehr spiegelt. Signale: Pfadsignal vor Weichen, Blocksignal dahinter.
(function (root) {
  const D = Math.PI / 180, {cos, sin, abs, max, hypot, sqrt, ceil, atan2, acos} = Math;
  // Doppelgleis 8 m und Plattform 16 m sind an echten Spielständen gemessen, R und RW sind Kurvenradien
  const M = {GLEIS: 8, R: 24, RW: 48, NEBEN: 24, HALT: 72, WAGEN: 4};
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
  // Gleise y + d nebeneinander: Weichen auseinander, gerades Stück mit Block- und Pfadsignal, Weichen zusammen. bs = d mit Bahnsteig
  function buendel(T, x, y, dys, bs) {
    const w = max(12, ...dys.map((d) => sLen(d, M.RW))), a = x + w, b = a + M.HALT, e = b + w;
    dys.forEach((d) => {
      gl(T, weg(x, y).s(d, M.RW).bis(a)); gl(T, weg(a, y + d).bis(b)); gl(T, weg(b, y + d).bis(e - sLen(d, M.RW)).s(-d, M.RW));
      sig(T, a, y + d, 0, 'b'); sig(T, b, y + d, 0, 'p');
      if (bs.includes(d)) T.b.push({x: b - M.WAGEN * 8, y: y + d, h: 0, n: M.WAGEN});
    });
    return e;
  }
  function schleife() {
    const T = leer(), g = M.GLEIS / 2, Y = M.R, x1 = sLen(Y - g, M.RW);
    gl(T, weg(0, g).s(Y - g, M.RW));
    const x = buendel(T, x1, Y, [0, 40], [0, 40]);
    gl(T, weg(x, Y).a(-180, M.R).l(x - x1).s(g - Y, M.RW));
    sig(T, 0, g, 0, 'p'); sig(T, x, Y, 0, 'b'); sig(T, 0, -g, 180, 'b');
    T.o = [{x: 0, y: 0, h: 180}];
    return T;
  }
  function durch() {
    const T = leer(), g = M.GLEIS / 2, Y = M.R, w = sLen(Y - g, M.RW), X = w + M.R + 12 + sLen(M.NEBEN, M.RW) + M.HALT / 2, xL = -X + w + M.R;
    gl(T, weg(-X, g).s(Y - g, M.RW).bis(xL)); gl(T, weg(xL, Y).l(12));
    const xe = buendel(T, xL + 12, Y, [0, M.NEBEN], [M.NEBEN]);
    gl(T, weg(xe, Y).l(12)); gl(T, weg(-xL, Y).a(-180, M.R)); gl(T, weg(-xL, Y).l(M.R).s(g - Y, M.RW));
    sig(T, -X, g, 0, 'p'); sig(T, X, g, 0, 'b');
    dazu(T, dreh(T, 180, 0, 0));
    T.o = [{x: X, y: 0, h: 0}, {x: -X, y: 0, h: 180}];
    return T;
  }
  // Kreuzung mit rechten Winkeln, arme = Winkel der benutzten Seiten. bruecke: Linksabbieger (g.hoch) führen über die anderen Gleise
  function kreuz(o) {
    const T = leer(), g = M.GLEIS / 2, r0 = M.R + g;
    o.arme.forEach((w) => {
      const c = cos(w * D), s = sin(w * D), h = w + 180, x = c * r0 + s * g, y = s * r0 - c * g;
      sig(T, x, y, norm(h), 'p'); sig(T, c * r0 - s * g, s * r0 + c * g, norm(w), 'b');
      o.arme.forEach((v) => {
        if (v === w) return;
        const t = norm(v - h), W = weg(x, y, h);
        gl(T, abs(t) < 1 ? W.l(2 * r0) : t > 0 ? W.a(90, M.R) : W.a(-90, r0 + g));
        if (o.bruecke && t < -1) T.g[T.g.length - 1].hoch = true;
      });
      T.o.push({x: c * r0, y: s * r0, h: norm(w)});
    });
    return T;
  }
  function kreisel(o) {
    const T = leer(), g = M.GLEIS / 2, R = M.R, xe = sqrt(4 * R * R - (g + R) * (g + R)), b = atan2(g + R, xe) / D, st = [];
    o.arme.forEach((w) => {
      const A = dreh({g: [{p: weg(xe, -g, 180).a(90 - b, R).p, e: true}, {p: weg(R * cos(b * D), R * sin(b * D), b - 90).a(90 - b, R).p, e: true}],
        s: [{x: xe, y: -g, h: 180, t: 'p'}, {x: xe, y: g, h: 0, t: 'b'}], b: [], o: [{x: xe, y: 0, h: 0}]}, w, 0, 0);
      dazu(T, A); T.o.push(...A.o); st.push(((w - b) % 360 + 360) % 360, ((w + b) % 360 + 360) % 360);
    });
    st.sort((p, q) => q - p);
    st.forEach((f, i) => { const z = i + 1 < st.length ? st[i + 1] : st[0] - 360; gl(T, weg(R * cos(f * D), R * sin(f * D), f - 90).a(z - f, R)); });
    return T;
  }

  // Reihenfolge = Auswahl in der Oberfläche; v: Durchsatz 1 bis 3 (Erfahrungsregel: je weniger Wege sich kreuzen, desto mehr Züge)
  const TYP = {
    bruecke: {name: 'Abzweig mit Brücken', v: 3, f: () => kreuz({arme: [0, 180, 90], bruecke: true}), t: 'Linksabbieger fahren über Brücken. Gewartet wird nur noch beim Einfädeln.'},
    abzweig: {name: 'Abzweig, 3 Arme', v: 2, f: () => kreuz({arme: [0, 180, 90]}), t: 'Flach und einfach. Züge warten, wenn sich ihre Wege kreuzen.'},
    kreuzung: {name: 'Kreuzung, 4 Arme', v: 2, f: () => kreuz({arme: [0, 90, 180, 270]}), t: 'Jede Richtung zu jeder. Mehrere Züge gleichzeitig, wenn sich ihre Wege nicht kreuzen.'},
    kreisel: {name: 'Kreisel', v: 1, f: () => kreisel({arme: [0, 90, 180, 270]}), t: 'Leicht zu bauen, Umkehren geht. Bei viel Verkehr staut er zuerst.'},
    durch: {name: 'Halt an der Strecke', v: 2, f: durch, t: 'Bahnsteig neben dem Hauptgleis, andere Züge fahren vorbei. Umkehren geht an beiden Enden.'},
    schleife: {name: 'Wendeschleife', v: 3, f: schleife, t: 'Für das Ende einer Linie: hinein, laden, zurück. Eine Lok reicht.'}
  };
  const vorlage = (typ, seite) => { const T = TYP[typ].f(); if (seite !== 'l') return T; const S = spiegel(T); S.g.forEach((g, i) => { g.hoch = T.g[i].hoch; }); return S; };

  // Vorschlag für möglichst viele Züge. linien = Linien an diesem Punkt; ein Bahnhof braucht zusätzlich einen eigenen Arm
  const vorschlag = (linien, bahnhof) => { const arme = linien + (bahnhof ? 1 : 0); return linien < 2 ? (bahnhof ? 'schleife' : null) : arme < 3 ? null : arme === 3 ? 'bruecke' : 'kreuzung'; };
  // Kürzestes Netz, das alle Punkte verbindet; vorhandene Linien [a, b] bleiben
  function verbinde(k, s) {
    const g = new Map(k.map((p) => [p.id, p.id])), von = (i) => { while (g.get(i) !== i) i = g.get(i); return i; }, neu = [];
    s.forEach(([a, b]) => { if (g.has(a) && g.has(b)) g.set(von(a), von(b)); });
    const L = []; k.forEach((a, i) => k.forEach((b, j) => { if (j > i) L.push([hypot(a.x - b.x, a.y - b.y), a.id, b.id]); }));
    L.sort((p, q) => p[0] - q[0]).forEach(([, a, b]) => { if (von(a) !== von(b)) { g.set(von(a), von(b)); neu.push([a, b]); } });
    return neu;
  }

  root.gwGleis = {M, TYP, vorlage, vorschlag, verbinde, norm, dir};
})(typeof window === 'undefined' ? globalThis : window);
