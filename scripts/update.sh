#!/usr/bin/env bash
# Brings Harbor's engine (Electron, with Chromium in it) up to date. Security fixes arrive this way.
# The version in use is kept until the new one is built and has passed a quick test. If anything fails, it comes back.
#
#   scripts/update.sh             update now; quit Harbor first
#   scripts/update.sh --check     say whether there is something newer, and change nothing
#   scripts/update.sh --after PID used by Harbor itself: wait until it has quit, update, and open it again
set -euo pipefail

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd -P)
readonly root
readonly electron=$root/node_modules/electron
# npm leaves folders alone that start with a dot.
readonly kept=$root/node_modules/.harbor-update
readonly state=${XDG_STATE_HOME:-$HOME/.local/state}/harbor
reopen=false

tell() {
  printf '%s\n' "$1"
  if $reopen && command -v notify-send >/dev/null; then notify-send -a Harbor -i harbor Harbor "$1" || true; fi
}

fail() {
  tell "$1"
  exit 1
}

open_again() {
  if $reopen; then setsid -f "$electron/dist/electron" "$root" >/dev/null 2>&1 </dev/null || true; fi
}

version_in_use() {
  node -p 'require(process.argv[1]).version' "$electron/package.json"
}

# Also finishes the job for an update that was cut off, by a power cut for example.
put_back() {
  [[ -f $kept/complete ]] || { rm -rf -- "$kept"; return 0; }
  cp -- "$kept/package.json" "$kept/package-lock.json" "$root/"
  if [[ -d $kept/electron ]]; then
    rm -rf -- "$electron"
    mv -- "$kept/electron" "$electron"
  fi
  rm -rf -- "$root/out"
  cp -a -- "$kept/out" "$root/out"
  rm -rf -- "$kept"
}

keep() {
  mkdir -p -- "$kept"
  cp -- "$root/package.json" "$root/package-lock.json" "$kept/"
  cp -a -- "$root/out" "$kept/out"
  touch -- "$kept/complete"
  mv -- "$electron" "$kept/electron"
}

replace() {
  npm install --save-dev --no-audit --no-fund "electron@$1" &&
    npx --no-install install-electron &&
    npm run build &&
    npx --no-install playwright test tests/e2e/shell.spec.ts tests/e2e/tabs.spec.ts
}

is_running() {
  pgrep -f -- "^$electron/dist/electron $root( |\$)" >/dev/null
}

cd -- "$root"
case ${1-} in
  '') ;;
  --check) ;;
  --after)
    [[ ${2-} =~ ^[0-9]+$ ]] || fail "--after needs a process id"
    reopen=true
    mkdir -p -- "$state"
    exec >"$state/update.log" 2>&1
    for ((i = 0; i < 300; i++)); do
      kill -0 "$2" 2>/dev/null || break
      sleep 0.2
    done
    ;;
  *) fail "Usage: $0 [--check]" ;;
esac

for tool in node npm npx; do
  command -v "$tool" >/dev/null || { open_again; fail "Harbor cannot update: $tool is not installed."; }
done

if [[ ${1-} != --check ]]; then
  exec 9>"$root/node_modules/.harbor-update.lock"
  flock -n 9 || fail "Harbor is already being updated."
  ! is_running || fail "Quit Harbor first, then run this again."
  put_back
fi

current=$(version_in_use)
latest=$(npm view electron@latest version) || { open_again; fail "Harbor could not look for updates. Are you online?"; }
[[ $latest =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || { open_again; fail "Harbor did not understand the answer about updates."; }

if [[ $current == "$latest" || $(printf '%s\n' "$current" "$latest" | sort -V | tail -n 1) == "$current" ]]; then
  tell "Harbor is up to date (Electron $current)."
  [[ ${1-} == --check ]] || open_again
  exit 0
fi
if [[ ${1-} == --check ]]; then
  echo "Electron $latest is available. Harbor uses $current."
  exit 0
fi

[[ -f $root/out/main/index.js ]] || fail "Harbor is not built yet. Run: npm run build"
tell "Updating Harbor. This takes a few minutes."
trap 'put_back; open_again; exit 1' INT TERM HUP
keep
# The lock is not for anything the update starts.
if replace "$latest" 9>&-; then
  rm -rf -- "$kept"
  tell "Harbor is up to date (Electron $latest)."
  open_again 9>&-
else
  put_back
  open_again 9>&-
  fail "The update did not work, so Harbor went back to the version you had."
fi
