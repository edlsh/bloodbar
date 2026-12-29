#!/bin/bash
# Bootstrap the updater from the latest stable GitHub Release. No Blood compiler needed.
set -euo pipefail
umask 077
export PATH=/usr/bin:/bin:/usr/sbin:/sbin
cd "$(dirname "$0")/.."
worker="$PWD/tools/update.sh"
release="$PWD/tools/release.py"
target=/Applications/BloodBar.app
stage=$(mktemp -d /private/tmp/bloodbar-install.XXXXXXXX)
candidate="$stage/BloodBar.app"
cleanup() {
    if [[ ${swapped:-no} == yes ]]; then
        echo "Recovery copy: $candidate" >&2
    else
        rm -rf "$stage"
    fi
}
trap cleanup EXIT
cd "$stage"
/bin/bash "$worker" check
python3 -I "$release" asset manifest.json "$target" > selection
read -r version asset digest < selection
echo "Downloading BloodBar $version…"
/bin/bash "$worker" download "$asset"
/bin/bash "$worker" verify "$version" "$digest"
[[ $("$candidate/Contents/MacOS/BloodBar" --version) == "BloodBar $version" ]]
if ! /bin/bash "$worker" idle; then
    echo 'Close BloodBar Settings and finish any sign-in before updating.' >&2
    exit 1
fi
exchange() {
    python3 -I - "$target" "$candidate" <<'PY'
import ctypes, os, sys
# RENAME_SWAP: replace both entries or neither, even if interrupted.
rename = ctypes.CDLL(None, use_errno=True).renamex_np
if rename(os.fsencode(sys.argv[1]), os.fsencode(sys.argv[2]), 2):
    raise OSError(ctypes.get_errno(), os.strerror(ctypes.get_errno()))
PY
}
if [[ -d "$target" ]]; then
    swapped=yes
    exchange
else
    mv "$candidate" "$target"
fi
if ! /bin/bash "$worker" restart; then
    if [[ ${swapped:-no} == yes ]]; then
        exchange
        swapped=no
        open -g -n "$target"
        echo "The previous version was restored." >&2
    else
        mv "$target" "$candidate"
    fi
    exit 1
fi
if [[ ${swapped:-no} == yes ]]; then
    mv "$candidate" "$HOME/.Trash/BloodBar before $version $(date +%s)-$$.app"
    swapped=no
fi
echo "BloodBar $version is running."
