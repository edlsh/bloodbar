#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../.."
case $(uname -m) in
    x86_64) arch=x86_64 ;;
    aarch64) arch=arm64 ;;
    *) exit 1 ;;
esac

# Non-interactive shells set SIGINT/SIGQUIT to SIG_IGN for background (&) jobs; restore
# SIG_DFL before exec so signal tests (check-cli.py, stop_test) work identically in parallel.
with_default_signals() {
    python3 -I -c 'import os, signal, sys
signal.signal(signal.SIGINT, signal.SIG_DFL)
signal.signal(signal.SIGQUIT, signal.SIG_DFL)
os.execvp(sys.argv[1], sys.argv[1:])' "$@"
}

out=$(mktemp -d)
logs="$out/logs"
mkdir -p "$out/BloodBar" "$logs" build
pids=()
names=()
cleanup() {
    local p
    for p in "${pids[@]:-}"; do
        [[ -n $p ]] && kill -TERM "$p" 2>/dev/null || true
    done
    rm -rf "$out"
}
trap cleanup EXIT
app="$out/BloodBar"
export BLOOD_CPU=generic
blood build -o "$app/bloodbar"
cp linux/{desktop.py,install.sh} assets/icon.png THIRD_PARTY.md "$app/"
cp -R assets/icons "$app/"
mkdir "$app/omarchy"
cp linux/omarchy/{manifest.json,Panel.qml,Figures.js} "$app/omarchy/"
bash tools/plugins.sh "$app/plugins"
version=$(node tools/version.mjs)
test "$("$app/bloodbar" --version)" = "BloodBar $version"

# Copy the bundle for check-cli.py so its /proc/*/exe check only sees its own processes.
cp -a "$out/BloodBar" "$out/BloodBar-cli"

start_lane() {
    local name=$1
    shift
    with_default_signals "$@" >"$logs/$name.log" 2>&1 &
    pids+=("$!")
    names+=("$name")
}

start_lane cli python3 -I tools/check-cli.py "$out/BloodBar-cli/bloodbar"
start_lane plugins python3 -I tools/check-plugins.py "$app/bloodbar"
start_lane stop-and-agents bash -euo pipefail -c '
    cc -Wall -Wextra -Werror -pthread native/stop_test.c -o build/stop_test
    build/stop_test
    python3 -I tools/check-agents.py "$1"
' _ "$app/bloodbar"
start_lane desktop bash -euo pipefail -c '
    bash linux/omarchy/check.sh
    home="$1/home with % and spaces"
    mkdir -p "$home/runtime"
    chmod 700 "$home/runtime"
    env -i PATH=/usr/bin:/bin HOME="$home" XDG_RUNTIME_DIR="$home/runtime" NO_AT_BRIDGE=1 \
        dbus-run-session -- xvfb-run -a bash linux/check.sh "$2"
' _ "$out" "$app"

failed=0
for i in "${!pids[@]}"; do
    rc=0
    wait "${pids[i]}" || rc=$?
    echo "=== linux:${names[i]} (exit $rc) ==="
    cat "$logs/${names[i]}.log"
    if [[ $rc -ne 0 ]]; then
        failed=1
    fi
done
pids=()
names=()
[[ $failed -eq 0 ]]

archive="BloodBar-$version-linux-$arch.tar.gz"
tar czf "build/$archive" -C "$out" BloodBar
(cd build && sha256sum "$archive" > "$archive.sha256")
