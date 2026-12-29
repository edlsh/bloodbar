#!/bin/bash
# Install the pinned compiler in this runner only. Cross-compile the Intel Mac build on Apple silicon.
set -euo pipefail
version=0.0.25
case "$(uname -sm)" in
    'Darwin arm64') target=macos-arm64; sha=d480f13c805a11a829297fd5dcc9cb0cef71fbcbbacae87725dd3edaabdbe566 ;;
    'Linux x86_64') target=linux-x86_64; sha=0c5e90877eda2a174500dbe02f37b35b0c5e771a7e60919b3eb42cb517fd7e84 ;;
    'Linux aarch64') target=linux-arm64; sha=68a0dd09f4386ee8a39c4120857e015fc94afa1830ca98341bb7a0fb294b2249 ;;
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
