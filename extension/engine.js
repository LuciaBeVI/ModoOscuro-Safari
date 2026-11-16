/* Modo oscuro — engine.js (script de contenido)
 *
 * Cómo funciona:
 *  1. Se activa solo si el Mac está en modo oscuro (modo «Automático»), o siempre / nunca según los ajustes.
 *  2. Reescribe las hojas de estilo de la página en una hoja de «sobrescrituras» con los mismos selectores
 *     (así :hover, :focus, media queries, etc. siguen funcionando) con los colores mapeados en OKLCH:
 *     fondos → oscuros, textos → claros, bordes → tenues. Resuelve var(--x), degradados, @import,
 *     hojas de otros orígenes (vía el script de fondo), estilos en línea, SVG y Shadow DOM.
 *  3. Una pasada con los estilos calculados corrige lo que se haya escapado (contraste mínimo de texto,
 *     fondos que siguen claros, íconos SVG negros).
 *  4. Si la página ya es oscura por sí sola, no la toca.
 */
(function () {
  'use strict';
  if (window.__modoOscuro) return;
  const C = window.CalColor;
  if (!C) return;
  const isTop = window === window.top;

  const api = (typeof browser !== 'undefined' && browser.storage) ? browser
            : (typeof chrome !== 'undefined' && chrome.storage) ? chrome : null;

  const DEFAULTS = { mode: 'auto', base: 0.22, dimImages: true, smartImages: true, sites: {} };
  let settings = Object.assign({}, DEFAULTS);
  const mq = window.matchMedia('(prefers-color-scheme: dark)');

  const state = { on: false, nativeDark: false, verified: 0 };
  window.__modoOscuro = state;

  const opts = () => ({ base: settings.base });
  const hostKey = () => location.hostname.replace(/^www\./, '');

  function shouldBeActive() {
    const rule = (settings.sites || {})[hostKey()];
    if (rule === 'off') return false;
    if (rule === 'on') return true;
    if (settings.mode === 'off') return false;
    if (settings.mode === 'on') return true;
    return mq.matches;                       // automático: sigue el modo oscuro del Mac
  }

  // ------------------------------------------------------------------ hojas propias

  const handles = new Set();                 // todo lo que inyectamos, para poder quitarlo
  const ownSheets = new WeakSet();
  const roots = new Set();                   // document + shadow roots abiertos ya vistos

  function makeSheet(css, root, media) {
    try {
      const s = new CSSStyleSheet(media ? { media } : {});
      s.replaceSync(css);
      root.adoptedStyleSheets = [...root.adoptedStyleSheets, s];
      ownSheets.add(s);
      const h = { sheet: s, root };
      handles.add(h);
      return h;
    } catch (e) {                            // sin hojas construibles: <style> normal
      const el = document.createElement('style');
      el.setAttribute('data-modo-oscuro', '');
      if (media) el.media = media;
      el.textContent = css;
      (root === document ? document.documentElement : root).appendChild(el);
      const h = { el, root };
      handles.add(h);
      return h;
    }
  }

  function updateSheet(h, css) {
    if (h.sheet) h.sheet.replaceSync(css); else h.el.textContent = css;
  }

  function removeSheet(h) {
    try {
      if (h.sheet) h.root.adoptedStyleSheets = h.root.adoptedStyleSheets.filter(s => s !== h.sheet);
      else if (h.el) h.el.remove();
    } catch (e) { /* la raíz ya no existe */ }
    handles.delete(h);
  }

  function setOursDisabled(flag) {
    handles.forEach(h => { const s = h.sheet || (h.el && h.el.sheet); if (s) s.disabled = flag; });
  }

  const isOurs = s => ownSheets.has(s) || (s.ownerNode && s.ownerNode.hasAttribute && s.ownerNode.hasAttribute('data-modo-oscuro'));

  // ------------------------------------------------------------------ propiedades con color

  const KIND = {
    'background-color': 'bg', 'background-image': 'bg', 'stop-color': 'bg', 'flood-color': 'bg',
    'color': 'fg', 'caret-color': 'fg', 'text-decoration-color': 'fg', 'text-emphasis-color': 'fg',
    '-webkit-text-fill-color': 'fg', '-webkit-text-stroke-color': 'fg', 'fill': 'fg', 'stroke': 'fg',
    'border-top-color': 'bd', 'border-right-color': 'bd', 'border-bottom-color': 'bd', 'border-left-color': 'bd',
    'border-block-start-color': 'bd', 'border-block-end-color': 'bd', 'border-inline-start-color': 'bd',
    'border-inline-end-color': 'bd', 'outline-color': 'bd', 'column-rule-color': 'bd',
    'box-shadow': 'sh', 'text-shadow': 'sh'
  };

  // Atajos que, con var(), no se expanden a propiedades sueltas: se mira su último / primer elemento.
  const SHORTHANDS = [
    ['background', 'background-color', 'bg'], ['border', 'border-color', 'bd'], ['border-top', 'border-top-color', 'bd'],
    ['border-right', 'border-right-color', 'bd'], ['border-bottom', 'border-bottom-color', 'bd'],
    ['border-left', 'border-left-color', 'bd'], ['outline', 'outline-color', 'bd'], ['border-color', 'border-color', 'bd']
  ];
  const BORDER_STYLE = /^(none|hidden|dotted|dashed|solid|double|groove|ridge|inset|outset)$/i;

  function topTokens(v) {
    const out = [];
    let depth = 0, cur = '';
    for (const ch of v) {
      if (ch === '(') depth++;
      if (ch === ')') depth--;
      if (/\s/.test(ch) && depth === 0) { if (cur) out.push(cur); cur = ''; } else cur += ch;
    }
    if (cur) out.push(cur);
    return out;
  }

  function absolutizeUrls(value, base) {
    return value.replace(/url\(\s*(["']?)([^"')]+)\1\s*\)/g, (m, q, u) => {
      try { return `url("${new URL(u, base).href}")`; } catch (e) { return m; }
    });
  }

  /** Devuelve [propiedad, valor, importante][] con los colores ya transformados. */
  function declPairs(style, urlBase) {
    const pairs = [];
    const o = opts();
    for (let i = 0; i < style.length; i++) {
      const prop = style[i];
      if (prop.charCodeAt(0) === 45 && prop.charCodeAt(1) === 45) {          // --variable
        const v = style.getPropertyValue(prop).trim();
        if (!v || v.length > 400) continue;
        for (const k of ['bg', 'fg', 'bd']) {
          const nv = C.transformValue(v, k, o);
          if (nv !== v) pairs.push([`--cal-${k}--${prop.slice(2)}`, nv, false]);
        }
        continue;
      }
      if (prop === 'color-scheme') {
        if (style.getPropertyValue(prop).trim() === 'light') pairs.push(['color-scheme', 'dark', true]);
        continue;
      }
      const kind = KIND[prop];
      if (!kind) continue;
      const v = style.getPropertyValue(prop).trim();
      if (!v) continue;
      if (prop === 'background-image' && !/gradient/i.test(v)) continue;
      const nv = C.transformValue(v, kind, o);
      if (nv !== v) pairs.push([prop, urlBase ? absolutizeUrls(nv, urlBase) : nv, true]);
    }
    for (const [sh, long, kind] of SHORTHANDS) {                               // atajos con var()
      const v = style.getPropertyValue(sh).trim();
      if (!v || v.indexOf('var(') < 0) continue;
      const toks = topTokens(v);
      let target = null;
      if (sh === 'background') target = toks.find(t => t.startsWith('var('));
      else if (sh === 'border-color') target = toks.length === 1 && toks[0].startsWith('var(') ? toks[0] : null;
      else {
        const last = toks[toks.length - 1];
        if (last && last.startsWith('var(') && toks.slice(0, -1).some(t => BORDER_STYLE.test(t))) target = last;
      }
      if (!target) continue;
      const nv = C.transformValue(target, kind, o);
      if (nv !== target) pairs.push([long, nv, true]);
    }
    return pairs;
  }

  const fmt = p => `${p[0]}:${p[1]}${p[2] ? ' !important' : ''};`;

  // ------------------------------------------------------------------ reglas → sobrescrituras

  function emitRules(rules, urlBase, depth, imports) {
    let out = '';
    for (const rule of rules) out += emitRule(rule, urlBase, depth, imports);
    return out;
  }

  function emitRule(rule, urlBase, depth, imports) {
    if (depth > 8) return '';
    const T = rule.type;
    if (T === 1 || (rule.selectorText !== undefined && rule.style)) {          // regla de estilo (y CSS anidado)
      const pairs = declPairs(rule.style, urlBase);
      const nested = rule.cssRules && rule.cssRules.length ? emitRules(rule.cssRules, urlBase, depth + 1, imports) : '';
      if (!pairs.length && !nested) return '';
      return `${rule.selectorText}{${pairs.map(fmt).join('')}${nested}}`;
    }
    if (T === 3) { if (imports) imports.push(rule); return ''; }               // @import
    if (T === 4) {                                                              // @media
      const inner = emitRules(rule.cssRules, urlBase, depth + 1, imports);
      return inner ? `@media ${rule.media.mediaText}{${inner}}` : '';
    }
    if (T === 12) {                                                             // @supports
      const inner = emitRules(rule.cssRules, urlBase, depth + 1, imports);
      return inner ? `@supports ${rule.conditionText}{${inner}}` : '';
    }
    if (T === 7) {                                                              // @keyframes (sin !important)
      let frames = '';
      for (const k of rule.cssRules) {
        const pairs = declPairs(k.style, urlBase).filter(p => !p[0].startsWith('--') && p[0] !== 'color-scheme');
        if (pairs.length) frames += `${k.keyText}{${pairs.map(p => `${p[0]}:${p[1]};`).join('')}}`;
      }
      return frames ? `@keyframes ${rule.name}{${frames}}` : '';
    }
    const name = rule.constructor && rule.constructor.name;
    if (rule.cssRules && rule.cssRules.length) {
      const inner = emitRules(rule.cssRules, urlBase, depth + 1, imports);
      if (!inner) return '';
      if (name === 'CSSLayerBlockRule') return inner;                           // las capas se aplanan: !important gana a las normales
      if (name === 'CSSContainerRule') return `@container ${rule.containerName ? rule.containerName + ' ' : ''}${rule.containerQuery || rule.conditionText}{${inner}}`;
    }
    return '';
  }

  // ------------------------------------------------------------------ hojas del documento

  let known = new WeakMap();                 // hoja original → { len, handle }

  function send(msg) {
    try { return Promise.resolve(api.runtime.sendMessage(msg)); } catch (e) { return Promise.resolve(null); }
  }

  function processSheet(sheet, root, media) {
    if (isOurs(sheet)) return;
    let rules = null;
    try { rules = sheet.cssRules; } catch (e) { rules = null; }
    const prev = known.get(sheet);
    if (!rules) {                                                              // hoja de otro origen: se pide al script de fondo
      if (!prev && sheet.href) {
        known.set(sheet, { len: -1 });
        fetchRemote(sheet.href, media || (sheet.media && sheet.media.mediaText) || null, root, 0);
      }
      return;
    }
    if (prev && prev.len === rules.length) return;
    const imports = [];
    const css = emitRules(rules, sheet.href || document.baseURI, 0, imports);
    const handle = prev && prev.handle;
    const m = media || (sheet.media && sheet.media.mediaText) || null;
    let h = handle;
    if (css) { if (h) updateSheet(h, css); else h = makeSheet(css, root, m); }
    known.set(sheet, { len: rules.length, handle: h });
    for (const imp of imports) if (imp.styleSheet) processSheet(imp.styleSheet, root, imp.media && imp.media.mediaText || null);
  }

  const IMPORT_RE = /@import\s+(?:url\(\s*)?["']?([^"')\s;]+)["']?\s*\)?\s*([^;]*);/g;

  function fetchRemote(url, media, root, depth) {
    send({ type: 'fetchCSS', url }).then(res => {
      if (!state.on || !res || !res.ok) return;
      const tmp = new CSSStyleSheet();
      try { tmp.replaceSync(res.text); } catch (e) { return; }
      const css = emitRules(tmp.cssRules, url, 0, null);
      if (css) makeSheet(css, root, media);
      if (depth < 2) {
        for (const m of res.text.matchAll(IMPORT_RE)) {
          try { fetchRemote(new URL(m[1], url).href, (m[2] || '').trim() || null, root, depth + 1); } catch (e) { /* url inválida */ }
        }
      }
    });
  }

  function syncSheets(root) {
    const list = Array.from(root.styleSheets || []);
    for (const s of root.adoptedStyleSheets || []) if (!isOurs(s)) list.push(s);
    for (const s of list) if (!s.disabled) processSheet(s, root, null);
  }

  // ------------------------------------------------------------------ estilos en línea y correcciones

  const touched = new Set();
  const origInline = new WeakMap();
  const lastInline = new WeakMap();

  function remember(el) {
    if (!origInline.has(el)) origInline.set(el, el.getAttribute('style'));
    touched.add(el);
  }

  function setInline(el, prop, value) {
    remember(el);
    el.style.setProperty(prop, value, 'important');
    lastInline.set(el, el.getAttribute('style'));
  }

  function handleInline(el) {
    if (!el.style || !el.style.length) return;
    const attr = el.getAttribute('style');
    if (lastInline.get(el) === attr) return;                                   // lo escribimos nosotros
    const pairs = declPairs(el.style, null);
    if (!pairs.length) return;
    remember(el);
    for (const [p, v, imp] of pairs) el.style.setProperty(p, v, imp ? 'important' : '');
    lastInline.set(el, el.getAttribute('style'));
  }

  function restoreInline() {
    touched.forEach(el => {
      const o = origInline.get(el);
      if (o == null) el.removeAttribute('style'); else el.setAttribute('style', o);
    });
    touched.clear();
  }

  // ------------------------------------------------------------------ verificación con estilos calculados

  let effCache = new WeakMap();
  let baseBg = { r: 27, g: 27, b: 27, a: 1 };

  function blend(top, bottom) {
    const a = top.a + bottom.a * (1 - top.a);
    const f = (t, b) => (t * top.a + b * bottom.a * (1 - top.a)) / (a || 1);
    return { r: f(top.r, bottom.r), g: f(top.g, bottom.g), b: f(top.b, bottom.b), a };
  }

  /** Promedio de las paradas de un degradado opaco (para estimar el fondo donde va el texto). */
  function gradientAverage(value) {
    let n = 0, r = 0, g = 0, b = 0, opaque = true;
    C.mapColors(value, t => {
      const c = C.parse(t);
      if (c) { if (c.a < 0.9) opaque = false; r += c.r; g += c.g; b += c.b; n++; }
      return null;
    });
    return n && opaque ? { c: { r: r / n, g: g / n, b: b / n, a: 1 } } : null;
  }

  /** Color de fondo efectivo de un elemento; { unknown: true } si hay imagen o degradado debajo. */
  function effBg(el) {
    if (effCache.has(el)) return effCache.get(el);
    const cs = getComputedStyle(el);
    const bc = C.parse(cs.backgroundColor);
    const bi = cs.backgroundImage;
    let res;
    if (bi && bi !== 'none' && /url\(/.test(bi)) res = { unknown: true };
    else if (bi && /gradient/.test(bi)) res = gradientAverage(bi) || { unknown: true };
    else if (bc && bc.a >= 0.95) res = { c: bc };
    else {
      const p = el.parentElement || (el.getRootNode && el.getRootNode().host);
      const pe = p ? effBg(p) : { c: baseBg };
      res = (bc && bc.a > 0.05 && pe.c) ? { c: blend(bc, pe.c) } : pe;
    }
    effCache.set(el, res);
    return res;
  }

  const TEXT_CONTROLS = new Set(['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON', 'OPTION']);
  const SVG_SHAPES = new Set(['path', 'circle', 'rect', 'ellipse', 'line', 'polyline', 'polygon', 'text', 'tspan', 'use']);
  const SKIP = new Set(['SCRIPT', 'STYLE', 'LINK', 'META', 'NOSCRIPT', 'HEAD', 'TITLE', 'BR', 'IMG', 'VIDEO', 'CANVAS', 'IFRAME']);

  function hasOwnText(el) {
    if (TEXT_CONTROLS.has(el.tagName)) return true;
    for (const n of el.childNodes) if (n.nodeType === 3 && n.nodeValue.trim()) return true;
    return false;
  }

  const imageContainers = new Set();

  /** Texto sobre una imagen de fondo: se conserva el color original del autor (él ya eligió el contraste con la imagen). */
  function fixImageContainers() {
    if (!imageContainers.size) return;
    const items = [];
    for (const box of imageContainers) {
      if (!box.isConnected) continue;
      const it = document.createTreeWalker(box, NodeFilter.SHOW_ELEMENT);
      let el = box, n = 0;
      do {
        if (hasOwnText(el) && !touched.has(el) && !SKIP.has(el.tagName)) {
          let onScrim = false;
          for (let a = el; a && !onScrim; a = a.parentElement) {                // un fondo propio intermedio (velo, botón) cambia el contraste
            if (a !== box || a === el) { const bc = C.parse(getComputedStyle(a).backgroundColor); if (bc && bc.a > 0.3 && a !== box) onScrim = true; }
            if (a === box) break;
          }
          if (!onScrim) items.push(el);
        }
      } while (it.nextNode() && (el = it.currentNode) && ++n < 150);
    }
    imageContainers.clear();
    if (!items.length) return;
    setOursDisabled(true);
    let originals;
    try { originals = items.map(el => getComputedStyle(el).color); } finally { setOursDisabled(false); }
    items.forEach((el, i) => setInline(el, 'color', originals[i]));
  }

  function verifyElement(el) {
    if (el.tagName === 'IMG') { considerImage(el); return; }
    if (SKIP.has(el.tagName)) return;
    if (el.shadowRoot) attachRoot(el.shadowRoot);
    const cs = getComputedStyle(el);

    if (el instanceof SVGElement) {                                            // íconos negros (fill="#000" y similares)
      if (!SVG_SHAPES.has(el.localName)) return;
      let fillDone = false;
      if (el.localName === 'rect' || el.localName === 'circle' || el.localName === 'ellipse') {   // formas grandes claras = fondo
        const f = C.parse(cs.fill);
        if (f && f.a >= 0.5 && C.toOKLCH(f).L > 0.62) {
          try {
            const bb = el.getBBox();
            if (bb.width >= 24 && bb.height >= 16) { setInline(el, 'fill', C.toCss(C.transform(f, 'bg', opts()))); fillDone = true; }
          } catch (e) { /* sin caja */ }
        }
      }
      const bg = effBg(el.parentElement || el);
      for (const prop of ['fill', 'stroke']) {
        if (prop === 'fill' && fillDone) continue;
        const c = C.parse(cs.getPropertyValue(prop));
        if (!c || c.a < 0.5 || !bg.c) continue;
        if (C.toOKLCH(c).L < 0.45 && C.toOKLCH(bg.c).L < 0.45) setInline(el, prop, C.toCss(C.transform(c, 'fg', opts())));
      }
      return;
    }

    const bc = C.parse(cs.backgroundColor);                                    // fondos que siguen claros
    if (bc && bc.a >= 0.5 && C.toOKLCH(bc).L > 0.62) {
      setInline(el, 'background-color', C.toCss(C.transform(bc, 'bg', opts())));
      effCache.delete(el);
    }
    const bi = cs.backgroundImage;                                             // degradados que siguen claros (p. ej. definidos con var())
    if (bi && bi.indexOf('url(') > -1) imageContainers.add(el);
    if (bi && bi.indexOf('gradient') > -1 && bi.indexOf('url(') < 0) {
      let light = false;
      C.mapColors(bi, t => { const c = C.parse(t); if (c && c.a >= 0.5 && C.toOKLCH(c).L > 0.62) light = true; return null; });
      if (light) { setInline(el, 'background-image', C.transformValue(bi, 'bg', opts())); effCache.delete(el); }
    }

    if (hasOwnText(el)) {                                                      // contraste mínimo del texto
      const bg = effBg(el);
      const fg = C.parse(cs.color);
      if (fg && bg.c) {
        const solid = fg.a < 1 ? blend(fg, bg.c) : fg;
        if (C.contrast(solid, bg.c) < 3.2) setInline(el, 'color', C.toCss(C.ensureContrast(solid, bg.c, 4.5)));
      }
    }
  }

  // Cola de verificación en rebanadas cortas para no bloquear la página.
  let queue = [];
  let queueTimer = null;

  function enqueue(el) { queue.push(el); scheduleQueue(); }

  function enqueueTree(root) {
    if (root.nodeType !== 1 && root.nodeType !== 11) return;
    if (root.nodeType === 1) queue.push(root);
    const it = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT);
    let n = 0;
    while (it.nextNode() && n++ < 8000) queue.push(it.currentNode);
    scheduleQueue();
  }

  function scheduleQueue() {
    if (queueTimer || !state.on) return;
    queueTimer = setTimeout(runQueue, 30);
  }

  function runQueue() {
    queueTimer = null;
    if (!state.on) { queue = []; return; }
    // Hasta que la detección decida si la página ya es oscura, no se escribe nada en línea (la falsearía).
    if (!detectDone) { queueTimer = setTimeout(runQueue, 60); return; }
    const t0 = performance.now();
    effCache = new WeakMap();
    while (queue.length && performance.now() - t0 < 12) {
      const el = queue.shift();
      if (el.isConnected) { try { verifyElement(el); } catch (e) { /* elemento raro */ } }
    }
    if (!queue.length) { try { fixImageContainers(); } catch (e) { imageContainers.clear(); } }
    if (observer) observer.takeRecords();                                      // descarta lo que provocamos nosotros
    if (queue.length) { queueTimer = setTimeout(runQueue, 16); }
  }

  // ------------------------------------------------------------------ imágenes (logos oscuros, diagramas)

  let imgSeen = new WeakSet();
  let imgBudget = 80;

  function statsOf(drawable) {
    const S = 48;
    const cv = document.createElement('canvas');
    cv.width = cv.height = S;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(drawable, 0, 0, S, S);
    const px = ctx.getImageData(0, 0, S, S).data;                              // lanza error si la imagen es de otro origen
    let transparent = 0, opaque = 0, white = 0, lum = 0, sat = 0;
    for (let i = 0; i < px.length; i += 4) {
      if (px[i + 3] < 20) { transparent++; continue; }
      opaque++;
      const r = px[i], g = px[i + 1], b = px[i + 2];
      const l = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
      lum += l; if (l > 0.92) white++;
      sat += (Math.max(r, g, b) - Math.min(r, g, b)) / 255;
    }
    const n = S * S;
    return { transparent: transparent / n, opaque: opaque / n, white: opaque ? white / opaque : 0,
             lum: opaque ? lum / opaque : 1, sat: opaque ? sat / opaque : 0 };
  }

  async function statsForImage(img) {
    try { return statsOf(img); } catch (e) { /* imagen de otro origen: se pide por el script de fondo */ }
    const src = img.currentSrc || img.src;
    if (!/^https?:/.test(src)) return null;
    const res = await send({ type: 'fetchImage', url: src });
    if (!res || !res.ok) return null;
    const im = new Image();
    im.src = res.dataUrl;
    await im.decode();
    return statsOf(im);
  }

  function considerImage(img) {
    if (!settings.smartImages || imgSeen.has(img) || imgBudget <= 0) return;
    const w = img.clientWidth, h = img.clientHeight;
    if (w < 20 || h < 20 || w > 640 || h > 640) return;
    if (!img.complete || !img.naturalWidth) { img.addEventListener('load', () => considerImage(img), { once: true }); return; }
    imgSeen.add(img);
    imgBudget--;
    statsForImage(img).then(s => {
      if (!s || !state.on) return;
      const darkLogo = s.transparent >= 0.35 && s.opaque > 0.03 && s.lum < 0.3;           // logo/ícono oscuro sobre transparente
      const diagram = s.transparent < 0.2 && s.white >= 0.72 && s.sat < 0.12;             // gráfico de líneas sobre blanco
      if (darkLogo || diagram) img.setAttribute('data-mo-smart', '');
    }).catch(() => { /* sin acceso a los píxeles: se deja tal cual */ });
  }

  // ------------------------------------------------------------------ observadores y ciclo de vida

  let observer = null;
  let syncTimer = null;
  let pollTimer = null;
  const dirtyInline = new Set();

  function scheduleSync() {
    if (syncTimer) return;
    syncTimer = setTimeout(() => {
      syncTimer = null;
      if (!state.on) return;
      roots.forEach(syncSheets);
      if (detectDone) { dirtyInline.forEach(handleInline); dirtyInline.clear(); }
      if (observer) observer.takeRecords();
    }, 40);
  }

  const OBS = { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class', 'bgcolor', 'fill', 'stroke'], characterData: true };

  function onMutations(records) {
    let sheets = false;
    for (const r of records) {
      if (r.type === 'childList') {
        for (const n of r.addedNodes) {
          if (n.nodeType !== 1 || (n.hasAttribute && n.hasAttribute('data-modo-oscuro'))) continue;
          if (n.nodeName === 'STYLE' || n.nodeName === 'LINK') {
            sheets = true;
            if (n.nodeName === 'LINK') n.addEventListener('load', scheduleSync, { once: true });
          } else if (n.querySelector && n.querySelector('style,link[rel~=stylesheet]')) sheets = true;
          if (n.hasAttribute('style')) dirtyInline.add(n);
          n.querySelectorAll && n.querySelectorAll('[style]').forEach(e => dirtyInline.add(e));
          enqueueTree(n);
        }
      } else if (r.type === 'attributes') {
        if (r.attributeName === 'style') { dirtyInline.add(r.target); enqueue(r.target); }
        else enqueue(r.target);
      } else if (r.type === 'characterData') {
        const p = r.target.parentNode;
        if (p && p.nodeName === 'STYLE' && p.sheet) { known.delete(p.sheet); sheets = true; }
      }
    }
    if (sheets || dirtyInline.size) scheduleSync();
  }

  function attachRoot(root) {
    if (roots.has(root)) return;
    roots.add(root);
    syncSheets(root);
    if (root !== document && observer) { observer.observe(root, OBS); enqueueTree(root); }
  }

  function bgStyleText() {
    const white = C.transform({ r: 255, g: 255, b: 255, a: 1 }, 'bg', opts());
    baseBg = white;
    let css = `:root{color-scheme:dark !important}html{background-color:${C.toCss(white)} !important}`;
    if (settings.dimImages) css += 'img:not([data-mo-smart]),video{filter:brightness(.92)}';
    css += 'img[data-mo-smart]{filter:invert(1) hue-rotate(180deg) brightness(.95)}';
    return css;
  }

  /** ¿La página ya es oscura por sí sola? Se mide con nuestras hojas desactivadas. */
  function detectNativeDark() {
    setOursDisabled(true);
    let dark = 0, total = 0;
    try {
      const pts = [[.5, .5], [.25, .25], [.75, .25], [.25, .75], [.75, .75], [.5, .1], [.5, .9]];
      for (const [fx, fy] of pts) {
        let el = document.elementFromPoint(innerWidth * fx, innerHeight * fy);
        let c = null, skip = false;
        while (el && !c && !skip) {
          const cs = getComputedStyle(el);
          if (cs.backgroundImage !== 'none') skip = true;
          else { const bc = C.parse(cs.backgroundColor); if (bc && bc.a > 0.9) c = bc; }
          el = el.parentElement;
        }
        if (skip) continue;
        if (!c) {                                                              // lienzo: el fondo del body se propaga si el html no tiene
          const hs = getComputedStyle(document.documentElement);
          const hb = C.parse(hs.backgroundColor);
          const bb = document.body ? C.parse(getComputedStyle(document.body).backgroundColor) : null;
          const scheme = hs.colorScheme || '';
          c = hb && hb.a > 0.9 ? hb : bb && bb.a > 0.9 ? bb
            : /dark/.test(scheme) && !/light/.test(scheme) ? { r: 18, g: 18, b: 18, a: 1 } : { r: 255, g: 255, b: 255, a: 1 };
        }
        total++;
        if (C.toOKLCH(c).L < 0.38) dark++;
      }
    } finally { setOursDisabled(false); }
    return total >= 3 && dark / total >= 0.6;
  }

  let detectDone = false;

  function tryDetect(force) {
    if (!state.on || detectDone) return;
    const ready = document.readyState !== 'loading' && document.body && (document.body.children.length >= 3 || force);
    if (!ready) return;
    detectDone = true;
    if (detectNativeDark()) { state.nativeDark = true; teardown(); return; }
    enqueueTree(document.documentElement);
    document.querySelectorAll('[style]').forEach(handleInline);
  }

  function enable() {
    if (state.on) return;
    state.on = true; state.nativeDark = false; detectDone = false; imgBudget = 80;
    makeSheet(bgStyleText(), document, null);
    observer = new MutationObserver(onMutations);
    roots.clear();
    attachRoot(document);
    observer.observe(document, OBS);
    pollTimer = setInterval(() => { if (!document.hidden && state.on) scheduleSync(); }, 2000);
    const detect = () => tryDetect(false);
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(detect, 60), { once: true });
    else setTimeout(detect, 60);
    window.addEventListener('load', () => setTimeout(() => tryDetect(true), 300), { once: true });
  }

  function teardown() {
    if (observer) { observer.disconnect(); observer = null; }
    clearInterval(pollTimer); pollTimer = null;
    clearTimeout(syncTimer); syncTimer = null;
    clearTimeout(queueTimer); queueTimer = null;
    queue = []; dirtyInline.clear();
    handles.forEach(removeSheet);
    restoreInline();
    document.querySelectorAll('[data-mo-smart]').forEach(i => i.removeAttribute('data-mo-smart'));
    roots.clear();
    // Al volver a encender hay que procesarlo todo de nuevo.
    known = new WeakMap(); imgSeen = new WeakSet(); imageContainers.clear(); effCache = new WeakMap();
  }

  function disable() {
    if (!state.on) return;
    state.on = false;
    teardown();
  }

  function reevaluate(rebuild) {
    const want = shouldBeActive();
    if (want && !state.on) enable();
    else if (!want && state.on) disable();
    else if (want && state.on && rebuild) { disable(); enable(); }
  }

  // ------------------------------------------------------------------ ajustes y mensajes

  function mergeSettings(s) {
    settings = Object.assign({}, DEFAULTS, s || {});
    settings.base = Math.min(Math.max(Number(settings.base) || DEFAULTS.base, 0.1), 0.34);
    if (!settings.sites || typeof settings.sites !== 'object') settings.sites = {};
  }

  if (api) {
    api.storage.local.get('settings').then(r => { mergeSettings(r && r.settings); reevaluate(false); });
    api.storage.onChanged.addListener((ch, area) => {
      if (area && area !== 'local') return;
      if (ch.settings) { mergeSettings(ch.settings.newValue); reevaluate(true); }
    });
    if (isTop) {
      api.runtime.onMessage.addListener((msg, sender, sendResponse) => {
        if (msg && msg.type === 'modoOscuro:status') {
          sendResponse({ active: state.on, nativeDark: state.nativeDark, host: hostKey() });
        }
      });
    }
  } else {
    reevaluate(false);
  }
  mq.addEventListener('change', () => reevaluate(false));
  state.reevaluate = reevaluate;
  state.mergeSettings = mergeSettings;
})();
