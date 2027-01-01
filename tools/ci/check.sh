#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../.."

lane=all
shard=
while [[ $# -gt 0 ]]; do
    case $1 in
        --lane)
            [[ $# -ge 2 ]] || { echo "usage: $0 [--lane all|tests|tools|blood-tests|app|intel|tools-intel] [--shard I/N]" >&2; exit 2; }
            lane=$2
            shift 2
            ;;
        --lane=*)
            lane=${1#--lane=}
            shift
            ;;
        --shard)
            [[ $# -ge 2 ]] || { echo "usage: $0 [--lane ...] [--shard I/N]" >&2; exit 2; }
            shard=$2
            shift 2
            ;;
        --shard=*)
            shard=${1#--shard=}
            shift
            ;;
        *)
            echo "usage: $0 [--lane all|tests|tools|blood-tests|app|intel|tools-intel] [--shard I/N]" >&2
            exit 2
            ;;
    esac
done

case $lane in
    all|tests|tools|blood-tests|app|intel|tools-intel) ;;
    *) echo "unknown lane: $lane" >&2; exit 2 ;;
esac

if [[ -n $shard ]]; then
    if [[ ! $shard =~ ^([1-9][0-9]*)/([1-9][0-9]*)$ ]] || (( BASH_REMATCH[1] > BASH_REMATCH[2] )); then
        echo "invalid shard: $shard (expected I/N with 1 <= I <= N)" >&2
        exit 2
    fi
fi

# Place Blood's cache outside $HOME by default on macOS so tools/test.sh's Seatbelt sandbox
# can open Blood's shared object and verdict caches without traversing the denied $HOME folder.
if [[ -z ${BLOOD_CACHE_DIR:-} && -w /Users/Shared ]]; then
    export BLOOD_CACHE_DIR="/Users/Shared/blood-cache-$(id -u)"
    mkdir -p "$BLOOD_CACHE_DIR"
    chmod 700 "$BLOOD_CACHE_DIR"
fi

# Non-interactive shells set SIGINT/SIGQUIT to SIG_IGN for background (&) jobs, and POSIX
# forbids `trap - INT` from undoing that. Restore SIG_DFL before exec so signal tests pass.
with_default_signals() {
    python3 -I -c 'import os, signal, sys
signal.signal(signal.SIGINT, signal.SIG_DFL)
signal.signal(signal.SIGQUIT, signal.SIG_DFL)
os.execvp(sys.argv[1], sys.argv[1:])' "$@"
}

mkdir -p build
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

ensure_plugins_ready() {
    if [[ ${BLOODBAR_PLUGINS_READY:-0} != 1 ]]; then
        (cd plugins && npm ci --ignore-scripts --no-audit --no-fund --no-progress)
        export BLOODBAR_PLUGINS_READY=1
    fi
}

run_static_checks() {
    node tools/generate.mjs --all
    git diff --exit-code -- src/app/licences_data.blood src/app/wiring_data.blood src/app/looks_data.blood src/app/check_names.blood src/providers/registry.blood
    blood check
    blood lint
}

run_stop_test() {
    cc -Wall -Wextra -Werror -pthread native/stop_test.c -o build/stop_test
    with_default_signals build/stop_test
}

run_blood_tests() {
    if [[ -z $shard ]]; then
        with_default_signals tools/test.sh
        return
    fi
    local idx=${shard%/*} total=${shard#*/}
    local all_files=() selected=() i
    while IFS= read -r f; do
        all_files+=("$f")
    done < <(git grep -l '^test ' src/ | sort)
    for i in "${!all_files[@]}"; do
        if (( i % total == idx - 1 )); then
            selected+=("${all_files[$i]}")
        fi
    done
    echo "blood-test shard $idx/$total: ${#selected[@]} of ${#all_files[@]} test files"
    BLOOD_TEST_ALL_REACHING=1 with_default_signals tools/test.sh "${selected[@]}"
}

run_intel_package() {
    local intel_home
    intel_home=$(mktemp -d)
    BLOODBAR_SKIP_MEMORY=1 tools/package.sh build/intel/BloodBar.app x86_64
    HOME="$intel_home" build/intel/BloodBar.app/Contents/MacOS/BloodBar providers --json | jq -e 'any(.[]; .provider == "codex")'
    rm -rf "$intel_home"
}

run_desk_build() {
    local desk=build/DeskPreview.app/Contents
    mkdir -p "$desk/MacOS" "$desk/Resources"
    cp -R assets/icons "$desk/Resources/"
    blood build settings_preview.main -o "$desk/MacOS/preview"
}

run_arm64_and_checks() {
    start_lane desk-build run_desk_build
    start_lane arm64-package tools/package.sh
    wait_lanes

    local sub_pids=() sub_names=() sub_failed=0 i p name rc
    launch() {
        local n=$1
        shift
        with_default_signals "$@" >"$logs/arm64-$n.log" 2>&1 &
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
    # Keep all macOS focus/frontmost-app UI checks serialized in one sub-lane (Preview.app then
    # DeskPreview.app) while running concurrently with check-cli.py and check-plugins.py.
    (
        set -euo pipefail
        build/Preview.app/Contents/MacOS/preview tools/samples.json tabs
        build/Preview.app/Contents/MacOS/preview tools/samples.json look
        build/Preview.app/Contents/MacOS/preview tools/samples.json front
        build/Preview.app/Contents/MacOS/preview tools/samples.json fail 3
        run_desk_settings
        run_spending_drive
    ) >"$logs/arm64-ui.log" 2>&1 &
    sub_pids+=("$!")
    sub_names+=("ui")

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

run_desk_settings() {
    local desk=build/DeskPreview.app/Contents
    python3 -I tools/desk_home.py "$temp/home"
    "$desk/MacOS/preview" "$temp/home" fill dark
    "$desk/MacOS/preview" "$temp/home" drive 2>&1 | tee "$temp/controls"
    awk '/^ok / {n++} /^FAIL/ {bad=1} END {exit (bad || n < 78)}' "$temp/controls"
    "$desk/MacOS/preview" "$temp/home" banner "$temp/banner.png" dark "Claude: Session is running low" "12% left." "Codex: Weekly will not last" "At this speed it runs out in 18h, 3d 6h before the reset." 2>&1 | tee "$temp/banner"
    awk '/^ok / {n++} /^FAIL/ {bad=1} END {exit (bad || n != 4)}' "$temp/banner"
}

check_widget_choices() {
    # GitHub-hosted Macs have full Xcode and also build the releases. Without Xcode, a widget cannot offer its choices.
    if [[ ${REQUIRE_WIDGET_CHOICES:-} == 1 ]] || xcrun --find appintentsmetadataprocessor >/dev/null 2>&1; then
        local app
        for app in "$@"; do
            tools/widget.sh choices "$app"
        done
    else
        echo "widget choices: skipped (Xcode appintentsmetadataprocessor not installed; enforced on GitHub-hosted macOS and releases)"
    fi
}

run_spending_drive() {
    local desk=build/DeskPreview.app/Contents
    node tools/samples.mjs "$temp/spending"
    node tools/session_logs.mjs "$temp/spending"
    "$desk/MacOS/preview" "$temp/spending" spending-drive build/BloodBar.app/Contents/MacOS/BloodBar 2>&1 | tee "$temp/window"
    awk '/^ok / {n++} /^FAIL/ {bad=1} END {exit (bad || n < 11)}' "$temp/window"
}

case $lane in
    tools)
        run_static_checks
        start_lane node-test with_default_signals node --test tools/version.test.mjs tools/programs.test.mjs tools/leftovers.test.mjs tools/clipboard.test.mjs tools/page.test.mjs tools/plugins.test.mjs tools/folders.test.mjs
        start_lane stop-test run_stop_test
        start_lane widget-test with_default_signals tools/widget.sh test
        wait_lanes
        ;;
    blood-tests)
        echo "=== blood-test ==="
        run_blood_tests
        ;;
    tests)
        run_static_checks
        # Run timing-sensitive suites (stop_test, node tests spawning tools/test.sh) before
        # blood test saturates all cores and spawns its internal test workers.
        start_lane node-test with_default_signals node --test tools/version.test.mjs tools/programs.test.mjs tools/leftovers.test.mjs tools/clipboard.test.mjs tools/page.test.mjs tools/plugins.test.mjs tools/folders.test.mjs
        start_lane stop-test run_stop_test
        start_lane widget-test with_default_signals tools/widget.sh test
        wait_lanes
        echo "=== blood-test ==="
        run_blood_tests
        ;;
    tools-intel)
        run_static_checks
        ensure_plugins_ready
        start_lane node-test with_default_signals node --test tools/version.test.mjs tools/programs.test.mjs tools/leftovers.test.mjs tools/clipboard.test.mjs tools/page.test.mjs tools/plugins.test.mjs tools/folders.test.mjs
        start_lane stop-test run_stop_test
        start_lane widget-test with_default_signals tools/widget.sh test
        start_lane intel-package run_intel_package
        wait_lanes
        check_widget_choices build/intel/BloodBar.app
        ;;
    app)
        ensure_plugins_ready
        run_arm64_and_checks
        # check-update.sh uses pgrep for BloodBar login/allow/settings/spending, so it runs after
        # all BloodBar CLI/UI checks finish.
        with_default_signals tools/check-update.sh
        check_widget_choices build/BloodBar.app
        ;;
    intel)
        ensure_plugins_ready
        run_intel_package
        check_widget_choices build/intel/BloodBar.app
        ;;
    all)
        run_static_checks
        ensure_plugins_ready
        start_lane node-test with_default_signals node --test tools/version.test.mjs tools/programs.test.mjs tools/leftovers.test.mjs tools/clipboard.test.mjs tools/page.test.mjs tools/plugins.test.mjs tools/folders.test.mjs
        start_lane stop-test run_stop_test
        start_lane widget-test with_default_signals tools/widget.sh test
        start_lane intel-package run_intel_package
        wait_lanes
        start_lane blood-test run_blood_tests
        start_lane arm64-checks run_arm64_and_checks
        wait_lanes
        with_default_signals tools/check-update.sh
        check_widget_choices build/BloodBar.app build/intel/BloodBar.app
        ;;
esac

git diff --exit-code -- package.lock
