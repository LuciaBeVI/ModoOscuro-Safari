#!/bin/bash
# Convierte la extensión en un proyecto de Safari y la compila. Requiere Xcode con la licencia aceptada:
#   sudo xcodebuild -license accept
set -euo pipefail
cd "$(dirname "$0")"

OUT="build-safari"
rm -rf "$OUT"
mkdir -p "$OUT"

xcrun safari-web-extension-converter extension \
  --project-location "$OUT" \
  --app-name "Modo Oscuro" \
  --bundle-identifier com.modooscuro.app \
  --macos-only --no-open --no-prompt --copy-resources

PROJECT=$(find "$OUT" -name "*.xcodeproj" -maxdepth 3 | head -1)
echo "Proyecto: $PROJECT"

# El convertidor pone a la app un identificador distinto del de la extensión (que debe empezar por el de la app).
for f in "$PROJECT"/project.*; do
  [ -f "$f" ] && sed -i '' 's/com\.modooscuro\.Modo-Oscuro/com.modooscuro.app/g' "$f"
done

# Firma ad-hoc («Sign to Run Locally»). Para que Safari la cargue sin «Permitir extensiones sin firmar»,
# abre el proyecto en Xcode y elige tu equipo personal en Signing & Capabilities.
xcodebuild -project "$PROJECT" -scheme "Modo Oscuro" -configuration Release \
  -derivedDataPath "$OUT/DerivedData" \
  CODE_SIGN_IDENTITY="-" CODE_SIGNING_ALLOWED=YES build

APP=$(find "$OUT/DerivedData" -name "Modo Oscuro.app" -maxdepth 6 | head -1)

# Xcode registra en el sistema la copia de compilación y Safari la muestra como una segunda extensión:
# se quita ese registro (la copia que vale es la de /Applications).
LSR=/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister
pluginkit -r "$APP/Contents/PlugIns/Modo Oscuro Extension.appex" 2>/dev/null || true
"$LSR" -u "$APP" 2>/dev/null || true
echo "Listo: $APP  (cópiala a /Applications y ábrela una vez)"
