// Bewegung, die zeigt, was sich geändert hat oder was gerade fließt:
// - Kette im Planer: Schritte gleiten an ihren neuen Platz, Waren laufen auf den Bändern der gewählten Ware (alle, solange die Maus darüber ist,
//   mit Bewegung „viel“ immer). Karten und Balken gleiten mit (rects/flip, bar)
// - Aufklappen und Zuklappen gleitet (alle details, die jemand anklickt)
// - Zahlen in Kennzahlen zählen nach einem neuen Spielstand oder einer Änderung im Planer vom alten zum neuen Wert und leuchten kurz auf
// - Balken wachsen nach einem neuen Spielstand vom alten zum neuen Wert (gwBars ruft gwMotion.bars)
// Ruhig bei „Bewegung reduzieren“ im System oder unter Einstellungen → Aussehen → Bewegung (Klasse gw-calm am Wurzelelement).
(function () {
  const root = document.documentElement;
  const mq = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  const calm = () => root.classList.contains('gw-calm') || !!(mq && mq.matches);
  const EASE = 'cubic-bezier(.2, .8, .2, 1)';

  // ---------- Aufklappen und Zuklappen ----------
  const running = new WeakMap();
  const closedHeight = (det, sum) => {
    const cs = getComputedStyle(det);
    return sum.getBoundingClientRect().bottom - det.getBoundingClientRect().top + parseFloat(cs.paddingBottom) + parseFloat(cs.borderBottomWidth);
  };
  document.addEventListener('click', (ev) => {
    if (ev.defaultPrevented || ev.button !== 0 || calm()) return;
    const sum = ev.target.closest && ev.target.closest('summary');
    const det = sum && sum.parentElement;
    if (!det || det.tagName !== 'DETAILS' || det.firstElementChild !== sum) return;
    // Bedienelemente in der Zeile behalten ihr eigenes Verhalten
    if (ev.target !== sum && ev.target.closest('a, button, input, select, textarea, label') && sum.contains(ev.target.closest('a, button, input, select, textarea, label'))) return;
    const prev = running.get(det);
    if (prev) prev.finish();
    ev.preventDefault();
    const from = det.getBoundingClientRect().height;
    const opening = !det.open;
    if (opening) det.open = true;
    const to = opening ? det.getBoundingClientRect().height : closedHeight(det, sum);
    if (Math.abs(to - from) < 2) { if (!opening) det.open = false; return; }
    const ms = Math.round(Math.min(280, 150 + Math.abs(to - from) * 0.15));
    det.style.overflow = 'clip';
    const a = det.animate([{height: from + 'px'}, {height: to + 'px'}], {duration: ms, easing: EASE});
    running.set(det, a);
    const done = () => {
      if (running.get(det) !== a) return;
      running.delete(det);
      det.style.overflow = '';
      if (!opening) det.open = false;
    };
    a.onfinish = done;
    a.oncancel = done;
  });

  // ---------- Zahlen: vom alten zum neuen Wert ----------
  // erste Zahl im Text, deutsch geschrieben (1.234,5); Rest des Textes (Einheit, Zusatz) bleibt stehen
  const NUM = /[−-]?\d{1,3}(?:\.\d{3})*(?:,\d+)?|[−-]?\d+(?:,\d+)?/;
  const parse = (t) => {
    const m = NUM.exec(t || '');
    if (!m) return null;
    const s = m[0], dec = (s.split(',')[1] || '').length;
    return {pre: t.slice(0, m.index), post: t.slice(m.index + s.length), n: Number(s.replace('−', '-').replace(/\./g, '').replace(',', '.')), dec};
  };
  // wie gwFmt (dashboard.js): Tausenderpunkt, Komma; Minus wie im Ausgangstext
  const fmt = (n, dec, minus) => { const t = window.gwFmt ? gwFmt(n, dec) : n.toFixed(dec); return minus === '−' ? t.replace(/^-/, '−') : t; };
  const tweens = new WeakMap();
  // el zeigt schon den neuen Text; from ist der alte. Zählt nur, wenn beide gleich gebaut sind (gleiche Einheit, gleiche Stellen).
  function count(el, from, to) {
    if (!el || from == null || from === to || calm()) return;
    const a = parse(from), b = parse(to);
    const old = tweens.get(el);
    if (old) cancelAnimationFrame(old);
    el.classList.remove('gw-chg', 'up', 'down');
    void el.offsetWidth;   // Aufleuchten neu starten
    if (a && b && a.pre === b.pre && a.post === b.post && a.n !== b.n && Math.abs(b.n) < 1e12) {
      el.classList.add('gw-chg', b.n > a.n ? 'up' : 'down');
      const t0 = performance.now(), ms = 450;
      const step = (t) => {
        const p = Math.min(1, (t - t0) / ms), e = 1 - Math.pow(1 - p, 3);
        el.textContent = b.pre + fmt(a.n + (b.n - a.n) * e, b.dec, to.includes('−') ? '−' : '-') + b.post;
        if (p < 1) tweens.set(el, requestAnimationFrame(step));
        else { el.textContent = to; tweens.delete(el); }
      };
      tweens.set(el, requestAnimationFrame(step));
    } else {
      el.classList.add('gw-chg');
    }
  }

  // Zellen mit einem Wert (data-draw="cell"): nach einem neuen Spielstand zählen, beim ersten Zeichnen nicht
  const seen = new WeakMap();
  function after(el, name) {
    if (name !== 'cell') return;
    const txt = el.textContent, gen = window.dash ? dash.gen : 0, s = seen.get(el);
    seen.set(el, {txt, gen});
    if (s && s.gen !== gen && s.txt !== '—' && txt !== '—') count(el, s.txt, txt);
  }

  // ---------- Balken: nach einem neuen Spielstand vom alten Wert aus wachsen ----------
  // Zeichnet die Seite kurz danach noch einmal (z. B. weil der Tab gerade sichtbar wurde und seine Breite bekam),
  // beginnt der Balken noch einmal beim alten Wert statt sofort am Ziel zu stehen.
  const bars = new WeakMap();   // Diagramm -> {gen, now: Werte je Bezeichnung, from, t}
  function barsFrom(el, rows) {
    const gen = window.dash ? dash.gen : 0, old = bars.get(el), t = performance.now();
    const now = new Map(rows.map((r) => [r.label, [r.v, r.v2]]));
    let from = null, t0 = t;
    if (old && !calm()) {
      if (old.gen !== gen) from = old.now;
      else if (old.from && t - old.t < 600) { from = old.from; t0 = old.t; }
    }
    bars.set(el, {gen, now, from, t: t0});
    return from;
  }

  // ---------- Gleiten: Elemente mit data-key vom alten an den neuen Platz ----------
  const rects = (box, sel) => { const m = new Map(); box.querySelectorAll(sel).forEach((e) => { const r = e.getBoundingClientRect(); if (r.width) m.set(e.dataset.key, r); }); return m; };
  function flip(box, sel, old) {
    if (calm() || !old || !old.size) return;
    box.querySelectorAll(sel).forEach((e) => {
      const a = old.get(e.dataset.key), b = e.getBoundingClientRect();
      if (!b.width) return;
      if (!a) e.animate([{opacity: 0, transform: 'scale(.96)'}, {opacity: 1, transform: 'none'}], {duration: 240, easing: EASE});
      else if (Math.abs(a.left - b.left) > 1 || Math.abs(a.top - b.top) > 1) e.animate([{transform: `translate(${a.left - b.left}px,${a.top - b.top}px)`}, {transform: 'none'}], {duration: 340, easing: EASE});
    });
  }
  // Balken in Prozent vom alten zum neuen Wert
  const bar = (el, from, to) => { if (!calm() && from != null && Math.abs(from - to) > 0.5) el.animate([{width: from + '%'}, {width: to + '%'}], {duration: 420, easing: EASE}); };

  window.gwMotion = {calm, count, after, barsFrom, EASE, rects, flip, bar};
})();
