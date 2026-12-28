// Vollbild „Leitwarte“ (F11 oder Knopf oben, Esc zurück): zwei Werkstore schließen sich, dahinter wechselt das Layout, dann öffnen sie sich.
// Oben Kennzahlen und Uhr, unten die Leiste als Dock, rechts Tafeln mit Strom, Mangelwaren und Meldungen, in der Mitte die gewohnte Seite.
// Statt der Seite steht dort auf Wunsch das eigene Dashboard (fenster.js), ein Klick in der Leiste führt zu den Seiten.
// „Rundlauf“ blättert von selbst weiter, für den zweiten Bildschirm. Merkt sich Tafeln und Dashboard, nicht das Vollbild selbst.
(function () {
  if (!window.gwNav || !window.dash) return;
  const root = document.documentElement, gw = document.querySelector('.gw'), KEY = 'gw-vollbild-v1', RUNDE = 20000;
  const S = {tafel: true, brett: true}, B = window.gwFenster || null;
  try { const o = JSON.parse(localStorage.getItem(KEY) || '{}'); ['tafel', 'brett'].forEach((k) => { if (o && typeof o[k] === 'boolean') S[k] = o[k]; }); } catch (e) { /* Standard */ }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* egal */ } };
  const T = window.__TAURI__, win = () => (T && T.window && T.window.getCurrentWindow ? T.window.getCurrentWindow() : null);
  const calm = () => (window.gwMotion ? gwMotion.calm() : false);
  const mk = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
  const ico = (d) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); s.innerHTML = d; return s; };
  const btn = (cls, txt, d, label, fn) => { const b = mk('button', 'gw-btn ' + cls); b.type = 'button'; b.append(ico(d)); if (txt) b.append(mk('span', null, txt)); b.title = label; b.setAttribute('aria-label', label); b.addEventListener('click', fn); return b; };
  const fmt = (v, n) => gwFmt(v, n);
  const an = () => root.classList.contains('gw-vb');

  // ---------- Fenster: Desktop-App über Tauri, Browser über die Vollbild-Schnittstelle ----------
  let nativ = false;
  async function fenster(on) {
    try {
      const w = win();
      if (w) await w.setFullscreen(on);
      else if (on) { await root.requestFullscreen(); nativ = true; } else { nativ = false; if (document.fullscreenElement) await document.exitFullscreen(); }
    } catch (e) { /* nicht erlaubt: das Layout gilt trotzdem */ }
  }

  // ---------- Tore ----------
  const zahnrad = () => {
    let d = '';
    for (let i = 0; i < 12; i++) d += '<rect x="93" y="4" width="24" height="34" rx="4" transform="rotate(' + i * 30 + ' 105 105)"/>';
    return '<svg viewBox="0 0 210 210"><g fill="#c9782c">' + d + '<circle cx="105" cy="105" r="80"/></g><circle cx="105" cy="105" r="62" fill="#23262b"/><circle cx="105" cy="105" r="52" fill="#f2a83b"/></svg>';
  };
  let laeuft = false;
  async function tore(wechsel, schnell) {
    if (calm() || !root.animate) { await wechsel(); return; }
    const box = mk('div', 'gw-tor'), l = mk('div', 'gw-tor-h gw-tor-l'), r = mk('div', 'gw-tor-h gw-tor-r'), li = mk('div', 'gw-tor-licht'), rad = mk('div', 'gw-tor-rad'), rs = mk('div'), logo = mk('img');
    rs.innerHTML = zahnrad(); logo.src = 'icon.png'; logo.alt = ''; rad.append(rs, logo); box.append(l, r, li, rad); box.setAttribute('aria-hidden', 'true');
    document.body.append(box);
    const f = schnell ? 0.65 : 1, alle = [];
    let eilig = false;
    const los = (e, k, ms, o) => { const a = e.animate(k, {duration: ms * f, fill: 'both', easing: 'cubic-bezier(.5,0,.2,1)', ...o}); if (eilig) a.playbackRate = 4; alle.push(a); return Promise.race([a.finished.catch(() => {}), new Promise((ok) => setTimeout(ok, ms * f + 400))]); };
    box.addEventListener('pointerdown', () => { eilig = true; alle.forEach((a) => a.updatePlaybackRate(4)); });
    try {
      los(rad, [{transform: 'scale(0) rotate(-120deg)'}, {transform: 'none'}], 420, {delay: 140 * f});
      await Promise.all([los(l, [{transform: 'translateX(-101%)'}, {transform: 'none'}], 460, {easing: 'cubic-bezier(.6,0,.9,.6)'}), los(r, [{transform: 'translateX(101%)'}, {transform: 'none'}], 460, {easing: 'cubic-bezier(.6,0,.9,.6)'})]);
      los(box, [{transform: 'none'}, {transform: 'translateY(5px)'}, {transform: 'translateY(-3px)'}, {transform: 'none'}], 160);   // die Tore schlagen zusammen
      await Promise.all([wechsel(), los(rs, [{transform: 'none'}, {transform: 'rotate(210deg)'}], 620)]);
      los(li, [{opacity: 0}, {opacity: 1, offset: 0.4}, {opacity: 0}], 420);
      los(rad, [{transform: 'none', opacity: 1}, {transform: 'scale(1.5) rotate(90deg)', opacity: 0}], 340);
      await Promise.all([los(l, [{transform: 'none'}, {transform: 'translateX(-101%)'}], 620, {delay: 90 * f}), los(r, [{transform: 'none'}, {transform: 'translateX(101%)'}], 620, {delay: 90 * f}), aufbau()]);
    } finally { box.remove(); }
  }
  // Beim Öffnen rücken Kopf, Tafeln und Leiste nacheinander ein
  function aufbau() {
    if (!an()) return null;
    const rein = (e, von, d) => e && e.animate([{transform: von, opacity: 0}, {transform: 'none', opacity: 1}], {duration: 460, delay: d, fill: 'backwards', easing: 'cubic-bezier(.2,.8,.2,1)'});
    rein(kopf, 'translateY(-60px)', 180);
    rein(document.querySelector('.gw-nav'), 'translateY(70px)', 260);
    Array.from(tafel.children).forEach((k, i) => rein(k, 'translateX(300px)', 320 + i * 90));
    return null;
  }

  // ---------- Kopfleiste und Tafeln ----------
  const kopf = mk('div', 'gw-vbkopf'), tafel = mk('aside', 'gw-vbtafel');
  kopf.setAttribute('role', 'region'); kopf.setAttribute('aria-label', 'Leitwarte'); tafel.setAttribute('aria-label', 'Anzeigen');
  const logo = mk('img'), nam = mk('div', 'n'), werte = mk('div', 'gw-vbwerte'), uhr = mk('div', 'gw-vbuhr');
  logo.src = 'icon.png'; logo.alt = '';
  const D = {rund: '<path d="M4 12a8 8 0 0 1 14-5.300L20 9M20 4v5h-5M20 12a8 8 0 0 1-14 5.300L4 15M4 20v-5h5"/>'.replace(/300/g, '3'), tafel: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M15 4v16"/>', auf: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>', zu: '<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/>'};
  const rundB = btn('', 'Rundlauf', D.rund, 'Rundlauf: alle 20 Sekunden die nächste Seite', () => runde(!rundT)), rundI = mk('i');
  rundB.id = 'gw-vbrund'; rundB.append(rundI); rundB.setAttribute('aria-pressed', 'false');
  const tafB = btn('gw-vbtbtn', 'Anzeigen', D.tafel, 'Anzeigen rechts ein- und ausblenden', () => { S.tafel = !S.tafel; save(); malen(); window.dispatchEvent(new Event('resize')); });
  const zuB = btn('', 'Beenden', D.zu, 'Vollbild beenden (Esc)', () => schalten(false));
  zuB.id = 'gw-vbzu';
  const brettB = btn('', 'Dashboard', '<rect x="3" y="3" width="11" height="9" rx="1.5"/><rect x="16" y="3" width="5" height="9" rx="1.5"/><rect x="3" y="14" width="6" height="7" rx="1.5"/><rect x="11" y="14" width="10" height="7" rx="1.5"/>', 'Mein Dashboard: eigene Fenster statt der Seite', () => { runde(false); brett(!S.brett); });
  brettB.id = 'gw-vbbrett'; brettB.hidden = !B;
  kopf.append(logo, nam, werte, uhr, ...(B ? B.knoepfe : []), brettB, rundB, tafB, zuB);
  // Dashboard zeigen oder die Seite; die Wahl gilt auch beim nächsten Vollbild
  function brett(on) { S.brett = on; save(); if (B) B.zeigen(an() && on); malen(); window.dispatchEvent(new Event('resize')); }
  window.addEventListener('gw-seite', () => { if (an() && S.brett) brett(false); });
  gw.before(kopf); document.body.append(tafel);
  const start = btn('gw-vbbtn', '', D.auf, 'Vollbild (F11)', () => schalten(true));
  start.id = 'gw-vbbtn';
  document.getElementById('gw-sxbtn').after(start);

  const zeit = () => { uhr.textContent = new Date().toLocaleTimeString('de', {hour: '2-digit', minute: '2-digit'}); };
  const wert = (key) => { const o = dash.data('overview'), r = o.status === 'ok' && o.data.find((x) => x.key === key); return r && typeof r.value === 'number' ? r.value : null; };
  const stufe = (p) => (p >= 0.95 ? 'bad' : p >= 0.8 ? 'warn' : '');
  const zeile = (links, text, b, cls, tab) => { const z = mk('button', 'gw-vbzeile'); z.type = 'button'; z.append(links, mk('span', null, text)); if (b) z.append(mk('b', cls, b)); z.addEventListener('click', () => gwNav.show(tab)); return z; };
  // Inhalte der Tafeln, auch als Fenster im Dashboard
  const teile = {
    strom() {
      const cons = wert('consSnap'), cap = wert('gridGW') || wert('capGW'), p = cap && cons != null ? cons / cap : null;
      if (p == null) return null;
      const r = mk('div', 'gw-vbring'), bogen = 'M22 92A62 62 0 1 1 128 92', len = Math.min(1, p) * 100;
      r.append(ico('<path class="g" pathLength="100" d="' + bogen + '"/><path class="v ' + stufe(p) + '" pathLength="100" stroke-dasharray="' + len.toFixed(1) + ' 200" d="' + bogen + '"/>'));
      r.firstChild.setAttribute('viewBox', '0 -9 150 117');
      const b = mk('b', null, fmt(cons, 1) + ' GW'); b.append(mk('small', null, 'von ' + fmt(cap, 1) + ' GW')); r.append(b);
      return r;
    },
    mangel(n) {
      const bal = dash.data('balance');
      if (bal.status !== 'ok') return null;
      return bal.data.filter((b) => b.itemId && !b.raw && b.net <= -1).sort((a, b) => a.net - b.net).slice(0, n).map((b) => zeile(gwPV.glyph(b.itemId, 'item', b.item, 'sm'), b.item, fmt(Math.round(b.net)), 'bad', 'engpaesse'));
    }
  };
  function malen() {
    root.classList.toggle('gw-vbt', an() && S.tafel && !(B && S.brett));
    brettB.setAttribute('aria-pressed', String(!!B && S.brett));
    tafB.setAttribute('aria-pressed', String(S.tafel));
    if (!an()) return;
    zeit();
    // Akzentfarbe gilt nur in .gw, Kopf und Tafeln liegen daneben (feste Lage geht in .gw nicht)
    const farbe = getComputedStyle(gw).getPropertyValue('--gw-accent');
    [kopf, tafel].forEach((e) => e.style.setProperty('--gw-accent', farbe));
    const sv = dash.data('__save'), r0 = sv.status === 'ok' && sv.data && sv.data[0];
    nam.replaceChildren(document.createTextNode(r0 ? r0.session || 'Spielstand' : 'SatisTracker'), mk('small', null, r0 ? 'Stand ' + (r0.savedMs ? new Date(r0.savedMs).toLocaleString('de-AT', {day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit'}) : 'unbekannt') : 'kein Spielstand'));
    const cons = wert('consSnap'), cap = wert('gridGW'), p = cap ? cons / cap : null, risk = window.gwRisks ? gwRisks() : [], ernst = risk.filter((r) => r.lvl !== 'info'), hd = wert('unclaimed'), sink = wert('coupons');
    const w = (i, b, s, cls, tab) => { const e = mk('button', 'gw-vbwert' + (cls ? ' ' + cls : '')), sv = ico('<use href="#gi-' + i + '"/>'); e.type = 'button'; e.append(sv, mk('b', null, b), mk('span', null, s)); e.addEventListener('click', () => gwNav.show(tab)); return e; };
    werte.replaceChildren(...[p != null && w('strom', Math.round(p * 100) + ' %', 'Netzlast', stufe(p), 'strom'), w('uebersicht', String(ernst.length), ernst.length === 1 ? 'Warnung' : 'Warnungen', ernst.some((r) => r.lvl === 'crit') ? 'bad' : ernst.length ? 'warn' : '', 'uebersicht'),
      hd != null && w('alternativrezepte', fmt(hd), 'Festplatten offen', '', 'alternativrezepte'), sink != null && w('fortschritt', fmt(sink), 'Coupons', '', 'fortschritt')].filter(Boolean));
    // Tafeln
    const karten = [], karte = (h) => { const k = mk('section', 'gw-vbkarte'); k.append(mk('h3', null, h)); karten.push(k); return k; };
    const ring = teile.strom(); if (ring) karte('Strom').append(ring);
    const lack = teile.mangel(5); if (lack) karte(lack.length ? 'Größter Mangel pro Minute' : 'Mangel').append(...(lack.length ? lack : [mk('p', 'note', 'Nichts fehlt.')]));
    if (risk.length) { const k = karte('Meldungen'); risk.slice(0, 5).forEach((r) => k.append(zeile(mk('i', 'p ' + r.lvl), r.title, '', '', 'uebersicht'))); }
    tafel.replaceChildren(...karten);
  }

  // ---------- Rundlauf ----------
  let rundT = 0, strich = null;
  const seiten = () => { const f = window.gwLeiste ? gwLeiste.favs() : []; if (f.length > 1) return f; const da = gwNav.list(); return ['uebersicht', 'karte', 'engpaesse', 'strom', 'bilanz', 'lager', 'fortschritt'].filter((x) => da.includes(x)); };
  function runde(on) {
    clearInterval(rundT); rundT = 0; if (strich) { strich.cancel(); strich = null; }
    rundB.setAttribute('aria-pressed', String(!!on));
    if (!on || !seiten().length) return;
    const fort = () => { if (calm()) return; if (strich) strich.cancel(); strich = rundI.animate([{transform: 'scaleX(0)'}, {transform: 'scaleX(1)'}], {duration: RUNDE}); };
    rundT = setInterval(() => { const l = seiten(); gwNav.show(l[(l.indexOf(gwNav.current()) + 1) % l.length]); fort(); }, RUNDE);
    fort();
  }
  // Wer selbst etwas tut, hält den Rundlauf an
  gw.addEventListener('pointerdown', () => { if (rundT) runde(false); }, true);

  // ---------- Ein und aus ----------
  let uhrT = 0;
  async function schalten(on) {
    if (laeuft || on === an()) return;
    laeuft = true;
    const f = fenster(on);   // sofort, solange der Tastendruck den Browser dazu berechtigt
    try {
      await tore(async () => {
        await Promise.race([f, new Promise((ok) => setTimeout(ok, 800))]);
        root.classList.toggle('gw-vb', on);
        if (B && !on) B.zeigen(false);
        clearInterval(uhrT);
        if (on) uhrT = setInterval(zeit, 5000); else runde(false);
        gwNav.place(); malen(); if (B && on && S.brett) B.zeigen(true); window.dispatchEvent(new Event('resize'));
        await new Promise((ok) => setTimeout(ok, 60));
      }, !on);
    } finally { laeuft = false; }
    // Esc oder F11 während der Fahrt: der Browser ist dann schon draußen
    if (on && nativ && !document.fullscreenElement) schalten(false);
    (on ? zuB : start).focus({preventScroll: true});
  }
  document.addEventListener('fullscreenchange', () => { if (nativ && !document.fullscreenElement && an()) schalten(false); });

  // Esc gehört zuerst offenen Fenstern, Menüs und Eingaben; erst wenn nichts offen war, endet das Vollbild
  let besetzt = false;
  const offen = () => Array.from(document.querySelectorAll('dialog[open], [role=dialog], [role=menu], [role=listbox], .gw-info-pop, .gw-planview.big')).some((e) => e.getClientRects().length);
  window.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && an()) besetzt = offen() || !!(ev.target.closest && ev.target.closest('input, textarea, select, [contenteditable="true"]')); }, true);
  window.addEventListener('keydown', (ev) => {
    if (ev.key === 'F11') { ev.preventDefault(); if (!ev.repeat) schalten(!an()); return; }
    if (ev.key === 'Escape' && an() && !besetzt && !ev.defaultPrevented) schalten(false);
  });

  dash.draw('vollbild', malen);
  window.addEventListener('gw-theme', () => setTimeout(malen));
  window.gwVollbild = {an, schalten, runde, seiten, brett, teile};
  dash.draw('fe-strom'); dash.draw('fe-mangel');
})();
