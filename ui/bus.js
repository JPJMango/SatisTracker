// Nachrichten zwischen Hauptfenster und Overlay.
// In der Desktop-App über Tauri-Ereignisse, im Browser (Entwicklung) über BroadcastChannel.
(function () {
  const T = window.__TAURI__;
  const me = document.documentElement.dataset.win || 'main';
  const handlers = new Map();
  const deliver = (m) => {
    if (!m || m.from === me || (m.to && m.to !== me)) return;
    (handlers.get(m.type) || []).forEach((f) => { try { f(m.payload); } catch (e) { console.error(e); } });
  };
  let send;
  if (T && T.event) {
    T.event.listen('gw-bus', (e) => deliver(e.payload));
    send = (m) => T.event.emit('gw-bus', m);
  } else if ('BroadcastChannel' in window) {
    const ch = new BroadcastChannel('gw-bus');
    ch.onmessage = (e) => deliver(e.data);
    send = (m) => ch.postMessage(m);
  } else send = () => {};
  window.gwBus = {
    me,
    send: (type, payload, to) => send({type, payload, to: to || null, from: me}),
    on: (type, f) => { if (!handlers.has(type)) handlers.set(type, []); handlers.get(type).push(f); }
  };
})();
