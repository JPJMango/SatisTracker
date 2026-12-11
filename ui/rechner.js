// Seitenleiste: Taschenrechner mit Verlauf und Merkfunktion, dazu eine To-do-Liste. Alles bleibt lokal gespeichert.
(function () {
  const KEY = 'gw-rechner-v1';
  const S = {open: false, hist: [], mem: 0, pins: [], todos: [], showDone: true, nextId: 1};
  try { Object.assign(S, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { /* leer anfangen */ }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* egal */ } };

  const mk = (tag, cls, txt) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (txt != null) e.textContent = txt;
    return e;
  };
  const btn = (cls, txt, title, fn) => {
    const b = mk('button', cls, txt);
    b.type = 'button';
    if (title) { b.title = title; b.setAttribute('aria-label', title); }
    b.addEventListener('click', fn);
    return b;
  };

  // ---------- Zahlen ----------
  // Anzeige deutsch: 1.234,5 · ohne Tausenderpunkte zum Weiterrechnen: 1234,5
  const show = (v) => {
    if (!isFinite(v)) return v > 0 ? '∞' : v < 0 ? '−∞' : 'Fehler';
    const a = Math.abs(v);
    if (a !== 0 && (a >= 1e15 || a < 1e-6)) return v.toExponential(6).replace('.', ',').replace(/0+e/, 'e').replace(',e', 'e');
    return v.toLocaleString('de-DE', {maximumFractionDigits: a >= 1000 ? 2 : 6});
  };
  const plain = (v) => {
    if (!isFinite(v)) return '';
    const r = Math.round(v * 1e9) / 1e9;
    return String(r).replace('.', ',').replace(/e\+?/, 'e');
  };

  // ---------- Rechenweg: eigener Parser, kein eval ----------
  // + − × ÷ ^ ( ) %, Funktionen wurzel/sqrt, auf/ceil, ab/floor, rund/round, min, max; ans = letztes Ergebnis, m = Speicher
  function tokens(src) {
    const s = src.replace(/[−–]/g, '-').replace(/[×·]/g, '*').replace(/[÷:]/g, '/').replace(/√/g, 'wurzel').replace(/\s+/g, '');
    const out = [];
    let i = 0;
    while (i < s.length) {
      const c = s[i];
      const num = /^\d[\d.,]*(e[+-]?\d+)?/i.exec(s.slice(i));
      if (num) {
        let t = num[0];
        if (/[.,]$/.test(t)) t = t.slice(0, -1);
        let v;
        if (t.includes(',')) v = Number(t.replace(/\./g, '').replace(',', '.'));
        else if (/^[1-9]\d{0,2}(\.\d{3})+$/.test(t)) v = Number(t.replace(/\./g, ''));
        else v = Number(t);
        if (!isFinite(v)) throw new Error('Zahl');
        out.push({t: 'n', v});
        i += t.length;
        continue;
      }
      const word = /^[a-zäöü]+/i.exec(s.slice(i));
      if (word) {
        const w = word[0].toLowerCase();
        if (w === 'x' && out.length && (out[out.length - 1].t === 'n' || out[out.length - 1].t === ')')) { out.push({t: 'op', v: '*'}); i++; continue; }
        out.push({t: 'w', v: w});
        i += w.length;
        continue;
      }
      if ('+-*/^%(),;'.includes(c)) { out.push(c === '(' || c === ')' ? {t: c} : {t: 'op', v: c}); i++; continue; }
      throw new Error('Zeichen ' + c);
    }
    return out;
  }
  const FN = {wurzel: Math.sqrt, sqrt: Math.sqrt, auf: Math.ceil, ceil: Math.ceil, ab: Math.floor, floor: Math.floor, rund: Math.round, round: Math.round,
    min: Math.min, max: Math.max, abs: Math.abs};
  function evaluate(src, ans, mem) {
    const tk = tokens(src);
    let p = 0;
    const peek = () => tk[p];
    const take = () => tk[p++];
    const isOp = (v) => peek() && peek().t === 'op' && peek().v === v;
    // 200 + 10 % = 220 wie beim Taschenrechner: Prozent beim Plus und Minus beziehen sich auf den linken Wert
    function expr() {
      let v = term();
      while (isOp('+') || isOp('-')) {
        const plus = take().v === '+';
        let t = term();
        if (tk[p - 1] && tk[p - 1].t === 'op' && tk[p - 1].v === '%') t *= v;
        v = plus ? v + t : v - t;
      }
      return v;
    }
    function term() {
      let v = unary();
      for (;;) {
        if (isOp('*')) { take(); v *= unary(); } else if (isOp('/')) { take(); v /= unary(); } else if (peek() && (peek().t === '(' || peek().t === 'w' || peek().t === 'n')) v *= unary(); // 2(3+4)
        else break;
      }
      return v;
    }
    // −3^2 = −9: das Vorzeichen bindet schwächer als die Potenz
    function unary() {
      if (isOp('-')) { take(); return -unary(); }
      if (isOp('+')) { take(); return unary(); }
      return power();
    }
    function power() {
      const b = postfix();
      if (isOp('^')) { take(); return Math.pow(b, unary()); }
      return b;
    }
    function postfix() {
      let v = atom();
      while (isOp('%')) { take(); v /= 100; }
      return v;
    }
    function atom() {
      const t = take();
      if (!t) throw new Error('Ende');
      if (t.t === 'n') return t.v;
      if (t.t === '(') {
        const v = expr();
        if (peek() && peek().t === ')') take();
        return v;
      }
      if (t.t === 'w') {
        if (t.v === 'ans' || t.v === 'erg') return ans;
        if (t.v === 'm') return mem;
        if (t.v === 'pi') return Math.PI;
        const f = FN[t.v];
        if (!f) throw new Error('Unbekannt ' + t.v);
        if (peek() && peek().t === '(') {
          take();
          const args = [expr()];
          while (peek() && peek().t === 'op' && (peek().v === ',' || peek().v === ';')) { take(); args.push(expr()); }
          if (peek() && peek().t === ')') take();
          return f(...args);
        }
        return f(unary());
      }
      throw new Error('Unerwartet');
    }
    const v = expr();
    if (p < tk.length) throw new Error('Rest');
    return v;
  }
  // Kommas in Funktionsargumenten: "max(2,5;3)" ist mehrdeutig, daher Trenner ; – ein Komma direkt nach einer Zahl ist Dezimalkomma
  const lastAns = () => (S.hist.length ? S.hist[S.hist.length - 1].v : 0);
  const tryEval = (src) => {
    if (!src.trim()) return null;
    try {
      const v = evaluate(src, lastAns(), S.mem);
      return typeof v === 'number' && !Number.isNaN(v) ? v : null;
    } catch (e) { return null; }
  };
  // Lesbar für den Verlauf
  const pretty = (src) => src.replace(/\*/g, ' × ').replace(/\//g, ' ÷ ').replace(/(\d|\))\s*-\s*/g, '$1 − ').replace(/\+/g, ' + ').replace(/\s+/g, ' ').trim();

  // ---------- Oberfläche ----------
  const side = mk('aside', 'gw-side');
  side.id = 'gw-side';
  side.setAttribute('aria-label', 'Rechner und To-dos');
  side.hidden = true;
  const head = mk('div', 'gw-sidehead');
  head.append(mk('b', null, 'Rechner & To-dos'), mk('span', 'gw-keyhint', 'Alt+R'));
  const close = btn('gw-btn gw-mini', '✕', 'Seitenleiste schließen', () => toggle(false));
  head.append(close);

  // Rechner
  const calc = mk('div', 'gw-calc');
  const disp = mk('div', 'gw-cdisp');
  const input = mk('input', 'gw-cexpr');
  input.type = 'text';
  input.inputMode = 'decimal';
  input.autocomplete = 'off';
  input.spellcheck = false;
  input.placeholder = 'z. B. 780 / 60 × 4';
  input.setAttribute('aria-label', 'Rechnung');
  const res = mk('div', 'gw-cres');
  res.setAttribute('aria-live', 'polite');
  disp.append(input, res);
  let fresh = false;
  const preview = () => {
    const v = tryEval(input.value);
    res.textContent = v == null ? (input.value.trim() ? '…' : '') : '= ' + show(v);
    res.classList.toggle('dim', v == null);
  };
  const insert = (txt) => {
    if (fresh) {
      fresh = false;
      // nach dem Ergebnis: Rechenzeichen rechnet weiter, alles andere fängt neu an
      if (/^[+\-*/^%×÷−]/.test(txt)) input.setSelectionRange(input.value.length, input.value.length);
      else { input.value = ''; }
    }
    const a = input.selectionStart ?? input.value.length, b = input.selectionEnd ?? input.value.length;
    input.value = input.value.slice(0, a) + txt + input.value.slice(b);
    const c = a + txt.length;
    input.setSelectionRange(c, c);
    input.focus();
    preview();
  };
  const commit = () => {
    const src = input.value.trim();
    const v = tryEval(src);
    if (v == null) { res.textContent = src ? 'Das kann ich nicht rechnen' : ''; res.classList.add('dim'); return; }
    if (!S.hist.length || S.hist[S.hist.length - 1].e !== src || S.hist[S.hist.length - 1].v !== v) {
      S.hist.push({e: src, v, t: Date.now()});
      if (S.hist.length > 200) S.hist.splice(0, S.hist.length - 200);
      save();
    }
    input.value = plain(v);
    input.select();
    fresh = true;
    res.textContent = '= ' + show(v);
    res.classList.remove('dim');
    drawHist();
  };
  input.addEventListener('input', () => { fresh = false; preview(); });
  input.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter' || (ev.key === '=' && !ev.altKey)) { ev.preventDefault(); commit(); return; }
    if (ev.key === 'Escape') { ev.preventDefault(); if (input.value) { input.value = ''; preview(); } else toggle(false); return; }
    if (fresh && ev.key.length === 1 && !ev.ctrlKey && !ev.metaKey) {
      fresh = false;
      if (/[+\-*/^%:x]/.test(ev.key)) input.setSelectionRange(input.value.length, input.value.length);
    }
  });

  const memRow = mk('div', 'gw-cmem');
  const memTxt = mk('span', 'gw-cmemv');
  const curVal = () => { const v = tryEval(input.value); return v == null ? null : v; };
  const drawMem = () => { memTxt.textContent = S.mem ? 'M = ' + show(S.mem) : ''; };
  const memOp = (f) => () => { const v = curVal(); if (v != null) { S.mem = f(S.mem, v); save(); drawMem(); } input.focus(); };
  memRow.append(
    btn('gw-btn gw-ck', 'MC', 'Speicher löschen', () => { S.mem = 0; save(); drawMem(); input.focus(); }),
    btn('gw-btn gw-ck', 'MR', 'Speicher einsetzen', () => insert(plain(S.mem))),
    btn('gw-btn gw-ck', 'M+', 'Zum Speicher addieren', memOp((m, v) => m + v)),
    btn('gw-btn gw-ck', 'M−', 'Vom Speicher abziehen', memOp((m, v) => m - v)),
    memTxt,
    btn('gw-btn gw-ck gw-pinbtn', 'Merken …', 'Ergebnis mit Namen merken', () => startPin()));

  const keys = mk('div', 'gw-ckeys');
  const K = [['C', 'clear'], ['(', '('], [')', ')'], ['⌫', 'back'],
    ['7', '7'], ['8', '8'], ['9', '9'], ['÷', '/'],
    ['4', '4'], ['5', '5'], ['6', '6'], ['×', '*'],
    ['1', '1'], ['2', '2'], ['3', '3'], ['−', '-'],
    ['0', '0'], [',', ','], ['%', '%'], ['+', '+'],
    ['√', 'wurzel('], ['^', '^'], ['ans', 'ans'], ['=', '=']];
  K.forEach(([lbl, v]) => {
    const op = /^[/*\-+=^%]$/.test(v);
    const b = btn('gw-ckey' + (op ? ' op' : '') + (v === '=' ? ' eq' : '') + (/^\d$|^,$/.test(v) ? ' dig' : ''), lbl,
      {clear: 'Alles löschen', back: 'Zeichen löschen', ans: 'Letztes Ergebnis', 'wurzel(': 'Wurzel'}[v] || null, () => {
        if (v === 'clear') { input.value = ''; fresh = false; preview(); input.focus(); return; }
        if (v === 'back') {
          if (fresh) { input.value = ''; fresh = false; preview(); return; }
          const a = input.selectionStart, b2 = input.selectionEnd;
          if (a !== b2) input.value = input.value.slice(0, a) + input.value.slice(b2);
          else if (a > 0) { input.value = input.value.slice(0, a - 1) + input.value.slice(a); input.setSelectionRange(a - 1, a - 1); }
          preview(); input.focus(); return;
        }
        if (v === '=') { commit(); input.focus(); return; }
        insert(v);
      });
    keys.append(b);
  });
  calc.append(disp, memRow, keys);

  // Verlauf
  const part = (title, open) => {
    const d = mk('details', 'gw-cpart');
    d.open = open;
    const s = mk('summary');
    const t = mk('span', null, title);
    const n = mk('span', 'gw-cnum');
    s.append(t, n);
    const body = mk('div', 'gw-cbody');
    d.append(s, body);
    return {d, body, n};
  };
  const H = part('Verlauf', true);
  function drawHist() {
    H.body.replaceChildren();
    H.n.textContent = S.hist.length ? String(S.hist.length) : '';
    if (!S.hist.length) { H.body.append(mk('p', 'gw-cempty', 'Noch nichts gerechnet. Enter rechnet und schreibt hier mit.')); return; }
    const ul = mk('ul', 'gw-hist');
    S.hist.slice(-40).reverse().forEach((h) => {
      const li = mk('li');
      const e = btn('gw-hexpr', pretty(h.e), 'Rechnung zum Bearbeiten laden', () => { input.value = h.e; fresh = false; preview(); input.focus(); });
      const v = btn('gw-hval', '= ' + show(h.v), 'Ergebnis einsetzen', () => insert(plain(h.v)));
      const del = btn('gw-mini gw-del', '×', 'Aus dem Verlauf löschen', () => { S.hist.splice(S.hist.indexOf(h), 1); save(); drawHist(); });
      li.append(e, v, del);
      ul.append(li);
    });
    H.body.append(ul);
    if (S.hist.length > 40) H.body.append(mk('p', 'gw-cempty', 'Gezeigt werden die letzten 40 von ' + S.hist.length + '.'));
    H.body.append(btn('gw-btn gw-mini', 'Verlauf leeren', null, () => { S.hist = []; save(); drawHist(); }));
  }

  // Gemerkte Werte mit Namen
  const P = part('Gemerkt', true);
  let pinForm = null;
  function startPin() {
    const v = curVal() ?? (S.hist.length ? lastAns() : null);
    if (v == null) { res.textContent = 'Erst etwas rechnen, dann merken'; res.classList.add('dim'); return; }
    P.d.open = true;
    pinForm = {v};
    drawPins();
  }
  function drawPins() {
    P.body.replaceChildren();
    P.n.textContent = S.pins.length ? String(S.pins.length) : '';
    if (pinForm) {
      const f = mk('div', 'gw-pinform');
      const name = mk('input', 'dash-select');
      name.placeholder = 'Name, z. B. Eisenerz-Bedarf';
      name.setAttribute('aria-label', 'Name für den gemerkten Wert');
      const ok = () => {
        S.pins.unshift({n: name.value.trim() || 'Wert', v: pinForm.v});
        pinForm = null; save(); drawPins(); input.focus();
      };
      name.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') ok(); if (ev.key === 'Escape') { pinForm = null; drawPins(); input.focus(); } });
      f.append(mk('span', 'gw-pinv', show(pinForm.v)), name, btn('gw-btn gw-mini', 'Merken', null, ok));
      P.body.append(f);
      setTimeout(() => name.focus(), 0);
    }
    if (!S.pins.length && !pinForm) { P.body.append(mk('p', 'gw-cempty', '„Merken …“ legt das aktuelle Ergebnis mit Namen ab. Klick setzt es in die Rechnung ein.')); return; }
    const ul = mk('ul', 'gw-pins');
    S.pins.forEach((p, i) => {
      const li = mk('li');
      li.append(btn('gw-pin', '', 'In die Rechnung einsetzen', () => insert(plain(p.v))));
      li.firstChild.append(mk('span', 'gw-pinn', p.n), mk('span', 'gw-pinv', show(p.v)));
      li.append(btn('gw-mini gw-del', '×', p.n + ' vergessen', () => { S.pins.splice(i, 1); save(); drawPins(); }));
      ul.append(li);
    });
    P.body.append(ul);
  }

  // To-dos
  const T = part('To-dos', true);
  T.d.classList.add('gw-todos');
  const addRow = mk('div', 'gw-tadd');
  const tin = mk('input', 'dash-select');
  tin.placeholder = 'Neue Aufgabe, Enter zum Hinzufügen';
  tin.setAttribute('aria-label', 'Neue Aufgabe');
  tin.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter' && tin.value.trim()) { add(tin.value.trim()); tin.value = ''; }
  });
  addRow.append(tin);
  const tlist = mk('ul', 'gw-tlist');
  const tfoot = mk('div', 'gw-tfoot');
  T.body.append(addRow, tlist, tfoot);
  function add(text, tag) {
    S.todos.push({id: S.nextId++, text, tag: tag || '', done: false, t: Date.now()});
    save(); drawTodos();
  }
  function drawTodos() {
    tlist.replaceChildren();
    const open = S.todos.filter((t) => !t.done), done = S.todos.filter((t) => t.done);
    T.n.textContent = open.length ? String(open.length) : '';
    const list = open.concat(S.showDone ? done : []);
    if (!S.todos.length) tlist.append(mk('li', 'gw-cempty', 'Keine Aufgaben. Routen und Pläne lassen sich auch von dort aus übernehmen.'));
    let lastTag = null;
    list.forEach((t) => {
      if (t.tag && t.tag !== lastTag && !t.done) tlist.append(mk('li', 'gw-ttag', t.tag));
      if (!t.done) lastTag = t.tag;
      const li = mk('li', t.done ? 'done' : null);
      const lab = mk('label');
      const c = mk('input');
      c.type = 'checkbox';
      c.checked = t.done;
      c.addEventListener('change', () => { t.done = c.checked; save(); drawTodos(); });
      const txt = mk('span', 'gw-ttext', t.text);
      lab.append(c, txt);
      const edit = btn('gw-mini gw-edit', '✎', 'Aufgabe bearbeiten', () => {
        const inp = mk('input', 'dash-select');
        inp.value = t.text;
        inp.setAttribute('aria-label', 'Aufgabe bearbeiten');
        let closed = false;
        const done2 = (ok) => {
          if (closed) return;
          closed = true;
          if (ok && inp.value.trim()) { t.text = inp.value.trim(); save(); }
          drawTodos();
        };
        inp.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') done2(true); if (ev.key === 'Escape') done2(false); });
        inp.addEventListener('blur', () => done2(true));
        li.replaceChildren(inp);
        inp.focus();
      });
      const del = btn('gw-mini gw-del', '×', 'Aufgabe löschen', () => { S.todos.splice(S.todos.indexOf(t), 1); save(); drawTodos(); });
      li.append(lab, edit, del);
      tlist.append(li);
    });
    tfoot.replaceChildren();
    if (done.length || S.todos.length) {
      tfoot.append(mk('span', 'gw-cempty', open.length + ' offen' + (done.length ? ' · ' + done.length + ' erledigt' : '')));
      if (done.length) {
        tfoot.append(btn('gw-btn gw-mini', S.showDone ? 'Erledigte ausblenden' : 'Erledigte zeigen', null, () => { S.showDone = !S.showDone; save(); drawTodos(); }));
        tfoot.append(btn('gw-btn gw-mini', 'Erledigte löschen', null, () => { S.todos = S.todos.filter((t) => !t.done); save(); drawTodos(); }));
      }
    }
  }

  side.append(head, calc, H.d, P.d, T.d);
  document.body.append(side);

  // Öffnen und Schließen
  const appBtn = document.getElementById('gw-calcbtn');
  function toggle(on) {
    S.open = on == null ? !S.open : on;
    side.hidden = !S.open;
    document.body.classList.toggle('gw-side-open', S.open);
    if (appBtn) appBtn.setAttribute('aria-pressed', String(S.open));
    save();
    if (S.open) setTimeout(() => input.focus(), 0);
    // Karten und Grafiken passen sich über ResizeObserver an
  }
  if (appBtn) appBtn.addEventListener('click', () => toggle());
  document.addEventListener('keydown', (ev) => {
    if (ev.altKey && !ev.ctrlKey && (ev.key === 'r' || ev.key === 'R')) { ev.preventDefault(); toggle(); }
    if (ev.altKey && !ev.ctrlKey && (ev.key === 't' || ev.key === 'T')) { ev.preventDefault(); toggle(true); T.d.open = true; setTimeout(() => tin.focus(), 0); }
  });

  // Von außen: Route oder Bauliste als To-dos
  function addMany(list, tag) {
    list.forEach((text) => S.todos.push({id: S.nextId++, text, tag: tag || '', done: false, t: Date.now()}));
    save(); drawTodos();
    toggle(true);
    T.d.open = true;
    const toast = document.getElementById('gw-toast');
    if (toast) {
      toast.textContent = list.length + (list.length === 1 ? ' Aufgabe' : ' Aufgaben') + ' übernommen';
      toast.hidden = false;
      clearTimeout(addMany.tm);
      addMany.tm = setTimeout(() => { toast.hidden = true; }, 2500);
    }
  }
  window.gwTodo = {add: (text, tag) => addMany([text], tag), addMany};

  // Planer: Bauliste übernehmen
  document.querySelectorAll('.gw-plan-todo').forEach((b) => b.addEventListener('click', () => {
    const r = window.dash && dash.data('plan');
    if (!r || r.status !== 'ok' || !Array.isArray(r.data)) return;
    const f = (v) => gwFmt(v, Math.abs(v - Math.round(v)) < 1e-9 ? 0 : 1);
    const outs = r.data.filter((x) => x.kind === 'out');
    const tag = 'Plan: ' + outs.map((o) => f(o.rate) + ' ' + o.item).join(' + ') + ' pro Minute';
    const list = r.data.filter((x) => x.kind === 'step').sort((a, b) => b.level - a.level)
      .map((s) => s.machines + '× ' + s.machine + ' für ' + s.item + ' (' + s.recipe + ', ' + f(s.rate) + '/min)');
    r.data.filter((x) => x.kind === 'raw' && x.extractors && !x.supplied)
      .forEach((x) => list.unshift(x.extractors + '× ' + x.extractor + ' für ' + x.item + ' (' + f(x.rate) + '/min)'));
    if (list.length) addMany(list, tag);
  }));

  drawMem(); drawHist(); drawPins(); drawTodos(); preview();
  toggle(!!S.open);
})();
