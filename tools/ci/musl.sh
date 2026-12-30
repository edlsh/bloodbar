#!/bin/bash
# Builds the static program for Alpine and other musl systems and packs it. Needs musl-tools. tools/ci/alpine.sh tries the result.
set -euo pipefail
cd "$(dirname "$0")/../.."
case $(uname -m) in
    x86_64) arch=x86_64; target=x86_64-unknown-linux-musl ;;
    aarch64) arch=arm64; target=aarch64-unknown-linux-musl ;;
    *) exit 1 ;;
esac
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT
app="$out/BloodBar"
mkdir -p "$app" "$out/empty" build
# package.blood names the libraries of the desktop keyring for every Linux build. A static program cannot have them, and
# linux/keyring.c does not use them here, so the linker gets empty ones.
for name in secret-1 glib-2.0 gobject-2.0; do ar rcs "$out/empty/lib$name.a"; done
LIBRARY_PATH="$out/empty" BLOOD_CPU=generic blood build --target "$target" -o "$app/bloodbar"
# A musl build that quietly used the other C library would only fail on the user's computer.
if readelf -lW "$app/bloodbar" | grep -q INTERP; then echo "The musl build is not static" >&2; exit 1; fi
cp linux/{desktop.py,install.sh} assets/icon.png THIRD_PARTY.md "$app/"
cp -R assets/icons "$app/"
mkdir "$app/omarchy"
cp linux/omarchy/{manifest.json,Panel.qml,Figures.js} "$app/omarchy/"
bash tools/plugins.sh "$app/plugins"
version=$(node tools/version.mjs)
test "$("$app/bloodbar" --version)" = "BloodBar $version"
archive="BloodBar-$version-linux-musl-$arch.tar.gz"
tar czf "build/$archive" -C "$out" BloodBar
(cd build && sha256sum "$archive" > "$archive.sha256")
echo "Built $archive"
