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
card() { HISTORY="$t/home/history.json" "$cards" "$t/home/reports.json" "$t/$1.png" "$2" "$3" "${4:-0,-9}" "$t/home/history.json" >/dev/null; }
card overview 1 dark
card codex 2 dark 200,275
THEME=color card claude 3 dark
VIEW='{"panel":true}' card history 3 light
VIEW='{"panel":true}' card spending 1 light
card droid 5 light
swift tools/art.swift row docs/images/menu.png "$t/overview.png" "$t/codex.png" "$t/claude.png"
swift tools/art.swift row docs/images/charts.png "$t/droid.png" "$t/history.png" "$t/spending.png"
"$desk" "$t/home" pic factory@Work "$t/settings.png" dark 880 620 >/dev/null
swift tools/art.swift row docs/images/settings.png "$t/settings.png"
card one 1 dark
card two 2 dark
card three 3 dark
VIEW='{"panel":true}' card four 3 dark
VIEW='{"panel":true}' card five 1 dark
swift tools/art.swift tour docs/images/tour.png "$t/one.png" "$t/two.png" "$t/three.png" "$t/four.png" "$t/five.png"
levels="100 74 50 25 9 0"
node -e 'const now = Date.now(); console.log(JSON.stringify(process.argv.slice(1).map((n) => ({ provider: "codex", at: now, usage: { primary: { usedPercent: 100 - n, resetsAt: now + 9e6 } } }))))' $levels > "$t/levels.json"
"$cards" "$t/levels.json" "$t/levels.png" 0 >/dev/null
swift tools/art.swift drops docs/images/drops.png "$t/levels.png" $levels
swift tools/art.swift wall docs/images/providers.png
swift tools/art.swift bars docs/images/performance.png docs/benchmarks.json
tools/widget.sh preview "$t/widget"
cp "$t/widget/widget.png" docs/images/widget.png
ls -la docs/images
