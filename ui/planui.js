// Produktionsplaner: Steuerung, Ergebnis, Vorschläge und Seitenleiste. Rechenweg in planner.js, Grafik in plangraph.js, Spielstand-Abgleich in plangame.js.
(function () {
  if (!window.dash || !window.gwPlan) return;
  const beltFor = window.gwBelt;
  const KPI_LAST = new Map();   // letzter Wert der großen Kennzahlen (für das Hochzählen)
  const parse = (v) => (typeof v === 'string' ? JSON.parse(v) : v || []);
  dash.calc('plan', {
    inputs: ['recipes', 'items'],
    title: 'Produktionsplan',
    description: 'Fertigungsschritte, Maschinen, Bänder, Splitter, Merger und Rohstoffe für die gewählte Ware und Menge.',
    fn: (recipes, items) => window.gwPlan(recipes, items, dash.params())
  });

  const planRows = (kind) => {
    const r = dash.data('plan');
    return r.status === 'ok' && Array.isArray(r.data) ? r.data.filter((x) => x.kind === kind) : [];
  };
  const fmt = (v, d) => gwFmt(v, d == null ? (Math.abs(v - Math.round(v)) < 1e-9 ? 0 : (Math.abs(v) < 10 ? 2 : 1)) : d);
  const pct = (v) => fmt(Math.round(v * 1000) / 10, Math.abs(v * 100 - Math.round(v * 100)) < 0.05 ? 0 : 1) + ' %';
  const unitOf = (liquid) => (liquid ? ' m³' : '');
  const mwTxt = (mw) => (!mw ? '0 MW' : mw >= 1000 ? fmt(Math.round(mw / 10) / 100, 2) + ' GW' : fmt(Math.round(mw * 10) / 10, 1) + ' MW');
  const mk = (tag, cls, txt) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (txt != null) e.textContent = txt;
    return e;
  };
  const calm = () => (window.gwMotion ? gwMotion.calm() : !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches));
  // Band- oder Rohrstufe, bei mehreren Leitungen mit Aufteilung
  const beltTxt = (lines, liquid, rate) => {
    if (!lines || lines.length < 2) return beltFor(lines && lines[0] ? lines[0].rate : rate || 0, liquid);
    const tiers = lines.map((l) => beltFor(l.rate, liquid));
    const same = tiers.every((t) => t === tiers[0]);
    return lines.length + (liquid ? ' Rohre: ' : ' Bänder: ') + lines.map((l) => fmt(l.rate)).join(' + ') + unitOf(liquid) + ' (' + (same ? 'je ' + tiers[0] : tiers.join(', ')) + ')';
  };
  const HOW = {even: 'gleichmäßig aufgeteilt', fill: 'erst voll, dann Rest'};

  // Feste Farben je Ware im aktuellen Plan, in Flussrichtung vergeben.
  const CMC = new WeakMap();
  const colorMap = (rows) => {
    if (CMC.has(rows)) return CMC.get(rows);
    const lv = new Map();
    rows.forEach((r) => { if (r.kind === 'raw' || r.kind === 'step') lv.set(r.key, r.level); });
    const ids = [], seen = new Set();
    const push = (id) => { if (!seen.has(id)) { seen.add(id); ids.push(id); } };
    rows.filter((r) => r.kind === 'edge').sort((a, b) => ((lv.get(a.from) || 0) - (lv.get(b.from) || 0)) || a.item.localeCompare(b.item))
      .forEach((e) => push(e.itemId));
    rows.filter((r) => r.kind === 'step').forEach((s) => s.outs.forEach((o) => push(o.id)));
    const m = new Map(ids.map((id, i) => [id, dash.colors[i % dash.colors.length]]));
    CMC.set(rows, m);
    return m;
  };

  // Gewählter Schritt (für Hervorhebung und Seitenleiste) und Zugriff auf die aktuelle Grafik.
  // sel ist eine Knoten-Kennung der Grafik: 'step:<Ware>' oder 'byp:<Ware>'.
  let sel = null;
  let legendAll = false, suggAll = false;
  const backs = [], MAXBACK = 20;   // verlassene Pläne, der letzte zuerst zurück
  const getBack = () => backs[backs.length - 1] || null;
  const GR = {mark: () => {}, focus: () => {}, hl: () => {}};
  const selectStep = (id, focus) => {
    sel = id;
    GR.mark();
    if (focus && id) GR.focus(id);
    dash.draw('plandetail');
  };
  // Neuen Plan öffnen und den bisherigen für „zurück“ merken.
  const PKEYS = ['planItem', 'planRate', 'planPick', 'planLocked', 'planMode', 'planInputs', 'planOC', 'planClock', 'planEven', 'planSloop', 'planSplit', 'planMore', 'planByp', 'planStep'];
  const goalsLabel = () => {
    const outs = planRows('out');
    return outs.length ? outs[0].item + (outs.length > 1 ? ' + ' + (outs.length - 1) + ' weitere' : '') : '';
  };
  const openPlan = (next) => {
    const p = dash.params(), cur = {};
    PKEYS.forEach((k) => { cur[k] = p[k]; });   // auch leere Werte, sonst bliebe beim Zurück etwas vom neuen Plan stehen
    const G = window.gwProjekte;
    if (Object.keys(next).some((k) => JSON.stringify(next[k]) !== JSON.stringify(cur[k]))) backs.push({params: cur, label: goalsLabel(), pid: G ? G.openId() : null});
    if (backs.length > MAXBACK) backs.shift();
    if (G) G.setOpen(null);
    sel = null;
    dash.setParams(next);
    syncCtl(true);
  };

  // Zum Planer springen (Tab zeigen)
  const gotoPlanner = () => { if (window.gwNav) gwNav.show('planer'); };

  // ---------- Spielstand: Bilanz, Lager, Maschinen ----------
  const byItem = (id) => {
    const r = dash.data(id);
    if (r.status !== 'ok') return new Map();
    return new Map(r.data.filter((x) => x.itemId).map((x) => [x.itemId, x]));
  };
  // Überschüsse eurer Fabrik: Waren (keine Rohstoffe), von denen laut Soll mehr hergestellt als verbraucht wird
  // Was von einem Überschuss noch frei ist: andere geplante Projekte haben ihren Teil schon vergeben (projekte.js)
  const freeOf = (id) => { const b = byItem('balance').get(id), n = b ? b.net : 0; return window.gwPlanung ? window.gwPlanung.free(id, n) : n; };
  const surplusList = () => {
    const b = dash.data('balance');
    if (b.status !== 'ok') return [];
    return b.data.filter((r) => !r.raw && r.itemId && r.net >= 1).map((r) => [r.itemId, Math.floor(freeOf(r.itemId) * 10) / 10]).filter((x) => x[1] >= 1).sort((a, c) => c[1] - a[1]);
  };
  // Welche Überschüsse würde dieser Plan im Zielmodus wirklich nutzen?
  const usefulSurplus = (params) => {
    const rc = dash.data('recipes'), it = dash.data('items');
    if (rc.status !== 'ok' || it.status !== 'ok') return [];
    const have = new Set((params.planInputs || []).map((x) => String(x).split('=')[0]));
    const goals = new Set([params.planItem || 'Desc_ComputerSuper_C'].concat((params.planMore || []).map((x) => String(x).split('=')[0])));
    const cand = surplusList().filter(([id]) => !have.has(id) && !goals.has(id));
    if (!cand.length) return [];
    const rows = window.gwPlan(rc.data, it.data, Object.assign({}, params, {planMode: 'target',
      planInputs: (params.planInputs || []).concat(cand.map(([id, v]) => id + '=' + v))}));
    const used = new Map(rows.filter((r) => r.kind === 'raw' && r.supplied).map((r) => [r.itemId, r.rate]));
    return cand.filter(([id]) => used.get(id) > 1e-6);
  };
  // Neuen Plan im Zielmodus für eine oder mehrere Waren öffnen; passende Überschüsse werden zuerst genutzt.
  const planFor = (goals) => {
    if (!goals.length) return;
    const next = {planMode: 'target', planItem: goals[0][0], planRate: goals[0][1],
      planMore: goals.slice(1).map(([id, v]) => id + '=' + v), planInputs: []};
    next.planInputs = usefulSurplus(Object.assign({}, dash.params(), next)).map(([id, v]) => id + '=' + v);
    openPlan(next);
    gotoPlanner();
  };

  // In der Ansicht „Kompakt“ stehen Ein- und Ausgänge schon da
  const kompakt = () => { const e = document.getElementById('planer'); return !!e && e.classList.contains('gw-pk-on'); };
  const inputIds = () => new Set((dash.params().planInputs || []).map((x) => String(x).split('=')[0]));
  const addInputs = (pairs) => {
    const cur = (dash.params().planInputs || []).slice();
    const have = new Set(cur.map((x) => String(x).split('=')[0]));
    pairs.forEach(([id, v]) => { if (!have.has(id)) { cur.push(id + '=' + v); have.add(id); } });
    dash.setParams({planInputs: cur});
    if (!kompakt() && window.gwApp && gwApp.toast) gwApp.toast(pairs.length === 1 ? 'Als Eingang eingetragen (Mehr Optionen).' : pairs.length + ' Eingänge eingetragen (Mehr Optionen).');
  };
  const stockTxt = (amount, perMin) => {
    if (!amount) return '';
    if (!(perMin > 0)) return fmt(amount) + ' im Lager';
    const min = amount / perMin;
    if (min < 1) return fmt(amount) + ' im Lager';
    return fmt(amount) + ' im Lager (reicht ≈ ' + (min >= 120 ? fmt(Math.round(min / 6) / 10, 1) + ' h' : fmt(Math.round(min)) + ' min') + ')';
  };
  // Kurzer Abschnitt in der Seitenleiste: was eure Fabrik mit dieser Ware schon macht
  const gameBox = (box, itemId, planRate) => {
    const b = byItem('balance').get(itemId), st = byItem('storage').get(itemId);
    if (!b && !st) return;
    box.append(mk('div', 'gw-psec', 'In eurer Fabrik'));
    const kv = mk('dl', 'gw-kv');
    const add = (k, v, cls) => kv.append(mk('dt', null, k), mk('dd', cls || null, v));
    if (b) {
      add('hergestellt / verbraucht', fmt(b.produced) + ' / ' + fmt(b.consumed) + ' ' + b.unit);
      add('Bilanz', (b.net > 0 ? '+' : b.net < 0 ? '−' : '±') + fmt(Math.abs(b.net)) + ' ' + b.unit + (b.net >= 1 ? ' Überschuss' : b.net <= -0.5 ? ' Defizit' : ''), b.net >= 1 ? 'ok' : b.net <= -0.5 ? 'bad' : null);
    }
    if (st) add('Lager', stockTxt(st.amount, planRate));
    box.append(kv);
    const fr = b ? Math.floor(freeOf(itemId) * 10) / 10 : 0;
    if (b && b.net >= 1 && b.net - fr > 0.1) box.append(mk('div', 'gw-cmps', fmt(b.net - fr) + ' davon sind für andere Projekte verplant.'));
    if (b && fr >= 1 && !inputIds().has(itemId)) {
      const u = mk('button', 'gw-btn gw-btn-s', 'Überschuss als Eingang nutzen (' + fmt(fr) + ')');
      u.type = 'button';
      u.addEventListener('click', () => addInputs([[itemId, fr]]));
      box.append(u);
    }
  };

  // ---------- Feste Steuerelemente: nur zuhören und Werte setzen ----------
  const q = (s) => Array.from(document.querySelectorAll(s));
  // Höchste Band-/Rohrstufe: „freigeschaltet“ (aus dem Spielstand) oder fest Mk.1 … Mk.n
  const syncTiers = () => {
    const T = window.gwBeltTiers;
    if (!T) return;
    const p = dash.params(), have = T.unlocked();
    [['.gw-plan-belt', false, 'planBelt', have.belt], ['.gw-plan-pipe', true, 'planPipe', have.pipe]].forEach(([sel, liquid, key, h]) => {
      const all = T.all(liquid);
      const auto = 'freigeschaltet' + (h >= 1 && h <= all.length ? ' (' + all[h - 1][1] + ')' : '');
      q(sel).forEach((el) => {
        const opts = [['', auto]].concat(all.map(([cap, n], i) => [String(i + 1), n + ' · ' + gwFmt(cap, 0) + (liquid ? ' m³' : '') + '/min']));
        if (el.options.length !== opts.length || el.options[0].text !== auto) el.replaceChildren(...opts.map(([v, t]) => new Option(t, v)));
        const v = Number(p[key]);
        el.value = v >= 1 && v <= all.length ? String(v) : '';
      });
    });
  };
  const syncMiner = () => {
    const F = window.gwFoerder, p = dash.params();
    if (!F) return;
    const auto = 'höchster gebauter (Mk.' + (F.built() || 2) + ')';
    q('.gw-plan-miner').forEach((el) => {
      if (!el.options.length || el.options[0].text !== auto) el.replaceChildren(...[['', auto], ['1', 'Mk.1'], ['2', 'Mk.2'], ['3', 'Mk.3']].map(([v, t]) => new Option(t, v)));
      el.value = [1, 2, 3].includes(Number(p.planMiner)) ? String(p.planMiner) : '';
    });
    q('.gw-plan-minerclock').forEach((el) => { if (document.activeElement !== el) el.value = Math.round(F.settings(p).clock * 1e4) / 100; });
    q('.gw-plan-node').forEach((el) => { const n = F.settings(p).node; el.value = n == null ? '' : String(n); });
  };
  const syncCtl = () => {
    const p = dash.params();
    const input = p.planMode === 'input';
    q('.gw-plan-mode').forEach((el) => { el.checked = el.value === (input ? 'input' : 'target'); });
    q('.gw-planner').forEach((el) => el.classList.toggle('m-input', input));
    q('.gw-plan-rate').forEach((el) => { el.value = p.planRate || 2; });
    q('.gw-plan-locked').forEach((el) => { el.checked = !!p.planLocked; });
    q('.gw-plan-oc').forEach((el) => { el.checked = !!p.planOC; });
    q('.gw-plan-clock, .gw-plan-clockr').forEach((el) => { el.value = p.planClock || 100; el.disabled = !p.planOC; });
    q('.gw-plan-even').forEach((el) => { el.checked = !!p.planEven; });
    q('.gw-plan-byp').forEach((el) => { el.checked = !!p.planByp; });
    q('.gw-plan-sloop').forEach((el) => { el.value = ['last', 'all'].includes(p.planSloop) ? p.planSloop : 'none'; });
    syncTiers();
    syncMiner();
    q('.gw-plan-split').forEach((el) => { el.value = ['even', 'fill'].includes(p.planSplit) ? p.planSplit : 'auto'; });
  };

  // ---------- „Mehr Optionen“: eigenes Fenster über dem Planer. Änderungen wirken sofort, oben laufen die Kennzahlen mit. ----------
  const optBox = document.getElementById('plan-opts');
  const syncOpt = () => q('#plan-optbtn').forEach((b) => { b.setAttribute('aria-expanded', String(optBox.open)); b.classList.toggle('on', optBox.open); });
  // Geteilte Ansicht: das Fenster deckt nur die Hälfte des Planers ab, die andere Seite bleibt bedienbar.
  const optSec = document.getElementById('planer'), optMain = optSec.parentElement;
  const geteilt = () => optMain.classList.contains('gw-split');
  const schleier = document.createElement('div');
  schleier.className = 'gw-poveil';
  schleier.hidden = true;
  optBox.before(schleier);
  let still = [];
  // Bezugspunkt von position:fixed ist je nach Browser das Fenster oder die Hälfte selbst: erst auf 0 setzen, messen, dann schieben
  const optLage = () => {
    if (schleier.hidden) return;
    schleier.style.left = schleier.style.top = '0px';
    const n = schleier.getBoundingClientRect(), s = optSec.getBoundingClientRect(), x = s.left - n.left, y = s.top - n.top;
    const w = optSec.clientWidth, h = Math.min(s.height, innerHeight - s.top);
    Object.assign(schleier.style, {left: x + 'px', top: y + 'px', width: s.width + 'px', height: h + 'px'});
    const bw = Math.min(860, w - 16);
    Object.assign(optBox.style, {width: bw + 'px', maxHeight: Math.min(820, h - 16) + 'px', left: x + (w - bw) / 2 + 'px'});
    optBox.style.top = y + Math.max(8, (h - optBox.offsetHeight) / 2) + 'px';
  };
  const optHalb = (on) => {
    optBox.classList.toggle('halb', on);
    optSec.classList.toggle('gw-pohalt', on);
    schleier.hidden = !on;
    still.forEach((e) => { e.inert = false; });
    still = [];
    if (!on) { optBox.removeAttribute('style'); return; }
    // Der verdeckte Teil des Planers ist auch für die Tastatur zu
    for (let e = optBox; e !== optSec; e = e.parentElement) for (const g of e.parentElement.children) if (g !== e && g !== schleier && !g.inert) { g.inert = true; still.push(g); }
  };
  const setOpts = (on) => {
    if (!!on === optBox.open) return;
    if (on) {
      if (geteilt()) { optBox.show(); optHalb(true); optLage(); } else optBox.showModal();
      optBox.querySelector('.gw-pobody').scrollTop = 0;
      document.getElementById('plan-opts-h').focus({preventScroll: true});
      if (dash.drawStale) dash.drawStale(optBox);
    } else { optHalb(false); optBox.close(); }
    syncOpt();
  };
  optBox.addEventListener('close', syncOpt);
  optBox.querySelector('.gw-plan-optx').addEventListener('click', () => setOpts(false));
  schleier.addEventListener('click', () => setOpts(false));
  const optRo = new ResizeObserver(optLage);
  optRo.observe(optSec); optRo.observe(optBox);
  window.addEventListener('resize', optLage);
  window.addEventListener('scroll', optLage, {passive: true});
  // Teilung an oder aus, während das Fenster offen ist: in der passenden Art neu öffnen
  new MutationObserver(() => {
    if (!optBox.open || optSec.hidden) return;
    if (geteilt() !== optBox.classList.contains('halb')) { setOpts(false); setOpts(true); } else optLage();
  }).observe(optMain, {attributes: true, attributeFilter: ['class']});
  // Klick neben das Fenster schließt. Zählt nur, wenn er auch dort begonnen hat (nicht beim Markieren von Text).
  const beside = (ev) => { const r = optBox.getBoundingClientRect(); return ev.target === optBox && (ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top || ev.clientY > r.bottom); };
  let downBeside = false;
  optBox.addEventListener('pointerdown', (ev) => { downBeside = beside(ev); });
  optBox.addEventListener('click', (ev) => { if (downBeside && beside(ev)) setOpts(false); });
  // Esc schließt zuerst eine offene Warenliste oder Erklärung, erst danach das Fenster
  optBox.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && optBox.querySelector('.gw-combo-pop:not([hidden]), .gw-info-pop:not([hidden])')) ev.preventDefault();
    else if (ev.key === 'Escape' && !optBox.matches(':modal')) { ev.preventDefault(); ev.stopPropagation(); setOpts(false); }
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'k') setOpts(false);   // die Suche liegt sonst dahinter
  }, true);
  // Sprung in einen anderen Tab (z. B. ins Wiki): das Fenster darf nicht unsichtbar offen bleiben
  new MutationObserver(() => { if (document.getElementById('planer').hidden) setOpts(false); }).observe(document.getElementById('planer'), {attributes: true, attributeFilter: ['hidden']});
  dash.draw('planoptsum', (el) => { const t = planRows('total')[0]; el.textContent = t ? fmt(t.machines) + ' Maschinen · ' + mwTxt(t.mw) : ''; });
  // Was ist in den Optionen gerade abweichend vom Standard? Die Zahl am Knopf zählt die Bereiche.
  const optActive = () => {
    const p = dash.params(), a = [];
    if ((p.planMore || []).length) a.push('weitere Endprodukte');
    if ((p.planInputs || []).length) a.push('vorhandene Eingänge');
    if (p.planOC || p.planEven || ['last', 'all'].includes(p.planSloop) || ['even', 'fill'].includes(p.planSplit) || (p.planStep || []).length) a.push('Takt, Somersloops oder Leitungen');
    if (p.planLocked) a.push('gesperrte Rezepte');
    if (p.planByp) a.push('Nebenprodukte wiederverwenden');
    return a;
  };
  dash.draw('planoptn', (n) => {
    const a = optActive();
    n.hidden = !a.length;
    n.textContent = a.length;
    if (n.parentNode) n.parentNode.title = a.length ? 'Aktiv: ' + a.join(', ') : 'Weitere Endprodukte, Eingänge, Takt, Somersloops, gesperrte Rezepte, Meine Pläne';
  });
  q('#plan-optbtn').forEach((b) => b.addEventListener('click', () => setOpts(!optBox.open)));
  // Ansichtswahl (kommt aus planviews.js) in die obere Zeile setzen, sobald alle Skripte geladen sind
  const moveSwitch = () => {
    const sw = document.querySelector('#planer .gw-pv-switch'), slot = document.getElementById('plan-viewslot');
    if (sw && slot) slot.append(sw);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', moveSwitch); else setTimeout(moveSwitch, 0);
  syncCtl(true);

  q('.gw-plan-mode').forEach((el) => el.addEventListener('change', () => {
    if (!el.checked) return;
    const next = {planMode: el.value};
    // Beim Wechsel ohne Eingänge den größten Rohstoffbedarf als Startwert vorschlagen.
    if (el.value === 'input' && !(dash.params().planInputs || []).length) {
      const top = planRows('raw').filter((r) => r.raw).sort((a, b) => b.rate - a.rate)[0];
      if (top) next.planInputs = [top.itemId + '=' + Math.ceil(top.rate)];
    }
    dash.setParams(next);
    syncCtl(true);
    if (el.value === 'input' && !kompakt()) setOpts(true);   // außerhalb von „Kompakt“ stehen die Eingänge nur dort
  }));
  q('.gw-plan-rate').forEach((el) => el.addEventListener('change', () => { const v = Number(el.value); if (v > 0) dash.setParams({planRate: v}); else syncCtl(); }));
  q('.gw-plan-locked').forEach((el) => el.addEventListener('change', () => dash.setParams({planLocked: el.checked})));
  q('.gw-plan-oc').forEach((el) => el.addEventListener('change', () => { dash.setParams({planOC: el.checked}); syncCtl(); }));
  const setClock = (v) => {
    v = Math.min(250, Math.max(1, Math.round(Number(v) || 100)));
    q('.gw-plan-clock, .gw-plan-clockr').forEach((el) => { el.value = v; });
    dash.setParams({planClock: v});
  };
  q('.gw-plan-clockr').forEach((el) => {
    el.addEventListener('input', () => q('.gw-plan-clock').forEach((n) => { n.value = el.value; }));
    el.addEventListener('change', () => setClock(el.value));
  });
  q('.gw-plan-clock').forEach((el) => el.addEventListener('change', () => setClock(el.value)));
  q('.gw-plan-even').forEach((el) => el.addEventListener('change', () => dash.setParams({planEven: el.checked})));
  q('.gw-plan-byp').forEach((el) => el.addEventListener('change', () => dash.setParams({planByp: el.checked})));
  q('.gw-plan-sloop').forEach((el) => el.addEventListener('change', () => dash.setParams({planSloop: el.value})));
  q('.gw-plan-belt').forEach((el) => el.addEventListener('change', () => dash.setParams({planBelt: el.value ? Number(el.value) : null})));
  q('.gw-plan-pipe').forEach((el) => el.addEventListener('change', () => dash.setParams({planPipe: el.value ? Number(el.value) : null})));
  q('.gw-plan-miner').forEach((el) => el.addEventListener('change', () => dash.setParams({planMiner: el.value ? Number(el.value) : null})));
  q('.gw-plan-node').forEach((el) => el.addEventListener('change', () => dash.setParams({planNode: el.value === '' ? null : Number(el.value)})));
  q('.gw-plan-minerclock').forEach((el) => el.addEventListener('change', () => { const v = Number(el.value); if (el.value !== '' && v >= 1 && v <= 250) dash.setParams({planMinerClock: Math.round(v * 100) / 100}); else syncMiner(); }));
  q('.gw-plan-split').forEach((el) => el.addEventListener('change', () => dash.setParams({planSplit: el.value})));
  q('.gw-plan-addin').forEach((b) => b.addEventListener('click', () => {
    const cur = (dash.params().planInputs || []).slice();
    const have = new Set(cur.map((s) => String(s).split('=')[0]));
    const next = planRows('raw').filter((r) => r.raw && !have.has(r.itemId)).sort((a, b) => b.rate - a.rate)[0];
    cur.push((next ? next.itemId : 'Desc_LiquidOil_C') + '=' + (next ? Math.ceil(next.rate) : 600));
    dash.setParams({planInputs: cur});
  }));
  q('.gw-plan-reset').forEach((b) => b.addEventListener('click', () => { sel = null; backs.length = 0; if (window.gwProjekte) window.gwProjekte.setOpen(null); dash.resetParams(); syncCtl(true); }));
  // Weiteres Endprodukt: zuletzt gesuchte Ware oder ein typisches Bauteil, danach gleich die Suche öffnen
  let focusMore = -1;
  q('.gw-plan-addmore').forEach((b) => b.addEventListener('click', () => {
    const p = dash.params();
    const cur = (p.planMore || []).slice();
    const have = new Set(cur.map((x) => String(x).split('=')[0]).concat([p.planItem || 'Desc_ComputerSuper_C']));
    const pool = getRecent().concat(['Desc_ModularFrameHeavy_C', 'Desc_Computer_C', 'Desc_MotorLightweight_C', 'Desc_ModularFrameFused_C', 'Desc_CircuitBoard_C', 'Desc_IronPlate_C']);
    const id = pool.find((x) => !have.has(x));
    if (!id) return;
    cur.push(id + '=' + (p.planMode === 'input' ? 1 : Math.max(1, Math.round(Number(p.planRate) || 2))));
    focusMore = cur.length - 1;
    setOpts(true);
    dash.setParams({planMore: cur});
  }));

  // Großansicht: Vollbild, sonst feste Ebene über der Seite.
  const views = () => q('.gw-planview');
  const setBig = (on) => {
    views().forEach((v) => v.classList.toggle('big', on));
    q('.gw-plan-big').forEach((b) => { b.hidden = on; });
    q('.gw-plan-small').forEach((b) => { b.hidden = !on; });
    dash.draw('plangraph');
  };
  q('.gw-plan-big').forEach((b) => b.addEventListener('click', () => {
    const v = views()[0];
    if (!v) return;
    setBig(true);
    const fs = v.requestFullscreen ? v.requestFullscreen() : null;
    if (fs && fs.catch) fs.catch(() => { if (v.scrollIntoView) v.scrollIntoView({block: 'start'}); });
    else if (!fs && v.scrollIntoView) v.scrollIntoView({block: 'start'});
  }));
  q('.gw-plan-small').forEach((b) => b.addEventListener('click', () => {
    if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
    setBig(false);
  }));
  document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement && views().some((v) => v.classList.contains('big'))) setBig(false);
  });
  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && !document.fullscreenElement && views().some((v) => v.classList.contains('big'))) setBig(false);
  });

  // ---------- Waren-Suche ----------
  const GROUPS = [['recent', 'Zuletzt gewählt'], ['space', 'Weltraumlift-Teile'], ['ingot', 'Barren'], ['basic', 'Grundteile'],
    ['parts', 'Bauteile'], ['complex', 'Komplexe Teile'], ['fluid', 'Flüssigkeiten und Chemie'], ['pack', 'Verpackt'],
    ['gear', 'Munition und Ausrüstung'], ['end', 'Teilchenbeschleuniger, Konverter, Quantenkodierer'], ['other', 'Sonstiges']];
  // Waren, die nicht in die Maschinengruppen gehören (nach Klassenname, sprachunabhängig)
  const GEAR = /^Desc_(Rebar|NobeliskExplosive|NobeliskGas|NobeliskNuke|NobeliskShatter|NobeliskCluster|Cartridge|PortableMiner|Filter)/i;
  const PACKED = /^Desc_(Fuel_C|PackagedWater|PackagedOil|PackagedBiofuel|PackagedAlumina|PackagedSulfuricAcid|PackagedNitricAcid|PackagedNitrogenGas|PackagedOilResidue|PackagedRocketFuel|PackagedIonizedFuel|PackagedTurboFuel|TurboFuel_C|RocketFuel_C|IonizedFuel_C|LiquidBiofuel)/;
  const RECENT = 'gw-plan-recent-v1';
  const getRecent = () => {
    try { const a = JSON.parse(localStorage.getItem(RECENT) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; }
  };
  const addRecent = (id) => {
    try { localStorage.setItem(RECENT, JSON.stringify([id].concat(getRecent().filter((x) => x !== id)).slice(0, 6))); } catch (e) {}
  };

  // Liste aller herstellbaren Waren mit Gruppe, einmal je Datensatz
  const LISTC = new WeakMap();
  const itemList = () => {
    const it = dash.data('items'), rc = dash.data('recipes');
    if (it.status !== 'ok' || rc.status !== 'ok') return null;
    const hit = LISTC.get(rc.data);
    if (hit && hit.items === it.data) return hit;
    const by = new Map();
    rc.data.forEach((r) => {
      window.gwMach.learn(r.machine, r.machineId);
      if (/^Recipe_Unpackage/.test(r.id)) return;
      const m = parse(r.outs)[0][0];
      if (!by.has(m)) by.set(m, []);
      by.get(m).push(r);
    });
    const list = it.data.filter((i) => i.producible && !i.raw && by.has(i.id)).map((i) => {
      const rs = by.get(i.id);
      const std = rs.find((r) => r.std) || rs[0];
      let g = window.gwMach.group(std.machineId || std.machine) || 'other';
      if (i.id.startsWith('Desc_SpaceElevatorPart')) g = 'space';
      else if (GEAR.test(i.id)) g = 'gear';
      return {id: i.id, name: i.name, g, machine: std.machine, locked: !rs.some((r) => r.unlocked)};
    }).sort((a, b) => a.name.localeCompare(b.name));
    const v = {items: it.data, list, byId: new Map(list.map((x) => [x.id, x]))};
    LISTC.set(rc.data, v);
    return v;
  };

  // Suchfeld mit Liste nach Gruppen; onPick bekommt die gewählte Ware
  let comboN = 0;
  const itemCombo = (cur, onPick, label) => {
    const {list, byId} = itemList();
    const curName = (byId.get(cur) || {name: cur}).name;
    const pid = 'gw-combo-pop-' + (++comboN);
    const wrap = mk('div', 'gw-combo');
    const inp = mk('input', 'gw-combo-in');
    inp.type = 'text';
    inp.autocomplete = 'off';
    inp.spellcheck = false;
    inp.value = curName;
    inp.setAttribute('role', 'combobox');
    inp.setAttribute('aria-autocomplete', 'list');
    inp.setAttribute('aria-expanded', 'false');
    inp.setAttribute('aria-label', label);
    inp.setAttribute('aria-controls', pid);
    const btn = mk('button', 'gw-combo-btn', '▾');
    btn.type = 'button';
    btn.tabIndex = -1;
    btn.setAttribute('aria-label', 'Alle Waren zeigen');
    const pop = mk('div', 'gw-combo-pop');
    pop.id = pid;
    pop.setAttribute('role', 'listbox');
    pop.hidden = true;
    let opts = [], active = -1;

    const close = () => { pop.hidden = true; inp.setAttribute('aria-expanded', 'false'); inp.removeAttribute('aria-activedescendant'); };
    const choose = (id) => {
      addRecent(id);
      close();
      inp.value = (byId.get(id) || {name: id}).name;
      if (id !== cur) onPick(id);
      inp.blur();
    };
    const setActive = (i) => {
      active = i;
      opts.forEach((o, j) => o.classList.toggle('on', j === i));
      if (opts[i]) {
        inp.setAttribute('aria-activedescendant', opts[i].id);
        if (opts[i].scrollIntoView) opts[i].scrollIntoView({block: 'nearest'});
      }
    };
    const fill = (text) => {
      const t = text.trim(), hits = t ? window.gwText.filter(list, t, window.gwText.ware) : [], by = new Map(hits.map((h) => [h.x, h]));
      pop.replaceChildren();
      opts = [];
      active = -1;
      const recent = t ? [] : getRecent().filter((id) => byId.has(id)).map((id) => byId.get(id));
      GROUPS.forEach(([g, glabel]) => {
        const arr = g === 'recent' ? recent : list.filter((x) => x.g === g && (!t || by.has(x)));
        if (!arr.length) return;
        const h = mk('div', 'gw-combo-grp', glabel);
        h.setAttribute('role', 'presentation');
        pop.append(h);
        arr.forEach((x) => {
          const o = mk('div', 'gw-combo-opt' + (x.id === cur ? ' cur' : '') + (x.locked ? ' locked' : ''));
          o.id = pid + '-' + opts.length;
          o.dataset.id = x.id;
          o.setAttribute('role', 'option');
          o.setAttribute('aria-selected', String(x.id === cur));
          const nm = mk('span', null, x.name);
          if (t && by.get(x).en) nm.append(' ', window.gwText.marke(window.gwText.en(x.id)));
          o.append(nm, mk('span', 'gw-combo-m', x.locked ? 'noch gesperrt' : x.machine));
          o.addEventListener('mousedown', (ev) => ev.preventDefault());
          o.addEventListener('click', () => choose(x.id));
          opts.push(o);
          pop.append(o);
        });
      });
      if (!opts.length) pop.append(mk('div', 'gw-combo-grp', 'Keine Ware gefunden.'));
      return hits.length ? opts.findIndex((o) => o.dataset.id === hits[0].x.id) : 0;   // bester Treffer, für Enter
    };
    const open = (text) => { const best = fill(text); pop.hidden = false; inp.setAttribute('aria-expanded', 'true'); return best; };
    inp.addEventListener('focus', () => { inp.select(); open(''); });
    inp.addEventListener('input', () => { const best = open(inp.value); if (opts.length && inp.value.trim()) setActive(best); });
    inp.addEventListener('keydown', (ev) => {
      if (ev.key === 'ArrowDown') { ev.preventDefault(); if (pop.hidden) open(''); setActive(Math.min(opts.length - 1, active + 1)); }
      else if (ev.key === 'ArrowUp') { ev.preventDefault(); setActive(Math.max(0, active - 1)); }
      else if (ev.key === 'Enter') { ev.preventDefault(); if (opts[active]) choose(opts[active].dataset.id); }
      else if (ev.key === 'Escape') { close(); inp.value = curName; inp.blur(); }
    });
    inp.addEventListener('blur', () => setTimeout(() => { close(); inp.value = curName; }, 150));
    btn.addEventListener('mousedown', (ev) => ev.preventDefault());
    btn.addEventListener('click', () => {
      if (!pop.hidden) { close(); return; }
      if (document.activeElement === inp) open(''); else inp.focus();
    });
    wrap.append(inp, btn, pop);
    return {wrap, inp};
  };

  dash.draw('planpick', (box) => {
    const it = dash.data('items'), rc = dash.data('recipes');
    if (it.status === 'loading' || rc.status === 'loading') return;
    if (it.status !== 'ok' || rc.status !== 'ok') { box.textContent = '—'; return; }
    const cur = dash.params().planItem || 'Desc_ComputerSuper_C';
    box.replaceChildren(itemCombo(cur, (id) => { sel = null; dash.setParams({planItem: id}); }, 'Ware suchen').wrap);
  });

  // ---------- Weitere Endprodukte ----------
  dash.draw('planmore', (box) => {
    if (!itemList()) { if (dash.data('items').status !== 'loading') box.replaceChildren(); return; }
    const p = dash.params();
    const list = (p.planMore || []).map((x) => String(x).split('='));
    const save = (arr) => dash.setParams({planMore: arr.map(([id, v]) => id + '=' + v)});
    const steps = planRows('step');
    const mainId = p.planItem || 'Desc_ComputerSuper_C';
    const outs = new Map(planRows('out').map((o) => [o.itemId, o]));
    box.replaceChildren(...list.map(([id, v], idx) => {
      const row = mk('div', 'gw-inrow gw-morerow');
      const c = itemCombo(id, (nid) => { const a = list.slice(); a[idx] = [nid, a[idx][1]]; save(a); }, 'Weiteres Endprodukt ' + (idx + 1));
      const num = mk('input');
      num.type = 'number'; num.min = '0'; num.step = 'any'; num.value = v;
      num.setAttribute('aria-label', 'Menge pro Minute für Endprodukt ' + (idx + 2));
      num.onchange = () => { const a = list.slice(); a[idx] = [a[idx][0], Math.max(0, Number(num.value) || 0)]; save(a); };
      const o = outs.get(id);
      const liquid = !!(o && o.liquid);
      let st;
      if (id === mainId) st = mk('span', 'gw-inst warn', 'ist schon das erste Endprodukt');
      else if (!o) st = mk('span', 'gw-inst', 'wird nicht geplant');
      else {
        const n = steps.filter((x) => x.forGoals.length > 1 && x.forGoals.includes(o.item)).length;
        st = mk('span', 'gw-inst' + (n ? ' ok' : ''), n ? 'teilt ' + n + (n === 1 ? ' Zwischenprodukt' : ' Zwischenprodukte') + ' mit den anderen' : 'eigene Linie, nichts geteilt');
      }
      const del = mk('button', 'gw-x', '×');
      del.type = 'button';
      del.setAttribute('aria-label', 'Endprodukt ' + (idx + 2) + ' entfernen');
      del.onclick = () => save(list.filter((x, j) => j !== idx));
      row.append(c.wrap, num, mk('span', 'lbl', liquid ? 'm³/min' : '/min'), st, del);
      return row;
    }));
    if (!list.length) box.append(mk('span', 'lbl', 'Keine.'));
    if (focusMore >= 0) {
      const inp = box.querySelectorAll('.gw-combo-in')[focusMore];
      focusMore = -1;
      if (inp) setTimeout(() => inp.focus(), 0);
    }
  });

  dash.draw('planmoresum', (el) => {
    const n = (dash.params().planMore || []).length;
    const t = planRows('total')[0];
    const sh = t && t.shared ? t.shared.split(', ').length : 0;
    el.textContent = n ? n + (n === 1 ? ' weiteres' : ' weitere') + (sh ? ' · ' + sh + ' Zwischenprodukte gemeinsam' : '') : 'keine';
  });

  // ---------- Eingänge ----------
  // Auch Waren ohne eigenes Rezept (Uranium Waste, Holz, Power Slugs) sind Zutaten und können angeliefert werden.
  const INGR = new WeakMap();
  const isIngredient = (id) => {
    const rc = dash.data('recipes');
    if (rc.status !== 'ok') return false;
    if (!INGR.has(rc.data)) INGR.set(rc.data, new Set([].concat(...rc.data.map((r) => parse(r.ins).map((x) => x[0])))));
    return INGR.get(rc.data).has(id);
  };
  dash.draw('planinputs', (box) => {
    const it = dash.data('items');
    if (it.status !== 'ok') { box.replaceChildren(); return; }
    const raws = it.data.filter((i) => i.raw).sort((a, b) => a.name.localeCompare(b.name));
    const mids = it.data.filter((i) => !i.raw && (i.producible || isIngredient(i.id))).sort((a, b) => a.name.localeCompare(b.name));
    const byId = new Map(it.data.map((i) => [i.id, i]));
    const need = new Map(planRows('raw').map((r) => [r.itemId, r]));
    const list = (dash.params().planInputs || []).map((s) => String(s).split('='));
    const save = (arr) => dash.setParams({planInputs: arr.map(([id, v]) => id + '=' + v)});
    const goalIds = new Set(planRows('out').map((o) => o.itemId));
    box.replaceChildren(...list.map(([id, v], idx) => {
      const row = mk('div', 'gw-inrow');
      const sel2 = mk('select', 'dash-select');
      sel2.setAttribute('aria-label', 'Eingang ' + (idx + 1));
      [['Rohstoffe', raws], ['Zwischenprodukte', mids]].forEach(([label, arr]) => {
        const og = document.createElement('optgroup');
        og.label = label;
        arr.forEach((o) => og.append(new Option(o.name, o.id)));
        sel2.append(og);
      });
      sel2.value = id;
      sel2.onchange = () => { const a = list.slice(); a[idx] = [sel2.value, a[idx][1]]; save(a); };
      const num = mk('input');
      num.type = 'number'; num.min = '0'; num.step = 'any'; num.value = v;
      num.setAttribute('aria-label', 'Menge pro Minute für Eingang ' + (idx + 1));
      num.onchange = () => { const a = list.slice(); a[idx] = [a[idx][0], Math.max(0, Number(num.value) || 0)]; save(a); };
      const liquid = !!(byId.get(id) || {}).liquid;
      const unit = mk('span', 'lbl', liquid ? 'm³/min' : '/min');
      const r = need.get(id);
      let st;
      if (goalIds.has(id)) st = mk('span', 'gw-inst warn', 'ist ein Endprodukt und zählt hier nicht');
      else if (!r) st = mk('span', 'gw-inst', 'wird nicht gebraucht');
      else if (r.made > 1e-6) st = mk('span', 'gw-inst ok', 'wird ganz genutzt · den Rest (' + fmt(r.made) + unitOf(liquid) + ') stellt der Plan her');
      else if (r.left >= -1e-6) st = mk('span', 'gw-inst ok', 'gebraucht ' + fmt(r.rate) + unitOf(liquid) + ' · übrig ' + fmt(Math.max(0, r.left)) + unitOf(liquid));
      else st = mk('span', 'gw-inst bad', 'gebraucht ' + fmt(r.rate) + unitOf(liquid) + ' · fehlt ' + fmt(-r.left) + unitOf(liquid));
      const del = mk('button', 'gw-x', '×');
      del.type = 'button';
      del.setAttribute('aria-label', 'Eingang ' + (idx + 1) + ' entfernen');
      del.onclick = () => save(list.filter((x, j) => j !== idx));
      row.append(sel2, num, unit, st, del);
      return row;
    }));
    if (!list.length) {
      box.append(mk('span', 'lbl', dash.params().planMode === 'input'
        ? 'Mit „+ Eingang“ festlegen, z. B. 1.800 m³ Crude Oil.'
        : 'Keine, alles aus Rohstoffen.'));
    }
  });

  dash.draw('planinsum', (el) => {
    const n = (dash.params().planInputs || []).length;
    const short = planRows('raw').filter((r) => r.supplied && r.left < -1e-6).length;
    el.textContent = n ? n + (n === 1 ? ' Eingang' : ' Eingänge') + (short ? ' · ' + short + (short === 1 ? ' reicht nicht' : ' reichen nicht') : '') : 'keine';
  });

  dash.draw('planadvsum', (el) => {
    const p = dash.params(), t = planRows('total')[0];
    const parts = [p.planOC ? 'Takt ' + fmt(Number(p.planClock) || 100) + ' %' : 'Takt 100 %'];
    if (p.planEven) parts.push('gleichmäßig');
    if ((p.planStep || []).length) parts.push((p.planStep.length === 1 ? '1 Schritt' : p.planStep.length + ' Schritte') + ' eigens eingestellt');
    parts.push({last: 'Sloops im letzten Schritt', all: 'Sloops in allen Maschinen'}[p.planSloop] || 'keine Somersloops');
    if (t && t.shards) parts.push(fmt(t.shards) + ' Power Shards');
    parts.push({even: 'Leitungen gleichmäßig', fill: 'Leitungen voll + Rest'}[p.planSplit] || 'Leitungen automatisch');
    const T = window.gwBeltTiers;
    if (T) {
      T.set(p);
      const b = T.list(false), r = T.list(true);
      parts.push('Band bis ' + b[b.length - 1][1], 'Rohr bis ' + r[r.length - 1][1]);
    }
    if (window.gwFoerder) { const m = window.gwFoerder.settings(p); parts.push('Miner Mk.' + m.mk + (m.clock !== 1 ? ' ' + fmt(m.clock * 100) + ' %' : '')); }
    syncTiers();
    syncMiner();
    el.textContent = parts.join(' · ');
  });

  const goBack = () => {
    const back = backs.pop();
    if (!back) return;
    if (window.gwProjekte) window.gwProjekte.setOpen(back.pid);
    sel = null;
    dash.setParams(back.params);
    syncCtl(true);
  };
  // Gibt es für eine Ware nur gesperrte Rezepte, rechnet der Plan trotzdem damit. Das muss man sehen.
  const lockedLine = () => {
    const l = planRows('step').filter((s) => s.locked);
    if (!l.length || dash.params().planLocked) return null;
    return mk('div', 'gw-res-lock', (l.length === 1 ? 'Noch nicht freigeschaltet: ' : l.length + ' Rezepte noch nicht freigeschaltet: ') + l.slice(0, 4).map((s) => s.recipe).join(', ')
      + (l.length > 4 ? ' und ' + (l.length - 4) + ' weitere' : '') + '. So lässt sich der Plan erst später bauen.');
  };

  // ---------- Ergebniszeile ----------
  dash.draw('plansummary', (box) => {
    const r = dash.data('plan');
    if (r.status === 'loading') return;
    box.classList.remove('dash-skeleton');
    if (r.status !== 'ok') { box.textContent = 'Der Plan konnte nicht berechnet werden.'; return; }
    const t = planRows('total')[0], outs = planRows('out'), out = outs[0];
    if (!t || !out) { box.textContent = '—'; return; }
    const main = mk('div', 'gw-res-main');
    const big = outs.length > 3 ? outs.slice(0, 1) : outs;
    big.forEach((o, i) => {
      if (i) main.append(mk('span', 'gw-res-plus', '+'));
      main.append(mk('span', 'gw-res-num', fmt(o.rate)), mk('span', 'gw-res-unit', ' ' + o.item + unitOf(o.liquid)));
    });
    main.append(mk('span', 'gw-res-unit', ' pro Minute'));
    let moreLine = null;
    if (outs.length > 3) {
      moreLine = mk('div', 'gw-res-more');
      moreLine.append(document.createTextNode('und ' + (outs.length - 1) + ' weitere: '));
      outs.slice(1).forEach((o, i) => {
        if (i) moreLine.append(document.createTextNode(' · '));
        moreLine.append(mk('b', null, fmt(o.rate) + unitOf(o.liquid)), document.createTextNode(' ' + o.item));
      });
    }
    const fixedNames = outs.slice(1).map((o) => o.item).join(', ');
    let subTxt = t.mode === 'input'
      ? (t.limitBy ? 'Maximum, begrenzt durch ' + t.limitBy + (fixedNames ? ' (nach ' + fixedNames + ')' : '') + '.'
        : 'Keiner eurer Eingänge wird für ' + out.item + ' gebraucht.')
      : (outs.length > 1 ? 'In einer Fabrik.' : '');
    if (t.unused) { const un = t.unused.split(', '); subTxt += un.length > 5 ? ' ' + un.length + ' Eingänge ungenutzt.' : ' Ungenutzt: ' + t.unused + '.'; }
    // Drei große Kennzahlen, die übrigen als kleine Pillen darunter
    const rawSum = planRows('raw').filter((r) => r.raw).reduce((a, r) => a + r.rate, 0);
    const kpis = mk('div', 'gw-kpis');
    const kpi = (v, l, title) => {
      const k = mk('div', 'gw-kpi'), b = mk('b', 'gw-kpi-v', v);
      k.append(b, mk('span', 'gw-kpi-l', l));
      if (title) k.title = title;
      kpis.append(k);
      // nach einer Änderung (Rezept, Menge, Ziel) vom alten zum neuen Wert zählen
      const prev = KPI_LAST.get(l);
      KPI_LAST.set(l, v);
      if (prev != null && window.gwMotion) requestAnimationFrame(() => gwMotion.count(b, prev, v));
    };
    kpi(fmt(t.machines), 'Maschinen', t.mix);
    kpi(mwTxt(t.mw), 'Strom', 'Fertigung ohne Miner und Pumpen');
    kpi(fmt(Math.round(rawSum * 10) / 10), 'Rohstoffe/min', 'Summe aller Rohstoffe pro Minute, Flüssigkeiten in m³ mitgezählt (' + fmt(t.rawKinds) + (t.rawKinds === 1 ? ' Rohstoffart' : ' Rohstoffarten') + ')');
    const chips = mk('div', 'gw-chips');
    const chip = (v, l, title) => {
      const c = mk('span', 'gw-chip');
      c.append(mk('b', null, v), document.createTextNode(' ' + l));
      if (title) c.title = title;
      chips.append(c);
    };
    chip(fmt(t.steps), t.steps === 1 ? 'Schritt' : 'Schritte');
    chip(fmt(t.splitters), 'Splitter');
    chip(fmt(t.mergers), 'Merger');
    if (t.junctions) chip(fmt(t.junctions), 'Rohr-Abzweige');
    chip(fmt(t.rawKinds), t.rawKinds === 1 ? 'Rohstoffart' : 'Rohstoffarten');
    if (t.shards) chip(fmt(t.shards), 'Power Shards');
    if (t.sloops) chip(fmt(t.sloops), 'Somersloops');
    if (t.sinkPts) chip(fmt(t.sinkPts), 'Sink-Punkte/min', 'Wert der Ausgabe im AWESOME Sink');
    box.replaceChildren(main);
    if (moreLine) box.append(moreLine);
    if (subTxt.trim()) box.append(mk('div', 'gw-res-sub', subTxt.trim()));
    box.append(kpis, chips);
    const short = planRows('raw').filter((x) => x.supplied && x.left < -1e-6);
    if (short.length) {
      const bar = mk('div', 'gw-short');
      bar.append(mk('span', null, 'Eure Eingänge reichen nicht: es fehlen ' + short.map((x) => fmt(-x.left) + unitOf(x.liquid) + ' ' + x.item).join(', ') + ' pro Minute.'));
      const b = mk('button', 'gw-btn', 'Auf eure Eingänge begrenzen');
      b.type = 'button';
      b.addEventListener('click', () => { dash.setParams({planMode: 'input'}); syncCtl(true); });
      if (t.mode !== 'input') bar.append(b);   // im Eingangsmodus sind es schon die festen Endprodukte, die zu viel brauchen
      box.append(bar);
    }
    const lk = lockedLine();
    if (lk) box.append(lk);
    if (getBack()) {
      const b0 = mk('button', 'gw-btn gw-btn-s gw-back', '← zurück zum Plan für ' + getBack().label);
      b0.type = 'button';
      b0.addEventListener('click', goBack);
      box.prepend(b0);
    }
    if (t.mix) box.append(mk('div', 'gw-res-mix', 'Maschinen: ' + t.mix));
    if (t.shared) box.append(mk('div', 'gw-res-mix', 'Gemeinsam für mehrere Endprodukte: ' + t.shared + '.'));
    // Schon in eurer Fabrik?
    const pr = dash.data('production');
    if (pr.status === 'ok') {
      const have = outs.map((o) => {
        const rs = pr.data.filter((r) => r.outputId === o.itemId);
        if (!rs.length) return null;
        const nom = rs.reduce((a, r) => a + r.nominal, 0), act = rs.reduce((a, r) => a + r.actual, 0), n = rs.reduce((a, r) => a + r.machines, 0);
        return o.item + ' ' + fmt(Math.round(nom * 10) / 10) + '/min Soll (' + fmt(Math.round(act * 10) / 10) + ' Ist) in ' + fmt(n) + ' Maschinen';
      }).filter(Boolean);
      if (have.length) box.append(mk('div', 'gw-res-game', 'Stellt ihr schon her: ' + have.slice(0, 3).join(' · ')
        + (have.length > 3 ? ' und ' + (have.length - 3) + ' weitere (siehe „Abgleich mit eurem Spielstand“)' : '') + '. Der Plan rechnet zusätzlich dazu.'));
    }
    const byp = planRows('byp');
    if (byp.length) {
      const line = mk('div', 'gw-res-byp');
      line.append(mk('span', 'gw-res-mix', 'Außerdem kommt heraus:'));
      byp.forEach((x) => {
        const b = mk('button', 'gw-chip gw-bypchip');
        b.type = 'button';
        b.setAttribute('aria-label', 'Vorschläge für ' + x.item);
        b.append(mk('b', null, fmt(x.rate) + unitOf(x.liquid)), document.createTextNode(' ' + x.item + ' · was tun damit?'));
        b.addEventListener('click', () => selectStep('byp:' + x.itemId, true));
        line.append(b);
      });
      box.append(line);
    }
  });

  // ---------- Andere Endprodukte aus denselben Eingängen ----------
  const skipItem = (i) => GEAR.test(i.id) || PACKED.test(i.id);
  dash.calc('plansugg', {
    inputs: ['recipes', 'items'],
    title: 'Andere Endprodukte',
    description: 'Was sich aus den vorgegebenen Eingängen sonst herstellen lässt: Höchstmenge, Zusatzbedarf und Sink-Wert.',
    fn: (recipes, items) => {
      const p = dash.params();
      if (p.planMode !== 'input' || !(p.planInputs || []).length) return [];
      const sup = new Set((p.planInputs || []).map((s) => String(s).split('=')[0]).concat((p.planMore || []).map((s) => String(s).split('=')[0])));
      const has = new Set();
      recipes.forEach((r) => { if (!/^Recipe_Unpackage/.test(r.id)) has.add(parse(r.outs)[0][0]); });
      const out = [];
      items.forEach((i) => {
        if (i.raw || !i.producible || sup.has(i.id) || !has.has(i.id) || skipItem(i)) return;
        const rows = window.gwPlan(recipes, items, Object.assign({}, p, {planItem: i.id}));
        const t = rows.find((r) => r.kind === 'total');
        if (!t || !t.limitBy || !(t.rate > 0)) return;
        if (!p.planLocked && rows.some((r) => r.kind === 'step' && r.locked)) return;
        const extra = rows.filter((r) => r.kind === 'raw' && !r.supplied);
        out.push({key: i.id, itemId: i.id, item: i.name, rate: t.rate, liquid: !!i.liquid, limitBy: t.limitBy,
          only: !extra.some((r) => r.itemId !== 'Desc_Water_C'),
          extra: extra.map((r) => fmt(r.rate) + unitOf(r.liquid) + ' ' + r.item).join(', '),
          machines: t.machines, mw: t.mw, sinkPts: t.sinkPts || 0});
      });
      return out.sort((a, b) => (b.only - a.only) || (b.sinkPts - a.sinkPts) || (b.rate - a.rate));
    }
  });

  dash.draw('plansuggsum', (el) => {
    const r = dash.data('plansugg');
    el.textContent = r.status === 'ok' && r.data.length ? r.data.length + ' Möglichkeiten' : '—';
  });

  dash.draw('plansugg', (box) => {
    const r = dash.data('plansugg');
    if (r.status === 'loading') return;
    box.classList.remove('dash-skeleton');
    if (r.status !== 'ok') { box.replaceChildren(mk('span', 'lbl', '—')); return; }
    if (!r.data.length) { box.replaceChildren(mk('span', 'lbl', 'Erst Eingänge eintragen.')); return; }
    const cur = dash.params().planItem;
    const card = (z) => {
      const c = mk('div', 'gw-cmpo' + (z.itemId === cur ? ' cur' : ''));
      const top = mk('div', 'gw-cmpt');
      top.append(mk('span', 'gw-cmpn', z.item));
      if (z.itemId === cur) top.append(mk('span', 'gw-tag on', 'aktuell'));
      else {
        const b = mk('button', 'gw-btn gw-btn-s', 'planen');
        b.type = 'button';
        b.setAttribute('aria-label', z.item + ' planen');
        b.addEventListener('click', () => openPlan({planItem: z.itemId}));
        top.append(b);
      }
      const st = mk('div', 'gw-cmps');
      st.append(mk('span', 'ok', 'max. ' + fmt(z.rate) + unitOf(z.liquid) + '/min'), mk('span', null, fmt(z.machines) + ' Maschinen'), mk('span', null, mwTxt(z.mw)));
      if (z.sinkPts) st.append(mk('span', null, fmt(z.sinkPts) + ' Sink-Punkte/min'));
      c.append(top, st, mk('div', 'gw-cmps', (z.only ? 'nur aus euren Eingängen' + (z.extra ? ', dazu ' + z.extra : '') : 'braucht dazu: ' + z.extra) + ' · begrenzt durch ' + z.limitBy));
      return c;
    };
    const only = r.data.filter((z) => z.only), more = r.data.filter((z) => !z.only);
    const LIM = 6;
    box.replaceChildren();
    [['Nur aus euren Eingängen (Wasser zählt nicht)', only], ['Mit weiteren Rohstoffen', more]].forEach(([title, arr]) => {
      if (!arr.length) return;
      box.append(mk('div', 'gw-psec', title + ' · ' + arr.length));
      const g = mk('div', 'gw-sugg');
      arr.slice(0, suggAll ? arr.length : LIM).forEach((z) => g.append(card(z)));
      box.append(g);
    });
    if (only.length > LIM || more.length > LIM) {
      const t = mk('button', 'gw-btn gw-btn-s', suggAll ? 'weniger zeigen' : 'alle zeigen');
      t.type = 'button';
      t.addEventListener('click', () => { suggAll = !suggAll; dash.draw('plansugg'); });
      box.append(t);
    }
    box.append(gwNote('Nach Sink-Wert sortiert.', 'AWESOME-Sink-Wert pro Minute als grobes Maß. Mit euren Rezepten und Einstellungen; Nebenprodukte zählen nicht'
      + ((dash.params().planMore || []).length ? ', weitere Endprodukte sind schon abgezogen' : '') + '. „planen“ setzt die Ware als erstes Endprodukt, „zurück“ führt hierher.'));
  });

  // ---------- Legende ----------
  dash.draw('planlegend', (box) => {
    const r = dash.data('plan');
    if (r.status !== 'ok') { box.replaceChildren(); return; }
    const CM = colorMap(r.data);
    const flow = new Map(), liq = new Map();
    planRows('edge').forEach((e) => { flow.set(e.itemId, (flow.get(e.itemId) || 0) + e.rate); liq.set(e.itemId, e.liquid); });
    const names = new Map(r.data.filter((x) => x.itemId).map((x) => [x.itemId, x.item]));
    const ids = Array.from(CM.keys()).filter((id) => flow.has(id));
    const LIM = 10;
    const shown = legendAll || ids.length <= LIM + 2 ? ids : ids.slice(0, LIM);
    box.replaceChildren(...shown.map((id) => {
      const c = mk('span', 'gw-lchip');
      const sw = mk('i', liq.get(id) ? 'liq' : '');
      sw.style.borderTopColor = CM.get(id);
      c.append(sw, mk('span', null, (names.get(id) || id) + ' ' + fmt(flow.get(id)) + unitOf(liq.get(id))));
      c.addEventListener('pointerenter', () => GR.hl({item: id}));
      c.addEventListener('pointerleave', () => GR.hl(null));
      return c;
    }));
    if (ids.length > shown.length || (legendAll && ids.length > LIM + 2)) {
      const more = mk('button', 'gw-lchip gw-lmore', legendAll ? 'weniger' : '+ ' + (ids.length - shown.length) + ' weitere');
      more.type = 'button';
      more.addEventListener('click', () => { legendAll = !legendAll; dash.draw('planlegend'); });
      box.append(more);
    }
  });

  // ---------- Tabellen ----------
  dash.draw('plansteps', (tb) => {
    const steps = planRows('step').sort((a, b) => b.level - a.level || a.item.localeCompare(b.item));
    tb.replaceChildren(...steps.map((d) => {
      const s2 = mk('select', 'dash-select gw-recsel');
      s2.setAttribute('aria-label', 'Rezept für ' + d.item);
      const allowLocked = !!dash.params().planLocked;
      d.options.forEach((o) => {
        const op = new Option(o.name + (o.unlocked ? '' : ' (gesperrt)'), o.id);
        op.disabled = !o.unlocked && !allowLocked;
        s2.append(op);
      });
      s2.value = d.recipeId;
      s2.onchange = () => {
        const cur = (dash.params().planPick || []).filter((s) => !String(s).startsWith(d.itemId + '='));
        cur.push(d.itemId + '=' + s2.value);
        dash.setParams({planPick: cur});
      };
      const machineTxt = d.groups.map((g) => g.n + '× ' + pct(g.clock)).join(' + ') + (d.shards ? ' · ' + d.shards + ' Shards' : '') + (d.sloops ? ' · ' + d.sloops + ' Sloops' : '');
      const insTxt = d.ins.map((x) => fmt(x.rate) + ' ' + x.name + ' (' + beltTxt(x.lines, x.liquid, x.rate) + ')').join(' · ');
      const outsTxt = d.outs.map((x) => fmt(x.rate) + ' ' + x.name + (x.main ? '' : ' (Nebenprodukt)')).join(' · ');
      return gwRow(d.key, [{t: d.item, cls: d.locked ? 'warn' : ''}, s2, d.machine, {t: fmt(d.machines), cls: 'r'}, machineTxt,
        {t: fmt(Math.round(d.mw * 10) / 10, 1), cls: 'r'}, {t: insTxt, cls: 'wrap'}, {t: outsTxt, cls: 'wrap'}]);
    }));
  });

  dash.draw('planraw', (tb) => {
    const raws = planRows('raw').sort((a, b) => b.rate - a.rate);
    tb.replaceChildren(...raws.map((d) => gwRow(d.key, [d.item, {t: fmt(d.rate) + unitOf(d.liquid), cls: 'r'},
      {t: d.supplied ? fmt(d.avail) + unitOf(d.liquid) : '–', cls: 'r'},
      {t: d.supplied ? (d.made > 1e-6 ? 'Rest ' + fmt(d.made) + ' hergestellt' : d.left >= -1e-6 ? '+' + fmt(Math.max(0, d.left)) : '−' + fmt(-d.left) + ' fehlt') : '–', cls: 'r' + (d.supplied ? (d.left >= -1e-6 ? ' ok' : ' bad') : '')},
      d.extractors != null ? '≈ ' + d.extractors + '× ' + d.extractor : d.extractor,
      {t: d.worldShare == null ? '–' : pct(d.worldShare / 100), cls: 'r'}])));
  });

  // ---------- Nebenprodukte: was ihr damit machen könnt ----------
  const bypIdeas = (itemId, rate) => {
    const rc = dash.data('recipes'), it = dash.data('items');
    if (rc.status !== 'ok' || it.status !== 'ok') return [];
    const IT = new Map(it.data.map((i) => [i.id, i]));
    const nm = (id) => (IT.get(id) || {}).name || id;
    const liq = (id) => !!(IT.get(id) || {}).liquid;
    const ideas = [];
    rc.data.forEach((r) => {
      if (/^Recipe_Unpackage/.test(r.id)) return;
      const ins = parse(r.ins), outs = parse(r.outs);
      const me = ins.find((x) => x[0] === itemId);
      if (!me || outs[0][0] === itemId) return;
      const k = rate / me[1];
      const main = outs[0][0], outRate = k * outs[0][1];
      const others = ins.filter((x) => x[0] !== itemId).map(([id, a]) => ({id, name: nm(id), rate: k * a, liquid: liq(id)}));
      ideas.push({r, main, mainName: nm(main), outRate, liquidOut: liq(main), machines: rate / (me[1] * 60 / r.time), others,
        hard: others.filter((o) => o.id !== 'Desc_Water_C').length, sink: ((IT.get(main) || {}).sink || 0) * outRate,
        extra: outs.slice(1).map(([id, a]) => ({name: nm(id), rate: k * a, liquid: liq(id)}))});
    });
    return ideas.sort((a, b) => (b.r.unlocked - a.r.unlocked) || (a.hard - b.hard) || (b.sink - a.sink));
  };

  const bypDetail = (box, bp) => {
    const u = unitOf(bp.liquid);
    const head = mk('div', 'gw-phead');
    const x = mk('button', 'gw-x', '×');
    x.type = 'button';
    x.setAttribute('aria-label', 'Details schließen');
    x.addEventListener('click', () => selectStep(null));
    head.append(mk('h4', 'gw-ph', bp.item), x);
    const steps = planRows('step');
    const from = planRows('edge').filter((e) => e.to === bp.key).map((e) => {
      const st = steps.find((s) => s.key === e.from);
      return fmt(e.rate) + u + ' aus ' + (st ? st.item + ' (' + fmt(st.machines) + '× ' + st.machine + ')' : e.from);
    });
    box.replaceChildren(head, mk('div', 'lbl', 'Nebenprodukt · ' + fmt(bp.rate) + u + '/min bleiben übrig'),
      mk('p', 'note', 'Kommt aus: ' + from.join(', ') + '. Der Plan verwertet es nicht weiter.'));
    box.append(mk('div', 'gw-psec', 'Was ihr damit machen könnt'));
    const p = dash.params();
    const ideas = bypIdeas(bp.itemId, bp.rate);
    const grid = mk('div', 'gw-cmp');
    if (!bp.liquid && bp.sink > 0) {
      const card = mk('div', 'gw-cmpo');
      card.append(mk('div', 'gw-cmpn', 'Direkt in den AWESOME Sink'), mk('div', 'gw-cmps', '≈ ' + fmt(Math.round(bp.sink * bp.rate)) + ' Sink-Punkte/min'));
      grid.append(card);
    }
    ideas.slice(0, 5).forEach((z) => {
      const card = mk('div', 'gw-cmpo');
      const top = mk('div', 'gw-cmpt');
      const nm = mk('span', 'gw-cmpn', z.r.name);
      if (!z.r.unlocked) nm.append(mk('span', 'gw-tag', 'gesperrt'));
      const act = mk('button', 'gw-btn gw-btn-s', 'So planen');
      act.type = 'button';
      act.setAttribute('aria-label', z.r.name + ' als neuen Plan öffnen');
      if (!z.r.unlocked && !p.planLocked) { act.disabled = true; act.title = 'Gesperrt'; }
      act.addEventListener('click', () => {
        const pick = (p.planPick || []).filter((v) => !String(v).startsWith(z.main + '=')).concat([z.main + '=' + z.r.id]);
        openPlan({planItem: z.main, planMode: 'input', planInputs: [bp.itemId + '=' + Math.round(bp.rate * 100) / 100], planPick: pick, planMore: []});
      });
      top.append(nm, act);
      const st = mk('div', 'gw-cmps');
      st.append(mk('span', 'ok', '→ ' + fmt(z.outRate) + unitOf(z.liquidOut) + ' ' + z.mainName + '/min'), mk('span', null, '≈ ' + fmt(Math.round(z.machines * 10) / 10) + '× ' + z.r.machine));
      if (z.sink) st.append(mk('span', null, '≈ ' + fmt(Math.round(z.sink)) + ' Sink-Punkte/min'));
      card.append(top, st, mk('div', 'gw-cmps', z.others.length ? 'braucht dazu: ' + z.others.map((o) => fmt(o.rate) + unitOf(o.liquid) + ' ' + o.name).join(', ') : 'braucht nichts weiter'));
      if (z.extra.length) card.append(mk('div', 'gw-cmps', 'dabei entsteht noch: ' + z.extra.map((o) => fmt(o.rate) + unitOf(o.liquid) + ' ' + o.name).join(', ')));
      grid.append(card);
    });
    box.append(grid);
    if (!ideas.length && !(bp.sink > 0 && !bp.liquid)) box.append(mk('p', 'note', 'Kein Rezept verarbeitet diese Ware weiter. Bleibt nur Lagern.'));
    box.append(gwNote((ideas.length > 5 ? (ideas.length - 5) + ' weitere Rezepte.' : ''), (bp.liquid ? 'Flüssigkeiten nur verpackt in den Sink. ' : '')
      + 'Mengen bei 100 % Takt. „So planen“ öffnet einen Plan mit dem Nebenprodukt als Eingang, „zurück“ führt hierher.'));
  };

  // ---------- Seitenleiste: Details und Rezeptvergleich ----------
  dash.draw('plandetail', (box) => {
    const r = dash.data('plan');
    if (r.status === 'loading') return;
    box.classList.remove('dash-skeleton');
    if (r.status !== 'ok') { box.replaceChildren(mk('p', 'note', '—')); return; }
    const CM = colorMap(r.data);
    const steps = planRows('step');
    const s = steps.find((x) => x.key === sel);
    const bp = planRows('byp').find((x) => x.key === sel);
    box.classList.toggle('mini', !s && !bp);
    if (bp) { bypDetail(box, bp); return; }
    if (!s) {
      box.replaceChildren(mk('span', null, steps.length ? 'Block anklicken für Details.' : 'Noch kein Fertigungsschritt.'));
      return;
    }
    const head = mk('div', 'gw-phead');
    const x = mk('button', 'gw-x', '×');
    x.type = 'button';
    x.setAttribute('aria-label', 'Details schließen');
    x.addEventListener('click', () => selectStep(null));
    head.append(mk('h4', 'gw-ph', s.item), x);
    box.replaceChildren(head, mk('div', 'lbl', 'Rezept: ' + s.recipe + (s.locked ? ' · noch gesperrt' : '')));
    const kv = mk('dl', 'gw-kv');
    const add = (k, v) => kv.append(mk('dt', null, k), mk('dd', null, v));
    add('Maschinen', fmt(s.machines) + '× ' + s.machine);
    add('Taktung', s.groups.map((g) => g.n + '× ' + pct(g.clock)).join(' + '));
    add('Strom', mwTxt(s.mw));
    if (s.shards) add('Power Shards', fmt(s.shards));
    if (s.boost > 1) add('Somersloops', fmt(s.sloops) + ' (' + s.sloopsPer + ' von ' + s.slots + ' je Maschine)');
    add('Splitter / Merger', fmt(s.splitters) + ' / ' + fmt(s.mergers));
    if (s.forGoals.length > 1) add('Gebraucht für', s.forGoals.join(', '));
    box.append(kv);
    if (window.gwTakt) box.append(mk('div', 'gw-psec', 'Takt und Somersloops'), gwTakt.editor(s, 'd'));
    gameBox(box, s.itemId, s.rate, false);
    const flow = (title, arr, isOut) => {
      box.append(mk('div', 'gw-psec', title));
      arr.forEach((f) => {
        const row = mk('div', 'gw-flow');
        const sw = mk('i', f.liquid ? 'liq' : '');
        sw.style.borderTopColor = CM.get(f.id) || 'var(--color-fg-muted)';
        const per = s.rate > 0 ? f.rate * s.perMachine / s.rate : 0;
        row.append(sw, mk('span', 'gw-fn', f.name + (isOut && !f.main ? ' (Nebenprodukt)' : '')), mk('span', 'gw-fv', fmt(f.rate) + unitOf(f.liquid) + '/min'),
          mk('span', 'gw-fs', 'je Maschine bei 100 %: ' + fmt(per) + unitOf(f.liquid) + ' · ' + beltTxt(f.lines, f.liquid, f.rate)));
        if (f.lines && f.lines.length > 1) {
          row.append(mk('span', 'gw-fs', HOW[f.how] + (f.lines.every((l) => l.n) ? ': ' + f.lines.map((l) => l.n).join(' + ') + ' Maschinen je Leitung' : '')));
        }
        if (isOut && !f.main) {
          const v = mk('button', 'gw-linkbtn', 'Was tun damit? Vorschläge');
          v.type = 'button';
          v.addEventListener('click', () => selectStep('byp:' + f.id, true));
          row.append(v);
        }
        box.append(row);
      });
    };
    flow('Eingänge', s.ins, false);
    flow('Ausgänge', s.outs, true);

    const rc = dash.data('recipes'), it = dash.data('items');
    if (s.options.length > 1 && rc.status === 'ok' && it.status === 'ok') {
      const p = dash.params();
      const inMode = p.planMode === 'input';
      const wt = new Map(it.data.map((i) => [i.id, i.weight || 0]));
      const res = s.options.map((o) => {
        const pick = (p.planPick || []).filter((v) => !String(v).startsWith(s.itemId + '=')).concat([s.itemId + '=' + o.id]);
        const rows = window.gwPlan(rc.data, it.data, Object.assign({}, p, {planPick: pick, planLocked: !!p.planLocked || !o.unlocked}));
        const t = rows.find((k) => k.kind === 'total');
        const pts = rows.filter((k) => k.kind === 'raw').reduce((a, k) => a + k.rate * (wt.get(k.itemId) || 0), 0);
        return {o, rate: t.rate, machines: t.machines, mw: t.mw, pts};
      });
      box.append(mk('div', 'gw-psec', 'Rezept wählen'));
      const k1 = inMode ? 'rate' : 'pts';
      const bestOf = (k, low) => { const v = res.map((z) => z[k]); return low ? Math.min(...v) : Math.max(...v); };
      const b1 = bestOf(k1, !inMode), b2 = bestOf('machines', true), b3 = bestOf('mw', true);
      const grid = mk('div', 'gw-cmp');
      res.forEach((z) => {
        const isCur = z.o.id === s.recipeId;
        const card = mk('div', 'gw-cmpo' + (isCur ? ' cur' : ''));
        const top = mk('div', 'gw-cmpt');
        const nm = mk('span', 'gw-cmpn', z.o.name);
        if (!z.o.unlocked) nm.append(gwRezept.status(z.o.id) || mk('span', 'gw-tag', 'gesperrt'));
        top.append(nm);
        if (isCur) top.append(mk('span', 'gw-tag on', 'aktiv'));
        else {
          const act = mk('button', 'gw-btn gw-btn-s', 'nutzen');
          act.type = 'button';
          act.setAttribute('aria-label', z.o.name + ' nutzen');
          if (!z.o.unlocked && !p.planLocked) { act.disabled = true; act.title = 'Gesperrt'; }
          act.addEventListener('click', () => {
            const cur = (dash.params().planPick || []).filter((v) => !String(v).startsWith(s.itemId + '='));
            cur.push(s.itemId + '=' + z.o.id);
            dash.setParams({planPick: cur});
          });
          top.append(act);
        }
        const stats = mk('div', 'gw-cmps');
        const stat = (txt, best) => stats.append(mk('span', best ? 'ok' : '', txt));
        stat(inMode ? fmt(z.rate) + ' /min Ausgabe' : fmt(Math.round(z.pts)) + ' Rohstoffpunkte', Math.abs(z[k1] - b1) < 1e-6);
        stat(fmt(z.machines) + ' Maschinen', z.machines === b2);
        stat(mwTxt(z.mw), Math.abs(z.mw - b3) < 1e-6);
        const wie = {ware: s.itemId, rate: s.rate, gegen: s.recipeId};
        card.append(...[top, gwRezept.fluss(z.o.id, wie), gwRezept.daten(z.o.id, wie), stats].filter(Boolean));
        grid.append(card);
      });
      box.append(grid, gwNote('Grün = bester Wert.', (inMode ? 'Ausgabe mit euren Eingängen. ' : 'Rohstoffe als gewichtete Punkte pro Minute; seltene Erze zählen mehr, 1 Punkt = 1 Eisenerz. ')
        + 'Alle Werte für den ganzen Plan.'));
    }
  });


  // Für die Grafik in plangraph.js, den Spielstand-Abgleich in plangame.js und die Tabelle der Engpässe
  window.gwPU = {planRows, fmt, pct, unitOf, mwTxt, mk, calm, colorMap, beltTxt, beltFor, GR, getSel: () => sel, select: selectStep,
    planFor, byItem, surplusList, usefulSurplus, addInputs, stockTxt, inputIds, openPlan, gotoPlanner, syncCtl, setOpts, lockedLine, goBack, getBack, freeOf, isIngredient, itemList: () => itemList(), itemCombo};
})();
