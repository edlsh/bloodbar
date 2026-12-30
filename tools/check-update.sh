#!/bin/bash
# Test the packaged worker without a network connection, real identity or live installation.
set -euo pipefail
cd "$(dirname "$0")/.."
app="$PWD/build/BloodBar.app"
worker="$app/Contents/Resources/update.sh"
version=$(node tools/version.mjs)
python3 tools/release_test.py
python3 -I tools/check-restart.py
python3 -I tools/check-install.py
# A sign-in through the app or through the command's link holds an update back.
for name in "$app/Contents/MacOS/BloodBar login codex" 'bloodbar allow'; do
    (exec -a "$name" sleep 20) & busy=$!
    sleep 0.3
    code=0; /bin/bash "$worker" idle || code=$?
    kill "$busy"; wait "$busy" 2>/dev/null || true
    [[ $code == 23 ]] || { echo "Would interrupt: $name" >&2; exit 1; }
done
# The spending window holds an update back while open, and no longer after it closes.
(exec -a "$app/Contents/MacOS/BloodBar spending" sleep 20) & busy=$!
sleep 0.3
code=0; /bin/bash "$worker" idle || code=$?
[[ $code == 23 ]] || { echo "Would interrupt: spending" >&2; exit 1; }
kill "$busy"; wait "$busy" 2>/dev/null || true
sleep 0.3
code=0; /bin/bash "$worker" idle || code=$?
[[ $code == 0 ]] || { echo "Still held after the spending window closed: $code" >&2; exit 1; }
temp=$(mktemp -d)
trap 'rm -rf "$temp"' EXIT
# A build outside Applications never looks for updates by itself, also with the settings of a new install.
for args in 'update stage' 'update stage --with click'; do
    read -ra words <<< "$args"
    code=0; env -i HOME="$temp" PATH=/usr/bin:/bin "$app/Contents/MacOS/BloodBar" "${words[@]}" || code=$?
    [[ $code == 3 && ! -e $temp/.config/bloodbar/automatic-update.json ]] || { echo "A development build looked for updates: $code" >&2; exit 1; }
done
cd "$temp"
ditto -c -k --keepParent "$app" update.zip
hash=$(shasum -a 256 update.zip | cut -d' ' -f1)
if /bin/bash "$worker" verify "$version" "${hash//[0-9a-f]/0}" >check-log 2>&1; then
    echo 'Accepted a bad checksum' >&2; exit 1
fi
[[ ! -e BloodBar.app ]]
if /bin/bash "$worker" verify "$version" "$hash" >check-log 2>&1; then
    echo 'Accepted ad-hoc code' >&2; exit 1
fi
# Prove it reached the signature check, rather than failing to read the archive.
codesign --verify --strict BloodBar.app
grep -i 'requirement' check-log || { tail check-log; exit 1; }
echo 'Damaged archive and ad-hoc update refused.'
