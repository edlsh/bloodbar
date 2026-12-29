#!/bin/bash
# Invoked by Settings using /bin/bash. No tokens in arguments or URLs.
set -euo pipefail
umask 077
export PATH=/usr/bin:/bin:/usr/sbin:/sbin
export GH_PROMPT_DISABLED=1 GH_NO_UPDATE_NOTIFIER=1 GH_HOST=github.com GH_PAGER=cat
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
        gh=/opt/homebrew/bin/gh
        [[ -x "$gh" ]] || gh=/usr/local/bin/gh
        [[ -x "$gh" ]] || exit 20
        if [[ $1 = check ]]; then
            "$gh" api --hostname github.com "repos/$repo/releases/latest" \
                --jq '{arch:"'"$arch"'",tag:.tag_name,draft:.draft,preview:.prerelease,assets:[.assets[] | {name,size,digest,id}]}' > manifest.json || exit 21
        else
            # Verification needs stapler and lipo. Without the tools, macOS would open its install dialog.
            xcode-select -p >/dev/null 2>&1 || exit 26
            [[ $2 =~ ^[1-9][0-9]{0,17}$ ]]
            ulimit -f 131072
            # Binary assets may contain terminal escape bytes; the only output is this private file.
            set -- --hostname github.com -H 'Accept: application/octet-stream' "repos/$repo/releases/assets/$2"
            if grep -q -- --allow-escape-sequences < <("$gh" api --help); then set -- --allow-escape-sequences "$@"; fi
            exec "$gh" api "$@" > update.zip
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
        if pgrep -f '(^|/)(BloodBar|bloodbar) (settings|login|allow)( |$)' >/dev/null; then exit 23; fi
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
