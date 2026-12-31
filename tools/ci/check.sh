#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../.."
node --test tools/version.test.mjs tools/programs.test.mjs tools/leftovers.test.mjs tools/clipboard.test.mjs tools/page.test.mjs tools/plugins.test.mjs tools/folders.test.mjs
node tools/generate.mjs --all
git diff --exit-code -- src/app/licences_data.blood src/app/wiring_data.blood src/app/looks_data.blood src/app/check_names.blood src/providers/registry.blood
blood check
blood lint
mkdir -p build
cc -Wall -Wextra -Werror -pthread native/stop_test.c -o build/stop_test
build/stop_test
tools/test.sh
tools/widget.sh test
tools/package.sh
build/Preview.app/Contents/MacOS/preview tools/samples.json tabs
build/Preview.app/Contents/MacOS/preview tools/samples.json look
build/Preview.app/Contents/MacOS/preview tools/samples.json front
build/Preview.app/Contents/MacOS/preview tools/samples.json fail 3
tools/check-logins.sh build/BloodBar.app/Contents/MacOS/BloodBar
python3 -I tools/check-agents.py build/BloodBar.app/Contents/MacOS/BloodBar
python3 -I tools/check-cli.py build/BloodBar.app/Contents/MacOS/BloodBar
python3 -I tools/check-keychain.py build/BloodBar.app/Contents/MacOS/BloodBar
python3 -I tools/check-plugins.py build/BloodBar.app/Contents/MacOS/BloodBar
python3 -I tools/check-details.py build/BloodBar.app/Contents/MacOS/BloodBar
python3 -I tools/check-web.py build/BloodBar.app/Contents/MacOS/BloodBar
tools/check-update.sh
tools/package.sh build/intel/BloodBar.app x86_64
# GitHub's Macs have Xcode and also build the releases. Without it, a widget cannot offer its choices.
if [[ ${GITHUB_ACTIONS:-} == true ]]; then for app in build/BloodBar.app build/intel/BloodBar.app; do tools/widget.sh choices "$app"; done; fi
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
awk '/^ok / {n++} /^FAIL/ {bad=1} END {exit (bad || n < 78)}' "$temp/controls"
"$desk/MacOS/preview" "$temp/home" banner "$temp/banner.png" dark "Claude: Session is running low" "12% left." "Codex: Weekly will not last" "At this speed it runs out in 18h, 3d 6h before the reset." 2>&1 | tee "$temp/banner"
awk '/^ok / {n++} /^FAIL/ {bad=1} END {exit (bad || n != 4)}' "$temp/banner"
node tools/samples.mjs "$temp/spending"
node tools/session_logs.mjs "$temp/spending"
"$desk/MacOS/preview" "$temp/spending" spending-drive build/BloodBar.app/Contents/MacOS/BloodBar 2>&1 | tee "$temp/window"
awk '/^ok / {n++} /^FAIL/ {bad=1} END {exit (bad || n < 11)}' "$temp/window"
git diff --exit-code -- package.lock
