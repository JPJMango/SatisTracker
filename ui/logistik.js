// Logistik: Sammel-Route zu den übrigen Sammelobjekten und Transport zwischen Fabrik-Inseln (Band, Zug, Drohne).
(function () {
  if (!window.dash || !window.gwMap) return;
  const KEY = 'gw-logistik-v1';
  const KINDS = [['sloop', 'Somersloops'], ['mercer', 'Mercer-Sphären'], ['slug1', 'Blaue Power Slugs'], ['slug2', 'Gelbe Power Slugs'], ['slug3', 'Lila Power Slugs']];
  const ONE = {sloop: 'Somersloop', mercer: 'Mercer-Sphäre', slug1: 'Blauer Power Slug', slug2: 'Gelber Power Slug', slug3: 'Lila Power Slug'};
  const HUE = {sloop: '#c65f9a', mercer: '#3e9a62', slug1: '#2a78b5', slug2: '#c9a12a', slug3: '#8a5cc2'};
  const INK = {sloop: '#1c1b19', mercer: '#1c1b19', slug1: '#ffffff', slug2: '#1c1b19', slug3: '#ffffff'}; // Ziffern auf HUE, je mindestens 4,5:1
  // Bewegung laut Wiki: Sprint 9 m/s, mit Blade Runners 13,5 m/s
  const RUN = 9, BLADE = 13.5;
  // Zug: Güterwagen 32 Stapel oder 1600 m³, Umladen 27,08 s je Halt; Drohne: 9 Stapel, je Halt etwa 51 s Landen und Starten
  const WAGON_SLOTS = 32, WAGON_M3 = 1600, DOCK_S = 27.08, DRONE_SLOTS = 9, DRONE_STOP_S = 51, PACK_STACK = 100;
  const FUELS = [['battery', 'Batterien', 75], ['fuel', 'Verpackter Treibstoff', 50], ['turbo', 'Verpackter Turbotreibstoff', 60],
    ['rocket', 'Verpackter Raketentreibstoff', 75], ['ionized', 'Verpackter ionisierter Treibstoff', 100], ['uranium', 'Uran-Brennstab', 90], ['plutonium', 'Plutonium-Brennstab', 100]];
  const BACKDROP = new Set(['found', 'prod', 'extract', 'power', 'storage', 'special', 'belt', 'pipe', 'rail', 'player']);

  const S = {kinds: ['sloop', 'mercer'], stops: 10, start: '', back: false, pt: null,
    from: '', to: '', fpt: null, tpt: null, arm: 'from', item: '', rate: 60, detour: 1.25, speed: 90, fuel: 'battery', small: false, names: {}};
  try { Object.assign(S, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { /* Standardwerte */ }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* egal */ } };

  const fmt = (v, d) => gwFmt(v, d == null ? (Math.abs(v) < 10 && !Number.isInteger(v) ? 1 : 0) : d);
  const km = (m) => (m >= 1000 ? fmt(m / 1000, m >= 10000 ? 0 : 2) + ' km' : fmt(Math.round(m)) + ' m');
  const mins = (s) => (s < 60 ? Math.round(s) + ' s' : s < 3600 ? Math.floor(s / 60) + ':' + String(Math.round(s % 60)).padStart(2, '0') + ' min' : fmt(s / 3600, 1) + ' h');
  const mk = (tag, cls, txt) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (txt != null) e.textContent = txt;
    return e;
  };
  const rows = (id) => { const r = dash.data(id); return r.status === 'ok' && Array.isArray(r.data) ? r.data : []; };
  const dir = (dx, dy) => ['N', 'NO', 'O', 'SO', 'S', 'SW', 'W', 'NW'][Math.round(((Math.atan2(dx, -dy) * 180 / Math.PI) + 360) % 360 / 45) % 8];
  const up = (dz) => (dz == null ? '' : dz > 3 ? '↑ ' + fmt(Math.round(dz)) + ' m' : dz < -3 ? '↓ ' + fmt(Math.round(-dz)) + ' m' : 'gleiche Höhe');
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z != null && b.z != null ? a.z - b.z : 0);

  // ---------- Inseln und Orte ----------
  const nameKey = (i) => Math.round(i.x / 50) + ':' + Math.round(i.y / 50);
  const customName = (i) => {
    if (S.names[nameKey(i)]) return S.names[nameKey(i)];
    // auch leicht verschoben wiederfinden (neue Maschinen verschieben die Mitte)
    let best = null, bd = 4;
    Object.keys(S.names).forEach((k) => {
      const [x, y] = k.split(':').map(Number);
      const d = Math.hypot(x - i.x / 50, y - i.y / 50);
      if (d < bd) { bd = d; best = S.names[k]; }
    });
    return best;
  };
  const isleName = (i) => customName(i) || i.main;
  const isleLabel = (i) => 'Insel ' + i.id + ' · ' + isleName(i);
  function setIsleName(i, v) {
    Object.keys(S.names).forEach((k) => { if (S.names[k] === customName(i)) delete S.names[k]; });
    v = String(v || '').trim().slice(0, 40);
    if (v) S.names[nameKey(i)] = v;
    save();
    refreshTrans(); dash.draw('routectl');
    window.dispatchEvent(new Event('gw-isles'));
  }
  // Inselnamen gelten in der ganzen App: Karte, Auswahl, Detailkarte, Logistik
  window.gwIsles = {
    name: (i) => (i ? customName(i) || '' : ''),
    short: (i) => (i ? customName(i) || 'Insel ' + i.id : ''),
    label: (i) => (i ? (customName(i) ? customName(i) + ' (Insel ' + i.id + ')' : 'Insel ' + i.id + ' · ' + i.main) : ''),
    set: setIsleName
  };
  const islands = () => rows('islands');
  const bigIslands = () => islands().filter((i) => S.small || i.machines >= 5);
  function place(key, pt) {
    if (!key) return null;
    if (key === 'pt') return pt ? {x: pt.x, y: pt.y, z: pt.z == null ? null : pt.z, label: 'Punkt auf der Karte', short: 'Kartenpunkt'} : null;
    const [kind, v] = [key.slice(0, 2), key.slice(2)];
    if (kind === 'p:') {
      // mit Live-Daten die aktuelle Position, sonst die aus dem Spielstand
      const lv = window.gwLive && gwLive.player(v);
      if (lv) return {x: lv.x, y: lv.y, z: lv.z, label: 'Spieler ' + v + ' (live)', short: v};
      const p = rows('players').find((x) => x.name === v);
      return p ? {x: p.x, y: p.y, z: p.z, label: 'Spieler ' + p.name, short: p.name} : null;
    }
    if (kind === 'i:') {
      const i = islands().find((x) => String(x.id) === v);
      return i ? {x: i.x, y: i.y, z: i.z, label: isleLabel(i), short: 'Insel ' + i.id, isle: i} : null;
    }
    return null;
  }
  function fillPlaces(sel, value, withPoint) {
    sel.replaceChildren();
    const g1 = document.createElement('optgroup');
    g1.label = 'Spieler';
    rows('players').forEach((p) => g1.append(new Option(p.name, 'p:' + p.name)));
    const g2 = document.createElement('optgroup');
    g2.label = 'Fabrik-Inseln';
    bigIslands().forEach((i) => g2.append(new Option(isleLabel(i), 'i:' + i.id)));
    sel.append(g1, g2);
    if (withPoint) sel.append(new Option('Punkt auf der Karte', 'pt'));
    sel.value = value;
    if (sel.value !== value) sel.selectedIndex = -1;
  }

  // ---------- Sammel-Route ----------
  function route() {
    if (!S.start) S.start = rows('players').length ? 'p:' + rows('players')[0].name : '';
    const start = place(S.start, S.pt);
    if (!start) return null;
    const cand = rows('collect').filter((c) => S.kinds.includes(c.k));
    const n = Math.min(S.stops, cand.length);
    const used = new Uint8Array(cand.length);
    const seq = [start];
    let cur = start;
    for (let s = 0; s < n; s++) {
      let bi = -1, bd = Infinity;
      for (let i = 0; i < cand.length; i++) {
        if (used[i]) continue;
        const d = dist(cur, cand[i]);
        if (d < bd) { bd = d; bi = i; }
      }
      if (bi < 0) break;
      used[bi] = 1;
      cur = cand[bi];
      seq.push(cur);
    }
    // 2-opt: Kreuzungen auflösen, Start bleibt fest
    const L = seq.length - 1;
    const nxt = (j) => (j < L ? seq[j + 1] : S.back ? start : null);
    for (let pass = 0, better = true; better && pass < 60; pass++) {
      better = false;
      for (let i = 1; i < L; i++) {
        for (let j = i + 1; j <= L; j++) {
          const after = nxt(j);
          const before = dist(seq[i - 1], seq[i]) + (after ? dist(seq[j], after) : 0);
          const then = dist(seq[i - 1], seq[j]) + (after ? dist(seq[i], after) : 0);
          if (then < before - 0.01) {
            const part = seq.slice(i, j + 1).reverse();
            seq.splice(i, part.length, ...part);
            better = true;
          }
        }
      }
    }
    const stops = seq.slice(1).map((c, i) => {
      const prev = seq[i];
      return Object.assign({}, c, {n: i + 1, d: dist(prev, c), dir: dir(c.x - prev.x, c.y - prev.y), dz: prev.z == null ? null : c.z - prev.z});
    });
    const home = S.back && stops.length ? {d: dist(stops[stops.length - 1], start)} : null;
    const total = stops.reduce((a, s) => a + s.d, 0) + (home ? home.d : 0);
    return {start, stops, home, total, cand, left: cand.length};
  }
  let R = null;
  let fitSoon = false;
  // Live: Route neu, wenn der Startspieler sich mehr als 60 m bewegt hat
  if (window.gwLive) gwLive.on(() => {
    if (!R || !S.start.startsWith('p:')) return;
    const lv = gwLive.player(S.start.slice(2));
    if (lv && Math.hypot(lv.x - R.start.x, lv.y - R.start.y) > 60) refreshRoute();
  });
  const refreshRoute = () => { R = null; dash.draw('routemap'); dash.draw('routelist'); };
  // Neuer Spielstand: neu rechnen
  const getRoute = () => {
    const src = dash.data('collect').data;
    if (!R || R.src !== src) { R = route(); if (R) R.src = src; }
    return R;
  };
  const box = (pts, pad) => {
    const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
    const m = pad || 80;
    return [Math.min(...xs) - m, Math.max(...xs) + m, Math.min(...ys) - m, Math.max(...ys) + m];
  };

  dash.draw('routectl', {
    mount: (el) => {
      el.replaceChildren();
      const kinds = mk('div', 'gw-lkinds');
      KINDS.forEach(([k, name]) => {
        const l = mk('label', 'gw-check');
        const c = mk('input');
        c.type = 'checkbox';
        c.value = k;
        c.checked = S.kinds.includes(k);
        c.addEventListener('change', () => {
          S.kinds = KINDS.map((x) => x[0]).filter((x) => kinds.querySelector('input[value="' + x + '"]').checked);
          save(); refreshRoute();
        });
        const sw = mk('span', 'sw');
        sw.style.background = HUE[k];
        l.append(c, sw, document.createTextNode(name));
        kinds.append(l);
      });
      const row = mk('div', 'gw-lrow');
      const ls = mk('label', null, 'Start ');
      const start = mk('select', 'dash-select');
      start.setAttribute('aria-label', 'Startpunkt der Route');
      start.addEventListener('change', () => { S.start = start.value; save(); refreshRoute(); });
      ls.append(start);
      const ln = mk('label', null, 'Stopps ');
      const stops = mk('select', 'dash-select');
      [5, 10, 15, 20, 30, 50].forEach((n) => stops.append(new Option(String(n), String(n))));
      stops.value = String(S.stops);
      stops.addEventListener('change', () => { S.stops = Number(stops.value); save(); refreshRoute(); });
      ln.append(stops);
      const lb = mk('label', 'gw-check');
      const back = mk('input');
      back.type = 'checkbox';
      back.checked = !!S.back;
      back.addEventListener('change', () => { S.back = back.checked; save(); refreshRoute(); });
      lb.append(back, document.createTextNode('zurück zum Start'));
      row.append(ls, ln, lb);
      el.append(kinds, row);
      return {start};
    },
    update: (el, st) => {
      if (!gwReady(el, 'collect', 'players', 'islands')) return;
      if (!S.start) S.start = rows('players').length ? 'p:' + rows('players')[0].name : '';
      fillPlaces(st.start, S.start, !!S.pt);
    }
  });

  dash.draw('routemap', {
    mount: (el) => {
      const st = gwMap.mount(el, {
        label: 'Karte mit der vorgeschlagenen Sammel-Route',
        height: (W) => Math.max(340, Math.min(560, Math.round(W * 0.75))),
        layers: () => BACKDROP, bahn: true,
        start: () => null,
        overlay: (ctx, sx, sy, k) => {
          const r = getRoute();
          if (!r) return;
          const rk = Math.sqrt(k);
          // alle übrigen der gewählten Arten, blass
          ctx.globalAlpha = 0.55;
          S.kinds.forEach((kind) => {
            ctx.fillStyle = HUE[kind];
            ctx.beginPath();
            r.cand.forEach((c) => {
              if (c.k !== kind) return;
              const x = sx(c.x), y = sy(c.y);
              ctx.moveTo(x + 2.2 * rk, y);
              ctx.arc(x, y, 2.2 * rk, 0, Math.PI * 2);
            });
            ctx.fill();
          });
          ctx.globalAlpha = 1;
          // Route
          const pts = [r.start].concat(r.stops).concat(r.home ? [r.start] : []);
          ctx.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue('--color-fg').trim();
          ctx.lineWidth = 2.2;
          ctx.lineJoin = 'round';
          ctx.setLineDash([]);
          ctx.beginPath();
          pts.forEach((p, i) => (i ? ctx.lineTo(sx(p.x), sy(p.y)) : ctx.moveTo(sx(p.x), sy(p.y))));
          ctx.stroke();
          const bg = getComputedStyle(document.documentElement).getPropertyValue('--color-bg').trim();
          ctx.font = '600 10px ' + getComputedStyle(document.body).fontFamily;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          r.stops.forEach((s) => {
            const x = sx(s.x), y = sy(s.y);
            ctx.fillStyle = HUE[s.k];
            ctx.beginPath();
            ctx.arc(x, y, 8, 0, Math.PI * 2);
            ctx.fill();
            ctx.lineWidth = 1.5;
            ctx.strokeStyle = bg;
            ctx.stroke();
            ctx.fillStyle = '#fff';
            ctx.fillText(String(s.n), x, y + 0.5);
          });
          // Start
          const x = sx(r.start.x), y = sy(r.start.y);
          ctx.fillStyle = gwColor('player');
          ctx.beginPath();
          ctx.moveTo(x, y - 10); ctx.lineTo(x + 8, y + 6); ctx.lineTo(x - 8, y + 6); ctx.closePath();
          ctx.fill();
          ctx.strokeStyle = bg;
          ctx.stroke();
        },
        onPick: (x, y, hit) => {
          if (hit && hit.stop) return;
          if (hit && hit.cat === 'player') {
            const p = rows('players').find((q) => q.x === hit.x && q.y === hit.y);
            if (p) { S.start = 'p:' + p.name; save(); dash.draw('routectl'); refreshRoute(); fitSoon = true; return; }
          }
          // Höhe vom nächsten Sammelobjekt schätzen wir nicht: ohne Höhe zählt der erste Abschnitt eben
          S.pt = {x, y, z: null};
          S.start = 'pt';
          save();
          dash.draw('routectl');
          refreshRoute();
          fitSoon = true;
        }
      });
      return st;
    },
    update: (el, st) => {
      if (!gwReady(el, 'collect', 'players', 'islands')) return;
      const fresh = gwMap.update(el, st);
      const r = getRoute();
      if (!r) { st.setExtra([]); return; }
      const extra = r.stops.map((s) => ({x: s.x, y: s.y, z: s.z, r: 6, always: true, stop: true, cat: 'stop',
        label: 'Stopp ' + s.n + ' · ' + ONE[s.k], sub: km(s.d) + ' ' + s.dir + ' vom ' + (s.n > 1 ? 'Stopp ' + (s.n - 1) : 'Start') + (s.dz != null ? ' · ' + up(s.dz) : '')}));
      st.setExtra(extra);
      const key = r.stops.map((s) => s.x + ',' + s.y).join('|') + '@' + r.start.x + ',' + r.start.y;
      if (fresh || fitSoon || st.rkey !== key) {
        st.rkey = key;
        if (r.stops.length || fitSoon) st.fit(box([r.start].concat(r.stops), 60), 0.9, fresh);
        fitSoon = false;
      }
    },
    unmount: (el, st) => { if (st.ro) st.ro.disconnect(); }
  });

  dash.draw('routelist', (el) => {
    if (!gwReady(el, 'collect', 'players', 'islands')) return;
    el.replaceChildren();
    const r = getRoute();
    if (!r) { el.append(mk('p', 'note', 'Wählt oben einen Startpunkt.')); return; }
    if (!S.kinds.length) { el.append(mk('p', 'note', 'Wählt mindestens eine Art von Sammelobjekt.')); return; }
    if (!r.stops.length) { el.append(mk('p', 'note', 'Davon liegt nichts mehr in der Welt.')); return; }
    const head = mk('div', 'gw-lsum');
    const big = mk('div', 'gw-lbig');
    big.append(mk('b', null, km(r.total)), document.createTextNode(' für ' + r.stops.length + ' Stopps'));
    head.append(big);
    head.append(mk('div', 'ctx', 'Luftlinie, also mindestens: ≈ ' + mins(r.total / RUN) + ' sprinten, ≈ ' + mins(r.total / BLADE) + ' mit Blade Runners.' +
      ' Von dieser Auswahl liegen noch ' + gwFmt(r.left) + ' in der Welt.'));
    el.append(head);
    const ol = mk('ol', 'gw-stops');
    r.stops.forEach((s) => {
      const li = mk('li');
      const dot = mk('span', 'gw-sn', String(s.n));
      dot.style.background = HUE[s.k]; dot.style.color = INK[s.k];
      const t = mk('div', 'gw-stp');
      t.append(mk('b', null, ONE[s.k]));
      t.append(mk('span', 'ctx', km(s.d) + ' Richtung ' + s.dir + (s.dz != null ? ' · ' + up(s.dz) : '')));
      t.append(mk('span', 'gw-xy', 'X ' + gwFmt(s.x) + ' · Y ' + gwFmt(s.y) + ' · Höhe ' + gwFmt(s.z) + ' m'));
      li.append(dot, t);
      ol.append(li);
    });
    if (r.home) {
      const li = mk('li', 'gw-home');
      li.append(mk('span', 'gw-sn', '↩'), mk('div', 'gw-stp', 'zurück zum Start · ' + km(r.home.d)));
      ol.append(li);
    }
    el.append(ol);
    const btns = mk('div', 'btns');
    const todo = mk('button', 'gw-btn', 'Als To-dos übernehmen');
    todo.type = 'button';
    todo.addEventListener('click', () => {
      if (!window.gwTodo) return;
      const tag = 'Route ab ' + r.start.short;
      window.gwTodo.addMany(r.stops.map((s) => ONE[s.k] + ' – ' + km(s.d) + ' ' + s.dir + ' vom ' + (s.n > 1 ? 'Stopp ' + (s.n - 1) : 'Start') +
        ' (X ' + gwFmt(s.x) + ', Y ' + gwFmt(s.y) + ', Höhe ' + gwFmt(s.z) + ' m)'), tag);
    });
    btns.append(todo);
    el.append(btns);
  });

  // ---------- Transport ----------
  const itemsBy = () => {
    const it = rows('items');
    return {byId: new Map(it.map((i) => [i.id, i])), byName: new Map(it.map((i) => [i.name.toLowerCase(), i]))};
  };
  let T = null;
  const refreshTrans = () => { T = null; dash.draw('transmap'); dash.draw('transcalc'); dash.draw('islandtable'); dash.draw('transctl'); };
  function trans() {
    const a = place(S.from, S.fpt), b = place(S.to, S.tpt);
    const {byId} = itemsBy();
    const item = byId.get(S.item) || null;
    if (!a || !b) return {a, b, item};
    const flat = Math.hypot(a.x - b.x, a.y - b.y);
    const dz = a.z != null && b.z != null ? b.z - a.z : null;
    const rate = Math.max(0, Number(S.rate) || 0);
    const liquid = !!(item && item.liquid);
    const stack = item ? item.stack || 100 : 100;
    // Band oder Rohr: Umweg plus Höhenunterschied
    const beltLen = flat * S.detour + Math.abs(dz || 0);
    // Zug: Hin und zurück, je Bahnhof einmal umladen
    const railLen = flat * S.detour;
    const v = Math.max(10, S.speed) / 3.6;
    const trainT = 2 * railLen / v + 2 * DOCK_S;
    const wagonCap = liquid ? WAGON_M3 : WAGON_SLOTS * stack;
    const perWagon = wagonCap / (trainT / 60);
    const wagons = rate > 0 ? Math.ceil(rate / perWagon - 1e-9) : 0;
    // Drohne: Luftlinie, je Halt Landen und Starten
    const fuel = FUELS.find((f) => f[0] === S.fuel) || FUELS[0];
    const air = Math.hypot(flat, dz || 0);
    const droneT = 2 * air / fuel[2] + 2 * DRONE_STOP_S;
    const droneCap = DRONE_SLOTS * (liquid ? PACK_STACK : stack);
    const perDrone = droneCap / (droneT / 60);
    const drones = rate > 0 ? Math.ceil(rate / perDrone - 1e-9) : 0;
    return {a, b, item, flat, dz, rate, liquid, stack, beltLen, railLen, trainT, wagonCap, perWagon, wagons, fuel, droneT, droneCap, perDrone, drones};
  }
  const getTrans = () => {
    const src = dash.data('islands').data;
    if (!T || T.src !== src) { T = trans(); T.src = src; }
    return T;
  };
  // Ware aus Insel-Listen vorschlagen: was A liefert und B braucht zuerst
  function suggestions(t) {
    const out = [];
    const ai = t.a && t.a.isle, bi = t.b && t.b.isle;
    if (ai && bi) {
      ai.gives.forEach((g) => {
        const n = bi.needs.concat(bi.raw).find((x) => x.id === g.id);
        if (n) out.push({id: g.id, name: g.name, rate: Math.min(g.rate, n.rate), why: 'Insel ' + ai.id + ' liefert, Insel ' + bi.id + ' braucht'});
      });
    }
    if (ai) ai.gives.forEach((g) => { if (!out.some((o) => o.id === g.id)) out.push({id: g.id, name: g.name, rate: g.rate, why: 'Überschuss auf Insel ' + ai.id}); });
    if (bi) bi.needs.forEach((g) => { if (!out.some((o) => o.id === g.id)) out.push({id: g.id, name: g.name, rate: g.rate, why: 'Bedarf auf Insel ' + bi.id}); });
    return out.slice(0, 6);
  }

  dash.draw('transctl', {
    mount: (el) => {
      el.replaceChildren();
      const row = mk('div', 'gw-lrow');
      const mkPlace = (lbl, key, ptKey) => {
        const l = mk('label', null, lbl + ' ');
        const s = mk('select', 'dash-select');
        s.setAttribute('aria-label', lbl);
        s.addEventListener('change', () => { S[key] = s.value; save(); refreshTrans(); });
        l.append(s);
        return [l, s];
      };
      const [lf, from] = mkPlace('Von', 'from', 'fpt');
      const swap = mk('button', 'gw-btn', '⇄');
      swap.type = 'button';
      swap.title = 'Von und Nach tauschen';
      swap.setAttribute('aria-label', 'Von und Nach tauschen');
      swap.addEventListener('click', () => {
        [S.from, S.to] = [S.to, S.from];
        [S.fpt, S.tpt] = [S.tpt, S.fpt];
        save(); refreshTrans();
      });
      const [lt, to] = mkPlace('Nach', 'to', 'tpt');
      const arm = mk('span', 'gw-arm');
      const armTxt = mk('span', 'lbl', 'Klick auf die Karte setzt ');
      const aFrom = mk('button', 'gw-btn', 'Von');
      const aTo = mk('button', 'gw-btn', 'Nach');
      [aFrom, aTo].forEach((b, i) => {
        b.type = 'button';
        b.addEventListener('click', () => { S.arm = i ? 'to' : 'from'; save(); dash.draw('transctl'); });
      });
      arm.append(armTxt, aFrom, aTo);
      row.append(lf, swap, lt, arm);
      const row2 = mk('div', 'gw-lrow');
      const li = mk('label', null, 'Ware ');
      const item = mk('input', 'dash-select gw-litem');
      item.setAttribute('list', 'gw-litems');
      item.placeholder = 'z. B. Steel Beam';
      item.setAttribute('aria-label', 'Ware');
      const dl = mk('datalist');
      dl.id = 'gw-litems';
      item.addEventListener('change', () => {
        const hit = itemsBy().byName.get(item.value.trim().toLowerCase());
        S.item = hit ? hit.id : '';
        save(); refreshTrans();
      });
      li.append(item, dl);
      const lr = mk('label', null, 'Menge ');
      const rate = mk('input', 'dash-select gw-lrate');
      rate.type = 'number';
      rate.min = '0';
      rate.step = 'any';
      rate.setAttribute('aria-label', 'Menge pro Minute');
      rate.addEventListener('change', () => { S.rate = Math.max(0, Number(rate.value) || 0); save(); refreshTrans(); });
      lr.append(rate, document.createTextNode(' pro Minute'));
      row2.append(li, lr);
      const chips = mk('div', 'gw-lchips');
      el.append(row, row2, chips);
      return {from, to, aFrom, aTo, item, dl, rate, chips};
    },
    update: (el, st) => {
      if (!gwReady(el, 'islands', 'players', 'items')) return;
      const big = bigIslands();
      if (!S.from && big[0]) S.from = 'i:' + big[0].id;
      if (!S.to && big[1]) S.to = 'i:' + big[1].id;
      fillPlaces(st.from, S.from, !!S.fpt);
      fillPlaces(st.to, S.to, !!S.tpt);
      if (S.fpt) st.from.querySelector('option[value="pt"]').textContent = 'Kartenpunkt X ' + gwFmt(S.fpt.x) + ' · Y ' + gwFmt(S.fpt.y);
      if (S.tpt) st.to.querySelector('option[value="pt"]').textContent = 'Kartenpunkt X ' + gwFmt(S.tpt.x) + ' · Y ' + gwFmt(S.tpt.y);
      st.aFrom.classList.toggle('on', S.arm === 'from');
      st.aTo.classList.toggle('on', S.arm === 'to');
      st.aFrom.setAttribute('aria-pressed', String(S.arm === 'from'));
      st.aTo.setAttribute('aria-pressed', String(S.arm === 'to'));
      if (!st.dl.childElementCount) {
        rows('items').filter((i) => i.producible || i.raw || i.liquid).map((i) => i.name).sort((a, b) => a.localeCompare(b))
          .forEach((n) => st.dl.append(new Option(n)));
      }
      const {byId} = itemsBy();
      if (document.activeElement !== st.item) st.item.value = byId.has(S.item) ? byId.get(S.item).name : '';
      if (document.activeElement !== st.rate) st.rate.value = String(S.rate);
      st.chips.replaceChildren();
      const sug = suggestions(getTrans());
      // ohne Ware gleich mit dem besten Vorschlag rechnen
      if (!S.item && sug.length) {
        S.item = sug[0].id;
        S.rate = Math.round(sug[0].rate * 10) / 10;
        save();
        T = null;
        dash.draw('transcalc'); dash.draw('transmap');
        st.item.value = sug[0].name;
        st.rate.value = String(S.rate);
      }
      if (sug.length) st.chips.append(mk('span', 'lbl', 'Passt hierher: '));
      sug.forEach((g) => {
        const b = mk('button', 'gw-btn gw-chip' + (g.id === S.item ? ' on' : ''), g.name + ' · ' + fmt(g.rate) + '/min');
        b.type = 'button';
        b.title = g.why;
        b.addEventListener('click', () => { S.item = g.id; S.rate = Math.round(g.rate * 10) / 10; save(); refreshTrans(); });
        st.chips.append(b);
      });
    }
  });

  dash.draw('transmap', {
    mount: (el) => {
      const st = gwMap.mount(el, {
        label: 'Karte mit den Fabrik-Inseln und der gewählten Strecke',
        height: (W) => Math.max(340, Math.min(560, Math.round(W * 0.75))),
        layers: () => BACKDROP, bahn: true,
        overlay: (ctx, sx, sy, k) => {
          const fg = getComputedStyle(document.documentElement).getPropertyValue('--color-fg').trim();
          const bg = getComputedStyle(document.documentElement).getPropertyValue('--color-bg').trim();
          const t = getTrans();
          const font = getComputedStyle(document.body).fontFamily;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          bigIslands().forEach((i) => {
            const x = sx(i.x), y = sy(i.y);
            const pr = Math.max(9, (Math.max(i.r, 40) * (sx(1000) - sx(0))) / 1000);
            const sel = (t.a && t.a.isle === i) || (t.b && t.b.isle === i);
            ctx.globalAlpha = sel ? 0.22 : 0.12;
            ctx.fillStyle = fg;
            ctx.beginPath();
            ctx.arc(x, y, pr, 0, Math.PI * 2);
            ctx.fill();
            ctx.globalAlpha = 1;
            ctx.lineWidth = sel ? 2 : 1;
            ctx.strokeStyle = fg;
            ctx.setLineDash(sel ? [] : [3, 3]);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.fillStyle = bg;
            ctx.beginPath();
            ctx.arc(x, y, 9, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = fg;
            ctx.font = '600 10px ' + font;
            ctx.fillText(String(i.id), x, y + 0.5);
            if (k > 2.2 || sel) {
              ctx.font = '11px ' + font;
              ctx.lineWidth = 3;
              ctx.strokeStyle = bg;
              ctx.strokeText(isleName(i), x, y + Math.min(pr, 40) + 10);
              ctx.fillText(isleName(i), x, y + Math.min(pr, 40) + 10);
            }
          });
          if (t.a && t.b) {
            const ax = sx(t.a.x), ay = sy(t.a.y), bx = sx(t.b.x), by = sy(t.b.y);
            ctx.strokeStyle = gwColor('belt');
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.moveTo(ax, ay);
            ctx.lineTo(bx, by);
            ctx.stroke();
            // Pfeilspitze am Ziel
            const ang = Math.atan2(by - ay, bx - ax);
            const tipX = bx - Math.cos(ang) * 12, tipY = by - Math.sin(ang) * 12;
            ctx.fillStyle = gwColor('belt');
            ctx.beginPath();
            ctx.moveTo(tipX, tipY);
            ctx.lineTo(tipX - Math.cos(ang - 0.45) * 12, tipY - Math.sin(ang - 0.45) * 12);
            ctx.lineTo(tipX - Math.cos(ang + 0.45) * 12, tipY - Math.sin(ang + 0.45) * 12);
            ctx.closePath();
            ctx.fill();
            const txt = km(t.flat);
            ctx.font = '600 12px ' + font;
            const w = ctx.measureText(txt).width + 12;
            const mx = (ax + bx) / 2, my = (ay + by) / 2;
            ctx.fillStyle = bg;
            ctx.fillRect(mx - w / 2, my - 10, w, 20);
            ctx.strokeStyle = gwColor('belt');
            ctx.lineWidth = 1;
            ctx.strokeRect(mx - w / 2, my - 10, w, 20);
            ctx.fillStyle = fg;
            ctx.fillText(txt, mx, my + 0.5);
          }
          [[S.fpt, S.from === 'pt'], [S.tpt, S.to === 'pt']].forEach(([p, on]) => {
            if (!p || !on) return;
            ctx.fillStyle = gwColor('belt');
            ctx.beginPath();
            ctx.arc(sx(p.x), sy(p.y), 6, 0, Math.PI * 2);
            ctx.fill();
          });
        },
        onPick: (x, y, hit) => {
          const key = S.arm === 'to' ? 'to' : 'from';
          if (hit && hit.isle) S[key] = 'i:' + hit.isle.id;
          else if (hit && hit.cat === 'player') {
            const p = rows('players').find((q) => q.x === hit.x && q.y === hit.y);
            S[key] = p ? 'p:' + p.name : S[key];
          } else {
            S[key === 'to' ? 'tpt' : 'fpt'] = {x, y, z: null};
            S[key] = 'pt';
          }
          if (key === 'from') S.arm = 'to';
          save();
          refreshTrans();
        }
      });
      return st;
    },
    update: (el, st) => {
      if (!gwReady(el, 'islands', 'players', 'items')) return;
      const fresh = gwMap.update(el, st);
      st.setExtra(bigIslands().map((i) => ({x: i.x, y: i.y, z: i.z, r: 7, always: true, cat: 'isle', isle: i, label: isleLabel(i),
        sub: i.machines + ' Maschinen' + (i.gives.length ? ' · liefert ' + i.gives.slice(0, 2).map((g) => g.name).join(', ') : '')})));
      if (fresh) {
        const b = bigIslands();
        if (b.length) st.fit(box(b, 300), 0.9, true);
      }
    },
    unmount: (el, st) => { if (st.ro) st.ro.disconnect(); }
  });

  // Ergebnis: Band, Zug, Drohne nebeneinander
  dash.draw('transcalc', (el) => {
    if (!gwReady(el, 'islands', 'players', 'items')) return;
    el.replaceChildren();
    const t = getTrans();
    if (!t.a || !t.b) { el.append(mk('p', 'note', 'Von und Nach wählen oder zwei Inseln anklicken.')); return; }
    if (t.flat < 1) { el.append(mk('p', 'note', 'Von und Nach sind derselbe Ort.')); return; }
    const head = mk('div', 'gw-lsum');
    const big = mk('div', 'gw-lbig');
    big.append(mk('b', null, km(t.flat)), document.createTextNode(' Luftlinie'));
    head.append(big);
    head.append(mk('div', 'ctx', t.a.short + ' → ' + t.b.short + ' · Richtung ' + dir(t.b.x - t.a.x, t.b.y - t.a.y) + (t.dz != null ? ' · ' + up(t.dz) : '')));
    el.append(head);
    if (!t.item) { el.append(mk('p', 'note', 'Ware wählen für den Vergleich.')); }
    const unit = t.liquid ? ' m³' : '';
    const cards = mk('div', 'gw-tcards');
    const card = (title, main, lines, best) => {
      const c = mk('div', 'gw-tcard' + (best ? ' best' : ''));
      c.append(mk('div', 'lbl', title + (best ? ' · Faustregel-Wahl' : '')), mk('div', 'gw-tmain', main));
      lines.forEach((l) => c.append(mk('div', 'ctx', l)));
      return c;
    };
    const rate = t.item ? t.rate : 0;
    const best = !t.item ? '' : t.flat <= 500 ? 'band' : t.drones <= 2 ? 'drohne' : 'zug';
    cards.append(card(t.liquid ? 'Rohr' : 'Förderband', rate ? gwBelt(rate, t.liquid) : '—', [
      '≈ ' + km(t.beltLen) + ' Leitung (Umweg ×' + gwFmt(S.detour, 2) + (t.dz ? ' plus Höhe' : '') + ')',
      t.flat > 1500 ? 'Lange Strecke: viel Material und Stützen' : 'Läuft ohne Pause, kein Treibstoff'], best === 'band'));
    cards.append(card('Zug', rate ? t.wagons + ' ' + (t.liquid ? 'Flüssigkeitswagen' : 'Güterwagen') : '—', [
      'Rundfahrt ≈ ' + mins(t.trainT) + ' (Ø ' + gwFmt(S.speed) + ' km/h, 2× ' + gwFmt(DOCK_S, 1) + ' s Umladen)',
      'Ein Wagen schafft ' + fmt(t.perWagon) + unit + '/min' + (rate && t.wagons ? ' · Auslastung ' + Math.round(100 * rate / (t.wagons * t.perWagon)) + ' %' : ''),
      t.wagons > 8 ? 'Mehr als 8 Wagen: lieber ' + Math.ceil(t.wagons / 8) + ' Züge' : 'Je Wagen eine Frachtplattform an beiden Bahnhöfen'], best === 'zug'));
    cards.append(card('Drohne', rate ? t.drones + (t.drones === 1 ? ' Drohne' : ' Drohnen') : '—', [
      'Rundflug ≈ ' + mins(t.droneT) + ' mit ' + t.fuel[1] + ' (' + t.fuel[2] + ' m/s)',
      'Eine Drohne schafft ' + fmt(t.perDrone) + unit + '/min' + (t.liquid ? ' (nur verpackt)' : ''),
      'Je Drohne ein eigener Heimatport · Treibstoffbedarf zeigt der Port im Spiel'], best === 'drohne'));
    el.append(cards);
    const adv = mk('details', 'gw-ladv');
    adv.append(mk('summary', null, 'Annahmen ändern'));
    const grid = mk('div', 'gw-lrow');
    const num = (lbl, key, step, min, max, suffix) => {
      const l = mk('label', null, lbl + ' ');
      const i = mk('input', 'dash-select gw-lrate');
      i.type = 'number'; i.step = step; i.min = min; i.max = max; i.value = String(S[key]);
      i.addEventListener('change', () => { S[key] = Math.min(Number(max), Math.max(Number(min), Number(i.value) || Number(min))); save(); refreshTrans(); });
      l.append(i, document.createTextNode(suffix));
      return l;
    };
    const lf = mk('label', null, 'Drohnen-Treibstoff ');
    const fs = mk('select', 'dash-select');
    FUELS.forEach((f) => fs.append(new Option(f[1] + ' · ' + f[2] + ' m/s', f[0])));
    fs.value = S.fuel;
    fs.addEventListener('change', () => { S.fuel = fs.value; save(); refreshTrans(); });
    lf.append(fs);
    grid.append(num('Umweg für Band und Schiene ×', 'detour', '0.05', '1', '3', ''), num('Zug im Schnitt', 'speed', '5', '20', '120', ' km/h'), lf);
    adv.append(grid, gwNote('', 'Güterwagen 32 Stapel oder 1.600 m³, Umladen 27,08 s je Bahnhof, höchstens 120 km/h. ' +
      'Drohne 9 Stapel, je Halt etwa 51 s Landen und Starten, Tempo je nach Treibstoff. Strecken = Luftlinie × Umweg.', 'Annahmen'));
    el.append(adv);
  });

  // Inseln als Tabelle, Namen änderbar
  dash.draw('islandtable', (el) => {
    if (!gwReady(el, 'islands', 'players', 'items')) return;
    el.replaceChildren();
    const all = islands();
    const list = bigIslands();
    const tw = mk('div', 'tw');
    const tb = mk('table', 'stack-md');
    const hd = mk('tr');
    ['Insel', 'Maschinen', 'liefert (Überschuss/min)', 'braucht (Fehlmenge/min)', 'Rohstoffe/min', ''].forEach((h, i) => hd.append(mk('th', i === 1 ? 'r' : null, h)));
    const thead = mk('thead');
    thead.append(hd);
    const body = mk('tbody');
    const t = getTrans();
    const listTxt = (arr) => (arr.length ? arr.slice(0, 3).map((g) => g.name + ' ' + fmt(g.rate)).join(' · ') : '—');
    list.forEach((i) => {
      const tr = mk('tr');
      if ((t.a && t.a.isle === i) || (t.b && t.b.isle === i)) tr.className = 'on';
      const nameTd = mk('td', 'wrap');
      const nm = mk('b', null, 'Insel ' + i.id + ' · ' + isleName(i));
      const ed = mk('button', 'gw-btn gw-mini', '✎');
      ed.type = 'button';
      ed.title = 'Namen ändern';
      ed.setAttribute('aria-label', 'Namen von Insel ' + i.id + ' ändern');
      ed.addEventListener('click', () => {
        const inp = mk('input', 'dash-select');
        inp.value = customName(i) || '';
        inp.placeholder = i.main;
        inp.setAttribute('aria-label', 'Neuer Name für Insel ' + i.id);
        let closed = false;
        const done = (ok) => {
          if (closed) return;
          closed = true;
          if (ok) setIsleName(i, inp.value);
          else { refreshTrans(); dash.draw('routectl'); }
        };
        inp.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') done(true); if (ev.key === 'Escape') done(false); });
        inp.addEventListener('blur', () => done(true));
        nameTd.replaceChildren(inp);
        inp.focus();
      });
      nameTd.append(nm, document.createTextNode(' '), ed);
      const sub = [];
      if (i.prod) sub.push(i.prod + ' Produktion');
      if (i.extract) sub.push(i.mined.join(', '));
      if (i.power) sub.push(i.power + (i.power === 1 ? ' Kraftwerk' : ' Kraftwerke'));
      nameTd.append(mk('div', 'ctx', sub.join(' · ')));
      tr.append(nameTd, mk('td', 'r', gwFmt(i.machines)), mk('td', 'wrap', listTxt(i.gives)), mk('td', 'wrap', listTxt(i.needs)), mk('td', 'wrap', listTxt(i.raw)));
      const act = mk('td');
      [['Von', 'from'], ['Nach', 'to']].forEach(([lbl, key]) => {
        const b = mk('button', 'gw-btn gw-mini', lbl);
        b.type = 'button';
        b.addEventListener('click', () => { S[key] = 'i:' + i.id; save(); refreshTrans(); });
        act.append(b);
      });
      tr.append(act);
      body.append(tr);
    });
    tb.append(thead, body);
    tw.append(tb);
    el.append(tw);
    const hiddenN = all.length - list.length;
    if (hiddenN > 0 || S.small) {
      const b = mk('button', 'gw-btn', S.small ? 'Kleine Außenposten ausblenden' : hiddenN + ' kleine Außenposten zeigen (unter 5 Maschinen)');
      b.type = 'button';
      b.addEventListener('click', () => { S.small = !S.small; save(); refreshTrans(); dash.draw('routectl'); });
      el.append(b);
    }
  });
})();
