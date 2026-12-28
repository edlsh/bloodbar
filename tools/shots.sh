#!/bin/sh
# Draws the README's pictures with the app's own view code and invented figures. Opens no window.
set -eu
cd "$(dirname "$0")/.."
t=$(mktemp -d)
trap 'rm -rf "$t"' EXIT
node tools/samples.mjs "$t/home"
for name in Preview DeskPreview; do
  mkdir -p "build/$name.app/Contents/MacOS" "build/$name.app/Contents/Resources"
  rsync -a --delete assets/icons "build/$name.app/Contents/Resources/"
  id=$(echo "$name" | tr '[:upper:]' '[:lower:]')
  printf '<?xml version="1.0"?><plist version="1.0"><dict><key>CFBundleIdentifier</key><string>sh.edl.bloodbar.%s</string><key>CFBundleExecutable</key><string>preview</string><key>LSUIElement</key><true/></dict></plist>\n' "$id" > "build/$name.app/Contents/Info.plist"
done
cards=build/Preview.app/Contents/MacOS/preview
desk=build/DeskPreview.app/Contents/MacOS/preview
blood build preview.main -o "$cards" >/dev/null
blood build settings_preview.main -o "$desk" >/dev/null
card() { HISTORY="$t/home/history.json" "$cards" "$t/home/reports.json" "$t/$1.png" "$2" "$3" "${4:-5,5}" "$t/home/history.json" >/dev/null; }
card overview 1 dark
card codex 2 dark 200,410
THEME=color card claude 3 dark
card cloudflare 9 light 200,420
card spending spending light
card history history light 60,150
swift tools/shots.swift docs/images/menu.png "$t/overview.png" "$t/codex.png" "$t/claude.png"
swift tools/shots.swift docs/images/charts.png "$t/cloudflare.png" "$t/spending.png" "$t/history.png"
"$desk" "$t/home" pic factory@Work "$t/settings.png" dark 880 620 >/dev/null
swift tools/shots.swift docs/images/settings.png "$t/settings.png"
ls -la docs/images
