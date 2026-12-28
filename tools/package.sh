#!/bin/sh
# Builds build/BloodBar.app. Ad-hoc signed for local use only.
set -eu
cd "$(dirname "$0")/.."
# Another name builds a copy next to the app in use.
app=${1:-build/BloodBar.app}
node tools/abi.mjs
sh tools/memory.sh
rm -rf "$app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
cp -R assets/icons "$app/Contents/Resources/"
cp assets/BloodBar.icns "$app/Contents/Resources/"
blood build -o "$app/Contents/MacOS/BloodBar"
cat > "$app/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>sh.edl.bloodbar</string>
<key>CFBundleName</key><string>BloodBar</string>
<key>CFBundleExecutable</key><string>BloodBar</string>
<key>CFBundleIconFile</key><string>BloodBar</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>0.4.0</string>
<key>CFBundleVersion</key><string>1</string>
<key>LSMinimumSystemVersion</key><string>15.0</string>
<key>LSUIElement</key><true/>
</dict></plist>
PLIST
codesign --force --sign - "$app"
codesign --verify --strict "$app"
echo "$app"
