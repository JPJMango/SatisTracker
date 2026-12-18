// Einstellungen: Themen einklappen (Zustand gemerkt) und auf so viele Spalten verteilen, wie die Breite hergibt.
// Version und Updates (#updates) stehen fest darüber. Jede Spalte ist ein eigener Stapel: Auf- und Zuklappen verschiebt die anderen nicht.
(function () {
  const sec = document.getElementById('einstellungen');
  const cols = document.getElementById('gw-set-cols');
  if (!sec || !cols) return;
  const KEY = 'gw-einst-v1';
  const MIN = 300, GAP = 14, MAX = 4;   // Mindestbreite einer Spalte, Abstand, höchstens so viele Spalten
  const web = !(window.gwApp && gwApp.desktop) && location.protocol === 'https:';   // Artefakt: Overlay und Icons gibt es dort nicht
  const topics = Array.from(sec.querySelectorAll('details.gw-set'));
  const key = (d) => d.dataset.topic;
  const desk = (d) => d.hasAttribute('data-desktop');

  // ---------- Auf und zu ----------
  let S = {};
  try { const o = JSON.parse(localStorage.getItem(KEY)); if (o && typeof o === 'object' && !Array.isArray(o)) S = o; } catch (e) { /* Standard */ }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* voll/gesperrt */ } };
  const std = (d) => key(d) !== 'tasten' && !(web && desk(d));
  const all = sec.querySelector('.gw-set-all');
  const label = () => { if (all) all.textContent = topics.some((d) => d.open) ? 'Alle zuklappen' : 'Alle aufklappen'; };
  topics.forEach((d) => {
    d.open = typeof S[key(d)] === 'boolean' ? S[key(d)] : std(d);
    let was = d.open;
    d.addEventListener('toggle', () => {
      label();
      if (d.open === was) return;
      was = d.open;
      S[key(d)] = d.open;
      save();
    });
  });
  if (all) all.addEventListener('click', () => { const open = !topics.some((d) => d.open); topics.forEach((d) => { d.open = open; }); });
  label();

  // ---------- Kurzstand in der zugeklappten Zeile ----------
  function sum(topic, text) {
    const d = topics.find((x) => key(x) === topic);
    const s = d && d.querySelector('.gw-set-sum');
    if (s) s.textContent = web && desk(d) ? 'nur Desktop-App' : text || '';
  }
  topics.forEach((d) => { if (desk(d)) sum(key(d), ''); });

  // ---------- Spalten ----------
  const cards = Array.from(cols.children);
  let n = 0;
  function layout(w) {
    if (!w) return;
    const want = Math.max(1, Math.min(MAX, Math.floor((w + GAP) / (MIN + GAP))));
    if (want === n) return;
    n = want;
    const foc = cols.contains(document.activeElement) ? document.activeElement : null;
    const st = Array.from({length: n}, () => ({el: document.createElement('div'), h: 0}));
    // feste Gewichte statt gemessener Höhen: die Verteilung bleibt gleich, egal was offen ist
    cards.forEach((c) => {
      const t = st.reduce((a, b) => (b.h < a.h ? b : a));
      t.el.append(c);
      t.h += web && desk(c) ? 1 : Number(c.dataset.w) || 1;
    });
    st.forEach((s) => { s.el.className = 'gw-set-col'; });
    cols.replaceChildren(...st.map((s) => s.el));
    if (foc) foc.focus({preventScroll: true});
  }
  new ResizeObserver((es) => layout(es[0].contentRect.width)).observe(cols);

  window.gwSet = {sum, web, columns: () => n};
})();
