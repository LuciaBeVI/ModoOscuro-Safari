/* Modo oscuro — background.js
 * Hace de intermediario para leer hojas de estilo e imágenes de otros orígenes (el script de contenido
 * no puede leerlas por CORS). Defensas:
 *  - solo atiende mensajes de la propia extensión;
 *  - solo http(s), sin cookies, sin referer, con tiempo límite y tope de tamaño;
 *  - NO se conecta a direcciones de redes privadas ni locales por encargo de una página (ver netguard.js),
 *    ni sigue redirecciones hacia ellas;
 *  - acepta solo respuestas con el tipo esperado (text/css o image/*).
 */
const api = typeof browser !== 'undefined' ? browser : chrome;

const DEFAULTS = { mode: 'auto', base: 0.22, dimImages: true, smartImages: true, sites: {} };
const MAX_CSS = 3 * 1024 * 1024;
const MAX_IMG = 600 * 1024;
const TIMEOUT_MS = 10000;

api.runtime.onInstalled.addListener(() => {
  api.storage.local.get('settings').then(r => {
    if (!r.settings) api.storage.local.set({ settings: DEFAULTS });
  });
});

/** fetch con todas las salvaguardas; lanza un error si algo no cumple. */
async function guardedFetch(url, senderUrl, typeTest) {
  if (typeof url !== 'string' || url.length > 2048 || !NetGuard.allowedTarget(url, senderUrl)) throw new Error('destino no permitido');
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    const r = await fetch(url, { credentials: 'omit', redirect: 'follow', referrerPolicy: 'no-referrer', cache: 'default', signal: ctl.signal });
    if (!r.ok) throw new Error('http ' + r.status);
    if (r.url && !NetGuard.allowedTarget(r.url, senderUrl)) throw new Error('redirección a un destino no permitido');
    if (!typeTest(r.headers.get('content-type') || '')) throw new Error('tipo de contenido inesperado');
    return r;
  } finally { clearTimeout(timer); }
}

api.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!sender || sender.id !== api.runtime.id || !msg || typeof msg.url !== 'string') return false;
  const senderUrl = sender.url || (sender.tab && sender.tab.url) || '';

  if (msg.type === 'fetchCSS') {
    guardedFetch(msg.url, senderUrl, ct => /^text\/css\b/i.test(ct))
      .then(r => r.text())
      .then(text => sendResponse({ ok: true, text: text.slice(0, MAX_CSS) }))
      .catch(() => sendResponse({ ok: false }));
    return true;
  }

  if (msg.type === 'fetchImage') {
    guardedFetch(msg.url, senderUrl, ct => /^image\//i.test(ct))
      .then(r => r.blob())
      .then(blob => {
        if (blob.size > MAX_IMG || !/^image\//.test(blob.type)) throw new Error('tamaño o tipo');
        return new Promise((resolve, reject) => {
          const fr = new FileReader();
          fr.onload = () => resolve(fr.result);
          fr.onerror = reject;
          fr.readAsDataURL(blob);
        });
      })
      .then(dataUrl => sendResponse({ ok: true, dataUrl }))
      .catch(() => sendResponse({ ok: false }));
    return true;
  }
  return false;
});
