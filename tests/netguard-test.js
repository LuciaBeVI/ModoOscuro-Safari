// Pruebas de netguard.js. Se ejecutan con: jsc extension/netguard.js tests/netguard-test.js
const N = NetGuard;
let fails = 0;
function check(ok, msg) { if (!ok) { fails++; print('  FALLA: ' + msg); } }

// Direcciones que una página maliciosa podría intentar alcanzar a través de la extensión.
const privados = ['http://localhost/x.css', 'http://127.0.0.1:8080/', 'http://127.1.2.3/', 'http://10.0.0.1/', 'http://192.168.1.1/admin',
  'http://172.16.0.5/', 'http://172.31.255.255/', 'http://169.254.169.254/latest/meta-data/', 'http://0.0.0.0/', 'http://[::1]/',
  'http://[fd00::1]/', 'http://[fe80::1]/', 'http://[::ffff:127.0.0.1]/', 'http://impresora/', 'http://router.local/', 'http://wiki.internal/',
  'http://2130706433/', 'http://0x7f000001/', 'http://100.64.0.1/', 'http://nas.lan/', 'http://foo.localhost/'];
privados.forEach(u => check(!N.allowedTarget(u, 'https://pagina-externa.com/'), 'debería bloquear ' + u));

// Públicas: se permiten.
['https://cdn.jsdelivr.net/npm/x.css', 'http://example.com/a.css', 'https://fonts.googleapis.com/css2?family=Inter', 'https://8.8.8.8/x', 'https://172.32.0.1/x', 'https://192.169.0.1/x']
  .forEach(u => check(N.allowedTarget(u, 'https://pagina.com/'), 'debería permitir ' + u));

// Una página en una red privada sí puede pedir recursos de su propio host (intranet legítima).
check(N.allowedTarget('http://intranet.local/estilos.css', 'http://intranet.local/inicio'), 'intranet: mismo host');
check(!N.allowedTarget('http://otra.local/estilos.css', 'http://intranet.local/inicio'), 'intranet: otro host privado');
check(N.allowedTarget('http://192.168.1.10/a.css', 'http://192.168.1.10/'), 'IP privada del propio remitente');
check(!N.allowedTarget('http://192.168.1.1/a.css', 'http://192.168.1.10/'), 'otra IP privada');

// Esquemas y credenciales.
['file:///etc/passwd', 'ftp://example.com/a.css', 'data:text/css,body{}', 'javascript:alert(1)', 'chrome://settings', 'https://user:pass@example.com/a.css', 'no es una url', '']
  .forEach(u => check(!N.allowedTarget(u, 'https://pagina.com/'), 'debería rechazar ' + JSON.stringify(u)));
check(N.allowedTarget('https://example.com/a.css', ''), 'un destino público se permite aunque falte el remitente');

// Motivo del rechazo: solo 'red-privada' es un intento sospechoso que merece aviso.
check(N.explain('http://192.168.1.1/a.css', 'https://x.com/').reason === 'red-privada', 'motivo: red-privada');
check(N.explain('ftp://example.com/a.css', 'https://x.com/').reason === 'esquema', 'motivo: esquema');
check(N.explain('https://u:p@example.com/', 'https://x.com/').reason === 'credenciales', 'motivo: credenciales');
check(N.explain('no es una url', 'https://x.com/').reason === 'invalida', 'motivo: invalida');
check(N.explain('https://example.com/a.css', 'https://x.com/').ok === true, 'público: ok');

print(fails === 0 ? 'TODO OK' : 'FALLOS: ' + fails);
if (fails) throw new Error('pruebas fallidas');
