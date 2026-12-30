#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../.."
node --test tools/version.test.mjs tools/programs.test.mjs
node tools/generate.mjs --all
git diff --exit-code -- src/app/wiring_data.blood src/app/looks_data.blood src/providers/registry.blood
blood check
blood lint
tools/test.sh
tools/widget.sh test
tools/package.sh
build/Preview.app/Contents/MacOS/preview tools/samples.json tabs
build/Preview.app/Contents/MacOS/preview tools/samples.json fail 3
tools/check-logins.sh build/BloodBar.app/Contents/MacOS/BloodBar
python3 -I tools/check-agents.py build/BloodBar.app/Contents/MacOS/BloodBar
python3 -I tools/check-cli.py build/BloodBar.app/Contents/MacOS/BloodBar
python3 -I tools/check-plugins.py build/BloodBar.app/Contents/MacOS/BloodBar
tools/check-update.sh
tools/package.sh build/intel/BloodBar.app x86_64
build/intel/BloodBar.app/Contents/MacOS/BloodBar providers --json | jq -e 'any(.[]; .provider == "codex")'
temp=$(mktemp -d)
trap 'rm -rf "$temp"' EXIT
desk=build/DeskPreview.app/Contents
mkdir -p "$desk/MacOS" "$desk/Resources"
cp -R assets/icons "$desk/Resources/"
blood build settings_preview.main -o "$desk/MacOS/preview"
python3 -I tools/desk_home.py "$temp/home"
"$desk/MacOS/preview" "$temp/home" fill dark
"$desk/MacOS/preview" "$temp/home" drive 2>&1 | tee "$temp/controls"
awk '/^ok / {n++} /^FAIL/ {bad=1} END {exit (bad || n < 39)}' "$temp/controls"
git diff --exit-code -- package.lock
