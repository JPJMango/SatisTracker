// Live-Daten vom Mod „Ficsit Remote Monitoring“: Strom, Produktion, stehende Maschinen, Weltraumlift und Spielerpositionen.
// Der Mod läuft im Spiel und beantwortet Anfragen auf http://localhost:8080. Die Abfrage macht Rust (frm_get).
(function () {
  if (!window.dash) return;
  const KEY = 'gw-live-v1';
  const S = {on: false, base: 'localhost:8080', token: '', every: 3};
  try { Object.assign(S, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { /* Standard */ }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* egal */ } };
  const app = window.gwApp || {};
  const L = {status: 'off', err: '', at: 0, power: null, prod: null, session: null, elev: null, players: null, factory: null, everOk: false};
  const subs = [];

  const mk = (tag, cls, txt) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (txt != null) e.textContent = txt;
    return e;
  };
  const f0 = (v) => gwFmt(v, 0), f1 = (v) => gwFmt(v, Math.abs(v) < 100 && Math.abs(v - Math.round(v)) > 0.05 ? 1 : 0);
  const baseUrl = () => {
    const b = S.base.trim().replace(/\/+$/, '');
    return /^https?:\/\//.test(b) ? b : 'http://' + b;
  };

  async function get(path) {
    if (app.desktop) return JSON.parse(await app.invoke('frm_get', {base: S.base, path, token: S.token || null}));
    const r = await fetch(baseUrl() + path, {headers: S.token ? {'X-FRM-Authorization': S.token} : {}});
    if (!r.ok) throw new Error('Der Mod-Server antwortet mit Fehler ' + r.status);
    return r.json();
  }

  let timer = null, tick = 0, busy = false;
  async function poll() {
    if (busy || !S.on) return;
    busy = true;
    const want = ['/getPower', '/getProdStats', '/getSessionInfo'];
    if (tick % 3 === 0) want.push('/getSpaceElevator', '/getPlayer');
    if (tick % 5 === 0) want.push('/getFactory');
    try {
      const res = await Promise.allSettled(want.map(get));
      const by = new Map(want.map((p, i) => [p, res[i]]));
      const ok = (p) => by.has(p) && by.get(p).status === 'fulfilled' ? by.get(p).value : undefined;
      if (by.get('/getPower').status === 'fulfilled') {
        const first = !L.everOk;
        L.status = 'ok';
        L.err = '';
        L.at = Date.now();
        L.everOk = true;
        L.power = ok('/getPower');
        if (ok('/getProdStats')) L.prod = ok('/getProdStats');
        if (ok('/getSessionInfo')) L.session = ok('/getSessionInfo');
        if (ok('/getSpaceElevator')) L.elev = ok('/getSpaceElevator');
        if (ok('/getPlayer')) L.players = ok('/getPlayer');
        if (ok('/getFactory')) L.factory = ok('/getFactory');
        if (first && window.gwIconsRefresh) window.gwIconsRefresh();
      } else {
        L.status = 'error';
        L.err = String(by.get('/getPower').reason && (by.get('/getPower').reason.message || by.get('/getPower').reason));
      }
    } finally {
      busy = false;
      tick++;
    }
    notify();
  }
  function restart() {
    clearInterval(timer);
    timer = null;
    tick = 0;
    if (S.on) {
      L.status = 'connecting';
      poll();
      timer = setInterval(poll, Math.max(1, S.every) * 1000);
    } else {
      Object.assign(L, {status: 'off', err: '', power: null, prod: null, session: null, elev: null, players: null, factory: null});
    }
    notify();
  }
  function notify() {
    badge();
    ['liveconn', 'livepower', 'liveelev', 'liveprod', 'livemachines'].forEach((n) => dash.draw(n));
    subs.forEach((f) => { try { f(L); } catch (e) { console.error(e); } });
  }

  // ---------- Kennzahlen ----------
  const sumPower = () => {
    if (!L.power) return null;
    const c = L.power.filter((p) => p.PowerCapacity > 0 || p.PowerConsumed > 0);
    return {
      cons: c.reduce((a, p) => a + p.PowerConsumed, 0), prod: c.reduce((a, p) => a + p.PowerProduction, 0),
      cap: c.reduce((a, p) => a + p.PowerCapacity, 0), max: c.reduce((a, p) => a + p.PowerMaxConsumed, 0),
      fuse: c.some((p) => p.FuseTriggered), circuits: c
    };
  };
  // Waren, deren Verbraucher gerade weniger bekommen als sie könnten
  const starving = () => (L.prod || []).map((p) => ({id: p.ClassName, name: p.Name, miss: Math.max(0, p.MaxConsumed - p.CurrentConsumed), p}))
    .filter((x) => x.miss > 0.5 && x.p.CurrentConsumed < x.p.MaxConsumed * 0.95).sort((a, b) => b.miss - a.miss);
  const stopped = () => {
    if (!L.factory) return null;
    const out = [];
    L.factory.forEach((f) => {
      if (!f.IsConfigured || f.IsProducing || f.IsPaused) return;
      const inv = (arr) => new Map((arr || []).map((i) => [i.ClassName, i]));
      const ii = inv(f.InputInventory), oi = inv(f.OutputInventory);
      const full = (f.production || []).some((p) => { const o = oi.get(p.ClassName); return o && o.MaxAmount && o.Amount >= o.MaxAmount; });
      const lack = (f.ingredients || []).filter((g) => { const i = ii.get(g.ClassName); return !i || i.Amount < (Number(g.Amount) || 1); });
      out.push({recipe: f.Recipe || f.Name, machine: f.Name, why: full ? 'Ausgang voll' : lack.length ? 'wartet auf ' + lack.map((g) => g.Name).join(', ') : 'kein Strom oder Zutaten', item: f.production && f.production[0] ? f.production[0].ClassName : null,
        x: f.location ? f.location.x / 100 : null, y: f.location ? f.location.y / 100 : null});
    });
    return out;
  };

  window.gwLive = {
    ok: () => L.status === 'ok',
    base: baseUrl,
    data: L,
    on: (f) => subs.push(f),
    // Einzelner Lese-Endpunkt, z. B. '/getResourceNode'
    fetch: (path) => get(path),
    power: sumPower,
    starving,
    stopped,
    // Position eines Spielers in Metern, wenn er gerade online ist
    player: (name) => {
      if (L.status !== 'ok' || !L.players) return null;
      const p = L.players.find((q) => q.Name === name && q.Online !== false);
      return p && p.location ? {x: Math.round(p.location.x / 100), y: Math.round(p.location.y / 100), z: Math.round(p.location.z / 100)} : null;
    }
  };

  // ---------- Anzeige oben ----------
  let badgeEl = null;
  function badge() {
    if (!badgeEl) {
      const bar = document.querySelector('.gw-appbar');
      if (!bar) return;
      badgeEl = mk('button', 'gw-livebadge');
      badgeEl.type = 'button';
      badgeEl.addEventListener('click', () => { if (window.gwNav) gwNav.show('live', {focus: true}); });
      const info = document.getElementById('gw-loadinfo');
      bar.insertBefore(badgeEl, info);
    }
    badgeEl.hidden = !S.on;
    badgeEl.className = 'gw-livebadge ' + L.status;
    badgeEl.textContent = L.status === 'ok' ? 'Live' : L.status === 'connecting' ? 'Live: verbinde …' : 'Live: keine Verbindung';
    badgeEl.title = L.status === 'ok' ? 'Live-Daten vom Mod, alle ' + S.every + ' s' : L.err || '';
  }

  // ---------- Verbindung ----------
  // Im Artefakt (https) darf der Browser den Mod-Server auf http://localhost nicht abfragen
  const webOnly = !app.desktop && location.protocol === 'https:';
  if (webOnly) S.on = false;
  dash.draw('liveconn', {
    mount: (el) => {
      el.replaceChildren();
      if (webOnly) {
        el.append(gwNote('Nur in der Desktop-App.', 'Aus dem Browser darf diese Seite den Mod-Server auf eurem Rechner nicht abfragen.'));
        return {};
      }
      const row = mk('div', 'gw-lrow');
      const lon = mk('label', 'gw-check');
      const on = mk('input');
      on.type = 'checkbox';
      on.addEventListener('change', () => { S.on = on.checked; save(); restart(); });
      lon.append(on, document.createTextNode('Live-Daten verwenden'));
      const lb = mk('label', null, 'Adresse ');
      const base = mk('input', 'dash-select');
      base.value = S.base;
      base.placeholder = 'localhost:8080';
      base.setAttribute('aria-label', 'Adresse des Mod-Webservers');
      base.addEventListener('change', () => { S.base = base.value.trim() || 'localhost:8080'; save(); restart(); });
      lb.append(base);
      const lt = mk('label', null, 'Token ');
      const tok = mk('input', 'dash-select');
      tok.type = 'password';
      tok.placeholder = 'nur bei Bedarf';
      tok.value = S.token;
      tok.setAttribute('aria-label', 'Token für den Mod-Webserver, meist leer');
      tok.addEventListener('change', () => { S.token = tok.value.trim(); save(); restart(); });
      lt.append(tok);
      const le = mk('label', null, 'alle ');
      const ev = mk('select', 'dash-select');
      [1, 2, 3, 5, 10, 30].forEach((n) => ev.append(new Option(n + ' s', String(n))));
      ev.value = String(S.every);
      ev.addEventListener('change', () => { S.every = Number(ev.value); save(); restart(); });
      le.append(ev);
      row.append(lon, lb, lt, le);
      const status = mk('p', 'gw-livestatus');
      const help = mk('details', 'gw-ladv');
      help.append(mk('summary', null, 'So richtet ihr den Mod ein'));
      const ol = mk('ol', 'gw-help');
      ['Ficsit Remote Monitoring über den Satisfactory Mod Manager installieren (alle Spieler, die ihn nutzen wollen; auf einem Dedicated Server dort).',
        'Spiel starten und im Chat „/frm http start“ eingeben. Damit es künftig von selbst startet: in der Mod-Konfiguration Web_Autostart auf true setzen.',
        'Hier „Live-Daten verwenden“ einschalten. Die Adresse ist im Spiel localhost:8080, bei einem Dedicated Server dessen IP und Port.',
        'Beim ersten Start legt der Mod einen Icons-Ordner an. Die App findet ihn von selbst (Einstellungen → Spiel-Icons).'].forEach((t) => ol.append(mk('li', null, t)));
      help.append(ol);
      el.append(row, status, help);
      return {on, status};
    },
    update: (el, st) => {
      if (!st.on) return;
      st.on.checked = S.on;
      const t = st.status;
      t.className = 'gw-livestatus ' + L.status;
      if (L.status === 'off') t.textContent = 'Aus. Die Zahlen unten kommen aus dem letzten Spielstand.';
      else if (L.status === 'connecting') t.textContent = 'Verbinde mit ' + baseUrl() + ' …';
      else if (L.status === 'error') t.textContent = L.err || 'Keine Verbindung.';
      else {
        const s = L.session || {};
        t.textContent = 'Verbunden mit ' + baseUrl() + (s.SessionName ? ' · Welt ' + s.SessionName : '') + (s.IsPaused ? ' · Spiel pausiert' : '') +
          ' · aktualisiert ' + new Date(L.at).toLocaleTimeString('de-AT');
      }
      const body = document.getElementById('gw-live-body');
      if (body) body.hidden = L.status !== 'ok';
    }
  });

  // ---------- Strom ----------
  dash.draw('livepower', (el) => {
    el.replaceChildren();
    const P = sumPower();
    if (!P) return;
    const card = (title, cons, cap, max, extra, bad) => {
      const c = mk('div', 'gw-pcard' + (bad ? ' bad' : ''));
      c.append(mk('div', 'lbl', title));
      const big = mk('div', 'gw-pbig');
      big.append(mk('b', null, f0(cons) + ' MW'), document.createTextNode(' von ' + f0(cap) + ' MW'));
      c.append(big);
      const bar = mk('div', 'gw-powbar');
      const a = mk('span', 'use');
      a.style.width = Math.min(100, cap ? 100 * cons / cap : 0) + '%';
      const b = mk('span', 'max');
      b.style.width = Math.min(100, cap ? 100 * max / cap : 0) + '%';
      bar.append(b, a);
      c.append(bar);
      c.append(mk('div', 'ctx', 'Volllast ' + f0(max) + ' MW' + (cap ? ' · Reserve ' + Math.round(100 * (1 - max / cap)) + ' %' : '') + (extra ? ' · ' + extra : '')));
      return c;
    };
    const wrap = mk('div', 'gw-pcards');
    wrap.append(card('Alle Netze', P.cons, P.cap, P.max, P.fuse ? 'Sicherung ausgelöst!' : '', P.fuse || P.max > P.cap));
    if (P.circuits.length > 1) {
      P.circuits.slice().sort((a, b) => b.PowerCapacity - a.PowerCapacity).slice(0, 5).forEach((c) => {
        const bat = c.BatteryCapacity > 0 ? 'Akkus ' + Math.round(c.BatteryPercent) + ' %' + (c.BatteryDifferential < -0.5 ? ', leer in ' + c.BatteryTimeEmpty : '') : '';
        wrap.append(card('Netz ' + c.CircuitGroupID, c.PowerConsumed, c.PowerCapacity, c.PowerMaxConsumed, (c.FuseTriggered ? 'Sicherung ausgelöst! ' : '') + bat, c.FuseTriggered));
      });
    } else if (P.circuits[0] && P.circuits[0].BatteryCapacity > 0) {
      const c = P.circuits[0];
      wrap.firstChild.append(mk('div', 'ctx', 'Akkus ' + Math.round(c.BatteryPercent) + ' %' + (c.BatteryDifferential < -0.5 ? ', leer in ' + c.BatteryTimeEmpty : '')));
    }
    el.append(wrap);
  });

  // ---------- Weltraumlift ----------
  dash.draw('liveelev', (el) => {
    el.replaceChildren();
    const e = (L.elev || [])[0];
    if (!e) { el.append(mk('p', 'note', 'Kein Weltraumlift gemeldet.')); return; }
    if (e.FullyUpgraded) { el.append(mk('p', 'note', 'Der Weltraumlift ist fertig ausgebaut.')); return; }
    if (e.UpgradeReady) el.append(mk('p', 'gw-ready', 'Die Phase ist komplett: im Spiel abschicken!'));
    const list = mk('div', 'gw-elist');
    (e.CurrentPhase || []).forEach((p) => {
      const done = p.TotalCost - p.RemainingCost;
      const r = mk('div', 'gw-erow');
      const name = mk('span', 'n', p.Name);
      name.dataset.item = p.ClassName;
      const bar = mk('div', 'gw-powbar');
      const a = mk('span', 'use');
      a.style.width = (p.TotalCost ? 100 * done / p.TotalCost : 0) + '%';
      bar.append(a);
      r.append(name, bar, mk('span', 'v', f0(done) + ' / ' + f0(p.TotalCost)));
      list.append(r);
    });
    el.append(list);
  });

  // ---------- Produktion ----------
  let prodFilter = '', prodAll = false;
  dash.draw('liveprod', {
    mount: (el) => {
      el.replaceChildren();
      const tools = mk('div', 'gw-lrow');
      const q = mk('input', 'dash-select');
      q.type = 'search';
      q.placeholder = 'Ware suchen';
      q.setAttribute('aria-label', 'Ware suchen');
      q.addEventListener('input', () => { prodFilter = q.value.trim().toLowerCase(); dash.draw('liveprod'); });
      tools.append(q, mk('span', 'lbl', 'Unterversorgte zuerst'));
      const tw = mk('div', 'tw');
      const tb = mk('table', 'stack-md');
      const th = mk('thead');
      const hr = mk('tr');
      [['Ware', ''], ['hergestellt jetzt', 'r'], ['möglich', 'r'], ['verbraucht jetzt', 'r'], ['gebraucht', 'r'], ['netto', 'r'], ['', '']].forEach(([h, c]) => hr.append(mk('th', c || null, h)));
      th.append(hr);
      const body = mk('tbody');
      tb.append(th, body);
      tw.append(tb);
      const more = mk('div');
      el.append(tools, tw, more);
      return {body, more};
    },
    update: (el, st) => {
      const rows = (L.prod || []).filter((p) => !prodFilter || p.Name.toLowerCase().includes(prodFilter));
      const short = (p) => Math.max(0, p.MaxConsumed - p.CurrentConsumed) * (p.CurrentConsumed < p.MaxConsumed * 0.95 ? 1 : 0);
      rows.sort((a, b) => short(b) - short(a) || ((a.CurrentProd - a.CurrentConsumed) - (b.CurrentProd - b.CurrentConsumed)) || a.Name.localeCompare(b.Name));
      const shown = prodAll || prodFilter ? rows : rows.slice(0, 25);
      st.body.replaceChildren(...shown.map((p) => {
        const net = p.CurrentProd - p.CurrentConsumed;
        const s = short(p);
        const hint = s > 0.5 ? 'Verbraucher bekommen ' + Math.round(100 * p.CurrentConsumed / p.MaxConsumed) + ' %' : p.MaxProd > 0 && p.CurrentProd < p.MaxProd * 0.95 ? 'Herstellung bei ' + Math.round(100 * p.CurrentProd / p.MaxProd) + ' %' : '';
        return gwRow(p.ClassName, [{t: p.Name, item: p.ClassName}, {t: f1(p.CurrentProd), cls: 'r'}, {t: f1(p.MaxProd), cls: 'r'}, {t: f1(p.CurrentConsumed), cls: 'r'},
          {t: f1(p.MaxConsumed), cls: 'r'}, {t: (net > 0 ? '+' : net < 0 ? '−' : '') + f1(Math.abs(net)), cls: 'r ' + (net < -0.5 ? 'bad' : net > 0.5 ? 'ok' : '')}, {t: hint, cls: s > 0.5 ? 'bad' : ''}]);
      }));
      st.more.replaceChildren();
      if (!prodFilter && rows.length > 25) {
        const b = mk('button', 'gw-btn', prodAll ? 'Nur die ersten 25 zeigen' : 'Alle ' + rows.length + ' Waren zeigen');
        b.type = 'button';
        b.addEventListener('click', () => { prodAll = !prodAll; dash.draw('liveprod'); });
        st.more.append(b);
      }
    }
  });

  // ---------- Stehende Maschinen ----------
  dash.draw('livemachines', (el) => {
    el.replaceChildren();
    const s = stopped();
    if (!s) { el.append(mk('p', 'note', 'Kommt mit der nächsten großen Abfrage (alle ' + 5 * S.every + ' s).')); return; }
    const total = (L.factory || []).filter((f) => f.IsConfigured).length;
    el.append(mk('p', 'gw-lbig', null));
    el.lastChild.append(mk('b', null, f0(s.length)), document.createTextNode(' von ' + f0(total) + ' Maschinen stehen gerade'));
    const groups = new Map();
    s.forEach((m) => {
      const k = m.recipe + '|' + m.why;
      if (!groups.has(k)) groups.set(k, {recipe: m.recipe, machine: m.machine, why: m.why, item: m.item, n: 0});
      groups.get(k).n++;
    });
    const ul = mk('ul', 'gw-stoplist');
    [...groups.values()].sort((a, b) => b.n - a.n).slice(0, 15).forEach((g) => {
      const li = mk('li');
      const n = mk('b', null, g.n + '× ' + g.recipe);
      if (g.item) n.dataset.item = g.item;
      li.append(n, mk('span', 'ctx', g.machine + ' · ' + g.why));
      ul.append(li);
    });
    el.append(ul);
  });

  if (S.on) restart();
  else badge();
})();
