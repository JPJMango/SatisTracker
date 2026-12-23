// Leiste als Förderband (Einstellungen → Navigation → Stil): Tabs sind Kisten, die Maschine am Anfang wirft sie aufs Band, und
// Bandi, ein kleiner Helfer, fährt zur gewählten Kiste. Klick auf Bandi: er sagt etwas. Aussehen in leiste.css.
// Mit „Bewegung: wenig“ stehen Band und Bandi still, er springt dann einfach an seinen Platz.
(function () {
  const root = document.documentElement, shell = document.querySelector('.gw-shell'), nav = document.querySelector('.gw-nav');
  if (!shell || !nav || !window.gwNav) return;
  const calm = () => (window.gwMotion ? gwMotion.calm() : false), on = () => root.classList.contains('gw-nbd'), quer = () => root.classList.contains('gw-navh');
  const PERIODE = 28, RUHE = 0.25, EILE = 5, FARBEN = ['#d0782f', '#2a78b5', '#7d5fb2', '#2f8f5b', '#b88a1e', '#2f9aa0', '#c65f9a'];
  const band = document.createElement('div'), lauf = document.createElement('i');
  band.className = 'gw-band'; band.setAttribute('aria-hidden', 'true'); band.append(lauf);
  nav.before(band);
  const bandi = document.createElement('button');
  bandi.type = 'button'; bandi.className = 'gw-bandi'; bandi.tabIndex = -1; bandi.setAttribute('aria-hidden', 'true'); bandi.title = 'Bandi';
  bandi.innerHTML = '<svg viewBox="0 0 24 26"><g class="a"><path d="M12 7V3" stroke="#23262b" stroke-width="1.4"/><circle class="k" cx="12" cy="2.6" r="1.9"/></g><rect class="k" x="3" y="6.5" width="18" height="12.5" rx="4"/><rect class="d" x="5.5" y="9" width="13" height="6.5" rx="3"/><g class="augen"><circle class="w" cx="9.3" cy="12.2" r="1.7"/><circle class="w" cx="14.7" cy="12.2" r="1.7"/></g><circle class="r" cx="7" cy="21.5" r="3.2"/><circle class="r" cx="17" cy="21.5" r="3.2"/><text class="z" x="20" y="5">z</text></svg>';
  nav.append(bandi);

  // ---------- Band ----------
  let anim = null, richtung = '', tempoT = 0;
  function laufen() {
    const r = quer() ? 'X' : 'Y', soll = on() && !calm();
    if (anim && (!soll || richtung !== r)) { anim.cancel(); anim = null; }
    if (soll && !anim) {
      richtung = r;
      anim = lauf.animate([{transform: 'translate' + r + '(0)'}, {transform: 'translate' + r + '(' + PERIODE + 'px)'}], {duration: 900, iterations: Infinity});
      anim.playbackRate = RUHE;
    }
  }
  const eile = (ms) => {
    if (!anim) return;
    anim.updatePlaybackRate(EILE);
    clearTimeout(tempoT);
    tempoT = setTimeout(() => { if (anim) anim.updatePlaybackRate(RUHE); }, ms);
  };

  // ---------- Bandi ----------
  let pos = null, fahrt = null, schlafT = 0;
  const wach = () => { bandi.classList.remove('schlaeft'); clearTimeout(schlafT); if (on()) schlafT = setTimeout(() => bandi.classList.add('schlaeft'), 45000); };
  function platz() {
    const a = nav.querySelector('a.on');
    if (!a || a.hidden) return null;
    if (quer()) return [a.offsetLeft + a.offsetWidth / 2 - 14, -3, 0.92];
    if (shell.classList.contains('gw-navmini')) return [a.offsetLeft + a.offsetWidth - 15, a.offsetTop - 10, 0.62];
    return [root.classList.contains('gw-navr') ? 6 : nav.clientWidth - 34, a.offsetTop + a.offsetHeight / 2 - 15, 1];
  }
  const tf = (p) => 'translate(' + p[0] + 'px,' + p[1] + 'px) scale(' + p[2] + ')';
  function hin(fahren) {
    if (!on()) return;
    const p = platz();
    bandi.style.visibility = p ? '' : 'hidden';
    if (!p) return;
    const von = pos;
    if (von && von.join() === p.join()) return;
    pos = p;
    if (fahrt) { fahrt.cancel(); fahrt = null; }
    bandi.style.transform = tf(p);
    if (!fahren || !von || calm()) return;
    const weg = Math.hypot(p[0] - von[0], p[1] - von[1]), ms = Math.round(Math.min(900, 260 + weg * 1.3));
    bandi.classList.add('faehrt');
    eile(ms);
    fahrt = bandi.animate([{transform: tf(von)}, {transform: tf(p)}], {duration: ms, easing: 'cubic-bezier(.45,.05,.3,1)'});
    fahrt.onfinish = () => {
      bandi.classList.remove('faehrt'); fahrt = null;
      const a = nav.querySelector('a.on');
      if (a) a.animate([{transform: 'none'}, {transform: 'scale(1.03,.9)'}, {transform: 'none'}], {duration: 220, easing: 'ease-out'});   // die Kiste rastet ein
    };
    fahrt.oncancel = () => bandi.classList.remove('faehrt');
  }

  // ---------- Kisten ----------
  function farben() {
    let n = -1;
    Array.from(nav.children).forEach((e) => {
      if (e.classList.contains('gw-navlbl')) n++;
      else if (e.classList.contains('gw-navsp')) n = -2;
      else if (e.matches('a, .gw-navfb, .gw-navtoggle')) { if (on()) e.style.setProperty('--kiste', n < 0 ? '#7a808a' : FARBEN[n % FARBEN.length]); else e.style.removeProperty('--kiste'); }
    });
    const t = nav.querySelector('.gw-navtitle');
    const name = on() ? 'Tab-Fabrik' : 'Inhalt';
    if (t && t.textContent !== name) t.textContent = name;
  }
  // Beim Aufbauen fallen die Kisten der Reihe nach aufs Band
  function einwurf() {
    if (calm()) return;
    const h = quer();
    eile(1300);
    nav.querySelectorAll('a:not([hidden]), .gw-navfb').forEach((a, i) => a.animate([{opacity: 0, transform: h ? 'translate(-60px,-14px) rotate(-8deg)' : 'translateY(-60px) rotate(-6deg)'}, {opacity: 1, transform: 'scale(1.04,.88)', offset: 0.75}, {opacity: 1, transform: 'none'}],
      {duration: 420, delay: i * 38, easing: 'cubic-bezier(.4,0,.6,1)', fill: 'backwards'}));
  }

  // ---------- Bandi sagt etwas ----------
  const SAGT = ['Läuft wie geschmiert!', 'Kiste kommt!', 'Ich fahre, ihr baut.', 'Mk.6 wäre schneller …', 'Nicht aufs Band setzen!', 'Pause? Kenne ich nicht.', 'Die Fabrik muss wachsen!'];
  const ORT = {strom: 'Bitte nicht die Kabel lösen!', karte: 'Ich kenne eine Abkürzung.', engpaesse: 'Hier klemmt es, nicht bei mir!', lager: 'Noch Platz im Regal?', planer: 'Sag mir, wohin damit.', wiki: 'Lesen bildet.', einstellungen: 'Schrauben nicht zu fest!', zuege: 'Züge? Ich bin schneller.'};
  let blase = null, blasenT = 0, klicks = 0;
  function sage(t) {
    if (blase) blase.remove();
    blase = document.createElement('div'); blase.className = 'gw-bandi-sagt'; blase.textContent = t; blase.setAttribute('role', 'status');
    document.body.append(blase);
    const r = bandi.getBoundingClientRect(), b = blase.getBoundingClientRect();
    const x = quer() ? r.left + r.width / 2 - b.width / 2 : root.classList.contains('gw-navr') ? r.left - b.width - 8 : r.right + 8;
    const y = !quer() ? r.top - 4 : root.classList.contains('gw-navd') ? r.top - b.height - 8 : r.bottom + 34;
    blase.style.left = Math.max(8, Math.min(innerWidth - b.width - 8, x)) + 'px'; blase.style.top = Math.max(8, y) + 'px';
    clearTimeout(blasenT); blasenT = setTimeout(() => { if (blase) blase.remove(); blase = null; }, 2200);
  }
  function schrauben() {
    if (calm()) return;
    const r = bandi.getBoundingClientRect(), NS = 'http://www.w3.org/2000/svg';
    for (let i = 0; i < 12; i++) {
      const s = document.createElementNS(NS, 'svg'), c = document.createElementNS(NS, 'circle');
      s.setAttribute('viewBox', '0 0 14 14'); s.setAttribute('class', 'gw-schraube'); c.setAttribute('cx', 7); c.setAttribute('cy', 7); c.setAttribute('r', 4.5); c.setAttribute('stroke-dasharray', '2.36 1.18');
      s.append(c); s.style.left = r.left + 5 + 'px'; s.style.top = r.top + 5 + 'px'; document.body.append(s);
      const w = Math.PI * 2 * i / 12, d = 50 + Math.random() * 60;
      s.animate([{transform: 'none', opacity: 1}, {transform: 'translate(' + Math.cos(w) * d + 'px,' + (Math.sin(w) * d - 30) + 'px) rotate(200deg)', opacity: 1, offset: 0.5}, {transform: 'translate(' + Math.cos(w) * d * 1.3 + 'px,' + (Math.sin(w) * d + 90) + 'px) rotate(420deg)', opacity: 0}], {duration: 900, easing: 'ease-out'}).onfinish = () => s.remove();
      setTimeout(() => s.remove(), 1200);
    }
  }
  bandi.addEventListener('click', () => {
    const schlief = bandi.classList.contains('schlaeft');
    klicks++; wach();
    const ort = ORT[gwNav.current()];
    sage(schlief ? 'Huch! Bin wach!' : klicks % 5 === 0 ? 'Schrauben locker? Ich doch nicht!' : ort && klicks % 2 ? ort : SAGT[klicks % SAGT.length]);
    if (klicks % 5 === 0) schrauben();
    if (!calm() && pos) bandi.animate([{transform: tf(pos)}, {transform: tf([pos[0], pos[1] - 9, pos[2]])}, {transform: tf(pos)}], {duration: 320, easing: 'ease-out'});
  });

  // ---------- Zusammenspiel ----------
  let war = on();
  const neu = () => { const j = on(), an = j && !war; war = j; if (an) pos = null; farben(); laufen(); hin(false); if (an) { wach(); einwurf(); } };
  let geplant = false;
  const bald = () => { if (geplant) return; geplant = true; requestAnimationFrame(() => { geplant = false; neu(); }); };
  gwNav.on(() => { wach(); hin(true); });
  new MutationObserver(bald).observe(root, {attributes: true, attributeFilter: ['class']});
  // nur Tabs selbst: umgeordnet, ein- oder ausgeblendet
  new MutationObserver((l) => { if (l.some((m) => m.target === nav || m.target.parentNode === nav)) bald(); }).observe(nav, {childList: true, subtree: true, attributes: true, attributeFilter: ['hidden']});
  if ('ResizeObserver' in window) new ResizeObserver(bald).observe(nav);
  neu();
  wach();
})();
