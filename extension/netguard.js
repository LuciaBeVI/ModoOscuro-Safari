/* Modo oscuro — netguard.js
 * Decide a qué direcciones puede conectarse el script de fondo en nombre de una página.
 * Una página maliciosa podría pedirle a la extensión que consulte tu red local (router, impresoras, servicios
 * internos), así que las direcciones privadas solo se permiten si la propia página está en ese mismo host.
 */
(function (global) {
  'use strict';

  function ipv4(host) {
    const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
    return m ? m.slice(1).map(Number) : null;
  }

  function isPrivateHost(raw) {
    const host = String(raw).toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
    if (!host) return true;
    if (host === 'localhost' || /\.(localhost|local|internal|lan|home\.arpa|intranet|corp)$/.test(host)) return true;
    const v4 = ipv4(host);
    if (v4) {
      const [a, b] = v4;
      return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 169 && b === 254) ||
             (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
    }
    if (host.indexOf(':') >= 0) {                                        // IPv6: loopback, sin especificar, local única, enlace local, IPv4 mapeada
      return host === '::1' || host === '::' || /^f[cd]/.test(host) || /^fe[89ab]/.test(host) || host.indexOf('::ffff:') === 0;
    }
    if (host.indexOf('.') < 0) return true;                              // nombre sin punto: solo existe en redes internas
    if (/^(0x[0-9a-f]+|\d+)(\.(0x[0-9a-f]+|\d+))*$/.test(host)) return true;   // IP escrita en decimal/hex/octal para esquivar filtros
    return false;
  }

  /** `target`: URL que se quiere pedir. `senderUrl`: URL de la página (o marco) que la solicita. */
  function allowedTarget(target, senderUrl) {
    let t;
    try { t = new URL(target); } catch (e) { return false; }
    if (t.protocol !== 'http:' && t.protocol !== 'https:') return false;
    if (t.username || t.password) return false;
    if (isPrivateHost(t.hostname)) {
      let s = null;
      try { s = new URL(senderUrl); } catch (e) { /* sin remitente válido */ }
      return !!s && s.hostname === t.hostname;
    }
    return true;
  }

  global.NetGuard = { isPrivateHost, allowedTarget };
})(typeof globalThis !== 'undefined' ? globalThis : this);
