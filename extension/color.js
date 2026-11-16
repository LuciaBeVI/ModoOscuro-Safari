/* Modo oscuro — color.js
 * Lectura de colores CSS y mapeo claro → oscuro en OKLCH (tono estable, contraste controlado).
 * Sin dependencias. Se usa tanto en la extensión como en las pruebas (jsc).
 */
(function (global) {
  'use strict';

  const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);

  // Los nombres que no están aquí (hay 148) se resuelven con el navegador (ver viaCanvas).
  const NAMED = {
    black: [0, 0, 0], white: [255, 255, 255], red: [255, 0, 0], green: [0, 128, 0], blue: [0, 0, 255],
    yellow: [255, 255, 0], orange: [255, 165, 0], navy: [0, 0, 128], gray: [128, 128, 128], grey: [128, 128, 128],
    silver: [192, 192, 192], lightgray: [211, 211, 211], lightgrey: [211, 211, 211], gainsboro: [220, 220, 220],
    whitesmoke: [245, 245, 245], ghostwhite: [248, 248, 255], snow: [255, 250, 250], ivory: [255, 255, 240],
    beige: [245, 245, 220], aliceblue: [240, 248, 255], lightyellow: [255, 255, 224]
  };
  const KEYWORDS = new Set(['inherit', 'initial', 'unset', 'revert', 'revert-layer', 'currentcolor', 'transparent', 'none', 'auto']);
  const COLOR_FUNCS = new Set(['rgb', 'rgba', 'hsl', 'hsla', 'hwb', 'lab', 'lch', 'oklab', 'oklch', 'color', 'color-mix']);

  // ---------------------------------------------------------------- lectura

  let ctx2d = null;
  function viaCanvas(str) {
    try {
      if (!ctx2d) {
        if (typeof document === 'undefined') return null;
        ctx2d = document.createElement('canvas').getContext('2d');
      }
      ctx2d.fillStyle = '#010203'; ctx2d.fillStyle = str; const a = ctx2d.fillStyle;
      ctx2d.fillStyle = '#030201'; ctx2d.fillStyle = str; const b = ctx2d.fillStyle;
      return a === b ? parseBasic(String(a)) : null;   // si difieren, el navegador no entendió el color
    } catch (e) { return null; }
  }

  function numbers(inner) {
    return inner.split(/[\s,\/]+/).filter(Boolean);
  }

  function chan(tok, max) {
    if (tok === 'none') return 0;
    return tok.endsWith('%') ? parseFloat(tok) / 100 * max : parseFloat(tok);
  }

  function alphaOf(tok) {
    if (tok === undefined) return 1;
    if (tok === 'none') return 0;
    const a = tok.endsWith('%') ? parseFloat(tok) / 100 : parseFloat(tok);
    return isNaN(a) ? 1 : clamp(a, 0, 1);
  }

  function hueOf(tok) {
    let h = parseFloat(tok);
    if (tok.endsWith('turn')) h *= 360; else if (tok.endsWith('rad')) h = h * 180 / Math.PI; else if (tok.endsWith('grad')) h *= 0.9;
    return ((h % 360) + 360) % 360;
  }

  function hslToRgb(h, s, l) {
    const k = n => (n + h / 30) % 12;
    const a = s * Math.min(l, 1 - l);
    const f = n => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
    return [f(0) * 255, f(8) * 255, f(4) * 255];
  }

  // Formatos que se leen sin ayuda del navegador: #hex, rgb(), hsl(), color(srgb), transparent y unos pocos nombres.
  function parseBasic(str) {
    str = str.trim().toLowerCase();
    let m;
    if (str === 'transparent') return { r: 0, g: 0, b: 0, a: 0 };
    if (str[0] === '#') {
      let h = str.slice(1);
      if (!/^[0-9a-f]+$/.test(h)) return null;
      if (h.length === 3 || h.length === 4) h = h.split('').map(x => x + x).join('');
      if (h.length !== 6 && h.length !== 8) return null;
      return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16),
               a: h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1 };
    }
    if ((m = /^rgba?\((.*)\)$/.exec(str))) {
      const t = numbers(m[1]);
      if (t.length < 3) return null;
      const c = { r: chan(t[0], 255), g: chan(t[1], 255), b: chan(t[2], 255), a: alphaOf(t[3]) };
      return [c.r, c.g, c.b].some(isNaN) ? null : { r: clamp(c.r, 0, 255), g: clamp(c.g, 0, 255), b: clamp(c.b, 0, 255), a: c.a };
    }
    if ((m = /^hsla?\((.*)\)$/.exec(str))) {
      const t = numbers(m[1]);
      if (t.length < 3) return null;
      const rgb = hslToRgb(hueOf(t[0]), clamp(chan(t[1], 1), 0, 1), clamp(chan(t[2], 1), 0, 1));
      return rgb.some(isNaN) ? null : { r: rgb[0], g: rgb[1], b: rgb[2], a: alphaOf(t[3]) };
    }
    if ((m = /^color\(\s*srgb\s+(.*)\)$/.exec(str))) {
      const t = numbers(m[1]);
      if (t.length < 3) return null;
      const v = t.slice(0, 3).map(x => clamp(chan(x, 1), 0, 1) * 255);
      return v.some(isNaN) ? null : { r: v[0], g: v[1], b: v[2], a: alphaOf(t[3]) };
    }
    if (NAMED[str]) return { r: NAMED[str][0], g: NAMED[str][1], b: NAMED[str][2], a: 1 };
    return null;
  }

  const parseCache = new Map();
  function parse(str) {
    const key = str.trim();
    if (parseCache.has(key)) return parseCache.get(key);
    let c = parseBasic(key);
    if (!c && !/\bvar\(/i.test(key) && typeof document !== 'undefined') c = viaCanvas(key);
    if (parseCache.size > 5000) parseCache.clear();
    parseCache.set(key, c);
    return c;
  }

  function round(v) { return Math.round(clamp(v, 0, 255)); }

  function toCss(c) {
    const a = Math.round(c.a * 1000) / 1000;
    return a < 1 ? `rgb(${round(c.r)} ${round(c.g)} ${round(c.b)} / ${a})` : `rgb(${round(c.r)} ${round(c.g)} ${round(c.b)})`;
  }

  // ---------------------------------------------------------------- OKLab / OKLCH

  const toLin = v => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  const fromLin = v => 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055);

  function toOKLCH(c) {
    const r = toLin(c.r), g = toLin(c.g), b = toLin(c.b);
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    const L = 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s;
    const A = 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s;
    const B = 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s;
    return { L, C: Math.hypot(A, B), h: Math.atan2(B, A) };
  }

  function oklchToLinear(L, C, h) {
    const A = C * Math.cos(h), B = C * Math.sin(h);
    const l = Math.pow(L + 0.3963377774 * A + 0.2158037573 * B, 3);
    const m = Math.pow(L - 0.1055613458 * A - 0.0638541728 * B, 3);
    const s = Math.pow(L - 0.0894841775 * A - 1.2914855480 * B, 3);
    return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
            -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
            -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s];
  }

  const inGamut = v => v.every(x => x >= -0.0005 && x <= 1.0005);

  /** Si el color no cabe en sRGB se reduce el croma (no la luminosidad), así el tono se mantiene. */
  function fromOKLCH(L, C, h, a) {
    L = clamp(L, 0, 1);
    let lin = oklchToLinear(L, C, h);
    if (!inGamut(lin)) {
      let lo = 0, hi = C;
      for (let i = 0; i < 20; i++) {
        const mid = (lo + hi) / 2;
        if (inGamut(oklchToLinear(L, mid, h))) lo = mid; else hi = mid;
      }
      lin = oklchToLinear(L, lo, h);
    }
    return { r: fromLin(clamp(lin[0], 0, 1)), g: fromLin(clamp(lin[1], 0, 1)), b: fromLin(clamp(lin[2], 0, 1)), a: a };
  }

  // ---------------------------------------------------------------- mapeo claro → oscuro

  const DEFAULT_BASE = 0.22;   // luminosidad OKLCH del fondo que antes era blanco (≈ #1a1a1a)

  function mapBgL(L, base) {
    if (L < 0.5) return L * 0.9;
    const t = (L - 0.5) / 0.5;
    return 0.45 - (0.45 - base) * Math.pow(t, 1.25);
  }

  function mapFgL(L) {
    if (L >= 0.62) return L;
    return 0.62 + 0.31 * ((0.62 - L) / 0.62);
  }

  function mapBorderL(L, base) {
    if (L < 0.5) return 0.30 + 0.5 * L;
    const t = (L - 0.5) / 0.5;
    return 0.55 - (0.55 - (base + 0.06)) * t;
  }

  /** kind: 'bg' fondo · 'fg' texto/íconos · 'bd' bordes · 'sh' sombras (solo las claras se tocan) */
  function transform(c, kind, opts) {
    if (!c || c.a === 0) return c;
    const base = opts && opts.base != null ? opts.base : DEFAULT_BASE;
    const { L, C, h } = toOKLCH(c);
    let L2 = L, C2 = C;
    if (kind === 'sh') {
      if (L < 0.35) return c;
      kind = 'bd';
    }
    if (kind === 'bg') {
      L2 = mapBgL(L, base);
      if (L >= 0.5) {
        const t = (L - 0.5) / 0.5;
        // Colores de marca (botones azules, verdes…): se conservan más vivos cuanto más saturados y más cerca del punto medio.
        const brand = clamp((C - 0.08) / 0.12, 0, 1) * (1 - t);
        L2 += (Math.min(L, 0.55) - L2) * brand;
        C2 = C * (1 - 0.45 * t);
      }
    } else if (kind === 'fg') {
      L2 = mapFgL(L);
    } else if (kind === 'bd') {
      L2 = mapBorderL(L, base);
      if (L >= 0.5) C2 = C * 0.6;
    }
    return fromOKLCH(L2, C2, h, c.a);
  }

  // ---------------------------------------------------------------- contraste (WCAG)

  function luminance(c) { return 0.2126 * toLin(c.r) + 0.7152 * toLin(c.g) + 0.0722 * toLin(c.b); }

  function contrast(a, b) {
    const la = luminance(a), lb = luminance(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
  }

  /** Ajusta la luminosidad de `fg` (sin cambiar el tono) hasta alcanzar el contraste mínimo sobre `bg`. */
  function ensureContrast(fg, bg, min) {
    if (contrast(fg, bg) >= min) return fg;
    const { L, C, h } = toOKLCH(fg);
    const lighter = toOKLCH(bg).L < 0.5;
    for (let i = 1; i <= 25; i++) {
      const c = fromOKLCH(lighter ? L + i * 0.04 : L - i * 0.04, C, h, fg.a);
      if (contrast(c, bg) >= min) return c;
    }
    return lighter ? { r: 240, g: 240, b: 240, a: fg.a } : { r: 15, g: 15, b: 15, a: fg.a };
  }

  // ---------------------------------------------------------------- valores CSS completos

  const supportsCache = new Map();
  function isNamedColor(id) {
    if (KEYWORDS.has(id)) return false;
    if (supportsCache.has(id)) return supportsCache.get(id);
    let ok;
    if (typeof CSS !== 'undefined' && CSS.supports) ok = CSS.supports('color', id);
    else ok = !!NAMED[id];
    supportsCache.set(id, ok);
    return ok;
  }

  function matchParen(s, open) {
    let depth = 0;
    for (let i = open; i < s.length; i++) {
      const ch = s[i];
      if (ch === '"' || ch === "'") { i = skipString(s, i) - 1; continue; }
      if (ch === '(') depth++;
      else if (ch === ')' && --depth === 0) return i;
    }
    return s.length - 1;
  }

  function skipString(s, i) {
    const q = s[i];
    for (i++; i < s.length; i++) {
      if (s[i] === '\\') i++;
      else if (s[i] === q) return i + 1;
    }
    return s.length;
  }

  const IDENT = /[a-zA-Z_-][\w-]*/y;
  const HEX = /#[0-9a-fA-F]{3,8}(?![\w-])/y;

  /** Recorre un valor CSS y reemplaza cada color con fn(texto) y cada var() con varFn(texto). No toca url() ni cadenas. */
  function mapColors(value, fn, varFn) {
    let out = '', i = 0;
    const n = value.length;
    while (i < n) {
      const ch = value[i];
      if (ch === '"' || ch === "'") { const j = skipString(value, i); out += value.slice(i, j); i = j; continue; }
      if (ch === '#') {
        HEX.lastIndex = i;
        const m = HEX.exec(value);
        if (m) { const r = fn(m[0]); out += r == null ? m[0] : r; i += m[0].length; continue; }
      }
      if (/[a-zA-Z_-]/.test(ch)) {
        IDENT.lastIndex = i;
        const m = IDENT.exec(value);
        if (!m) { out += ch; i++; continue; }
        const id = m[0], low = id.toLowerCase(), j = i + id.length;
        if (value[j] === '(') {
          const end = matchParen(value, j);
          const text = value.slice(i, end + 1);
          if (low === 'url') { out += text; i = end + 1; continue; }
          if (low === 'var') { const r = varFn ? varFn(text) : null; out += r == null ? text : r; i = end + 1; continue; }
          if (COLOR_FUNCS.has(low)) { const r = fn(text); out += r == null ? text : r; i = end + 1; continue; }
          out += id; i = j; continue;     // gradient(), calc()…: se sigue dentro de los paréntesis
        }
        if (isNamedColor(low)) { const r = fn(id); out += r == null ? id : r; }
        else out += id;
        i = j; continue;
      }
      out += ch; i++;
    }
    return out;
  }

  const tokenCache = new Map();

  /** Transforma un color suelto (también rgb(r g b / var(--alpha))). Devuelve null si no se entiende. */
  function transformToken(text, kind, opts) {
    const key = kind + '|' + (opts && opts.base) + '|' + text;
    if (tokenCache.has(key)) return tokenCache.get(key);
    let result = null;
    const m = /^(rgba?|hsla?)\(([\s\S]*?)\s*\/\s*(var\([\s\S]*\))\s*\)$/i.exec(text);   // alfa en variable
    if (m) {
      const c = parse(`${m[1]}(${m[2]} / 1)`);
      if (c) { const t = transform(c, kind, opts); result = `rgb(${round(t.r)} ${round(t.g)} ${round(t.b)} / ${m[3]})`; }
    } else if (!/var\(/i.test(text)) {
      const c = parse(text);
      if (c) { const t = transform(c, kind, opts); result = t === c ? null : toCss(t); }   // sin cambio → se deja el texto original
    }
    if (tokenCache.size > 8000) tokenCache.clear();
    tokenCache.set(key, result);
    return result;
  }

  const VAR_RE = /^var\(\s*(--[\w-]+)\s*(?:,([\s\S]*))?\)$/;

  /** Variante de una var(): usa --cal-<kind>--nombre si existe y, si no, la original. */
  function transformVar(text, kind, opts) {
    const m = VAR_RE.exec(text);
    if (!m) return null;
    const name = m[1].slice(2);
    let fallback = '';
    if (m[2] !== undefined) {
      const tf = transformValue(m[2].trim(), kind, opts);
      fallback = ',' + tf;
    }
    return `var(--cal-${kind}--${name},var(--${name}${fallback}))`;
  }

  function transformValue(value, kind, opts) {
    return mapColors(value, t => transformToken(t, kind, opts), t => transformVar(t, kind, opts));
  }

  global.CalColor = {
    parse, toCss, toOKLCH, fromOKLCH, transform, contrast, luminance, ensureContrast,
    mapColors, transformValue, transformToken, isNamedColor, DEFAULT_BASE
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
