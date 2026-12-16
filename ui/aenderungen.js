// Tab „Änderungen“: alle Versionen aus GW_NEU (neu.js) als Zeitleiste, die installierte Version ist markiert.
(function () {
  const REL = 'https://github.com/JPJMango/SatisTracker/releases';
  const T = window.__TAURI__;
  const mk = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  const date = (d) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d || ''); return m ? m[3] + '.' + m[2] + '.' + m[1] : ''; };
  const openUrl = (url) => {
    if (T && T.core && T.core.invoke) T.core.invoke('plugin:opener|open_url', {url}).catch(() => {});
    else window.open(url, '_blank', 'noopener');
  };

  async function render(el) {
    const list = window.GW_NEU || [];
    const cur = window.gwNeu ? await gwNeu.version() : '';
    el.replaceChildren();
    const upd = window.gwUpdateInfo ? gwUpdateInfo() : null;
    if (upd) {
      const b = mk('div', 'gw-chl-upd');
      b.append(mk('span', null, 'Version ' + upd.version + ' ist da'));
      const go = mk('button', 'gw-btn', 'Zu den Updates');
      go.type = 'button';
      go.addEventListener('click', () => { if (window.gwNav) gwNav.show('einstellungen', {scrollTo: 'updates'}); });
      b.append(go);
      el.append(b);
    }
    const ol = mk('ol', 'gw-chl-list');
    list.forEach((e) => {
      const li = mk('li', 'gw-chl-item');
      const head = mk('div', 'gw-chl-head');
      head.append(mk('h3', 'gw-chl-ver', 'Version ' + e.v));
      if (cur && window.gwNeu && gwNeu.cmp(e.v, cur) === 0) head.append(mk('span', 'gw-chl-now', 'installiert'));
      if (e.d) { const t = mk('time', 'gw-chl-date', date(e.d)); t.dateTime = e.d; head.append(t); }
      const ul = mk('ul', 'gw-chl-pts');
      e.items.forEach((t) => ul.append(mk('li', null, t)));
      li.append(head, ul);
      ol.append(li);
    });
    el.append(ol);
    const a = mk('a', 'gw-chl-gh', 'Alle Versionen auf GitHub ↗');
    a.href = REL;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.addEventListener('click', (ev) => { ev.preventDefault(); openUrl(REL); });
    el.append(a);
  }

  if (window.dash) dash.draw('aenderungen', (el) => { render(el); });
  window.addEventListener('gw-update', () => { if (window.dash) dash.draw('aenderungen'); });
})();
