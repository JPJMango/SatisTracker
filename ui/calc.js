// Rechenkern für Rechner und Overlay: eigener Parser, kein eval (die Sicherheitsregeln der App verbieten eval).
(function () {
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
  const pretty = (src) => src.replace(/\*/g, ' × ').replace(/\//g, ' ÷ ').replace(/(\d|\))\s*-\s*/g, '$1 − ').replace(/\+/g, ' + ').replace(/\s+/g, ' ').trim();
  window.gwCalc = {evaluate, show, plain, pretty};
})();
