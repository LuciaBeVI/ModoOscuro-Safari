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

// ---------------------------------------------------------------- avisos de intentos sospechosos

const MAX_ALERTS = 30;
let alertChain = Promise.resolve();          // las escrituras se encadenan para no pisarse

/** Pinta «!» en el icono de la extensión mientras haya avisos sin ver. */
function updateBadge(list) {
  const action = api.action || api.browserAction;
  if (!action) return;
  const unseen = (list || []).filter(a => !a.seen).length;
  action.setBadgeText({ text: unseen ? '!' : '' });
  if (unseen && action.setBadgeBackgroundColor) action.setBadgeBackgroundColor({ color: '#d70015' });
}

/** Una página pidió que la extensión llegara a tu red local: se bloquea y se deja constancia. */
function recordAlert(kind, senderUrl, target) {
  let page = '?', host = '?';
  try { page = new URL(senderUrl).hostname || '?'; } catch (e) { /* remitente sin URL */ }
  try { host = new URL(target).hostname || '?'; } catch (e) { /* destino sin URL */ }
  alertChain = alertChain.then(async () => {
    const r = await api.storage.local.get('alerts');
    const list = Array.isArray(r.alerts) ? r.alerts : [];
    const same = list.find(a => a.page === page && a.target === host && a.kind === kind);
    if (same) { same.n++; same.t = Date.now(); same.seen = false; }
    else list.push({ t: Date.now(), page, target: host, kind, n: 1, seen: false });
    list.sort((a, b) => b.t - a.t);
    list.length = Math.min(list.length, MAX_ALERTS);
    await api.storage.local.set({ alerts: list });
    updateBadge(list);
  }).catch(() => { /* el aviso no debe romper la descarga */ });
}

api.storage.local.get('alerts').then(r => updateBadge(r.alerts));
api.storage.onChanged.addListener(ch => { if (ch.alerts) updateBadge(ch.alerts.newValue); });   // el popup marca avisos como vistos

/** fetch con todas las salvaguardas; lanza un error si algo no cumple. */
async function guardedFetch(kind, url, senderUrl, typeTest) {
  if (typeof url !== 'string' || url.length > 2048) throw new Error('url inválida');
  const first = NetGuard.explain(url, senderUrl);
  if (!first.ok) {
    if (first.reason === 'red-privada') recordAlert(kind, senderUrl, url);
    throw new Error('destino no permitido: ' + first.reason);
  }
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    const r = await fetch(url, { credentials: 'omit', redirect: 'follow', referrerPolicy: 'no-referrer', cache: 'default', signal: ctl.signal });
    if (!r.ok) throw new Error('http ' + r.status);
    if (r.url) {
      const after = NetGuard.explain(r.url, senderUrl);
      if (!after.ok) {                                                     // una redirección hacia la red local también cuenta
        if (after.reason === 'red-privada') recordAlert(kind, senderUrl, r.url);
        throw new Error('redirección a un destino no permitido');
      }
    }
    if (!typeTest(r.headers.get('content-type') || '')) throw new Error('tipo de contenido inesperado');
    return r;
  } finally { clearTimeout(timer); }
}

api.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!sender || sender.id !== api.runtime.id || !msg || typeof msg.url !== 'string') return false;
  const senderUrl = sender.url || (sender.tab && sender.tab.url) || '';

  if (msg.type === 'fetchCSS') {
    guardedFetch('fetchCSS', msg.url, senderUrl, ct => /^text\/css\b/i.test(ct))
      .then(r => r.text())
      .then(text => sendResponse({ ok: true, text: text.slice(0, MAX_CSS) }))
      .catch(() => sendResponse({ ok: false }));
    return true;
  }

  if (msg.type === 'fetchImage') {
    guardedFetch('fetchImage', msg.url, senderUrl, ct => /^image\//i.test(ct))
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
