// Raster für das eigene Dashboard im Vollbild (fenster.js): reine Rechnung ohne Oberfläche.
// Ein Fenster ist {id, x, y, w, h, …} in Rasterfeldern. Alle Funktionen geben eine neue, überschneidungsfreie Liste zurück.
// Fenster rutschen immer nach oben, bis sie anstoßen: so bleiben keine Löcher über ihnen.
(function () {
  const N = 24;   // Spalten
  const trifft = (a, b) => a.id !== b.id && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  const frei = (f, l) => !l.some((o) => trifft(f, o));
  const kopie = (l) => l.map((f) => Object.assign({}, f));
  const vonOben = (a, b) => a.y - b.y || a.x - b.x;
  const eng = (v, a, b) => Math.max(a, Math.min(b, v));

  function rutschen(l) {
    const da = [];
    l.slice().sort(vonOben).forEach((f) => {
      while (!frei(f, da)) f.y++;
      while (f.y > 0 && frei(Object.assign({}, f, {y: f.y - 1}), da)) f.y--;
      da.push(f);
    });
    return l;
  }
  // m liegt fest, alle anderen weichen aus: nach oben, wenn m schon an ihnen vorbei ist, sonst auf den frei gewordenen Platz (alt), sonst nach unten
  function ausweichen(l, m, alt) {
    const da = [m];
    l.filter((o) => o !== m).sort(vonOben).forEach((o) => {
      if (trifft(o, m)) {
        const rest = l.filter((x) => x !== o && x !== m), hoch = Object.assign({}, o, {y: m.y - o.h});
        const platz = alt && o.w <= alt.w && o.h <= alt.h ? Object.assign({}, o, {x: alt.x, y: alt.y}) : null;
        if (m.y + m.h / 2 > o.y + o.h / 2 && hoch.y >= 0 && frei(hoch, da)) o.y = hoch.y;
        else if (platz && !trifft(platz, m) && frei(platz, rest)) { o.x = platz.x; o.y = platz.y; } else o.y = m.y + m.h;
      }
      while (!frei(o, da)) o.y++;
      da.push(o);
    });
    return rutschen(l);
  }

  function schieben(liste, id, x, y) {
    const l = kopie(liste), m = l.find((f) => f.id === id);
    if (!m) return l;
    const alt = Object.assign({}, m);
    m.x = eng(x, 0, N - m.w); m.y = Math.max(0, y);
    // gleich große Fenster tauschen, sobald die Mitte über dem anderen liegt
    const mx = m.x + m.w / 2, my = m.y + m.h / 2;
    const t = l.find((o) => o !== m && o.w === m.w && o.h === m.h && mx > o.x && mx < o.x + o.w && my > o.y && my < o.y + o.h);
    if (t) { m.x = t.x; m.y = t.y; t.x = alt.x; t.y = alt.y; return rutschen(l); }
    return ausweichen(l, m, alt);
  }

  // neu: {x, w, h}. Wächst das Fenster zur Seite, werden Nachbarn schmaler, bis ihre kleinste Breite (min) erreicht ist; danach weichen sie nach unten aus.
  function groesse(liste, id, neu, min) {
    const l = kopie(liste), m = l.find((f) => f.id === id);
    if (!m) return l;
    const alt = Object.assign({}, m);
    m.x = eng(neu.x, 0, N - 1); m.w = eng(neu.w, 1, N - m.x); m.h = Math.max(1, neu.h);
    l.forEach((o) => {
      if (o === m || !trifft(o, m)) return;
      const kl = min ? min(o) : 1;
      if (o.x >= alt.x + alt.w) { const d = m.x + m.w - o.x; if (o.w - d >= kl) { o.x += d; o.w -= d; } }
      else if (o.x + o.w <= alt.x) { const d = o.x + o.w - m.x; if (o.w - d >= kl) o.w -= d; }
    });
    return ausweichen(l, m, null);
  }

  // Erster freier Platz für ein neues Fenster
  function platz(l, w, h) {
    for (let y = 0; ; y++) for (let x = 0; x + w <= N; x++) if (frei({id: null, x, y, w, h}, l)) return {x, y};
  }

  window.gwRaster = {N, trifft, kopie, rutschen, schieben, groesse, platz, eng, vonOben};
})();
