#!/bin/bash
# Invoked by Settings using /bin/bash. No tokens in arguments or URLs.
set -euo pipefail
umask 077
export PATH=/usr/bin:/bin:/usr/sbin:/sbin
export GH_PROMPT_DISABLED=1 GH_NO_UPDATE_NOTIFIER=1 GH_HOST=github.com GH_PAGER=cat
repo=edlsh/bloodbar
case "$1" in
    check|download)
        gh=/opt/homebrew/bin/gh
        [[ -x "$gh" ]] || gh=/usr/local/bin/gh
        [[ -x "$gh" ]] || exit 20
        if [[ $1 = check ]]; then
            "$gh" api --hostname github.com "repos/$repo/releases/latest" \
                --jq '{tag:.tag_name,draft:.draft,preview:.prerelease,assets:[.assets[] | {name,size,digest,id}]}' > manifest.json || exit 21
        else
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
        /bin/bash "$(dirname "$0")/verify-app.sh" "$PWD/BloodBar.app" "$2"
        ;;
    recheck)
        /bin/bash "$(dirname "$0")/verify-app.sh" "$PWD/BloodBar.app" "$2"
        ;;
    restart)
        # The caller already verified, then atomically exchanged the apps. Only stop the old menu.
        app=/Applications/BloodBar.app
        menu="^$app/Contents/MacOS/BloodBar$"
        pkill -f "$menu" || true
        for ((i=0; i<50; i++)); do
            pgrep -f "$menu" >/dev/null || break
            sleep 0.1
        done
        ! pgrep -f "$menu" >/dev/null || exit 22
        open -g -n "$app"
        sleep 2
        pgrep -f "$menu" >/dev/null
        ;;
    *) exit 64 ;;
esac
