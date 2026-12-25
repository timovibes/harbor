#!/usr/bin/env bash
# Puts Harbor in your apps menu, so that you can search for it and keep it in the dock. Changes nothing outside your
# home folder, and does not make Harbor the default browser.
#
#   scripts/install-launcher.sh            add it, or bring it up to date
#   scripts/install-launcher.sh --print    print the menu entry and change nothing
#   scripts/install-launcher.sh --remove   take it away again
set -euo pipefail

# The window belongs to this entry because of "desktopName" in package.json, so the names have to match.
readonly NAME=harbor

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd -P)
electron=$root/node_modules/electron/dist/electron
data=${XDG_DATA_HOME:-$HOME/.local/share}
entry=$data/applications/$NAME.desktop
icon=$data/icons/hicolor/scalable/apps/$NAME.svg

fail() {
  printf '%s\n' "$1" >&2
  exit 1
}

# An argument of Exec is quoted once for the command line and once more as a value in the file.
quote_argument() {
  printf '"%s"' "$(printf '%s' "$1" | sed -e 's/[\\"`$]/\\&/g' -e 's/\\/\\\\/g')"
}

print_entry() {
  cat <<EOF
[Desktop Entry]
Type=Application
Version=1.0
Name=Harbor
GenericName=Web Browser
Comment=Browse the web
Exec=$(quote_argument "$electron") $(quote_argument "$root") %U
Icon=$NAME
Terminal=false
StartupNotify=true
StartupWMClass=$NAME
Categories=Network;WebBrowser;
Keywords=internet;web;browser;
EOF
}

# The menu notices most changes by itself. These only make sure of it.
refresh() {
  if [[ -d $data/applications ]] && command -v update-desktop-database >/dev/null; then
    update-desktop-database -q "$data/applications" || true
  fi
  if [[ -d $data/icons/hicolor ]]; then touch -- "$data/icons/hicolor"; fi
}

install_entry() {
  [[ -x $electron ]] || fail "Electron is not installed yet. Run: npm install && npx install-electron"
  [[ -f $root/out/main/index.js ]] || fail "Harbor is not built yet. Run: npm run build"
  local text
  text=$(print_entry)
  install -D -m 0644 -- "$root/resources/icon.svg" "$icon"
  mkdir -p -- "$data/applications"
  printf '%s\n' "$text" >"$entry"
  refresh
  echo "Harbor is in your apps menu. Undo it with: scripts/install-launcher.sh --remove"
}

remove_entry() {
  rm -f -- "$entry" "$icon"
  refresh
  echo "Harbor is no longer in your apps menu."
}

[[ $root != *$'\n'* ]] || fail "The path of this folder contains a line break, which a menu entry cannot express."
[[ $root != *%* ]] || fail "The path of this folder contains a % sign, which GNOME cannot start programs from."
(($# <= 1)) || fail "Usage: $0 [--print | --remove]"

case ${1-} in
  '') install_entry ;;
  --print) print_entry ;;
  --remove) remove_entry ;;
  *) fail "Usage: $0 [--print | --remove]" ;;
esac
