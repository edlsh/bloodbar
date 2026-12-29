#!/bin/bash
# Validate the downloaded app before executing any of it. Pin our Developer ID team and bundle.
set -euo pipefail
app=${1:?path to BloodBar.app}
version=${2:?expected version}
# arm64 or x86_64. Without it, the app must run on this Mac's own processor.
arch=${3:-$(/bin/bash "$(dirname "$0")/update.sh" arch)}
[[ $arch == arm64 || $arch == x86_64 ]]
[[ $version =~ ^[0-9]+\.[0-9]+\.[0-9]+$ && -d "$app" && ! -L "$app" ]]
requirement='anchor apple generic and identifier "sh.edl.bloodbar" and certificate leaf[subject.OU] = "5Q4JNX7RE6" and certificate leaf[field.1.2.840.113635.100.6.1.13] exists'
codesign --verify --deep --strict -R="$requirement" "$app"
[[ $(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$app/Contents/Info.plist") == "$version" ]]
[[ $(/usr/libexec/PlistBuddy -c 'Print :CFBundleExecutable' "$app/Contents/Info.plist") == BloodBar ]]
lipo "$app/Contents/MacOS/BloodBar" -verify_arch "$arch"
xcrun stapler validate "$app"
spctl --assess --type execute --verbose=2 "$app"
