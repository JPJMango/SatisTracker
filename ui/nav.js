// Navigation links, Abschnitte auf- und zuklappen (gemerkt), dann Spielstand laden.
(function () {
  const KEY = 'gw-closed-v1';
  const secs = Array.from(document.querySelectorAll('.gw .gw-sec'));
  const links = Array.from(document.querySelectorAll('.gw-nav a[data-nav]'));
  const det = (sec) => sec.querySelector(':scope > details');
  let closed = [];
  try { closed = JSON.parse(localStorage.getItem(KEY) || '[]'); } catch (e) { closed = []; }
  if (!Array.isArray(closed)) closed = [];
  secs.forEach((sec) => { const d = det(sec); if (d && closed.includes(sec.id)) d.open = false; });
  const save = () => {
    try { localStorage.setItem(KEY, JSON.stringify(secs.filter((s) => det(s) && !det(s).open).map((s) => s.id))); } catch (e) { /* egal */ }
  };
  secs.forEach((sec) => { const d = det(sec); if (d) d.addEventListener('toggle', save); });
  const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const go = (id) => {
    const sec = document.getElementById(id);
    if (!sec) return;
    const d = det(sec);
    if (d) d.open = true;
    sec.scrollIntoView({behavior: calm() ? 'auto' : 'smooth', block: 'start'});
    dash.setLink(id);
  };
  links.forEach((a) => a.addEventListener('click', (ev) => { ev.preventDefault(); go(a.dataset.nav); }));
  document.querySelectorAll('.gw-nav [data-all]').forEach((b) => b.addEventListener('click', () => {
    const open = b.dataset.all === 'open';
    secs.forEach((s) => { const d = det(s); if (d) d.open = open; });
  }));
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver((entries) => {
      entries.forEach((en) => {
        if (en.isIntersecting) links.forEach((a) => a.classList.toggle('on', a.dataset.nav === en.target.id));
      });
    }, {root: null, rootMargin: '-60px 0px -70% 0px', threshold: 0});
    secs.forEach((s) => io.observe(s));
  }
  const h = decodeURIComponent((location.hash || '').slice(1));
  if (h && secs.some((s) => s.id === h)) setTimeout(() => go(h), 300);
  window.gwStart();
})();
