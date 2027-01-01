#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../.."

# Stage 0: fast deterministic checks and one-time plugin npm install before parallel lanes.
node tools/generate.mjs --all
git diff --exit-code -- src/app/licences_data.blood src/app/wiring_data.blood src/app/looks_data.blood src/app/check_names.blood src/providers/registry.blood
blood check
blood lint
mkdir -p build
(cd plugins && npm ci --ignore-scripts --no-audit --no-fund --no-progress)
export BLOODBAR_PLUGINS_READY=1

temp=$(mktemp -d)
logs="$temp/logs"
mkdir -p "$logs"
pids=()
names=()
cleanup() {
    local p
    for p in "${pids[@]:-}"; do
        [[ -n $p ]] && kill -TERM "$p" 2>/dev/null || true
    done
    rm -rf "$temp"
}
trap cleanup EXIT

start_lane() {
    local name=$1
    shift
    ("$@") >"$logs/$name.log" 2>&1 &
    pids+=("$!")
    names+=("$name")
}

wait_lanes() {
    local failed=0 i p name rc
    for i in "${!pids[@]}"; do
        p=${pids[i]}
        name=${names[i]}
        rc=0
        wait "$p" || rc=$?
        echo "=== $name (exit $rc) ==="
        cat "$logs/$name.log"
        if [[ $rc -ne 0 ]]; then
            failed=1
        fi
    done
    pids=()
    names=()
    return "$failed"
}

run_stop_test() {
    cc -Wall -Wextra -Werror -pthread native/stop_test.c -o build/stop_test
    build/stop_test
}

run_intel_package() {
    BLOODBAR_SKIP_MEMORY=1 tools/package.sh build/intel/BloodBar.app x86_64
    build/intel/BloodBar.app/Contents/MacOS/BloodBar providers --json | jq -e 'any(.[]; .provider == "codex")'
}

run_desk_build() {
    local desk=build/DeskPreview.app/Contents
    mkdir -p "$desk/MacOS" "$desk/Resources"
    cp -R assets/icons "$desk/Resources/"
    blood build settings_preview.main -o "$desk/MacOS/preview"
}

run_arm64_and_checks() {
    tools/package.sh

    local sub_pids=() sub_names=() sub_failed=0 i p name rc
    launch() {
        local n=$1
        shift
        ("$@") >"$logs/arm64-$n.log" 2>&1 &
        sub_pids+=("$!")
        sub_names+=("$n")
    }

    # Isolated copy of BloodBar.app so check-cli.py's lsof -d txt never sees sibling checks.
    mkdir -p "$temp/cli"
    cp -cR build/BloodBar.app "$temp/cli/BloodBar.app" 2>/dev/null || cp -R build/BloodBar.app "$temp/cli/BloodBar.app"

    launch cli python3 -I tools/check-cli.py "$temp/cli/BloodBar.app/Contents/MacOS/BloodBar"
    launch plugins python3 -I tools/check-plugins.py build/BloodBar.app/Contents/MacOS/BloodBar
    launch fast bash -euo pipefail -c '
        tools/check-logins.sh build/BloodBar.app/Contents/MacOS/BloodBar
        python3 -I tools/check-agents.py build/BloodBar.app/Contents/MacOS/BloodBar
        python3 -I tools/check-keychain.py build/BloodBar.app/Contents/MacOS/BloodBar
        python3 -I tools/check-details.py build/BloodBar.app/Contents/MacOS/BloodBar
        python3 -I tools/check-web.py build/BloodBar.app/Contents/MacOS/BloodBar
    '
    # Keep Preview.app GUI checks serialized so windows do not fight over focus.
    launch preview bash -euo pipefail -c '
        build/Preview.app/Contents/MacOS/preview tools/samples.json tabs
        build/Preview.app/Contents/MacOS/preview tools/samples.json look
        build/Preview.app/Contents/MacOS/preview tools/samples.json front
        build/Preview.app/Contents/MacOS/preview tools/samples.json fail 3
    '

    for i in "${!sub_pids[@]}"; do
        p=${sub_pids[i]}
        name=${sub_names[i]}
        rc=0
        wait "$p" || rc=$?
        echo "--- arm64:$name (exit $rc) ---"
        cat "$logs/arm64-$name.log"
        if [[ $rc -ne 0 ]]; then
            sub_failed=1
        fi
    done
    return "$sub_failed"
}

# Stage 1: run independent test/build lanes in parallel.
start_lane blood-test tools/test.sh
start_lane node-test node --test tools/version.test.mjs tools/programs.test.mjs tools/leftovers.test.mjs tools/clipboard.test.mjs tools/page.test.mjs tools/plugins.test.mjs tools/folders.test.mjs
start_lane stop-test run_stop_test
start_lane widget-test tools/widget.sh test
start_lane desk-build run_desk_build
start_lane intel-package run_intel_package
start_lane arm64-checks run_arm64_and_checks
wait_lanes

# Stage 2: checks that inspect live BloodBar processes or drive native Settings/Spending windows.
# check-update.sh uses pgrep for BloodBar login/allow/settings/spending, so it runs after Stage 1 and
# before DeskPreview spending-drive, in parallel with DeskPreview's non-BloodBar UI checks.
desk=build/DeskPreview.app/Contents
run_desk_settings() {
    python3 -I tools/desk_home.py "$temp/home"
    "$desk/MacOS/preview" "$temp/home" fill dark
    "$desk/MacOS/preview" "$temp/home" drive 2>&1 | tee "$temp/controls"
    awk '/^ok / {n++} /^FAIL/ {bad=1} END {exit (bad || n < 78)}' "$temp/controls"
    "$desk/MacOS/preview" "$temp/home" banner "$temp/banner.png" dark "Claude: Session is running low" "12% left." "Codex: Weekly will not last" "At this speed it runs out in 18h, 3d 6h before the reset." 2>&1 | tee "$temp/banner"
    awk '/^ok / {n++} /^FAIL/ {bad=1} END {exit (bad || n != 4)}' "$temp/banner"
}
start_lane update-check tools/check-update.sh
start_lane desk-settings run_desk_settings
wait_lanes

# GitHub-hosted Macs have full Xcode and also build the releases. Without Xcode, a widget cannot offer its choices.
if [[ ${REQUIRE_WIDGET_CHOICES:-} == 1 ]] || xcrun --find appintentsmetadataprocessor >/dev/null 2>&1; then
    for app in build/BloodBar.app build/intel/BloodBar.app; do tools/widget.sh choices "$app"; done
fi

node tools/samples.mjs "$temp/spending"
node tools/session_logs.mjs "$temp/spending"
"$desk/MacOS/preview" "$temp/spending" spending-drive build/BloodBar.app/Contents/MacOS/BloodBar 2>&1 | tee "$temp/window"
awk '/^ok / {n++} /^FAIL/ {bad=1} END {exit (bad || n < 11)}' "$temp/window"
git diff --exit-code -- package.lock
