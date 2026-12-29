#!/bin/bash
# Install the pinned compiler in this runner only. Cross-compile the Intel Mac build on Apple silicon.
set -euo pipefail
version=0.0.26
case "$(uname -sm)" in
    'Darwin arm64') target=macos-arm64; sha=d057a989731a975d68da322a5cee546b72dff5a0553ae9a7df0bf3cdbe2bf028 ;;
    'Linux x86_64') target=linux-x86_64; sha=48d8559540831112ae35d5699db990eec5176566eee8e3ac29505fd34e62c1e6 ;;
    'Linux aarch64') target=linux-arm64; sha=5dfb7513c951b806aa32caf6c2bfedefd07e509571634624f5f27062ad219870 ;;
    *) exit 1 ;;
esac
dir=$(mktemp -d "${RUNNER_TEMP:?}/blood.XXXXXXXX")
archive="$dir/blood.tar.gz"
curl -fsSL --retry 3 --max-time 180 --proto '=https' --proto-redir '=https' \
    "https://github.com/anomalyco/blood/releases/download/v$version/blood-$version-$target.tar.gz" -o "$archive"
printf '%s  %s\n' "$sha" "$archive" | shasum -a 256 -c -
tar xzf "$archive" -C "$dir"
export PATH="$dir:$PATH"
echo "$dir" >> "${GITHUB_PATH:?}"
blood --version
blood pkg fetch
git diff --exit-code -- package.lock
