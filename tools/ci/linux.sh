#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../.."
case $(uname -m) in
    x86_64) arch=x86_64 ;;
    aarch64) arch=arm64 ;;
    *) exit 1 ;;
esac
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT
mkdir -p "$out/BloodBar" build
app="$out/BloodBar"
export BLOOD_CPU=generic
blood build -o "$app/bloodbar"
cc -Wall -Wextra -Werror -pthread native/stop_test.c -o build/stop_test
build/stop_test
python3 -I tools/check-agents.py "$app/bloodbar"
python3 -I tools/check-cli.py "$app/bloodbar"
cp linux/{desktop.py,install.sh} assets/icon.png THIRD_PARTY.md "$app/"
cp -R assets/icons "$app/"
mkdir "$app/omarchy"
cp linux/omarchy/{manifest.json,Panel.qml,Figures.js} "$app/omarchy/"
bash tools/plugins.sh "$app/plugins"
python3 -I tools/check-plugins.py "$app/bloodbar"
version=$(node tools/version.mjs)
test "$("$app/bloodbar" --version)" = "BloodBar $version"
bash linux/omarchy/check.sh
home="$out/home with % and spaces"
mkdir -p "$home/runtime"
chmod 700 "$home/runtime"
env -i PATH=/usr/bin:/bin HOME="$home" XDG_RUNTIME_DIR="$home/runtime" NO_AT_BRIDGE=1 \
    dbus-run-session -- xvfb-run -a bash linux/check.sh "$app"
archive="BloodBar-$version-linux-$arch.tar.gz"
tar czf "build/$archive" -C "$out" BloodBar
(cd build && sha256sum "$archive" > "$archive.sha256")
