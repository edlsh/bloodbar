#!/bin/bash
# Manage the local Tart macOS VM self-hosted GitHub Actions runner (`bloodbar-ci`).
set -euo pipefail
vm=${BLOODBAR_TART_VM:-bloodbar-ci}
label="sh.edl.bloodbar-tart-runner"
plist="$HOME/Library/LaunchAgents/$label.plist"
key="$HOME/.ssh/bloodbar_tart_ci"
uid=$(id -u)

usage() {
    echo "usage: $0 {status|start|stop|restart|ssh|logs}" >&2
    exit 2
}

cmd=${1:-status}
shift || true

case "$cmd" in
    status)
        tart list | awk -v vm="$vm" 'NR==1 || $2==vm'
        if ip=$(tart ip "$vm" 2>/dev/null); then
            echo "vm ip: $ip"
        fi
        if command -v gh >/dev/null 2>&1; then
            gh api repos/edlsh/bloodbar/actions/runners \
                --jq '.runners[] | select(.name=="mac-studio-tart") | "github runner: \(.name) status=\(.status) busy=\(.busy) labels=\(.labels | map(.name) | join(","))"' 2>/dev/null || true
        fi
        ;;
    start)
        if [[ -f $plist ]]; then
            launchctl bootstrap "gui/$uid" "$plist" 2>/dev/null || launchctl kickstart -k "gui/$uid/$label"
        else
            exec tart run "$vm" --no-graphics
        fi
        ;;
    stop)
        if [[ -f $plist ]]; then
            launchctl bootout "gui/$uid/$label" 2>/dev/null || true
        fi
        tart stop "$vm" 2>/dev/null || true
        ;;
    restart)
        "$0" stop
        sleep 2
        "$0" start
        ;;
    ssh)
        ip=$(tart ip "$vm" --wait 30)
        exec ssh -i "$key" -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null "admin@$ip" "$@"
        ;;
    logs)
        tail -n 80 "$HOME/Library/Logs/bloodbar-tart-runner.log" "$HOME/Library/Logs/bloodbar-tart-runner.err" 2>/dev/null || true
        ;;
    *)
        usage
        ;;
esac
