#!/bin/sh
# Build and smoke-test a development bundle. Only the signing job may turn it into a release.
set -eu
cd "$(dirname "$0")/.."
# Another name builds a copy next to the app in use.
app=${1:-build/BloodBar.app}
# It is deleted first.
case "$app" in *?.app) ;; *) echo "Not the name of an app: $app" >&2; exit 1 ;; esac
arch=${2:-$(uname -m)}
case "$arch" in
    arm64) target=macos-arm64 ;;
    x86_64) target=macos-x64 ;;
    *) echo "Unsupported architecture: $arch" >&2; exit 1 ;;
esac
export MACOSX_DEPLOYMENT_TARGET=14.4 BLOOD_CPU=generic
version=$(node tools/version.mjs)
build=$(git rev-list --count HEAD)
node tools/abi.mjs
[ "${BLOODBAR_SKIP_MEMORY:-}" = 1 ] || sh tools/memory.sh
rm -rf "$app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
cp -R assets/icons "$app/Contents/Resources/"
bash tools/plugins.sh "$app/Contents/Resources/plugins"
cp assets/BloodBar.icns tools/verify-app.sh tools/update.sh "$app/Contents/Resources/"
blood build --target "$target" -o "$app/Contents/MacOS/BloodBar"
# Xcode 16 consumes every argument after -verify_arch as an architecture.
lipo "$app/Contents/MacOS/BloodBar" -verify_arch "$arch"
vtool -show-build "$app/Contents/MacOS/BloodBar" | grep -Eq 'minos 14\.4(\.0)?$'
cat > "$app/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>sh.edl.bloodbar</string>
<key>CFBundleName</key><string>BloodBar</string>
<key>CFBundleExecutable</key><string>BloodBar</string>
<key>CFBundleIconFile</key><string>BloodBar</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>$version</string>
<key>CFBundleVersion</key><string>$build</string>
<key>LSMinimumSystemVersion</key><string>$MACOSX_DEPLOYMENT_TARGET</string>
<key>LSUIElement</key><true/>
<key>BloodBarBuilt</key><string>$(date -u +%Y-%m-%d)</string>
</dict></plist>
PLIST
plutil -lint "$app/Contents/Info.plist" >/dev/null
tools/widget.sh build "$app" "$arch" "$version" "$build"
codesign --force --sign - "$app"
codesign --verify --strict "$app"
test "$("$app/Contents/MacOS/BloodBar" --version)" = "BloodBar $version"
echo "$app"
