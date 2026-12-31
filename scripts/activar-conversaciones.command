#!/bin/bash
# Instalación opcional para macOS. No abre ni procesa proyectos.
set -euo pipefail
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! command -v whisper-cli >/dev/null; then
  if ! command -v brew >/dev/null; then
    echo "Instala Homebrew desde https://brew.sh y vuelve a ejecutar este archivo."
    exit 1
  fi
  brew install whisper.cpp
fi
if ! command -v whisper-cli >/dev/null; then
  echo "No se encontró whisper-cli en la ruta de herramientas."
  exit 1
fi
directory="$HOME/.heirloom"
model="$directory/ggml-base.bin"
checksum=60ed5bc3dd14eea856493d334349b405782ddcaf0028d4b5df4088345fba2efe
function verify_model {
  test "$(shasum -a 256 "$1" | awk '{print $1}')" = "$checksum"
}
mkdir -p "$directory"
if test -e "$model"; then
  if ! verify_model "$model"; then
    echo "Ya existe otro modelo en $model. Se conserva sin cambios."
    exit 1
  fi
else
  download=$(mktemp "$directory/whisper.XXXXXXXX")
  trap 'rm -f "$download"' EXIT
  echo "Descargando el modelo multilingüe de Whisper (148 MB)…"
  curl --fail --location --proto '=https' --proto-redir '=https' --retry 2 \
    https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.bin -o "$download"
  if ! verify_model "$download"; then
    echo "El archivo descargado no coincide con el modelo esperado."
    exit 1
  fi
  mv "$download" "$model"
fi
echo "Listo. Reinicia Heirloom Studio y marca Interpretar conversaciones al crear un proyecto."
