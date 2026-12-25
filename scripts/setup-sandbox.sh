#!/usr/bin/env bash
# Lets this checkout's Electron use Chromium's sandbox on Ubuntu 24.04 and later.
#
#   scripts/setup-sandbox.sh            check, then install the AppArmor profile if it is needed
#   scripts/setup-sandbox.sh --print    print the profile and change nothing
#   scripts/setup-sandbox.sh --remove   unload and delete the profile
set -euo pipefail

readonly NAME=harbor-dev
readonly PROFILE=/etc/apparmor.d/$NAME
readonly RESTRICTION=/proc/sys/kernel/apparmor_restrict_unprivileged_userns

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd -P)
# AppArmor matches the real path of a program, not a symbolic link to it.
electron=$(realpath -m -- "$root/node_modules/electron/dist/electron")

fail() {
  printf '%s\n' "$1" >&2
  exit 1
}

as_root() {
  if ((EUID == 0)); then "$@"; else sudo -- "$@"; fi
}

# Escapes the characters that AppArmor would read as a pattern or as the end of the quoted path.
escape_path() {
  printf '%s' "$1" | sed 's/[][\\"?*{}^]/\\&/g'
}

print_profile() {
  cat <<EOF
# Allows everything, as if there were no profile. It exists so that this one
# program may create the user namespaces Chromium's sandbox is built on.
# Written by scripts/setup-sandbox.sh in the Harbor source folder.

abi <abi/4.0>,
include <tunables/global>

profile $NAME "$(escape_path "$electron")" flags=(unconfined) {
  userns,

  include if exists <local/$NAME>
}
EOF
}

restricted() {
  [[ -r $RESTRICTION && $(<"$RESTRICTION") == 1 ]]
}

install_profile() {
  if ! restricted; then
    echo "This system does not restrict Chromium's sandbox, so there is nothing to set up."
    return
  fi
  [[ -x $electron ]] || fail "Electron is not installed yet. Run: npm install && npx install-electron"

  local draft
  draft=$(mktemp)
  # shellcheck disable=SC2064 # The path has to be filled in now: the variable is gone when the trap runs.
  trap "rm -f -- $(printf '%q' "$draft")" EXIT
  print_profile >"$draft"

  if cmp -s -- "$draft" "$PROFILE"; then
    echo "Already set up for $electron"
    return
  fi

  echo "Ubuntu stops programs it does not know from creating the sandbox that Chromium needs, so Electron would exit at launch."
  echo "This adds $PROFILE, which lifts that for one program only: $electron"
  as_root install -m 0644 -o root -g root -- "$draft" "$PROFILE"
  if ! as_root apparmor_parser --replace -- "$PROFILE"; then
    as_root rm -f -- "$PROFILE"
    fail "AppArmor did not accept the profile, so it was taken out again."
  fi
  echo "Done. Undo it with: scripts/setup-sandbox.sh --remove"
}

remove_profile() {
  if [[ ! -e $PROFILE ]]; then
    echo "There is no $PROFILE to remove."
    return
  fi
  # Unloading fails when the profile is not loaded, which is where this is heading anyway.
  as_root apparmor_parser --remove -- "$PROFILE" || true
  as_root rm -f -- "$PROFILE"
  echo "Removed $PROFILE"
}

[[ $electron != *$'\n'* ]] || fail "The path of this folder contains a line break, which AppArmor cannot express."
(($# <= 1)) || fail "Usage: $0 [--print | --remove]"

case ${1-} in
  '') install_profile ;;
  --print) print_profile ;;
  --remove) remove_profile ;;
  *) fail "Usage: $0 [--print | --remove]" ;;
esac
