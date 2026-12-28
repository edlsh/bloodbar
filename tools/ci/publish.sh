#!/bin/bash
# Create an annotated tag only after the final archive has passed Gatekeeper.
set -euo pipefail
[[ ${GITHUB_REF:-} == refs/heads/main && $(git rev-parse HEAD) == "${GITHUB_SHA:?}" ]]
[[ ${RELEASE_VERSION:?} == "$(node tools/version.mjs)" ]]
tag="v$RELEASE_VERSION"
repo="repos/${GITHUB_REPOSITORY:?}"
archive="BloodBar-$RELEASE_VERSION-macos-arm64.zip"
(cd build && shasum -a 256 -c "$archive.sha256")
temp=$(mktemp -d)
trap 'rm -rf "$temp"' EXIT
ditto -x -k "build/$archive" "$temp"
app="$temp/BloodBar.app"
tools/verify-app.sh "$app" "$RELEASE_VERSION"
[[ $("$app/Contents/MacOS/BloodBar" --version) == "BloodBar $RELEASE_VERSION" ]]
[[ $(gh api "$repo/commits/main" --jq .sha) == "$GITHUB_SHA" ]] || { echo "main moved. Refusing a stale deployment."; exit 1; }

# Never move a tag. A retry may finish publication for the same tagged commit only.
if ! git show-ref --verify --quiet "refs/tags/$tag"; then
    object=$(gh api --method POST "$repo/git/tags" -f tag="$tag" -f message="BloodBar $tag" \
        -f object="$GITHUB_SHA" -f type=commit --jq .sha)
    gh api --method POST "$repo/git/refs" -f ref="refs/tags/$tag" -f sha="$object" --silent
fi
[[ $(gh api "$repo/commits/$tag" --jq .sha) == "$GITHUB_SHA" ]]
gh release create "$tag" --verify-tag --title "BloodBar $tag" --generate-notes \
    --notes "Apple silicon · macOS 15 or later. Developer ID signed and notarized. Unzip and move BloodBar.app to Applications. Verify the ZIP with shasum -a 256 -c $archive.sha256." \
    "build/$archive" "build/$archive.sha256"
gh release view "$tag" --json isDraft,assets,url | jq -e --arg file "$archive" \
    'select((.isDraft | not) and ([.assets[].name] | contains([$file, ($file + ".sha256")]))) | .url'
