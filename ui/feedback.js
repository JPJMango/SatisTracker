// Feedback: Ideen vorschlagen (GitHub Discussions) und Fehler melden (GitHub Issues).
// Die App sendet nichts selbst: sie öffnet nur eine GitHub-Seite mit vorausgefüllten Feldern.
// Der Fehlerpuffer sammelt die letzten JS-Fehler und muss darum früh geladen werden.
(function () {
  const REPO = 'https://github.com/JPJMango/SatisTracker';
  const MAXERR = 20, SEND_ERR = 10, MAXURL = 7000;
  const T = window.__TAURI__;
  const mk = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  const desk = () => !!(window.gwApp && gwApp.desktop);

  // ---------- Bereinigen: keine Namen, keine Pfade ----------
  function clean(s) {
    return String(s == null ? '' : s)
      .replace(/\b(?:file|https?|tauri|asset|ipc|blob)(?::\/\/|:\/\/\/)[^\s)'"]*?([^\/\\\s)'"?#:]+)(?=[?#:)\s'"]|$)/gi, '$1')
      .replace(/(?:[A-Za-z]:)?[\\\/]+(?:Users|home)[\\\/]+[^\\\/\s)'"]+/gi, '<Benutzer>')
      .replace(/\b[A-Za-z]:[\\\/][^\s)'"]*[\\\/]([^\\\/\s)'":]+)/g, '$1');
  }
  const clip = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

  // ---------- Fehlerpuffer ----------
  const errs = [];
  const hhmmss = () => new Date().toTimeString().slice(0, 8);
  function push(msg, where, stack) {
    errs.push({t: hhmmss(), m: clip(clean(msg), 200), f: clean(where || ''), s: clip(clean(stack || '').split('\n').slice(0, 3).map((l) => l.trim()).join(' | '), 240)});
    if (errs.length > MAXERR) errs.shift();
  }
  window.addEventListener('error', (ev) => {
    if (ev.error && ev.error.stack || ev.message) {
      const f = ev.filename ? clean(ev.filename) + ':' + (ev.lineno || 0) : '';
      push(ev.message || (ev.error && ev.error.message) || 'Fehler', f, ev.error && ev.error.stack);
    }
  });
  window.addEventListener('unhandledrejection', (ev) => {
    const r = ev.reason;
    push('Promise: ' + (r && r.message ? r.message : String(r)), '', r && r.stack);
  });

  // ---------- Technische Infos ----------
  let sysCache = null;
  async function winVersion() {
    if (sysCache) return sysCache;
    let out = '';
    try {
      const d = navigator.userAgentData;
      if (d && d.getHighEntropyValues) {
        const h = await d.getHighEntropyValues(['platformVersion']);
        if (/windows/i.test(d.platform || '')) out = parseInt(String(h.platformVersion || '0').split('.')[0], 10) >= 13 ? 'Windows 11' : 'Windows 10';
        else if (d.platform) out = d.platform;
      }
    } catch (e) { /* Fallback */ }
    if (!out) {
      const ua = navigator.userAgent || '';
      const m = /Windows NT ([\d.]+)/.exec(ua);
      out = m ? 'Windows (NT ' + m[1] + ')' : clip(ua.replace(/\(([^)]*)\)/, '$1').split(' ').slice(0, 3).join(' '), 60);
    }
    sysCache = out;
    return out;
  }
  async function appVersion() {
    try { if (T && T.app && T.app.getVersion) return String(await T.app.getVersion()); } catch (e) { /* weiter */ }
    try { if (desk()) return String((await gwApp.invoke('app_info')).version); } catch (e) { /* weiter */ }
    return window.gwNeu && gwNeu.versions()[0] ? gwNeu.versions()[0] : '';
  }
  function browserName() {
    const ua = navigator.userAgent || '';
    const m = /(Edg|Chrome|Firefox|Version)\/([\d.]+)/.exec(ua);
    return m ? (m[1] === 'Edg' ? 'Edge' : m[1] === 'Version' ? 'Safari' : m[1]) + ' ' + m[2].split('.')[0] : 'unbekannt';
  }
  // Die Zeilen für „infos“ (ohne Version und System, die haben eigene Felder)
  function infoLines() {
    const L = [];
    L.push('Art: ' + (desk() ? 'Desktop-App' : 'Browser-Version') + ' (' + browserName() + ')');
    L.push('Fenster: ' + window.innerWidth + ' x ' + window.innerHeight);
    try { if (window.gwNav) L.push('Tab: ' + gwNav.current()); } catch (e) { /* egal */ }
    L.push('Live-Daten (FRM): ' + (window.gwLive && gwLive.ok() ? 'ja' : 'nein'));
    L.push('Icons: ' + (window.gwIconsOn && gwIconsOn() ? 'an' : 'aus'));
    try {
      const r = window.dash && dash.data('__save');
      const s = r && r.status === 'ok' && r.data && r.data[0];
      if (s) L.push('Spielstand: Version ' + s.saveVersion + ', ' + s.objects + ' Objekte' + (s.modded ? ', mit Mods' : ''));
    } catch (e) { /* egal */ }
    return L;
  }
  function errLines(n) {
    const list = errs.slice(-n);
    if (!list.length) return ['JS-Fehler: keine'];
    return ['JS-Fehler (letzte ' + list.length + '):'].concat(list.map((e) => '- ' + e.t + ' ' + e.m + (e.f ? ' (' + e.f + ')' : '') + (e.s ? ' [' + e.s + ']' : '')));
  }
  const infoText = (n) => infoLines().concat(errLines(n)).join('\n');

  // ---------- Links ----------
  const cat = REPO + '/discussions/categories/ideas';
  function openUrl(url) {
    if (T && T.core && T.core.invoke) T.core.invoke('plugin:opener|open_url', {url}).catch(() => {});
    else window.open(url, '_blank', 'noopener');
  }
  const enc = encodeURIComponent;
  function qs(o) { return Object.keys(o).filter((k) => o[k] !== '' && o[k] != null).map((k) => k + '=' + enc(o[k])).join('&'); }

  function ideaUrl(title, version) {
    const o = {category: 'ideas'};
    if (title) { o.title = title; o.idee = title; }
    if (version) o.version = version;
    return REPO + '/discussions/new?' + qs(o);
  }
  // infos wird gekürzt, bis die Adresse passt
  function bugUrl(f) {
    let infos = f.infos;
    const make = () => REPO + '/issues/new?' + qs({template: 'fehler.yml', title: f.title, was: f.was, version: f.version, system: f.system, infos});
    let url = make();
    while (url.length > MAXURL && infos.length > 80) { infos = clip(infos, Math.floor(infos.length * 0.85)); url = make(); }
    let was = f.was;
    while (url.length > MAXURL && was.length > 100) {
      was = clip(was, Math.floor(was.length * 0.85));
      url = REPO + '/issues/new?' + qs({template: 'fehler.yml', title: f.title, was, version: f.version, system: f.system, infos: clip(infos, 200)});
    }
    return url;
  }

  // ---------- Fenster ----------
  let root = null, prevFocus = null;
  function close() {
    if (!root) return;
    root.remove(); root = null;
    document.removeEventListener('keydown', onKey, true);
    if (prevFocus && prevFocus.focus) prevFocus.focus({preventScroll: true});
    prevFocus = null;
  }
  function onKey(ev) {
    if (!root) return;
    if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); close(); return; }
    if (ev.key === 'Tab') {
      const f = [...root.querySelectorAll('button:not([disabled]), input, textarea, a[href], summary')].filter((e) => e.offsetParent !== null);
      if (!f.length) return;
      const i = f.indexOf(document.activeElement);
      const n = ev.shiftKey ? (i <= 0 ? f.length - 1 : i - 1) : (i === f.length - 1 ? 0 : i + 1);
      ev.preventDefault(); f[n].focus();
    }
  }
  function frame(title) {
    if (root) close();
    prevFocus = document.activeElement;
    root = mk('div', 'gw-fb');
    const shade = mk('div', 'gw-fb-shade');
    shade.addEventListener('click', close);
    const card = mk('div', 'gw-fb-card');
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-modal', 'true');
    card.setAttribute('aria-labelledby', 'gw-fb-title');
    const h = mk('h3', 'gw-fb-title', title);
    h.id = 'gw-fb-title';
    card.append(h);
    root.append(shade, card);
    document.body.append(root);
    document.addEventListener('keydown', onKey, true);
    return card;
  }
  const field = (id, label, el) => {
    const w = mk('div', 'gw-fb-field'), l = mk('label', 'gw-fb-label', label);
    l.htmlFor = id; el.id = id;
    w.append(l, el);
    return w;
  };
  function bar(card, okText, onOk) {
    const b = mk('div', 'gw-fb-bar');
    const no = mk('button', 'gw-btn gw-fb-no', 'Abbrechen');
    no.type = 'button'; no.addEventListener('click', close);
    const ok = mk('button', 'gw-btn gw-fb-ok', okText);
    ok.type = 'button'; ok.addEventListener('click', onOk);
    b.append(no, ok);
    card.append(b);
    return ok;
  }

  async function openIdea() {
    const card = frame('Idee vorschlagen');
    const inp = mk('input', 'gw-fb-in');
    inp.type = 'text'; inp.maxLength = 120; inp.autocomplete = 'off';
    card.append(field('gw-fb-idea', 'Deine Idee in einem Satz (optional)', inp));
    const p = mk('p', 'gw-fb-note', 'Du brauchst ein kostenloses GitHub-Konto. Auf GitHub kannst du auch für Ideen anderer abstimmen.');
    const a = mk('a', 'gw-fb-link', 'Alle Ideen ansehen ↗');
    a.href = cat; a.target = '_blank'; a.rel = 'noopener noreferrer';
    a.addEventListener('click', (ev) => { ev.preventDefault(); openUrl(cat); });
    card.append(p, a);
    let ver = '';
    appVersion().then((v) => { ver = v; });
    const go = () => { openUrl(ideaUrl(inp.value.trim(), ver)); close(); };
    bar(card, 'Auf GitHub öffnen', go);
    inp.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); go(); } });
    inp.focus({preventScroll: true});
  }

  async function openBug() {
    const card = frame('Fehler melden');
    const ta = mk('textarea', 'gw-fb-in gw-fb-ta');
    ta.rows = 4; ta.maxLength = 1500;
    card.append(field('gw-fb-was', 'Was ist passiert?', ta));
    const row = mk('label', 'gw-fb-chk');
    const cb = mk('input'); cb.type = 'checkbox'; cb.checked = true;
    row.append(cb, mk('span', null, 'Technische Infos mitschicken'));
    card.append(row);
    const det = mk('details', 'gw-fb-det');
    det.append(mk('summary', null, 'Diese Infos werden mitgeschickt'));
    const pre = mk('pre', 'gw-fb-pre');
    det.append(pre);
    card.append(det);
    const [ver, sys] = await Promise.all([appVersion(), winVersion()]);
    if (!root) return;
    const sent = () => ({version: ver, system: cb.checked ? sys : '', infos: cb.checked ? infoText(SEND_ERR) : ''});
    const show = () => {
      const s = sent();
      pre.textContent = 'Version: ' + (ver || '?') + (cb.checked ? '\nSystem: ' + sys + '\n' + s.infos : '');
    };
    cb.addEventListener('change', show);
    show();
    const ok = bar(card, 'Auf GitHub öffnen', () => {
      const was = ta.value.trim();
      if (!was) { ta.focus(); return; }
      const s = sent();
      openUrl(bugUrl({title: clip(was.split('\n')[0], 70), was, version: s.version, system: s.system, infos: s.infos}));
      close();
    });
    const upd = () => { ok.disabled = !ta.value.trim(); };
    ta.addEventListener('input', upd);
    upd();
    ta.focus({preventScroll: true});
  }

  // ---------- Kleines Menü an der Navigation ----------
  let menu = null;
  function closeMenu() { if (!menu) return; menu.remove(); menu = null; document.removeEventListener('click', onDoc, true); document.removeEventListener('keydown', onMenuKey, true); }
  const onDoc = (ev) => { if (menu && !menu.contains(ev.target) && !(ev.target.closest && ev.target.closest('#gw-navfb'))) closeMenu(); };
  const onMenuKey = (ev) => { if (ev.key === 'Escape') { ev.stopPropagation(); const b = document.getElementById('gw-navfb'); closeMenu(); if (b) b.focus(); } };
  function openMenu(anchor) {
    if (menu) { closeMenu(); return; }
    menu = mk('div', 'gw-fb-menu');
    menu.setAttribute('role', 'menu');
    [['idee', 'Idee vorschlagen'], ['fehler', 'Fehler melden']].forEach(([k, t]) => {
      const b = mk('button', 'gw-fb-mi', t);
      b.type = 'button'; b.setAttribute('role', 'menuitem');
      b.addEventListener('click', () => { closeMenu(); open(k); });
      menu.append(b);
    });
    menu.append(mk('span', 'gw-fb-mnote', 'Öffnet GitHub'));
    document.body.append(menu);
    const r = anchor.getBoundingClientRect(), m = menu.getBoundingClientRect();
    menu.style.left = Math.max(8, Math.min(r.left, window.innerWidth - m.width - 8)) + 'px';
    menu.style.top = Math.max(8, r.top - m.height - 6) + 'px';
    document.addEventListener('click', onDoc, true);
    document.addEventListener('keydown', onMenuKey, true);
    menu.querySelector('button').focus({preventScroll: true});
  }

  function open(kind) { if (kind === 'fehler') return openBug(); return openIdea(); }

  document.addEventListener('click', (ev) => {
    const t = ev.target.closest && ev.target.closest('#gw-navfb, [data-fb]');
    if (!t) return;
    if (t.id === 'gw-navfb') openMenu(t); else open(t.dataset.fb);
  });

  window.gwFeedback = {open, errors: () => errs.slice(), info: infoText, clean, ideaUrl, bugUrl};
})();
