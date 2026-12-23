// Stil: rechnet die Wahl aus „Aussehen“ in CSS-Variablen und Klassen am Wurzelelement um. Die Bedienung steht in personal.js.
// Farbwelten entstehen aus den Grundfarben in app.css (hell und dunkel), gemischt mit einem Farbton. Schriften kommen nur vom eigenen Gerät.
(function () {
  'use strict';
  const root = document.documentElement;
  const CACHE = 'gw-look-css-v1';   // fertig gerechnet für start.js: gilt schon beim ersten Bild
  const SANS = '"Segoe UI Variable Text", "Segoe UI", system-ui, -apple-system, sans-serif';
  // id, Name, Schriftfamilien, Namen zum Nachsehen, ob es sie hier gibt
  const FONTS = [
    ['standard', 'Standard', SANS, []],
    ['bahn', 'Technisch', 'Bahnschrift, "DIN Alternate", "Roboto Condensed", ' + SANS, ['Bahnschrift', 'DIN Alternate', 'Roboto Condensed']],
    ['calibri', 'Weich', 'Calibri, Candara, Carlito, "Gill Sans", ' + SANS, ['Calibri', 'Candara', 'Carlito', 'Gill Sans']],
    ['trebuchet', 'Locker', '"Trebuchet MS", "Fira Sans", ' + SANS, ['Trebuchet MS', 'Fira Sans']],
    ['verdana', 'Breit', 'Verdana, "DejaVu Sans", ' + SANS, ['Verdana', 'DejaVu Sans']],
    ['georgia', 'Buch', 'Georgia, "Iowan Old Style", Cambria, "DejaVu Serif", serif', ['Georgia', 'Iowan Old Style', 'Cambria', 'DejaVu Serif']],
    ['mono', 'Terminal', '"Cascadia Mono", Consolas, Menlo, "DejaVu Sans Mono", monospace', ['Cascadia Mono', 'Consolas', 'Menlo', 'DejaVu Sans Mono']]
  ];
  const TONES = [['standard', 'Papier', ''], ['neutral', 'Neutral', '#808080'], ['kuehl', 'Kühl', '#3b78b5'], ['gruen', 'Grün', '#3f8a5f'], ['sand', 'Sand', '#c08a3e'],
    ['rose', 'Rosé', '#b8607e'], ['violett', 'Violett', '#7a62b8'], ['schwarz', 'Tiefschwarz', '#000000'], ['eigen', 'Eigene', '']];
  const DENS = {tight: 0.5, compact: 0.72, normal: 1, airy: 1.35, wide: 1.75};
  const CORNERS = {eckig: 2, klein: 5, normal: 8, rund: 14, sehr: 20};
  const WIDTHS = {voll: 0, breit: 1600, mittel: 1300};
  const DEF = {font: 'standard', fontOwn: '', head: 'standard', rows: 'normal', corner: 'normal', tone: 'standard', toneOwn: '#3b78b5', card: 'rahmen', width: 'voll', nav: 'links', navart: 'schlicht', navbr: 'normal', navfl: 'ohne', navico: true, navgrp: true, sig: 'standard', contrast: false};
  // Alles zur Leiste: gehört nicht zum Stil und bleibt bei Stilwechsel, Stil-Code und Zurücksetzen des Aussehens stehen
  const NAVK = ['nav', 'navart', 'navbr', 'navfl', 'navico', 'navgrp'];
  const NAVW = {schmal: 168, normal: 200, breit: 252};
  const PAL = ['--color-fg', '--color-bg', '--color-panel', '--color-page', '--color-border-line', '--color-fg-muted', '--cds-text-secondary', '--color-ok', '--color-bad', '--color-warn',
    '--cds-chart-grid', '--cds-chart-muted', '--cds-chart-reference', '--cds-chart-status-critical', '--cds-surface-popover', '--cds-border'];
  const CLS = ['gw-z-eng', 'gw-z-hoch', 'gw-eckig', 'gw-k-schatten', 'gw-k-flach', 'gw-navr', 'gw-navo', 'gw-navu', 'gw-nbd', 'gw-navk', 'gw-navak', 'gw-navoi', 'gw-navog', 'gw-breite'];

  const hex = (h) => /^#[0-9a-f]{6}$/i.test(h || '');
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const toHex = (c) => '#' + c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
  const mix = (a, b, t) => { const x = rgb(a), y = rgb(b); return toHex(x.map((v, i) => v + (y[i] - v) * t)); };
  const grau = (h) => { const [r, g, b] = rgb(h), l = 0.299 * r + 0.587 * g + 0.114 * b; return toHex([l, l, l]); };
  const hell = (h) => { const c = rgb(h).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  const kontrast = (a, b) => { const x = hell(a), y = hell(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const okName = (s) => (typeof s === 'string' && /^[\p{L}\p{N} _.-]{1,60}$/u.test(s.trim()) ? s.trim() : '');
  const one = (v, list, d) => (list.includes(v) ? v : d);

  function norm(l) {
    l = l && typeof l === 'object' ? l : {};
    const ids = FONTS.map((f) => f[0]);
    return {
      font: one(l.font, ids.concat('eigen'), DEF.font), fontOwn: okName(l.fontOwn), head: one(l.head, ids.concat('text'), DEF.head),
      rows: one(l.rows, ['eng', 'normal', 'hoch'], DEF.rows), corner: one(l.corner, Object.keys(CORNERS), DEF.corner),
      tone: one(l.tone, TONES.map((t) => t[0]), DEF.tone), toneOwn: hex(l.toneOwn) ? l.toneOwn.toLowerCase() : DEF.toneOwn,
      card: one(l.card, ['rahmen', 'schatten', 'flach'], DEF.card), width: one(l.width, Object.keys(WIDTHS), DEF.width),
      nav: one(l.nav, ['links', 'rechts', 'oben', 'unten'], DEF.nav), navart: one(l.navart, ['schlicht', 'band'], DEF.navart), navbr: one(l.navbr, Object.keys(NAVW), DEF.navbr),
      navfl: one(l.navfl, ['ohne', 'kasten', 'akzent'], DEF.navfl), navico: l.navico !== false, navgrp: l.navgrp !== false, sig: one(l.sig, ['standard', 'blau'], DEF.sig), contrast: l.contrast === true
    };
  }

  const isDark = () => {
    const t = root.dataset.theme;
    return t === 'dark' || t === 'light' ? t === 'dark' : !!(window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches);
  };
  // Grundfarben aus app.css, je Modus einmal gelesen; ein Probeelement gibt es dafür nicht, die Variablen hängen am Wurzelelement
  const BASE = {};
  function base(dark) {
    const k = dark ? 'dark' : 'light';
    if (BASE[k]) return BASE[k];
    const keep = PAL.map((p) => root.style.getPropertyValue(p)), th = root.dataset.theme;
    PAL.forEach((p) => root.style.removeProperty(p));
    root.dataset.theme = k;
    const cs = getComputedStyle(root), o = {};
    PAL.forEach((p) => { o[p] = cs.getPropertyValue(p).trim().toLowerCase(); });
    if (th === undefined) delete root.dataset.theme; else root.dataset.theme = th;
    PAL.forEach((p, i) => { if (keep[i]) root.style.setProperty(p, keep[i]); });
    return (BASE[k] = o);
  }
  // Farben für eine Wahl; leer = Grundfarben unverändert
  function palette(L, dark) {
    const b = base(dark), o = Object.assign({}, b), t = L.tone === 'eigen' ? L.toneOwn : (TONES.find((x) => x[0] === L.tone) || TONES[0])[2];
    if (t && PAL.every((p) => hex(b[p]))) {
      const S = dark ? {'--color-page': 0.1, '--color-bg': 0.11, '--color-panel': 0.13, '--cds-surface-popover': 0.14, '--color-border-line': 0.2, '--cds-border': 0.22, '--cds-chart-grid': 0.15, '--color-fg': 0.05, '--color-fg-muted': 0.1, '--cds-text-secondary': 0.1}
        : {'--color-page': 0.13, '--color-bg': 0.015, '--color-panel': 0.055, '--cds-surface-popover': 0.01, '--color-border-line': 0.2, '--cds-border': 0.24, '--cds-chart-grid': 0.12, '--color-fg': 0.08, '--color-fg-muted': 0.12, '--cds-text-secondary': 0.12};
      Object.keys(S).forEach((p) => { o[p] = L.tone === 'neutral' || L.tone === 'schwarz' ? grau(b[p]) : mix(grau(b[p]), t, S[p]); });
      if (L.tone === 'schwarz' && dark) Object.assign(o, {'--color-page': '#000000', '--color-bg': '#0a0a0a', '--color-panel': '#121212', '--cds-surface-popover': '#1a1a1a', '--color-border-line': '#2c2c2c', '--cds-border': '#363636', '--cds-chart-grid': '#242424'});
    }
    if (L.sig === 'blau') Object.assign(o, dark ? {'--color-ok': '#6db3ee', '--color-bad': '#f39a4a', '--color-warn': '#dccb62', '--cds-chart-status-critical': '#f39a4a'} : {'--color-ok': '#1b68ad', '--color-bad': '#b04e00', '--color-warn': '#756500', '--cds-chart-status-critical': '#b04e00'});
    if (L.contrast) {
      ['--color-fg-muted', '--cds-text-secondary'].forEach((p) => { o[p] = mix(o[p], o['--color-fg'], 0.5); });
      ['--color-border-line', '--cds-border'].forEach((p) => { o[p] = mix(o[p], o['--color-fg'], 0.3); });
      if (!dark) o['--color-fg'] = mix(o['--color-fg'], '#000000', 0.6); else o['--color-fg'] = mix(o['--color-fg'], '#ffffff', 0.6);
    }
    // Schrift bleibt auf jedem Farbton lesbar: so lange nachdunkeln (oder aufhellen), bis der Kontrast reicht
    if (t || L.sig !== 'standard') [['--color-fg', 9], ['--color-fg-muted', 4.6], ['--cds-text-secondary', 4.6], ['--color-ok', 4.5], ['--color-bad', 4.5], ['--color-warn', 4]].forEach(([p, m]) => {
      if (!hex(o[p]) || !hex(o['--color-bg'])) return;
      for (let i = 0; i < 20 && Math.min(kontrast(o[p], o['--color-bg']), kontrast(o[p], o['--color-panel'])) < m; i++) o[p] = mix(o[p], dark ? '#ffffff' : '#000000', 0.08);
    });
    return o;
  }
  const family = (id, own) => (id === 'eigen' ? (own ? '"' + own + '", ' : '') + SANS : (FONTS.find((f) => f[0] === id) || FONTS[0])[2]);

  let last = null;
  function apply(L) {
    last = L;
    const dark = isDark(), b = base(dark), p = palette(L, dark), set = {};
    PAL.forEach((k) => { if (p[k] !== b[k]) set[k] = p[k]; });
    if (L.font !== 'standard') set['--font-ui-sans'] = family(L.font, L.fontOwn);
    if (L.head !== 'standard') set['--font-ui-serif'] = L.head === 'text' ? family(L.font, L.fontOwn) : family(L.head);
    if (L.corner !== 'normal') set['--cds-radius'] = CORNERS[L.corner] + 'px';
    if (WIDTHS[L.width]) set['--gw-breite'] = WIDTHS[L.width] + 'px';
    if (L.navbr !== 'normal') set['--gw-navw'] = NAVW[L.navbr] + 'px';
    PAL.concat('--font-ui-sans', '--font-ui-serif', '--cds-radius', '--gw-breite', '--gw-navw').forEach((k) => { if (set[k]) root.style.setProperty(k, set[k]); else root.style.removeProperty(k); });
    const cls = [L.rows === 'eng' && 'gw-z-eng', L.rows === 'hoch' && 'gw-z-hoch', L.corner === 'eckig' && 'gw-eckig', L.card === 'schatten' && 'gw-k-schatten', L.card === 'flach' && 'gw-k-flach', L.nav === 'rechts' && 'gw-navr', L.nav === 'oben' && 'gw-navo', L.nav === 'unten' && 'gw-navu',
      L.navart === 'band' && 'gw-nbd', L.navfl === 'kasten' && 'gw-navk', L.navfl === 'akzent' && 'gw-navak', !L.navico && 'gw-navoi', !L.navgrp && 'gw-navog', !!WIDTHS[L.width] && 'gw-breite'].filter(Boolean);
    CLS.forEach((c) => root.classList.toggle(c, cls.includes(c)));
    try { if (Object.keys(set).length || cls.length) localStorage.setItem(CACHE, JSON.stringify({d: dark, set, cls})); else localStorage.removeItem(CACHE); } catch (e) { /* egal */ }
  }
  // Hell/Dunkel wechselt (System oder claude.ai): Farbwelt neu rechnen, dann neu zeichnen
  let was = null;
  const wechsel = () => { if (!last || isDark() === was) return; was = isDark(); apply(last); recolor(); };
  let rt = 0;
  function recolor() { clearTimeout(rt); rt = setTimeout(() => { if (window.dash && dash.recolor) dash.recolor(); }, 60); }
  if (window.matchMedia) matchMedia('(prefers-color-scheme: dark)').addEventListener('change', wechsel);
  new MutationObserver(wechsel).observe(root, {attributes: true, attributeFilter: ['data-theme']});

  // Gibt es die Schrift auf diesem Gerät? Breite eines Textes gegen zwei Ersatzschriften
  const ctx = document.createElement('canvas').getContext('2d');
  function installed(name) {
    if (!ctx || !okName(name)) return false;
    return ['monospace', 'serif'].some((f) => {
      ctx.font = '40px ' + f; const a = ctx.measureText('mmMWli10Qg§').width;
      ctx.font = '40px "' + name + '", ' + f; return Math.abs(ctx.measureText('mmMWli10Qg§').width - a) > 0.1;
    });
  }
  const hier = (id) => { const f = FONTS.find((x) => x[0] === id); return !f || !f[3].length || f[3].some(installed); };

  // Fertige Stile. Was hier nicht steht, geht auf Standard; Bewegung, Startanimation, Seite der Navigation und Breite bleiben, wie sie sind.
  const PRESETS = [
    ['standard', 'Standard', {}],
    ['klar', 'Klar', {tone: 'neutral', head: 'text', corner: 'rund', card: 'schatten', density: 'airy'}],
    ['papier', 'Lesestube', {theme: 'light', tone: 'sand', font: 'georgia', accent: '#b5465c', corner: 'klein', rows: 'hoch'}],
    ['kontroll', 'Kontrollraum', {theme: 'dark', tone: 'kuehl', font: 'bahn', head: 'text', accent: '#e8984e', corner: 'eckig', density: 'compact', rows: 'eng'}],
    ['nacht', 'Nachtschicht', {theme: 'dark', tone: 'schwarz', head: 'text', accent: '#4fc2c8', contrast: true}],
    ['terminal', 'Terminal', {theme: 'dark', tone: 'gruen', font: 'mono', head: 'text', accent: '#5cbf83', corner: 'eckig', card: 'flach', density: 'compact'}],
    ['lesbar', 'Gut lesbar', {font: 'verdana', head: 'text', scale: 110, contrast: true, sig: 'blau', density: 'airy', rows: 'hoch'}]
  ];
  window.gwRand = () => 0;   // nav.js: Höhe einer Leiste am unteren Rand
  window.gwStil = {norm, apply, palette, family, installed, hier, recolor, FONTS, TONES, DENS, CORNERS, WIDTHS, DEF, NAVK, PRESETS, isDark};
})();
