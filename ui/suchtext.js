// Gemeinsame Textsuche für Strg+K, die Warenauswahl im Planer und den Tab Alternativrezepte: findet Waren, Gebäude und Rezepte unter dem
// angezeigten und dem englischen Namen, mit Wortanfängen und Tippfehlern. Die englischen Namen kommen aus den Spieldaten (Datensatz wiki).
(function () {
  // klein, ohne Akzente, ä=ae, ö=oe, ü=ue
  const norm = (s) => String(s).toLowerCase().replace(/ß/g, 'ss').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/([aou])e/g, '$1');
  const words = (k) => k.split(/[^a-z0-9]+/).filter(Boolean);
  const kurz = (n) => String(n || '').replace(/^Alt(ernate)?: /, '');
  const FUZZY = 20;   // bis hierher ist es ein vermuteter Tippfehler
  // höchstens ein Zeichen Unterschied (ersetzt, fehlt, zu viel, vertauscht)
  function near(a, b) {
    if (a === b) return true;
    const la = a.length, lb = b.length;
    if (Math.abs(la - lb) > 1) return false;
    let i = 0;
    while (i < la && i < lb && a[i] === b[i]) i++;
    if (la === lb) return a.slice(i + 1) === b.slice(i + 1) || (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
    return la > lb ? a.slice(i + 1) === b.slice(i) : b.slice(i + 1) === a.slice(i);
  }
  function tokScore(f, tok) {
    const k = f.k, w = f.w;
    if (k === tok) return 110;
    if (k.startsWith(tok)) return 100;
    for (let i = 0; i < w.length; i++) if (w[i].startsWith(tok)) return 80 - Math.min(i, 5);
    if (k.includes(tok)) return 50;
    if (tok.length >= 4) {
      for (let i = 0; i < w.length; i++) {
        const x = w[i];
        if (Math.abs(x.length - tok.length) <= 1 && near(x, tok)) return FUZZY;
        if (x.length > tok.length && near(x.slice(0, tok.length), tok)) return 18;
      }
    }
    return 0;
  }
  const form = (t) => { const k = norm(t); return {k, w: words(k)}; };
  // Suchbarer Eintrag: angezeigter Name, englischer Name (nur wenn er anders heißt), weitere Stichwörter
  function eintrag(name, en, kw) {
    const f = form(name), g = en && en !== name ? form(en) : null;
    return {f, g: g && g.k !== f.k ? g : null, kw: kw ? norm(kw) : ''};
  }
  const toks = (q) => norm(q).split(/\s+/).filter(Boolean);
  // Treffer: s = Güte, en = ein Wort passt nur auf den englischen Namen, genau = ohne vermuteten Tippfehler. Sonst null
  function treffer(e, ts) {
    let sum = 0, en = false, genau = true;
    for (const t of ts) {
      const a = tokScore(e.f, t), b = e.g ? tokScore(e.g, t) : 0, c = e.kw && e.kw.includes(t) ? 30 : 0, m = Math.max(a, b, c);
      if (!m) return null;
      if (b === m && b > 0 && (!a || (a <= FUZZY && b > FUZZY))) en = true;
      if (m <= FUZZY) genau = false;
      sum += m;
    }
    return ts.length ? {s: sum / ts.length, en, genau} : null;
  }
  // Liste filtern, beste zuerst. Tippfehler zählen nur, wenn sonst nichts passt. machen(x) baut den Eintrag, einmal je x
  const CACHE = new WeakMap();
  function filter(list, q, machen) {
    const ts = toks(q), W = wiki().src, out = [];
    list.forEach((x) => {
      let c = CACHE.get(x);
      if (!c || c.W !== W) CACHE.set(x, c = {W, e: machen(x)});
      const t = treffer(c.e, ts);
      if (t) out.push(Object.assign(t, {x}));
    });
    const g = out.filter((t) => t.genau);
    return (g.length ? g : out).sort((a, b) => b.s - a.s);
  }

  // ---------- Englische Namen ----------
  let W = {src: null, en: new Map(), rec: new Map()};
  function wiki() {
    const d = window.dash ? dash.data('wiki') : null, src = d && d.status === 'ok' && Array.isArray(d.data) && d.data[0] ? d.data[0] : null;
    if (src !== W.src) {
      W = {src, en: new Map(), rec: new Map()};
      if (src) {
        src.items.concat(src.buildings).forEach((x) => W.en.set(x.id, x.en || ''));
        src.recipes.forEach((r) => { W.en.set(r.id, kurz(r.en)); W.rec.set(r.id, r); });
      }
    }
    return W;
  }
  const en = (id) => wiki().en.get(id) || '';
  const ware = (x) => eintrag(x.name, en(x.id));

  // Der englische Name, klein neben dem angezeigten
  const marke = (t) => { const e = document.createElement('small'); e.className = 'gw-en'; e.lang = 'en'; e.textContent = t; return e; };

  // ---------- Alternativrezepte: jedes Wort darf in Name, Ergebnis, Zutaten, Maschine oder Hinweis stehen ----------
  const AC = new WeakMap();
  function altTeile(d) {
    const w = wiki(), c = AC.get(d);
    if (c && c.src === w.src) return c;
    const r = w.rec.get(d.id), name = new Map(w.src ? w.src.items.concat(w.src.buildings).map((x) => [x.id, x.name]) : []);
    const teile = [['', kurz(d.name), en(d.id)]];
    if (r) {
      r.outs.forEach(([i]) => teile.push(['Ergebnis', name.get(i) || i, en(i)]));
      r.ins.forEach(([i]) => teile.push(['Zutat', name.get(i) || i, en(i)]));
      if (r.m) teile.push(['Maschine', name.get(r.m) || r.m, en(r.m)]);
    }
    const o = {src: w.src, hay: norm([d.name, d.makes, d.inputs, d.altRaw, d.stdRaw, d.machine, d.note].join(' \n ')), teile: teile.map(([art, de, e]) => ({art, en: e, e: eintrag(de, e)}))};
    AC.set(d, o);
    return o;
  }
  // Liefert [{x, hinweise: [{art, en}]}]; hinweise nennen, was nur auf Englisch passt
  function alternativen(list, q) {
    const ts = toks(q);
    const lauf = (locker) => {
      const out = [];
      list.forEach((d) => {
        const a = altTeile(d), hin = [];
        if (!ts.every((t) => a.hay.includes(t))) {   // steckt alles in einem einzigen Namen, reicht dieser als Hinweis
          const p = a.teile.map((x) => ({x, t: treffer(x.e, ts)})).filter((y) => y.t && (locker || y.t.genau)).sort((m, n) => n.t.s - m.t.s)[0];
          if (p) { out.push({x: d, hinweise: p.t.en ? [{art: p.x.art, en: p.x.en}] : []}); return; }
        }
        const ok = ts.every((t) => {
          if (a.hay.includes(t)) return true;
          const p = a.teile.map((x) => ({x, t: treffer(x.e, [t])})).filter((y) => y.t && (locker || y.t.genau)).sort((m, n) => n.t.s - m.t.s)[0];
          if (!p) return false;
          if (p.t.en && !hin.some((h) => h.en === p.x.en)) hin.push({art: p.x.art, en: p.x.en});
          return true;
        });
        if (ok) out.push({x: d, hinweise: hin});
      });
      return out;
    };
    const g = lauf(false);
    return g.length ? g : lauf(true);
  }

  window.gwText = {norm, toks, eintrag, treffer, filter, ware, en, kurz, marke, alternativen};
})();
