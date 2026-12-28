// Suche mit Strg+K: Tabs, Waren, Gebäude, Rezepte, Einstellungen und gemerkte Bereiche der Karte.
// Der Index wird beim ersten Öffnen gebaut und gemerkt; ein neuer Spielstand verwirft ihn.
(function () {
  if (!window.dash || !document.querySelector('.gw-appbar')) return;   // nicht im Overlay-Fenster
  const RKEY = 'gw-suche-v1';
  const MAXHIT = 40, MAXRECENT = 8;
  const GROUPS = ['Tabs', 'Waren', 'Gebäude', 'Rezepte', 'Einstellungen', 'Gemerkte Bereiche'];
  const G = {tab: 0, item: 1, bld: 2, rec: 3, set: 4, area: 5};
  const mk = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  const rows = (id) => { const r = dash.data(id); return r.status === 'ok' && Array.isArray(r.data) ? r.data : []; };
  const stats = {build: 0, last: 0, entries: 0};

  // ---------- Treffer: Deutsch und Englisch, siehe suchtext.js ----------
  const T = window.gwText, norm = T.norm;
  function find(index, q) {
    const ts = T.toks(q), hits = [];
    if (!ts.length) return hits;
    for (const e of index) { const t = T.treffer(e, ts); if (t) hits.push({e, s: t.s, en: t.en}); }
    hits.sort((a, b) => b.s - a.s || a.e.f.k.length - b.e.f.k.length || a.e.grp - b.e.grp);
    return hits.slice(0, MAXHIT);
  }

  // ---------- Index ----------
  let base = null, baseSrc = null;
  // t = angezeigter Name, en = englischer Name (Waren, Gebäude, Rezepte)
  const entry = (key, grp, t, sub, en) => Object.assign(T.eintrag(t, en), {key, grp, t, sub: sub || '', en: en || '', ico: null, go: null, acts: []});
  const web = () => document.documentElement.classList.contains('gw-web');
  const showOnMap = (list, label) => {
    if (!window.gwNav) return;
    gwNav.show('karte');
    setTimeout(() => { if (window.gwArea && gwArea.mark) gwArea.mark(list, label); }, 80);
  };

  function build() {
    const t0 = performance.now();
    const out = [];
    // Tabs
    if (window.gwNav) (gwNav.all ? gwNav.all() : gwNav.list()).forEach((id) => {
      const a = document.querySelector('.gw-nav a[data-nav="' + id + '"] .gw-navtxt');
      const sec = document.getElementById(id);
      const sum = sec && sec.querySelector('.gw-sum');
      const e = entry('tab:' + id, G.tab, a ? a.textContent : id, sum ? sum.textContent : 'Tab');
      e.kw = norm(sum ? sum.textContent : '');
      e.go = () => gwNav.show(id, {focus: true});
      out.push(e);
    });
    // Einstellungen
    const desk = !web();
    [['overlay', 'Overlay im Spiel', 'overlay-einst', 'kacheln deckkraft schrift', true],
      ['icons', 'Spiel-Icons', 'icons-einst', 'bilder ordner', true],
      ['spieldaten', 'Spieldaten', 'spieldaten-einst', 'rezepte installation spielordner deutsch namen docs version', false],
      ['server', 'Dedicated Server', 'server-einst', 'spielstand holen api token zertifikat adresse port automatisch', true],
      ['updates', 'Updates', 'updates', 'aktualisieren version suchen installieren', true],
      ['anpassen', 'Anpassen', 'gw-pe-look', 'personalisieren design aussehen farbe navigation uebersicht', false],
      ['pe-look', 'Design hell, dunkel, System', 'gw-pe-theme', 'thema dunkelmodus hellmodus darstellung anpassen', false],
      ['pe-accent', 'Akzentfarbe', 'gw-pe-accent', 'farbe farben akzent anpassen', false],
      ['pe-scale', 'Schriftgröße', 'gw-pe-scale', 'zoom groesser kleiner text anpassen', false],
      ['pe-motion', 'Bewegung und Animationen', 'gw-pe-motion', 'animation animationen bewegung reduzieren ruhig anpassen', false],
      ['pe-density', 'Dichte kompakt, luftig', 'gw-pe-density', 'abstaende kompakt luftig anpassen', false],
      ['pe-nav', 'Tabs ein- und ausblenden, ordnen', 'gw-pe-nav', 'navigation leiste reihenfolge verschieben sortieren verstecken anpassen', false],
      ['pe-start', 'Start-Tab', 'gw-pe-start', 'startseite beim start oeffnen anpassen', false],
      ['pe-home', 'Übersicht anpassen', 'gw-pe-home', 'kacheln abschnitte reihenfolge anpassen', false],
      ['pe-pin', 'Kennzahl anheften', 'gw-pe-pin', 'ware warenbilanz kachel saldo pinnen uebersicht', false],
      ['pe-altsize', 'Größe der Alternativrezepte im Planer', 'gw-pe-altsize', 'klein mittel gross karten rezepte planer anpassen', false],
      ['pe-plan', 'Planer-Ansicht (Karten, Fluss, Bauliste)', 'gw-pe-planview', 'planer ansicht darstellung karten fluss bauliste standard anpassen', false],
      ['tour', 'Einführung', 'hilfe-einst', 'tour hilfe erste schritte', false],
      ['tasten', 'Tastenkürzel', 'tasten', 'tastatur kurzbefehle shortcuts', false]].forEach(([k, t, id, kw, dk]) => {
      if (dk && !desk) return;
      const e = entry('set:' + k, G.set, t, 'Einstellungen');
      e.kw = norm(kw);
      e.go = () => gwNav.show('einstellungen', {scrollTo: id});
      out.push(e);
    });
    if (window.gwFeedback) {
      [['idee', 'Idee vorschlagen', 'wunsch vorschlag feedback verbesserung github'], ['fehler', 'Fehler melden', 'bug problem feedback absturz github']].forEach(([k, t, kw]) => {
        const e = entry('set:fb-' + k, G.set, t, 'Feedback auf GitHub');
        e.kw = norm(kw);
        e.go = () => gwFeedback.open(k);
        out.push(e);
      });
    }
    if (window.gwSchienen) {
      const e = entry('tool:schienen', G.set, 'Schienen und Kreuzungen', 'Karte');
      e.kw = norm('schienen gleise zug zuege bahnhof station kreuzung signale weichen strecke planen');
      e.go = () => { gwNav.show('karte'); setTimeout(() => gwSchienen.zeige(true), 80); };
      out.push(e);
    }
    if (window.gwNeu) {
      const e = entry('set:neu', G.set, 'Was ist neu', 'Neuerungen je Version');
      e.kw = norm('neuerungen changelog version');
      e.go = () => gwNeu.open();
      out.push(e);
    }
    // Wiki-Daten
    const w = dash.data('wiki');
    const W = w.status === 'ok' && Array.isArray(w.data) && w.data[0] ? w.data[0] : null;
    const M = rows('machines');
    if (W) {
      const machR = new Set(), machB = new Set();
      M.forEach((m) => { if (m.r) machR.add(m.r); if (m.b) machB.add(m.b); });
      // Im Planer herstellbar: keine Rohstoffe, nichts, was nur von Hand oder gar nicht entsteht
      const L = window.gwPU && gwPU.itemList(), baubar = L ? L.byId : new Map(), planbar = new Set(window.gwPlanRecipe ? rows('recipes').filter((r) => !/^Recipe_Unpackage/.test(r.id)).map((r) => r.id) : []);
      const items = new Map(W.items.map((i) => [i.id, i]));
      const blds = new Map(W.buildings.map((b) => [b.id, b]));
      const byOut = new Map();
      W.recipes.forEach((r) => r.outs.forEach(([i]) => { if (!byOut.has(i)) byOut.set(i, []); byOut.get(i).push(r); }));
      const nameOf = (id) => (items.get(id) || blds.get(id) || {name: id}).name;
      W.items.forEach((i) => {
        const e = entry('i:' + i.id, G.item, i.name, i.raw ? 'Rohstoff' : i.liquid ? 'Flüssigkeit' : 'Ware', i.en);
        e.ico = i.id;
        e.go = () => gwWiki.open(i.id);
        const rs = byOut.get(i.id) || [];
        if (baubar.has(i.id)) e.acts.push({l: 'Im Planer öffnen', t: 'Neuer Plan mit 60 pro Minute. Der offene Plan bleibt über „zurück“ erreichbar.', plan: true, fn: () => gwPU.planFor([[i.id, 60]])});
        if (rs.some((r) => machR.has(r.id))) e.acts.push({l: 'Auf der Karte', t: 'Hersteller auf der Karte zeigen', fn: () => {
          const ids = new Set(rs.map((r) => r.id));
          showOnMap(rows('machines').filter((m) => m.r && ids.has(m.r)), i.name + ': Hersteller');
        }});
        out.push(e);
      });
      W.buildings.forEach((b) => {
        const e = entry('b:' + b.id, G.bld, b.name, b.k === 'machine' ? 'Maschine' : 'Gebäude', b.en);
        e.go = () => gwWiki.open(b.id);
        if (machB.has(b.name)) e.acts.push({l: 'Auf der Karte', t: 'Gebaute ' + b.name + ' auf der Karte zeigen', fn: () => showOnMap(rows('machines').filter((m) => m.b === b.name), b.name)});
        out.push(e);
      });
      W.recipes.forEach((r) => {
        const o = r.outs[0] && r.outs[0][0];
        if (!o) return;
        const nm = r.name.replace(/^Alternate: /, '');
        if (!r.alt && nm === nameOf(o)) return;   // Standardrezept = Ware selbst
        const e = entry('r:' + r.id, G.rec, nm, (r.alt ? 'Alternativrezept' : 'Rezept') + (r.m ? ' · ' + nameOf(r.m) : ''), T.kurz(r.en));
        e.kw = norm(r.outs.map(([i]) => nameOf(i) + ' ' + T.en(i)).join(' '));
        e.ico = o;
        e.go = () => gwWiki.open(o, r.id);
        if (baubar.has(o) && planbar.has(r.id)) e.acts.push({l: 'Im Planer öffnen', t: 'Neuer Plan mit genau diesem Rezept. Der offene Plan bleibt über „zurück“ erreichbar.', plan: true, fn: () => gwPlanRecipe(r.id)});
        if (r.alt) e.acts.push({l: 'Alternativrezepte', t: 'Tab Alternativrezepte öffnen', fn: () => gwNav.show('alternativrezepte')});
        out.push(e);
      });
    }
    stats.build = Math.round((performance.now() - t0) * 10) / 10;
    stats.entries = out.length;
    base = out;
    baseSrc = {w: W, m: M, r: dash.data('recipes').data};
  }
  function areas() {
    if (!window.gwArea || !gwArea.saved) return [];
    return gwArea.saved().map((n) => {
      const e = entry('area:' + n, G.area, n, 'Karte');
      e.go = () => { gwNav.show('karte'); setTimeout(() => gwArea.showSaved(n), 80); };
      return e;
    });
  }
  let index = [];
  function refresh() {
    const w = dash.data('wiki'), W = w.status === 'ok' && Array.isArray(w.data) && w.data[0] ? w.data[0] : null;
    const m = dash.data('machines'), M = m.status === 'ok' && Array.isArray(m.data) ? m.data : [];
    if (!base || baseSrc.w !== W || baseSrc.m !== M || baseSrc.r !== dash.data('recipes').data || baseSrc.web !== web()) { build(); baseSrc.web = web(); baseSrc.m = M; }
    index = base.concat(areas());
  }

  // ---------- Zuletzt geöffnet ----------
  const recents = () => { try { const r = JSON.parse(localStorage.getItem(RKEY) || '[]'); return Array.isArray(r) ? r.filter((k) => typeof k === 'string') : []; } catch (e) { return []; } };
  const remember = (key) => {
    const r = [key].concat(recents().filter((k) => k !== key)).slice(0, MAXRECENT);
    try { localStorage.setItem(RKEY, JSON.stringify(r)); } catch (e) { /* egal */ }
  };

  // ---------- Fenster ----------
  let root = null, input = null, list = null, prevFocus = null, flat = [], sel = 0, lastMove = '';
  function row(e, i, en) {
    const r = mk('div', 'gw-sx-row');
    r.id = 'gw-sx-o' + i;
    r.setAttribute('role', 'option');
    r.dataset.i = String(i);
    const bild = e.ico && window.gwBild && gwBild.el(e.ico);
    if (bild) r.append(bild);
    const name = mk('span', 'gw-sx-t', e.t);
    if (en) name.append(' ', T.marke(e.en));
    r.append(name, mk('span', 'gw-sx-s', e.sub));
    if (e.acts.length) {
      const a = mk('span', 'gw-sx-acts');
      e.acts.forEach((x, n) => {
        const b = mk('button', 'gw-btn gw-sx-act' + (x.plan ? ' plan' : ''), x.l);
        b.type = 'button';
        b.tabIndex = -1;
        b.title = x.t || x.l;
        b.dataset.a = String(n);
        a.append(b);
      });
      r.append(a);
    }
    return r;
  }
  function render() {
    const t0 = performance.now();
    const q = input.value.trim();
    list.replaceChildren();
    const nurEn = new Set();   // Treffer, die nur unter dem englischen Namen passen
    let groups;   // [[Überschrift, [entries]]]
    if (!q) {
      const by = new Map(index.map((e) => [e.key, e]));
      const rec = recents().map((k) => by.get(k)).filter(Boolean);
      groups = rec.length ? [['Zuletzt geöffnet', rec]] : [];
      if (!rec.length) list.append(mk('p', 'gw-sx-empty', 'Tippen, um Tabs, Waren, Gebäude und Rezepte zu finden.'));
    } else {
      const hits = find(index, q);
      const by = new Map();
      hits.forEach((h, n) => {
        const g = h.e.grp;
        if (!by.has(g)) by.set(g, {best: h.s, order: n, list: []});
        by.get(g).list.push(h.e);
        if (h.en) nurEn.add(h.e);
      });
      groups = [...by.entries()].sort((a, b) => b[1].best - a[1].best || a[0] - b[0]).map(([g, v]) => [GROUPS[g], v.list]);
      if (!groups.length) list.append(mk('p', 'gw-sx-empty', 'Nichts gefunden.'));
    }
    flat = [];
    const frag = document.createDocumentFragment();
    groups.forEach(([name, es]) => {
      frag.append(mk('div', 'gw-sx-gh', name));
      es.forEach((e) => { frag.append(row(e, flat.length, nurEn.has(e))); flat.push(e); });
    });
    list.append(frag);
    sel = Math.min(sel, Math.max(0, flat.length - 1));
    mark(false);
    stats.last = Math.round((performance.now() - t0) * 100) / 100;
  }
  function mark(scroll) {
    const old = list.querySelector('.on');
    if (old) { old.classList.remove('on'); old.removeAttribute('aria-selected'); }
    const el = list.querySelector('[data-i="' + sel + '"]');
    if (el) {
      el.classList.add('on');
      el.setAttribute('aria-selected', 'true');
      input.setAttribute('aria-activedescendant', el.id);
      if (scroll) el.scrollIntoView({block: 'nearest'});
    } else input.removeAttribute('aria-activedescendant');
  }
  function run(e, n) {
    if (!e) return;
    remember(e.key);
    close();
    const f = n == null ? e.go : e.acts[n] && e.acts[n].fn;
    if (f) { try { f(); } catch (err) { console.error(err); } }
  }
  function onKey(ev) {
    if (!root) return;
    if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); close(); }
    else if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      ev.preventDefault();
      if (!flat.length) return;
      sel = (sel + (ev.key === 'ArrowDown' ? 1 : -1) + flat.length) % flat.length;
      mark(true);
    } else if (ev.key === 'Enter') {
      ev.preventDefault();
      const e = flat[sel];
      if (e) run(e, ev.ctrlKey || ev.metaKey ? (e.acts.length ? 0 : null) : null);
    } else if (ev.key === 'Tab') ev.preventDefault();
  }
  function open() {
    if (root) { input.focus(); input.select(); return; }
    if (document.querySelector('.gw-tour, .gw-nw')) return;
    refresh();
    prevFocus = document.activeElement;
    root = mk('div', 'gw-sx');
    const shade = mk('div', 'gw-sx-shade');
    shade.addEventListener('mousedown', close);
    const box = mk('div', 'gw-sx-box');
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-label', 'Suche');
    input = mk('input', 'gw-sx-in');
    input.type = 'text';
    input.placeholder = 'Suchen …';
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-expanded', 'true');
    input.setAttribute('aria-controls', 'gw-sx-list');
    input.setAttribute('aria-label', 'Suchen');
    input.addEventListener('input', () => { sel = 0; render(); });
    list = mk('div', 'gw-sx-list');
    list.id = 'gw-sx-list';
    list.setAttribute('role', 'listbox');
    list.addEventListener('mousemove', (ev) => {
      const r = ev.target.closest('.gw-sx-row');
      if (!r || String(sel) === r.dataset.i) return;
      sel = Number(r.dataset.i);
      mark(false);
    });
    list.addEventListener('click', (ev) => {
      const r = ev.target.closest('.gw-sx-row');
      if (!r) return;
      const a = ev.target.closest('.gw-sx-act');
      run(flat[Number(r.dataset.i)], a ? Number(a.dataset.a) : null);
    });
    const foot = mk('div', 'gw-sx-foot', '↑↓ wählen · Enter öffnen · Strg+Enter im Planer oder auf der Karte öffnen · Esc schließen');
    box.append(input, list, foot);
    root.append(shade, box);
    document.body.append(root);
    document.addEventListener('keydown', onKey, true);
    sel = 0;
    render();
    input.focus();
  }
  function close() {
    if (!root) return;
    document.removeEventListener('keydown', onKey, true);
    root.remove();
    root = input = list = null;
    if (prevFocus && prevFocus.focus && document.contains(prevFocus)) prevFocus.focus({preventScroll: true});
  }

  document.addEventListener('keydown', (ev) => {
    if ((ev.ctrlKey || ev.metaKey) && !ev.altKey && !ev.shiftKey && (ev.key === 'k' || ev.key === 'K')) {
      ev.preventDefault();
      if (root) close(); else open();
    }
  });
  const btn = document.getElementById('gw-sxbtn');
  if (btn) btn.addEventListener('click', open);

  window.gwSearch = {open, close, stats, find: (q) => { refresh(); return find(index, q).map((h) => h.e.t); }};
})();
