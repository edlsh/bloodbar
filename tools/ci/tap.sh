#!/bin/bash
# Point the public Homebrew tap at a release that is already published. Safe to run again.
set -euo pipefail
umask 077
version=${RELEASE_VERSION:?}
repo="repos/${GITHUB_REPOSITORY:?}"
tap=${GITHUB_REPOSITORY%/*}/homebrew-tap
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
# A late retry must not take people back to an older version.
latest=$(gh api "$repo/releases/latest" --jq .tag_name)
[[ $latest == "v$version" ]] || { echo "The latest release is $latest, not v$version. Leaving the tap alone."; exit 0; }
gh api "$repo/releases/tags/v$version" | jq '{arch: "arm64", release: .}' > "$work/manifest.json"
python3 -I tools/release.py cask "$work/manifest.json" > "$work/bloodbar.rb"

# This key can write to the tap and to nothing else.
printf '%s\n' "${TAP_DEPLOY_KEY:?}" > "$work/key"
gh api meta --jq '.ssh_keys[] | "github.com " + .' > "$work/known_hosts"
export GIT_SSH_COMMAND="ssh -F /dev/null -i $work/key -o IdentitiesOnly=yes -o IdentityAgent=none -o StrictHostKeyChecking=yes -o UserKnownHostsFile=$work/known_hosts"
git clone --quiet --depth 1 "git@github.com:$tap.git" "$work/tap"
mkdir -p "$work/tap/Casks"
install -m 644 "$work/bloodbar.rb" "$work/tap/Casks/bloodbar.rb"
cd "$work/tap"
git add Casks/bloodbar.rb
if git diff --cached --quiet; then echo "The tap already has BloodBar $version."; exit 0; fi
git -c user.name='github-actions[bot]' -c user.email='41898282+github-actions[bot]@users.noreply.github.com' \
    -c commit.gpgsign=false commit --quiet -m "BloodBar $version"
git push --quiet origin HEAD:main
echo "The tap now has BloodBar $version."
