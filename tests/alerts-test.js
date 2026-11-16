// Pruebas de los avisos de intentos bloqueados. Se ejecutan en el navegador: tests/pages/alerts.html
(async () => {
  let fails = 0;
  const check = (ok, msg) => { if (!ok) { fails++; print('  FALLA: ' + msg); } };
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const ask = (msg, sender) => new Promise(res => { window.__handler(msg, sender, res); });
  const evil = { id: 'test-ext', url: 'https://pagina-maliciosa.example/inicio' };

  // 1) Una página externa intenta llegar a tu router: se bloquea, se anota y se enciende el «!».
  let r = await ask({ type: 'fetchCSS', url: 'http://192.168.1.1/admin.css' }, evil);
  await wait(60);
  check(r && r.ok === false, 'debe bloquear el acceso al router');
  check(Array.isArray(__mem.alerts) && __mem.alerts.length === 1, 'debe quedar 1 aviso');
  const a = (__mem.alerts || [])[0] || {};
  check(a.page === 'pagina-maliciosa.example' && a.target === '192.168.1.1' && a.kind === 'fetchCSS' && a.n === 1 && a.seen === false, 'datos del aviso: ' + JSON.stringify(a));
  check(__badge === '!', 'el icono debe mostrar «!»');

  // 2) El mismo intento otra vez: se agrupa (n = 2), no se duplica.
  await ask({ type: 'fetchCSS', url: 'http://192.168.1.1/otra.css' }, evil);
  await wait(60);
  check(__mem.alerts.length === 1 && __mem.alerts[0].n === 2, 'el mismo intento se agrupa: ' + JSON.stringify(__mem.alerts));

  // 3) Otros intentos: localhost, metadatos de nube, IP disfrazada y una imagen.
  for (const u of ['http://localhost:8080/x.css', 'http://169.254.169.254/latest/meta-data/', 'http://2130706433/x.css', 'http://[::1]/x.css']) {
    const x = await ask({ type: 'fetchCSS', url: u }, evil);
    check(x.ok === false, 'debe bloquear ' + u);
  }
  const img = await ask({ type: 'fetchImage', url: 'http://10.0.0.5/camara.jpg' }, evil);
  check(img.ok === false, 'debe bloquear la imagen interna');
  await wait(120);
  check(__mem.alerts.length === 6, 'deben quedar 6 avisos distintos (hay ' + __mem.alerts.length + ')');
  check(__mem.alerts.some(x => x.kind === 'fetchImage' && x.target === '10.0.0.5'), 'el aviso de la imagen interna');

  // 4) Lo que NO debe avisar: esquemas raros, credenciales, URL inválida y mensajes de otra extensión.
  const before = JSON.stringify(__mem.alerts);
  for (const u of ['ftp://example.com/a.css', 'file:///etc/hosts', 'https://u:p@example.com/a.css', 'no es una url']) {
    const x = await ask({ type: 'fetchCSS', url: u }, evil);
    check(x.ok === false, 'debe rechazar ' + u);
  }
  await wait(80);
  check(JSON.stringify(__mem.alerts) === before, 'los rechazos no sospechosos no generan avisos');
  const foreign = window.__handler({ type: 'fetchCSS', url: 'http://192.168.1.1/x.css' }, { id: 'otra-extension', url: evil.url }, () => {});
  await wait(60);
  check(foreign === false && JSON.stringify(__mem.alerts) === before, 'un mensaje que no viene de la extensión se ignora');

  // 5) Una intranet legítima (la propia página está en ese host) no es un intento sospechoso.
  const intra = await ask({ type: 'fetchCSS', url: 'http://intranet.local/estilos.css' }, { id: 'test-ext', url: 'http://intranet.local/inicio' });
  await wait(300);
  check(JSON.stringify(__mem.alerts) === before, 'la intranet del propio sitio no genera avisos');

  // 6) Marcar como visto apaga el «!»; hay un tope de avisos.
  const seen = __mem.alerts.map(x => Object.assign({}, x, { seen: true }));
  __mem.alerts = seen;
  __onChanged({ alerts: { newValue: seen } });
  check(__badge === '', 'al marcar todo como visto el «!» se apaga');
  for (let i = 0; i < 45; i++) await ask({ type: 'fetchCSS', url: `http://10.1.${i}.1/x.css` }, evil);
  await wait(250);
  check(__mem.alerts.length === 30, 'tope de 30 avisos (hay ' + __mem.alerts.length + ')');
  check(__badge === '!', 'los avisos nuevos vuelven a encender el «!»');

  print(fails === 0 ? 'TODO OK' : 'FALLOS: ' + fails);
})();
