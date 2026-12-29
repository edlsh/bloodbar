#!/bin/bash
# Installs the signed private release with Homebrew: the app and the bloodbar command.
#   tools/homebrew.sh          installs it, or lets Homebrew take over the app that is already there
#   tools/homebrew.sh cask     only prints the cask, for a private tap
# GitHub CLI holds the sign-in. No token goes into a file, an address or an argument.
set -euo pipefail
umask 022
export PATH=/usr/bin:/bin:/usr/sbin:/sbin
cd "$(dirname "$0")"
tools=$PWD
target=/Applications/BloodBar.app
name=edlsh/bloodbar/bloodbar
stop() { echo "$1" >&2; exit 1; }
work=$(mktemp -d /private/tmp/bloodbar-brew.XXXXXXXX)
trap 'rm -rf "$work"' EXIT
cd "$work"
/bin/bash "$tools/update.sh" check || stop 'Install GitHub CLI and sign in: brew install gh && gh auth login'
python3 -I "$tools/release.py" cask manifest.json > bloodbar.rb
case "${1:-install}" in
    cask) cat bloodbar.rb; exit ;;
    install) ;;
    *) stop 'Usage: tools/homebrew.sh [install|cask]' ;;
esac
brew=/opt/homebrew/bin/brew
[[ -x $brew ]] || brew=/usr/local/bin/brew
[[ -x $brew ]] || stop 'Install Homebrew first: https://brew.sh'
version=$(sed -n 's/^  version "\(.*\)"$/\1/p' bloodbar.rb)
options=()
if "$brew" list --cask bloodbar >/dev/null 2>&1; then
    stop 'Homebrew already has BloodBar. Use BloodBar → More → Check for Updates… to update it.'
fi
if [[ -e $target || -L $target ]]; then
    installed=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$target/Contents/Info.plist")
    # Homebrew keeps the app that is there, so it has to be the same signed release.
    [[ $installed == "$version" ]] || stop "Update BloodBar $installed to $version in Settings first, then run this again."
    /bin/bash "$tools/verify-app.sh" "$target" "$version" || stop 'The installed app is not a signed release. Move it to the Trash first.'
    options=(--adopt)
fi
tap=$("$brew" --repository edlsh/bloodbar)
[[ ! -e $tap/.git ]] || stop "This Mac has the private tap. Use: brew install --cask $name"
mkdir -p "$tap/Casks"
cp bloodbar.rb "$tap/Casks/bloodbar.rb"
# Older versions of Homebrew have no trust list. Trust this one cask, not the tap.
if "$brew" trust --help >/dev/null 2>&1; then "$brew" trust --cask "$name"; fi
"$brew" install --cask ${options[@]+"${options[@]}"} "$name"
/bin/bash "$tools/verify-app.sh" "$target" "$version"
pgrep -U "$UID" -f "^$target/Contents/MacOS/BloodBar$" >/dev/null || open -g -n "$target"
echo "BloodBar $version is installed. Homebrew manages it."
