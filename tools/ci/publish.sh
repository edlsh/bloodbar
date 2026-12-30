#!/bin/bash
# Create an annotated tag only after the final archive has passed Gatekeeper.
set -euo pipefail
[[ ${GITHUB_REF:-} == refs/heads/main && $(git rev-parse HEAD) == "${GITHUB_SHA:?}" ]]
[[ ${RELEASE_VERSION:?} == "$(node tools/version.mjs)" ]]
tag="v$RELEASE_VERSION"
repo="repos/${GITHUB_REPOSITORY:?}"
temp=$(mktemp -d)
trap 'rm -rf "$temp"' EXIT
files=()
check_archive() {
    local name=$1 path=$2
    [[ -f "$path/$name" && -f "$path/$name.sha256" ]]
    (cd "$path" && shasum -a 256 "$name" | cmp - "$name.sha256")
    files+=("$path/$name" "$path/$name.sha256")
}
for arch in arm64 x86_64; do
    archive="BloodBar-$RELEASE_VERSION-macos-$arch.zip"
    check_archive "$archive" build
    ditto -x -k "build/$archive" "$temp/$arch"
    app="$temp/$arch/BloodBar.app"
    tools/verify-app.sh "$app" "$RELEASE_VERSION" "$arch"
    tools/widget.sh verify "$app" "${APPLE_TEAM_ID:?}"
    [[ $("$app/Contents/MacOS/BloodBar" --version) == "BloodBar $RELEASE_VERSION" ]]
    check_archive "BloodBar-$RELEASE_VERSION-linux-$arch.tar.gz" "build/linux/bloodbar-linux-$arch"
    check_archive "BloodBar-$RELEASE_VERSION-linux-musl-$arch.tar.gz" "build/linux/bloodbar-linux-$arch"
done
[[ $(gh api "$repo/commits/main" --jq .sha) == "$GITHUB_SHA" ]] || { echo "main moved. Refusing a stale deployment."; exit 1; }

# Never move a tag. A retry may finish publication for the same tagged commit only.
if ! git show-ref --verify --quiet "refs/tags/$tag"; then
    object=$(gh api --method POST "$repo/git/tags" -f tag="$tag" -f message="BloodBar $tag" \
        -f object="$GITHUB_SHA" -f type=commit --jq .sha)
    gh api --method POST "$repo/git/refs" -f ref="refs/tags/$tag" -f sha="$object" --silent
fi
[[ $(gh api "$repo/commits/$tag" --jq .sha) == "$GITHUB_SHA" ]]
gh release create "$tag" --verify-tag --title "BloodBar $tag" --generate-notes \
    --notes "Apple silicon and Intel · macOS 14.4 or later. Developer ID signed and notarized. Unzip and move BloodBar.app to Applications. Linux: see docs/LINUX.md. Verify each download with the accompanying SHA-256 file." \
    "${files[@]}"
gh release view "$tag" --json isDraft,assets,url > "$temp/published.json"
for path in "${files[@]}"; do
    jq -e --arg name "${path##*/}" '(.isDraft | not) and any(.assets[]; .name == $name)' "$temp/published.json" >/dev/null
done
jq -r .url "$temp/published.json"
