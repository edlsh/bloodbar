#!/bin/sh
# Builds BloodBar, puts it in /Applications and starts it. The version before it goes to the Trash.
set -eu
cd "$(dirname "$0")/.."
sh tools/package.sh build/New.app >/dev/null
target=/Applications/BloodBar.app
# A compiler running under Rosetta would build for the wrong processor.
arch=$(/bin/bash tools/update.sh arch)
lipo build/New.app/Contents/MacOS/BloodBar -verify_arch "$arch" || { echo "The build is not for $arch." >&2; exit 1; }
# Never kill an editor with pending changes or let an older window handle the new app's settings.
if ! /bin/bash tools/update.sh idle; then
    echo "Close BloodBar Settings and finish any sign-in, then run tools/install.sh again." >&2
    exit 1
fi
pkill -f "^$target/Contents/MacOS/BloodBar$" || true
if [ -e "$target" ]; then mv "$target" "$HOME/.Trash/BloodBar $(date +%Y-%m-%d\ %H.%M.%S).app"; fi
mv build/New.app "$target"
mkdir -p "$HOME/.local/bin"
link="$HOME/.local/bin/bloodbar"
if [ ! -e "$link" ] || [ -L "$link" ]; then ln -sfn "$target/Contents/MacOS/BloodBar" "$link"; fi
# A new instance: an open settings window counts as the app, and macOS would bring that forward instead.
open -g -n "$target"
sleep 1
pgrep -f "^$target/Contents/MacOS/BloodBar$" >/dev/null || { echo "BloodBar did not start." >&2; exit 1; }
echo "$target"
