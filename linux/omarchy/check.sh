#!/bin/bash
# Tests the Omarchy panel without Omarchy: its words in Node, and the panel itself in Qt with stand-ins for the shell's parts.
# Opens no window. A folder as argument gets a picture of the panel.
set -euo pipefail
cd "$(dirname "$0")"
node --test figures.test.mjs
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cp Panel.qml Figures.js tst_panel.qml "$work/"
cp -R ../../assets/icons "$work/"
imports=$PWD/stand-ins
runner=$(command -v qmltestrunner || echo /usr/lib/qt6/bin/qmltestrunner)
(cd "$work" && QT_QPA_PLATFORM=offscreen QT_QUICK_BACKEND=software "$runner" -import "$imports" -input tst_panel.qml) >"$work/log" 2>&1 || { cat "$work/log" >&2; exit 1; }
# A mistake in a binding only warns, and the panel would then miss something. One provider in the test has no logo on purpose.
if grep -E 'QWARN|ReferenceError|TypeError|Unable to assign' "$work/log" | grep -v 'icons/no-such-icon.svg$' >&2; then exit 1; fi
grep '^Totals' "$work/log"
[ -z "${1:-}" ] || cp "$work/panel.png" "$1/"
echo "Omarchy panel checks passed"
