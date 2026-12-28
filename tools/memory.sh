#!/bin/sh
# Fails when an open menu piles up memory: 500 moves of the pointer over a full card must stay under 30 MB.
# They took 621 MB when the drawing had no autorelease pool of its own.
set -eu
cd "$(dirname "$0")/.."
app=build/Preview.app/Contents
mkdir -p "$app/MacOS"
blood build preview.main -o "$app/MacOS/preview" >/dev/null
peak=$(/usr/bin/time -l "$app/MacOS/preview" tools/samples.json sweep 500 2>&1 | awk '/peak memory/{print int($1 / 1048576)}')
echo "500 moves: $peak MB at most"
[ "$peak" -gt 0 ] && [ "$peak" -lt 30 ]
