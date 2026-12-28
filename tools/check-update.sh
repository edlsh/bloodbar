#!/bin/bash
# Test the packaged worker without a network connection, real identity or live installation.
set -euo pipefail
cd "$(dirname "$0")/.."
app="$PWD/build/BloodBar.app"
worker="$app/Contents/Resources/update.sh"
version=$(node tools/version.mjs)
temp=$(mktemp -d)
trap 'rm -rf "$temp"' EXIT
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
