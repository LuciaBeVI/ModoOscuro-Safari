// Simula la API de extensión para probar engine.js en una página normal.
// Ajustes por URL: ?mode=on|off|auto&base=22&dim=0|1&smart=0|1
(function () {
  const q = new URLSearchParams(location.search);
  const settings = {
    mode: q.get('mode') || 'on',
    base: (Number(q.get('base')) || 22) / 100,
    dimImages: q.get('dim') !== '0',
    smartImages: q.get('smart') !== '0',
    sites: {}
  };
  const listeners = [];
  window.browser = {
    storage: {
      local: { get: () => Promise.resolve({ settings }), set: () => Promise.resolve() },
      onChanged: { addListener: fn => listeners.push(fn) }
    },
    runtime: {
      onMessage: { addListener: () => {} },
      sendMessage: msg => {
        if (msg.type === 'fetchCSS') return fetch(msg.url).then(r => r.text()).then(text => ({ ok: true, text })).catch(() => ({ ok: false }));
        if (msg.type === 'fetchImage') return fetch(msg.url).then(r => r.blob()).then(b => new Promise(res => { const f = new FileReader(); f.onload = () => res({ ok: true, dataUrl: f.result }); f.readAsDataURL(b); })).catch(() => ({ ok: false }));
        return Promise.resolve(null);
      }
    }
  };
  window.__testSetSettings = patch => {
    Object.assign(settings, patch);
    listeners.forEach(fn => fn({ settings: { newValue: Object.assign({}, settings) } }, 'local'));
  };
})();
