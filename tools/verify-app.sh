#!/bin/bash
# Validate the downloaded app before executing any of it. Pin our Developer ID team and bundle.
set -euo pipefail
app=${1:?path to BloodBar.app}
version=${2:?expected version}
[[ $version =~ ^[0-9]+\.[0-9]+\.[0-9]+$ && -d "$app" && ! -L "$app" ]]
requirement='anchor apple generic and identifier "sh.edl.bloodbar" and certificate leaf[subject.OU] = "5Q4JNX7RE6" and certificate leaf[field.1.2.840.113635.100.6.1.13] exists'
codesign --verify --deep --strict -R="$requirement" "$app"
[[ $(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$app/Contents/Info.plist") == "$version" ]]
[[ $(/usr/libexec/PlistBuddy -c 'Print :CFBundleExecutable' "$app/Contents/Info.plist") == BloodBar ]]
lipo -verify_arch arm64 "$app/Contents/MacOS/BloodBar"
xcrun stapler validate "$app"
spctl --assess --type execute --verbose=2 "$app"
