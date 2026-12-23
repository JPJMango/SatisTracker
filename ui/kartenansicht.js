// Ansichten im Tab „Karte“. Karte und Bedienelemente gibt es nur einmal, sie werden je Ansicht umgehängt.
// Überblick: Ebenen links, Karte, rechts Inseln und Knotensuche oder die Auswahl. Alles in einem Fenster.
// Nur Karte: die Karte füllt alles, daneben eine Leiste, deren Ebenen einzeln aufklappen; die Auswahl kommt von unten.
(function () {
  const sec = document.getElementById('karte'), body = sec.querySelector('.sec'), stage = document.getElementById('gw-kstage'), canvas = document.getElementById('karte-svg');
  const $ = (s) => sec.querySelector(s), KEY = 'gw-karte-v1', VS = [['karte', 'Nur Karte'], ['ueberblick', 'Überblick'], ['alt', 'Bisher']];
  // darunter bliebe im Überblick keine Karte übrig (geteilte Ansicht): dann gilt „Nur Karte“
  const MIN_UEBERBLICK = 760;
  const {mk, fmt, mwTxt} = window.gwPU;
  const parts = {presets: $('.gw-presets'), views: $('.gw-mapbar'), farbe: $('.gw-farbe'), geb: sec.querySelectorAll('.gw-lgrp')[0], wege: sec.querySelectorAll('.gw-lgrp')[1], welt: sec.querySelectorAll('.gw-lgrp')[2], kn: $('#gw-kn'), find: $('#gw-kfind'), area: $('#bereich')};
  // Merker für den ursprünglichen Platz
  const home = {}; Object.keys(parts).forEach((k) => { home[k] = document.createComment(k); parts[k].before(home[k]); });
  let v = 'karte', eff = null, open = 'geb'; try { const s = JSON.parse(localStorage.getItem(KEY) || '{}'); if (VS.some((x) => x[0] === s.v)) v = s.v; if ('open' in s) open = s.open; } catch (e) { /* Standard */ }
  const keep = () => { try { localStorage.setItem(KEY, JSON.stringify({v, open})); } catch (e) { /* egal */ } };
  const M = () => window.gwMainMap, selected = () => !!(window.gwArea && gwArea.ops().length);
  const mem = {};
  const ov = document.getElementById('gw-mv-ov'), ovHome = document.createComment('ov'); ov.before(ovHome);
  let shell = [], drawer = null, acc = null;

  // ---------- Inselliste ----------
  const isles = () => {
    const d = dash.data('islands'), m = dash.data('machines');
    if (d.status !== 'ok' || m.status !== 'ok') return [];
    const L = d.data.map((i) => ({i, n: 0, run: 0, mw: 0, gen: 0})), by = new Map(L.map((l) => [l.i.id, l]));
    m.data.forEach((x) => {
      const b = by.get(x.i);
      if (!b) return;
      b.mw += x.mw || 0; b.gen += (x.gen || 0) * (x.p || 0);
      if (x.k === 'prod') { b.n++; b.run += Math.min(1, x.p || 0); }
    });
    return L.sort((a, b) => b.i.machines - a.i.machines);
  };
  const name = (i) => ((window.gwIsles && gwIsles.name(i)) || i.main || 'Insel ' + i.id);
  const go = (i) => { gwArea.isle(i.id); const r = i.r + 30; M().fit([i.x - r, i.x + r, i.y - r, i.y + r], 0.9, false, true); };
  dash.draw('kartinseln', (el) => {
    if (!gwReady(el, 'islands', 'machines')) return;
    const L = isles(), box = document.createDocumentFragment(), prod = L.reduce((a, l) => a + l.n, 0), run = L.reduce((a, l) => a + l.run, 0);
    const f = mk('div', 'gw-mv-figs'); [[fmt(L.reduce((a, l) => a + l.i.machines, 0)), 'Maschinen'], [fmt(L.length), 'Inseln'], [prod ? Math.round(100 * run / prod) + ' %' : '–', 'Auslastung']].forEach(([a, b]) => { const s = mk('span'); s.append(mk('b', null, a), ' ' + b); f.append(s); });
    box.append(f, mk('h3', null, 'Inseln'));
    const l = mk('div', 'gw-mv-isles');
    L.forEach((x) => {
      const b = mk('button', 'gw-mv-isle'); b.type = 'button';
      const p = x.n ? x.run / x.n : null, bar = mk('span', 'gw-mv-bar'), i = mk('i'); if (p != null) { i.style.width = Math.max(2, p * 100) + '%'; i.className = p < 0.3 ? 'bad' : p < 0.7 ? 'warn' : 'ok'; } p == null ? (bar.className = 'gw-mv-leer') : bar.append(i);
      b.append(mk('b', null, x.i.id + ' · ' + name(x.i)), mk('span', 'gw-mv-n', fmt(x.i.machines)), bar, mk('span', 'gw-mv-p', p == null ? (x.gen > 1 ? mwTxt(x.gen) : '') : Math.round(p * 100) + ' %'));
      b.title = 'Hinzoomen und auswählen'; b.addEventListener('click', () => go(x.i)); l.append(b);
    });
    box.append(l); el.replaceChildren(box);
  });

  // ---------- Umbau ----------
  const restore = () => { Object.keys(parts).forEach((k) => home[k].after(parts[k])); ov.hidden = true; ovHome.after(ov); shell.forEach((e) => e.remove()); shell = []; drawer = acc = null; body.classList.remove('gw-mv-a', 'gw-mv-b'); };
  const buildA = () => {
    const l = mk('div', 'gw-mv-l'), r = mk('div', 'gw-mv-r'); shell = [l, r]; ov.hidden = false;
    l.append(parts.views, parts.presets, parts.geb, parts.wege, parts.welt, parts.farbe);
    const s = mk('div', 'gw-mv-find'); s.append(mk('h3', null, 'Knoten suchen'), parts.find, parts.kn);
    r.append(ov, parts.area, s); body.append(l, r);
  };
  const ACC = [['ansicht', 'Ansicht', ['views', 'presets'], '<path d="M3 12s3.5-6 9-6 9 6 9 6-3.5 6-9 6-9-6-9-6z"/><circle cx="12" cy="12" r="2.6"/>'], ['geb', 'Gebäude', ['geb'], '<path d="M4 20V9l5 3V9l5 3V5h6v15z"/>'], ['wege', 'Wege', ['wege'], '<path d="M5 20c0-8 14-6 14-16M5 20h.01M19 4h.01"/>'],
    ['welt', 'Welt', ['welt'], '<path d="M12 21s7-6 7-11a7 7 0 1 0-14 0c0 5 7 11 7 11z"/><circle cx="12" cy="10" r="2.4"/>'], ['farbe', 'Farbe und Dichte', ['farbe'], '<path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.500 6-11 6-11z"/>'], ['knoten', 'Knoten', ['find', 'kn'], '<path d="m12 3 8 5v8l-8 5-8-5V8z"/>']];
  const buildB = () => {
    acc = mk('div', 'gw-mv-acc'); drawer = mk('section', 'gw-mv-drawer'); shell = [acc, drawer];
    ACC.forEach(([id, t, ps, ic]) => {
      const d = mk('div', 'gw-mv-lay'), h = mk('div', 'gw-mv-h'), b = mk('button', 'gw-mv-t'), w = mk('div', 'gw-mv-w'), c = mk('div', 'gw-mv-c');
      b.type = 'button'; b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true">' + ic + '</svg>'; b.append(mk('span', null, t), mk('span', 'gw-mv-count'), mk('span', 'gw-mv-ch'));
      b.addEventListener('click', () => { open = open === id ? null : id; keep(); syncAcc(); });
      const all = parts[id] && parts[id].querySelector && parts[id].querySelector('.gw-lgall');
      if (all) { const s = mk('button', 'gw-mv-eye'); s.type = 'button'; s.setAttribute('aria-label', t + ' ein- oder ausblenden'); s.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true">' + ACC[0][3] + '</svg>'; s.addEventListener('click', () => {
        const cs = [...parts[id].querySelectorAll('.gw-layer')], on = cs.filter((x) => x.checked), back = mem[id] && mem[id].length ? mem[id] : cs;
        if (on.length) mem[id] = on;
        (on.length ? on : back).forEach((x) => { x.checked = !on.length; x.dispatchEvent(new Event('change', {bubbles: true})); });
        syncAcc();
      }); h.append(b, s); } else h.append(b);
      ps.forEach((p) => c.append(parts[p])); w.append(c); d.dataset.id = id; d.append(h, w); acc.append(d);
    });
    const dh = mk('button', 'gw-mv-dh'); dh.type = 'button'; dh.append(mk('b'), mk('span', 'gw-mv-ch')); dh.addEventListener('click', () => { drawer.classList.toggle('auf'); dh.setAttribute('aria-expanded', String(drawer.classList.contains('auf'))); });
    const dw = mk('div', 'gw-mv-dw'); dw.append(parts.area); drawer.append(dh, dw); stage.append(acc, drawer); syncAcc();
  };
  const syncAcc = () => {
    if (!acc) return;
    acc.querySelectorAll('.gw-mv-lay').forEach((d) => {
      const on = d.dataset.id === open, cs = [...d.querySelectorAll('.gw-layer')], n = cs.filter((c) => c.checked).length, k = d.querySelector('.gw-mv-count');
      d.classList.toggle('auf', on); d.querySelector('.gw-mv-t').setAttribute('aria-expanded', String(on)); d.querySelector('.gw-mv-w').inert = !on;
      if (cs.length) { k.textContent = n + '/' + cs.length; d.classList.toggle('aus', !n); }
      else if (d.dataset.id === 'farbe') { const m = d.querySelector('[data-cmode][aria-pressed=true]'); k.textContent = m ? m.textContent : ''; }
    });
  };
  const syncSel = () => {
    const s = selected();
    body.classList.toggle('gw-mv-sel', s);
    if (drawer) { drawer.classList.toggle('da', s); if (!s) drawer.classList.remove('auf'); drawer.querySelector('.gw-mv-dh b').textContent = s ? gwArea.summary() : ''; }
  };
  const size = () => { if (sec.hidden || eff === 'alt') return; body.style.setProperty('--gw-mv-h', Math.max(520, innerHeight - gwRand() - 46 - Math.round(body.getBoundingClientRect().top + scrollY)) + 'px'); };
  const apply = () => {
    const w = sec.clientWidth, next = v === 'ueberblick' && w && w < MIN_UEBERBLICK ? 'karte' : v;
    bar.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === next)));
    if (next === eff) { size(); return; }
    eff = next;
    restore();
    if (eff === 'ueberblick') { body.classList.add('gw-mv-a'); buildA(); }
    if (eff === 'karte') { body.classList.add('gw-mv-b'); buildB(); }
    size(); syncSel();
    requestAnimationFrame(() => { const st = M(); if (st && !sec.hidden && !st.moved) st.fit(null, null, true); });
  };
  const bar = mk('div', 'gw-mv-sw'); bar.setAttribute('role', 'group'); bar.setAttribute('aria-label', 'Ansicht der Karte');
  VS.forEach(([id, t]) => { const b = mk('button', null, t); b.type = 'button'; b.dataset.v = id; b.addEventListener('click', () => { v = id; keep(); apply(); }); bar.append(b); });
  sec.querySelector('.gw-sechead').append(bar);
  sec.addEventListener('change', () => setTimeout(syncAcc, 0)); sec.addEventListener('click', () => setTimeout(syncAcc, 0));
  new MutationObserver(syncSel).observe(parts.area, {childList: true});
  new MutationObserver(() => { if (!sec.hidden) apply(); }).observe(sec, {attributes: true, attributeFilter: ['hidden']});
  window.addEventListener('gw-isles', () => dash.draw('kartinseln')); window.addEventListener('resize', apply);
  if (window.ResizeObserver) new ResizeObserver(() => requestAnimationFrame(apply)).observe(sec.querySelector('.gw-sechead'));
  window.gwKarte = {view: () => eff, set: (id) => { if (VS.some((x) => x[0] === id)) { v = id; keep(); apply(); } }};
  apply();
})();
