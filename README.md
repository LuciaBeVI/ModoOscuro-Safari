# Modo Oscuro Inteligente (extensión de Safari)

Oscurece las páginas web **mapeando cada color** (no invirtiendo la pantalla) y **se activa solo cuando el Mac está en modo oscuro**.

> Hecha con ayuda de Claude Code (Anthropic). Revisa el código antes de instalarla.

## Cómo decide
| Ajuste | Qué hace |
|---|---|
| **Automático** (por defecto) | Oscurece solo si el Mac está en modo oscuro (`prefers-color-scheme: dark`); cambia al instante si cambias el modo del Mac. |
| **Siempre** / **Nunca** | Ignora el modo del Mac. |
| **Por sitio** | «Siempre oscuro aquí» o «Nunca oscuro aquí», por dominio, desde el popup. |
| **Oscuridad** | Nivel del fondo (de gris suave a casi negro). |
| **Imágenes** | Atenuar imágenes y videos; invertir logos oscuros sobre transparente y diagramas de líneas sobre blanco. |

Si una página **ya es oscura**, no se toca.

## Cómo oscurece
1. Reescribe las hojas de estilo de la página en una hoja de «sobrescrituras» con **los mismos selectores**, así `:hover`, `:focus`, media queries y animaciones siguen funcionando.
2. Convierte los colores a **OKLCH** con un mapeo distinto para fondos (los colores de marca conservan vida), textos y bordes. El tono se conserva y el contraste se comprueba (`tests/color-test.js`).
3. Cubre `var(--x)` (con resguardo y alfa en variable), degradados, `@import`, `@media`, `@supports`, `@layer`, `@keyframes`, CSS anidado, estilos en línea, SVG, Shadow DOM abierto, iframes y contenido dinámico.
4. Las hojas de otros orígenes se leen con el script de fondo, que no tiene la restricción CORS de la página.
5. Una pasada con los **estilos calculados** corrige lo que se escape: contraste mínimo del texto, fondos y degradados aún claros, íconos SVG negros.
6. Texto sobre una **imagen de fondo**: se conserva el color original del autor.

## Seguridad y privacidad
- Sin `eval`, `innerHTML` ni código remoto; las páginas no pueden cargar ni hablar con la extensión (sin `web_accessible_resources`).
- Permisos: `storage` y acceso a todos los sitios (necesario para oscurecerlos). No guarda historial ni envía datos; los ajustes viven en `storage.local`.
- El script de fondo **solo** descarga CSS e imágenes que la propia página ya pide, sin cookies ni referer, con tiempo límite y tope de tamaño, y comprobando el tipo de contenido (`text/css` o `image/*`).
- **No se conecta a redes privadas o locales por encargo de una página** (localhost, 10/8, 172.16/12, 192.168/16, 169.254/16, IPv6 local, nombres `.local`, IPs disfrazadas…), ni sigue redirecciones hacia ellas: así una página maliciosa no puede usar la extensión para explorar tu red (`extension/netguard.js`, probado en `tests/netguard-test.js`).
- Limitación: un nombre público que resuelva a una IP privada (DNS rebinding) no se puede detectar desde JavaScript.
- **Avisos de intentos bloqueados:** si una página intenta que la extensión llegue a tu red local (también por redirección), se bloquea, se anota (hasta 30, agrupados) y el icono muestra un **«!» rojo**; el popup lista la página, el destino, cuántas veces y cuándo, con un botón para no usar la extensión en ese sitio. Un esquema raro o una URL inválida se rechazan sin aviso.
- Al compilar para Safari conviene firmar con tu Apple ID y quitar el permiso de depuración `get-task-allow` (app y extensión van con sandbox y runtime reforzado).

## Límites conocidos
- No cambia el contenido de `<canvas>`, videos ni imágenes con fondo propio (solo las atenúa).
- Shadow DOM cerrado y algunos iframes de otro origen no se pueden tocar.
- Un texto sobre un fondo con imagen y un velo semitransparente depende del color del velo.
- Probada en Chromium con páginas de prueba, Bootstrap 5, Wikipedia y Hacker News; en Safari puede haber diferencias.

## Pruebas
```bash
JSC=/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc
$JSC extension/color.js tests/color-test.js        # color y contraste
python3 -m http.server 8765 --bind 127.0.0.1        # y abre en un navegador:
#   tests/pages/netguard.html   (control de red; debe decir TODO OK)
#   tests/pages/alerts.html     (ataque simulado y avisos; tarda ~15 s y debe decir TODO OK)
#   tests/pages/claro.html?mode=on, bootstrap.html, oscura.html
```

## Compilar para Safari
Necesita Xcode (licencia aceptada y componentes instalados).
```bash
./build-safari.sh
```
Abre la app generada una vez y activa la extensión en Safari > Ajustes > Extensiones (permite todos los sitios). Con firma ad-hoc hay que activar Desarrollo > «Permitir extensiones sin firmar» cada vez que se reinicia Safari; con tu Apple ID en Xcode la firma es estable.
