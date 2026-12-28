#!/bin/bash
# Install a verified Apple silicon toolchain in the current runner only.
set -euo pipefail
[[ $(uname -sm) == 'Darwin arm64' ]]
version=0.0.25
sha=d480f13c805a11a829297fd5dcc9cb0cef71fbcbbacae87725dd3edaabdbe566
dir=$(mktemp -d "${RUNNER_TEMP:?}/blood.XXXXXXXX")
archive="$dir/blood.tar.gz"
curl -fsSL --retry 3 --max-time 180 --proto '=https' --proto-redir '=https' \
    "https://github.com/anomalyco/blood/releases/download/v$version/blood-$version-macos-arm64.tar.gz" -o "$archive"
printf '%s  %s\n' "$sha" "$archive" | shasum -a 256 -c -
tar xzf "$archive" -C "$dir"
export PATH="$dir:$PATH"
echo "$dir" >> "${GITHUB_PATH:?}"
blood --version
blood pkg fetch
git diff --exit-code -- package.lock
