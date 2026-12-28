#!/bin/sh
# Fails when an open menu needs much memory: 300 moves of the pointer over a full card must stay under 45 MB. The card is in a
# real window behind the wallpaper. They took 352 MB when macOS drew the card itself: it loads its shaders for that.
# Without an autorelease pool of its own the drawing piled up to 621 MB.
set -eu
cd "$(dirname "$0")/.."
app=build/Preview.app/Contents
mkdir -p "$app/MacOS"
blood build preview.main -o "$app/MacOS/preview" >/dev/null
peak=$(/usr/bin/time -l "$app/MacOS/preview" tools/samples.json window 300 no keep 2>&1 | awk '/peak memory/{print int($1 / 1048576)}')
echo "300 moves: $peak MB at most"
[ "$peak" -gt 0 ] && [ "$peak" -lt 45 ]
