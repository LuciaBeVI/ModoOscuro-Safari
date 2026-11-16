// Pruebas de color.js. Se ejecutan con: jsc extension/color.js tests/color-test.js
const C = CalColor;
let fails = 0;
function check(ok, msg) { if (!ok) { fails++; print('  FALLA: ' + msg); } }
const hex = c => '#' + [c.r, c.g, c.b].map(v => Math.round(v).toString(16).padStart(2, '0')).join('');

// 1) Fondos: el blanco queda en un gris oscuro y los oscuros se respetan.
const bgWhite = C.transform(C.parse('#ffffff'), 'bg');
print('blanco → ' + hex(bgWhite));
check(C.toOKLCH(bgWhite).L > 0.19 && C.toOKLCH(bgWhite).L < 0.25, 'el blanco debe quedar ≈ L 0.22');
const bgBlack = C.transform(C.parse('#000'), 'bg');
check(C.toOKLCH(bgBlack).L < 0.05, 'el negro se mantiene negro');
const bgNavy = C.transform(C.parse('#343a40'), 'bg');
check(Math.abs(C.toOKLCH(bgNavy).L - C.toOKLCH(C.parse('#343a40')).L) < 0.06, 'un fondo oscuro casi no cambia');

// 2) Orden: más claro en origen → más claro en destino (sin inversiones raras entre tonos).
let prev = -1, mono = true;
for (let v = 0; v <= 255; v += 15) {
  const L = C.toOKLCH(C.transform({ r: v, g: v, b: v, a: 1 }, 'bg')).L;
  if (v > 135 && L > prev + 1e-9 && prev >= 0) mono = false;   // por encima del punto medio, más claro de origen = más oscuro de destino
  prev = L;
}
check(mono, 'el mapeo de fondos claros debe ser monótono');

// 3) Contraste de pares texto/fondo típicos (Bootstrap, enlaces, alertas…).
const pairs = [
  ['#000000', '#ffffff'], ['#333333', '#ffffff'], ['#666666', '#ffffff'], ['#212529', '#ffffff'],
  ['#0366d6', '#ffffff'], ['#1a0dab', '#ffffff'], ['#660099', '#ffffff'], ['#cc0000', '#ffffff'],
  ['#6c757d', '#ffffff'], ['#d63384', '#f8f9fa'], ['#000000', '#e9ecef'],
  ['#ffffff', '#0366d6'], ['#ffffff', '#28a745'], ['#ffffff', '#007bff'], ['#ffffff', '#343a40'],
  ['#212529', '#ffc107'], ['#856404', '#fff3cd'], ['#721c24', '#f8d7da'],
  ['#155724', '#d4edda'], ['#0c5460', '#d1ecf1'], ['#004085', '#cce5ff'], ['#383d41', '#e2e3e5']
];
let worst = 99;
pairs.forEach(([f, b]) => {
  const before = C.contrast(C.parse(f), C.parse(b));
  const nf = C.transform(C.parse(f), 'fg'), nb = C.transform(C.parse(b), 'bg');
  const after = C.contrast(nf, nb);
  worst = Math.min(worst, after);
  const need = Math.min(before, 4.5);
  print(`  ${f} sobre ${b}: ${before.toFixed(1)} → ${after.toFixed(1)}   (${hex(nf)} sobre ${hex(nb)})`);
  check(after >= need - 0.05, `contraste perdido en ${f} sobre ${b}`);
});
print('peor contraste después: ' + worst.toFixed(2));

// 4) El tono se conserva (enlace azul sigue azul, rojo sigue rojo).
const hue = c => C.toOKLCH(c).h * 180 / Math.PI;
const dh = (a, b) => Math.abs(((hue(a) - hue(b) + 540) % 360) - 180);
['#0366d6', '#cc0000', '#28a745'].forEach(col => {
  const o = C.parse(col), t = C.transform(o, 'fg');
  check(dh(o, t) < 8, 'tono cambiado en ' + col + ' (' + dh(o, t).toFixed(1) + '°)');
});

// 5) Valores CSS completos.
const T = (v, k) => C.transformValue(v, k || 'bg');
const gradient = T('linear-gradient(90deg, #fff 0%, rgba(0,0,0,0.5) 100%)');
print('degradado → ' + gradient);
check(!/#fff/.test(gradient) && /linear-gradient\(90deg, rgb\(/.test(gradient) && /\/ 0\.5\)/.test(gradient), 'degradado mal transformado');
const withUrl = T('url("a.png?c=#fff") no-repeat #fff');
print('url + color → ' + withUrl);
check(withUrl.startsWith('url("a.png?c=#fff") no-repeat rgb('), 'no debe tocar la url');
const withVar = T('var(--bs-body-bg)');
print('var → ' + withVar);
check(withVar === 'var(--cal-bg--bs-body-bg,var(--bs-body-bg))', 'var() sin variante correcta');
const varFallback = T('var(--x, #fff)');
print('var con respaldo → ' + varFallback);
check(/^var\(--cal-bg--x,var\(--x,rgb\(/.test(varFallback), 'var() con respaldo mal transformada');
const tw = T('rgb(255 255 255 / var(--tw-bg-opacity))');
print('tailwind → ' + tw);
check(/^rgb\(\d+ \d+ \d+ \/ var\(--tw-bg-opacity\)\)$/.test(tw) && tw !== 'rgb(255 255 255 / var(--tw-bg-opacity))', 'alfa en variable');
check(T('1px solid #ddd', 'bd') !== '1px solid #ddd' && T('1px solid #ddd', 'bd').startsWith('1px solid rgb('), 'borde');
check(T('transparent') === 'transparent' && T('currentcolor') === 'currentcolor' && T('inherit') === 'inherit', 'palabras clave intactas');
check(T('white') !== 'white', 'nombre de color');
check(C.transformValue('0 0 0 1px rgba(0,0,0,.1)', 'sh') === '0 0 0 1px rgba(0,0,0,.1)', 'sombras oscuras sin cambios');
check(C.transformValue('0 0 0 1px #ddd', 'sh') !== '0 0 0 1px #ddd', 'sombras claras sí cambian');
check(C.parse('hsl(210 100% 50%)') && Math.round(C.parse('hsl(210 100% 50%)').b) === 255, 'hsl');
check(C.parse('#fff8') && Math.abs(C.parse('#fff8').a - 0.533) < 0.01, 'hex con alfa');

// 6) ensureContrast
const fixed = C.ensureContrast(C.parse('#555'), C.parse('#1a1a1a'), 4.5);
check(C.contrast(fixed, C.parse('#1a1a1a')) >= 4.5, 'ensureContrast sobre fondo oscuro');
const fixed2 = C.ensureContrast(C.parse('#ddd'), C.parse('#fff'), 4.5);
check(C.contrast(fixed2, C.parse('#fff')) >= 4.5, 'ensureContrast sobre fondo claro');

print(fails === 0 ? 'TODO OK' : 'FALLOS: ' + fails);
if (fails) throw new Error('pruebas fallidas');
