/* Modo oscuro — popup.js: lee y guarda los ajustes; los scripts de contenido reaccionan solos al cambio. */
const api = typeof browser !== 'undefined' ? browser : chrome;
const DEFAULTS = { mode: 'auto', base: 0.22, dimImages: true, smartImages: true, sites: {} };
const $ = id => document.getElementById(id);

let settings = Object.assign({}, DEFAULTS);
let host = '';

function save() {
  api.storage.local.set({ settings });
}

function render() {
  document.querySelectorAll('input[name=mode]').forEach(r => { r.checked = r.value === settings.mode; });
  $('site').value = (settings.sites || {})[host] || '';
  $('base').value = Math.round(settings.base * 100);
  $('baseOut').textContent = Math.round((0.34 - settings.base) / 0.24 * 100) + ' %';
  $('dim').checked = !!settings.dimImages;
  $('smart').checked = !!settings.smartImages;
}

// ---------------------------------------------------------------- avisos de intentos bloqueados

let alerts = [];

function saveAlerts() { return api.storage.local.set({ alerts }); }

function renderAlerts() {
  const box = $('alerts');
  box.hidden = alerts.length === 0;
  const ul = $('alertList');
  ul.textContent = '';
  for (const a of alerts) {
    const li = document.createElement('li');
    li.textContent = `${a.page} pidió llegar a «${a.target}» (red local)`;       // textContent: nada del contenido se interpreta como HTML
    const small = document.createElement('small');
    small.textContent = `${a.n} ${a.n === 1 ? 'vez' : 'veces'} · ${new Date(a.t).toLocaleString()}${a.seen ? '' : ' · nuevo'}`;
    li.appendChild(small);
    if (a.page && a.page !== '?') {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = 'No usar la extensión en ese sitio';
      b.addEventListener('click', () => {
        settings.sites[a.page] = 'off';
        save();
        b.textContent = 'Listo: desactivada en ese sitio';
        b.disabled = true;
      });
      li.appendChild(b);
    }
    ul.appendChild(li);
  }
}

async function loadAlerts() {
  const r = await api.storage.local.get('alerts');
  alerts = Array.isArray(r.alerts) ? r.alerts : [];
  renderAlerts();
  $('ackAlerts').addEventListener('click', () => { alerts.forEach(a => { a.seen = true; }); saveAlerts(); renderAlerts(); });
  $('clearAlerts').addEventListener('click', () => { alerts = []; saveAlerts(); renderAlerts(); });
}

async function status(tab) {
  const el = $('status');
  try {
    const r = await api.tabs.sendMessage(tab.id, { type: 'modoOscuro:status' });
    if (!r) throw new Error('sin respuesta');
    el.textContent = r.nativeDark ? 'Esta página ya es oscura: se deja como está.'
                   : r.active ? 'Activo en esta página.' : 'Apagado en esta página.';
    el.className = 'status' + (r.active ? ' on' : '');
  } catch (e) {
    el.textContent = 'No disponible en esta página.';
  }
}

async function init() {
  const stored = await api.storage.local.get('settings');
  settings = Object.assign({}, DEFAULTS, stored.settings || {});
  if (!settings.sites) settings.sites = {};
  const [tab] = await api.tabs.query({ active: true, currentWindow: true });
  if (tab && tab.url) {
    try { host = new URL(tab.url).hostname.replace(/^www\./, ''); } catch (e) { host = ''; }
    $('siteTitle').textContent = host ? 'Este sitio: ' + host : 'Este sitio';
    $('site').disabled = !host;
    status(tab);
  } else { $('site').disabled = true; $('status').textContent = 'No disponible en esta página.'; }
  render();
  loadAlerts();

  document.querySelectorAll('input[name=mode]').forEach(r => r.addEventListener('change', () => { settings.mode = r.value; save(); }));
  $('site').addEventListener('change', () => {
    if (!host) return;
    if ($('site').value) settings.sites[host] = $('site').value; else delete settings.sites[host];
    save();
  });
  $('base').addEventListener('input', () => { settings.base = Number($('base').value) / 100; render(); save(); });
  $('dim').addEventListener('change', () => { settings.dimImages = $('dim').checked; save(); });
  $('smart').addEventListener('change', () => { settings.smartImages = $('smart').checked; save(); });
}

init();
