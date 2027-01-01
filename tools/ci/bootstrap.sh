#!/bin/bash
# Install the pinned compiler in this runner only. Cross-compile the Intel Mac build on Apple silicon.
set -euo pipefail
version=0.0.30
case "$(uname -sm)" in
    'Darwin arm64') target=macos-arm64; sha=302e8fa1c7cdf15822870f8c4577eb7fd1f4796f06beedba6f545f2ac55007ed ;;
    'Linux x86_64') target=linux-x86_64; sha=634709a5df3dcea0b6922ad6d48c426cfe92987f1457c4a13e678ab4915cf1ab ;;
    'Linux aarch64') target=linux-arm64; sha=db755c912a1de54152ba1cb7bebcc0cf7266356416df4f29e650df3bae96a387 ;;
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
