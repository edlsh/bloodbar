#!/bin/bash
# Package only the portable QuickJS runtime, license notices and the trusted host.
set -euo pipefail
dest=${1:?output directory}
mkdir -p "$dest"
dest=$(cd "$dest" && pwd)
cd "$(dirname "$0")/../plugins"
# The CLI does not need npm once the package is built. No install scripts.
if [[ ${BLOODBAR_PLUGINS_READY:-} != 1 || ! -d node_modules/quickjs-emscripten-core ]]; then
    npm ci --ignore-scripts --no-audit --no-fund --no-progress
fi
cp host.mjs manifest.mjs answer.mjs calc.mjs svg.mjs guest.js "$dest/"
for name in quickjs-emscripten-core @jitl/quickjs-ffi-types @jitl/quickjs-singlefile-mjs-release-sync; do
    root=node_modules/$name
    mkdir -p "$dest/$root/dist"
    cp "$root/package.json" "$root/LICENSE" "$dest/$root/"
    cp "$root"/dist/*.mjs "$dest/$root/dist/"
done
