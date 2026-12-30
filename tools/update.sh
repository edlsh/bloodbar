#!/bin/bash
# Invoked by Settings using /bin/bash. No tokens in arguments or URLs.
set -euo pipefail
umask 077
export PATH=/usr/bin:/bin:/usr/sbin:/sbin
repo=edlsh/bloodbar
app=/Applications/BloodBar.app
# The Mac's own processor, also when this runs under Rosetta. Names of release files use the same words.
if [[ $(sysctl -n hw.optional.arm64 2>/dev/null) == 1 ]]; then arch=arm64; else arch=x86_64; fi
menus() {
    # -a includes the menu that launched the automatic updater.
    pgrep -a -U "$UID" -f "^${app//./\\.}/Contents/MacOS/BloodBar( menu)?$"
}
menu_parent() {
    # A CLI symlink can be argv[0]. Only accept the actual parent of the
    # update worker, matching this user's menu command, never an arbitrary PID.
    [[ $1 =~ ^[1-9][0-9]{0,9}$ ]] || return 1
    local parent
    parent=$(ps -o ppid= -p "$PPID" | tr -d ' ')
    [[ $parent = "$1" ]] || return 1
    pgrep -a -U "$UID" -f "(^${app//./\\.}/Contents/MacOS/BloodBar$|(^|/)(bloodbar|BloodBar) menu$)" | grep -Fx "$1" >/dev/null
}
case "$1" in
    arch) echo "$arch" ;;
    check|download)
        # Moving the app takes write access to it and to its folder. Without that, the download would be for nothing.
        if [[ $1 = download && ! ( -w ${app%/*} && ( ! -e $app || -w $app ) ) ]]; then
            echo 'BloodBar needs write access to Applications.' >&2
            exit 27
        fi
        # Releases are public: no sign-in, and nothing that macOS does not have. -q: without the user's own ~/.curlrc.
        fetch() {
            /usr/bin/curl -q --fail --silent --show-error --location --proto '=https' --proto-redir '=https' --connect-timeout 15 "$@"
        }
        if [[ $1 = check ]]; then
            ulimit -f 1024
            # Without a sign-in GitHub answers 60 times an hour per network address, and then refuses.
            status=$(fetch --header 'Accept: application/vnd.github+json' --output release.json --write-out '%{http_code}' \
                "https://api.github.com/repos/$repo/releases/latest") || case $status in 403|429) exit 20 ;; *) exit 21 ;; esac
            { printf '{"arch":"%s","release":' "$arch"; cat release.json; echo '}'; } > manifest.json
        else
            # Verification needs stapler and lipo. Without the tools, macOS would open its install dialog.
            xcode-select -p >/dev/null 2>&1 || exit 26
            [[ $2 =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]
            ulimit -f 131072
            # curl's own exit codes mean something else here.
            fetch --output update.zip "https://github.com/$repo/releases/download/v$2/BloodBar-$2-macos-$arch.zip" || exit 21
        fi
        ;;
    verify)
        [[ $2 =~ ^[0-9]+\.[0-9]+\.[0-9]+$ && $3 =~ ^[0-9a-f]{64}$ ]]
        printf '%s  update.zip\n' "$3" | shasum -a 256 -c -
        # Reject links, unexpected roots and traversal before extraction.
        zipinfo -1 update.zip | awk '!/^BloodBar[.]app\// || /(^|\/)\.\.(\/|$)/ || /\\/ {exit 1}'
        zipinfo -l update.zip | awk '/^l/ {exit 1}'
        ditto -x -k update.zip .
        /bin/bash "$(dirname "$0")/verify-app.sh" "$PWD/BloodBar.app" "$2" "$arch"
        # Never replace a working app with one that this macOS cannot open.
        needs=$(/usr/libexec/PlistBuddy -c 'Print :LSMinimumSystemVersion' BloodBar.app/Contents/Info.plist)
        [[ $(printf '%s\n' "$needs" "$(sw_vers -productVersion)" | sort -V | head -1) == "$needs" ]] || exit 24
        ;;
    idle)
        # Settings, a sign-in or a Keychain request may hold unsaved work. The command can also run through a link.
        if pgrep -f '(^|/)(BloodBar|bloodbar) (settings|spending|login|allow)( |$)' >/dev/null; then exit 23; fi
        # With a version: that one must still be installed. Homebrew or another updater may have replaced it.
        if [[ -n ${3:-} ]]; then menu_parent "$3" || exit 23; fi
        [[ -z ${2:-} || $(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$app/Contents/Info.plist") == "$2" ]] || exit 25
        ;;
    recheck)
        /bin/bash "$(dirname "$0")/verify-app.sh" "$PWD/BloodBar.app" "$2" "$arch"
        needs=$(/usr/libexec/PlistBuddy -c 'Print :LSMinimumSystemVersion' BloodBar.app/Contents/Info.plist)
        [[ $(printf '%s\n' "$needs" "$(sw_vers -productVersion)" | sort -V | head -1) == "$needs" ]] || exit 24
        ;;
    restart)
        # The caller already verified, then atomically exchanged the apps. Only stop this user's old menu.
        if [[ -n ${2:-} ]]; then
            menu_parent "$2" || exit 22
            kill -TERM "$2" || exit 22
        else
            for pid in $(menus || true); do kill -TERM "$pid" || true; done
        fi
        for ((i=0; i<50; i++)); do
            if [[ -n ${2:-} ]]; then
                kill -0 "$2" 2>/dev/null || break
            else
                menus >/dev/null || break
            fi
            sleep 0.1
        done
        if [[ -n ${2:-} ]] && kill -0 "$2" 2>/dev/null; then exit 22; fi
        ! menus >/dev/null || exit 22
        open -g -n "$app"
        sleep 2
        menus >/dev/null
        ;;
    *) exit 64 ;;
esac
