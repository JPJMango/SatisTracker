// Erklärungen hinter einem ⓘ: Zeigen klappt sie auf, Antippen oder Klick hält sie offen, Esc oder ein Klick daneben schließt.
// gwInfo(text oder Knoten, sichtbare Beschriftung?) liefert das Symbol; gwNote(kurz, lang?) einen kurzen Hinweis mit ⓘ.
// Im HTML: data-info="…" hängt ein ⓘ an, class="gw-explain" schiebt den ganzen Absatz hinter ein ⓘ an der Überschrift davor.
(function () {
  const NS = 'http://www.w3.org/2000/svg';
  let seq = 0, open = null, tOpen = 0, tClose = 0, watch = 0;

  function icon() {
    const s = document.createElementNS(NS, 'svg');
    s.setAttribute('viewBox', '0 0 16 16');
    s.setAttribute('aria-hidden', 'true');
    s.setAttribute('focusable', 'false');
    const c = document.createElementNS(NS, 'circle');
    c.setAttribute('cx', '8'); c.setAttribute('cy', '8'); c.setAttribute('r', '6.6');
    c.setAttribute('fill', 'none'); c.setAttribute('stroke', 'currentColor'); c.setAttribute('stroke-width', '1.3');
    const p = document.createElementNS(NS, 'path');
    p.setAttribute('d', 'M8 7.2v4.2M8 4.6v.1');
    p.setAttribute('stroke', 'currentColor'); p.setAttribute('stroke-width', '1.6'); p.setAttribute('stroke-linecap', 'round');
    s.append(c, p);
    return s;
  }

  // Das offene Feld hängt am Dokument, damit es kein Rahmen abschneidet; geschlossen wohnt es wieder beim Symbol.
  function place(w) {
    const b = w._btn, p = w._pop;
    const r = b.getBoundingClientRect();
    p.style.left = '0px';
    p.style.top = '0px';
    const pw = p.offsetWidth, ph = p.offsetHeight;
    const left = Math.max(8, Math.min(r.left - 12, window.innerWidth - pw - 8));
    let top = r.bottom + 6;
    if (top + ph > window.innerHeight - 8 && r.top - ph - 6 > 8) top = r.top - ph - 6;
    p.style.left = Math.round(left) + 'px';
    p.style.top = Math.round(top) + 'px';
  }
  function show(w, pinned) {
    if (open && open !== w) hide(open, true);
    clearTimeout(tClose);
    const host = w.closest('dialog[open]') || document.body;   // in einem Fenster muss das Feld mit in dessen Ebene
    if (w._pop.parentNode !== host) host.append(w._pop);
    w._pop.hidden = false;
    place(w);
    w.classList.add('open');
    if (pinned) w.classList.add('pinned');
    w._btn.setAttribute('aria-expanded', 'true');
    open = w;
    clearInterval(watch);
    // neu gezeichnet, während es offen war: Feld mitnehmen
    watch = setInterval(() => { if (open && !open.isConnected) hide(open, true); }, 400);
  }
  function hide(w, force) {
    if (!w || (w.classList.contains('pinned') && !force)) return;
    w.classList.remove('open', 'pinned');
    w._btn.setAttribute('aria-expanded', 'false');
    w._pop.hidden = true;
    w.append(w._pop);
    if (open === w) { open = null; clearInterval(watch); }
  }

  function gwInfo(content, label) {
    const w = document.createElement('span');
    w.className = 'gw-info';
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'gw-info-btn' + (label ? ' lab' : '');
    b.setAttribute('aria-expanded', 'false');
    const p = document.createElement('span');
    p.className = 'gw-info-pop';
    p.id = 'gw-info-' + (++seq);
    p.hidden = true;
    b.setAttribute('aria-controls', p.id);
    b.append(icon());
    if (label) { const t = document.createElement('span'); t.textContent = label; b.append(t); } else b.setAttribute('aria-label', 'Erklärung');
    if (typeof content === 'string') p.textContent = content;
    else [].concat(content).forEach((n) => { if (n != null) p.append(n); });
    w._btn = b;
    w._pop = p;
    w.append(b, p);
    const enter = (ev) => {
      if (ev.pointerType !== 'mouse') return;
      clearTimeout(tClose);
      clearTimeout(tOpen);
      if (!w.classList.contains('open')) tOpen = setTimeout(() => show(w), 90);
    };
    const leave = (ev) => {
      if (ev.pointerType !== 'mouse') return;
      clearTimeout(tOpen);
      clearTimeout(tClose);
      tClose = setTimeout(() => hide(w), 200);
    };
    b.addEventListener('pointerenter', enter);
    b.addEventListener('pointerleave', leave);
    p.addEventListener('pointerenter', enter);
    p.addEventListener('pointerleave', leave);
    b.addEventListener('click', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      if (w.classList.contains('pinned')) hide(w, true); else show(w, true);
    });
    b.addEventListener('keyup', (ev) => { if (ev.key === 'Tab' && !w.classList.contains('open')) show(w); });
    b.addEventListener('blur', () => hide(w));
    return w;
  }

  // Kurzer Hinweis, Erklärung dahinter; ohne Kurztext ein ⓘ mit Beschriftung
  function gwNote(short, long, label) {
    const p = document.createElement('p');
    p.className = 'note';
    if (short) p.append(short);
    if (long) p.append(short ? ' ' : '', gwInfo(long, short ? '' : (label || 'Erklärung')));
    return p;
  }

  function convert(root) {
    root.querySelectorAll('[data-info]').forEach((el) => {
      if (el.dataset.infoDone) return;
      el.dataset.infoDone = '1';
      el.append(gwInfo(el.dataset.info, el.dataset.infoLabel || ''));
    });
    root.querySelectorAll('.gw-explain').forEach((n) => {
      let h = n.previousElementSibling;
      while (h && !/^H[2-4]$/.test(h.tagName)) h = h.previousElementSibling;
      if (!h) { const sec = n.closest('section'); h = sec ? sec.querySelector('.gw-sechead h2') : null; }
      const w = gwInfo([...n.childNodes]);
      if (h && h.parentElement.classList.contains('gw-sechead')) h.after(w);
      else if (h) h.append(' ', w);
      else n.before(w);
      n.remove();
    });
  }

  document.addEventListener('pointerdown', (ev) => {
    if (open && !open.contains(ev.target) && !open._pop.contains(ev.target)) hide(open, true);
  }, true);
  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && open) { const w = open; hide(w, true); if (w._btn.isConnected) w._btn.focus(); }
  });
  window.addEventListener('scroll', () => { if (open) place(open); }, {capture: true, passive: true});
  window.addEventListener('resize', () => { if (open) place(open); });

  window.gwInfo = gwInfo;
  window.gwNote = gwNote;
  window.gwInfoConvert = convert;
  convert(document);
})();
