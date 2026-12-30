#!/bin/bash
# Requires a temporary HOME and private D-Bus session, provided by tools/ci/linux.sh.
set -euo pipefail
[[ $HOME == */'home with % and spaces' && ! -e "$HOME/.config" ]]
app=$1
python3 -I - "$app/icons/codex.svg" <<'PY'
import gi, sys
gi.require_version("GdkPixbuf", "2.0")
from gi.repository import GdkPixbuf
GdkPixbuf.Pixbuf.new_from_file_at_scale(sys.argv[1], 18, 18, True)
PY
bash "$app/install.sh"
cli="$HOME/.local/bin/bloodbar"
"$cli" providers --json | jq -e 'any(.[]; .provider == "codex" and .enabled)'
"$cli" disable --provider codex
"$cli" desktop-data --set refresh | jq -e '.rows == []'
"$cli" account add --provider factory --name Work
"$cli" desktop-data | jq -e 'any(.rows[]; .id=="factory@Work")'
"$cli" disable --provider factory@Work
"$cli" disable --provider factory
# The dedicated test collection never belongs to a desktop user.
printf fixture | gnome-keyring-daemon --unlock --components=secrets
# Only the first one turns the provider on. The desktop reads standard output as JSON, so the sentence is not there.
test -z "$(printf example | "$cli" key set --provider openrouter --name OPENROUTER_API_KEY 2>"$HOME/said")"
grep -qx 'The key is saved, and OpenRouter is now on.' "$HOME/said"
printf replaced | "$cli" key set --provider openrouter --name OPENROUTER_API_KEY 2>"$HOME/said"
test ! -s "$HOME/said"
secret-tool lookup application BloodBar | jq -e 'any(..; .=="replaced")'
if env -u DBUS_SESSION_BUS_ADDRESS -u XDG_RUNTIME_DIR "$cli" key delete --provider openrouter --name OPENROUTER_API_KEY; then
    echo "Reported deletion with no keyring" >&2; exit 1
fi
"$cli" key delete --provider openrouter --name OPENROUTER_API_KEY
secret-tool lookup application BloodBar | jq -e 'all(..; .!="replaced")'
# Exercise the actual desktop refresh loop and child process with an offline account.
"$cli" enable --provider claude
"$cli" source --provider claude --set statusline
echo '{"rate_limits":{"five_hour":{"used_percentage":20}}}' | "$cli" claude-statusline
"$cli" desktop-data --set refresh | jq -e 'any(.rows[]; .id=="claude" and .quotas[0].percent==80)'
mkdir "$HOME/window"
BLOODBAR_HOME="$HOME/window/settings" timeout 180 python3 -I "$(dirname "$0")/check_window.py" "$HOME/.local/share/bloodbar" "$HOME/window" 2>"$HOME/window/log" || {
    cat "$HOME/window/log" >&2; exit 1
}
if grep -E 'Traceback|CRITICAL|ERROR' "$HOME/window/log"; then exit 1; fi
# Exercise the desktop through the installed symlink, with no live providers enabled.
"$cli" menu >"$HOME/desktop.log" 2>&1 &
pid=$!
trap 'kill "$pid" 2>/dev/null || true' EXIT
for _ in {1..50}; do
    if gdbus introspect --session --dest sh.edl.bloodbar --object-path /sh/edl/bloodbar >/dev/null 2>&1; then break; fi
    sleep .1
done
gdbus introspect --session --dest sh.edl.bloodbar --object-path /sh/edl/bloodbar >/dev/null
kill -0 "$pid" || { tail "$HOME/desktop.log"; exit 1; }
timeout 8 "$cli" settings factory
sleep .5
kill -0 "$pid"
if grep -E 'Traceback|CRITICAL|ERROR' "$HOME/desktop.log"; then exit 1; fi
echo "Linux desktop and keyring checks passed"
