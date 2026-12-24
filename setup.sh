#!/bin/sh
# Installs what the lessons need. Safe to run again. Everything stays in this folder, except uv (the installer), which goes to ~/.local/bin.
set -u
cd "$(dirname "$0")" || exit 1

say() { printf '\n%s\n%s\n' "$1" "$2"; }

find_uv() {
  for c in "$(command -v uv 2>/dev/null)" "$HOME/.local/bin/uv" "$HOME/.cargo/bin/uv" /opt/homebrew/bin/uv; do
    [ -n "$c" ] && [ -x "$c" ] && { echo "$c"; return; }
  done
}

UV=$(find_uv)
if [ -z "$UV" ]; then
  say "Instalando uv, que trae Python..." "Installing uv, which brings Python..."
  curl -LsSf https://astral.sh/uv/install.sh | env UV_NO_MODIFY_PATH=1 sh || {
    say "No pude bajar uv. Fijate si hay internet y probá de nuevo." "Could not download uv. Check the internet and try again."
    exit 1
  }
  UV=$(find_uv)
fi
[ -n "$UV" ] || { say "No encuentro uv después de instalarlo." "Cannot find uv after installing it."; exit 1; }

say "Preparando el programa..." "Preparing the program..."
"$UV" sync --frozen --no-dev || {
  say "Algo falló al instalar. Copiá lo que dice arriba y pasáselo a Claude." "Something failed while installing. Copy the message above and give it to Claude."
  exit 1
}
say "Listo. Para jugar: ./start.sh" "Done. To play: ./start.sh"
