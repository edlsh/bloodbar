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
if bash "$app/install.sh" --omarchy 2>"$HOME/said"; then echo "Installed the panel without Omarchy" >&2; exit 1; fi
grep -q "Omarchy is not set up" "$HOME/said"
bash "$app/install.sh"
test ! -e "$HOME/.config/omarchy"
cli="$HOME/.local/bin/bloodbar"
# Fails when a desktop would refuse the launcher.
python3 -I -c 'import sys; from gi.repository import Gio; Gio.DesktopAppInfo.new_from_filename(sys.argv[1])' \
    "$HOME/.local/share/applications/sh.edl.bloodbar.desktop"
# Opening Settings must not start or wait for the keyring only to know whether there is one.
"$cli" desktop-setup | jq -e 'any(.providers[]; .id == "openrouter" and .keys != [] and .keyless == null)'
gdbus call --session --dest org.freedesktop.DBus --object-path /org/freedesktop/DBus --method org.freedesktop.DBus.NameHasOwner org.freedesktop.secrets | grep -qx '(false,)'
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
# With a reset time, each check adds to the history that the charts show.
printf '{"rate_limits":{"five_hour":{"used_percentage":20,"resets_at":%s}}}' "$(($(date +%s) + 7200))" | "$cli" claude-statusline
"$cli" desktop-data --set refresh | jq -e 'any(.rows[]; .id=="claude" and any(.charts[]; .kind=="window" and .points[0].value==80))'
# A warning comes once, and only when the user wants one.
"$cli" desktop-data --set refresh | jq -e '.notices == []'
"$cli" desktop-change --name warn --value on
"$cli" desktop-change --name warn-at/session --value "85, 20"
"$cli" desktop-data | jq -e '.notices == []'
"$cli" desktop-data --set refresh | jq -e '.notices | length == 1 and .[0][0] == "Claude: Session is running low" and (.[0][1] | contains("80% left. You wanted a warning at 85%."))'
"$cli" desktop-data --set refresh | jq -e '.notices == []'
"$cli" desktop-change --name warn --value off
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
"$cli" window figures | jq -e '.version == 1 and any(.providers[]; .id == "claude" and .quotas[0].percent == 80)'
"$cli" window quit
for _ in {1..50}; do kill -0 "$pid" 2>/dev/null || break; sleep .1; done
if kill -0 "$pid" 2>/dev/null; then echo "The window did not quit" >&2; exit 1; fi
if "$cli" window figures 2>"$HOME/said"; then echo "Figures without a window" >&2; exit 1; fi
grep -q "window is not running" "$HOME/said"
# The same without a D-Bus session, as in a cron job, and with nothing else on standard error.
if env -u DBUS_SESSION_BUS_ADDRESS -u XDG_RUNTIME_DIR -u DISPLAY "$cli" window figures 2>"$HOME/said"; then echo "Figures without a session" >&2; exit 1; fi
grep -qx "BloodBar's window is not running. Start it with bloodbar menu." "$HOME/said"
test "$(wc -l <"$HOME/said")" = 1
if grep -E 'Traceback|CRITICAL|ERROR' "$HOME/desktop.log"; then exit 1; fi
# The panel is only there on request, and the user turns it on. Omarchy refuses a plugin with links or missing files.
plugin="$HOME/.config/omarchy/plugins/edlsh.bloodbar"
mkdir -p "$HOME/.config/omarchy"
echo '{"invented": true}' >"$HOME/.config/omarchy/shell.json"
bash "$app/install.sh" --omarchy | grep -q "omarchy plugin enable edlsh.bloodbar"
jq -e '.id == "edlsh.bloodbar" and .kinds == ["bar-widget"]' "$plugin/manifest.json"
test -f "$plugin/$(jq -r .entryPoints.barWidget "$plugin/manifest.json")"
test -f "$plugin/Figures.js" -a -f "$plugin/icons/codex.svg" -a -z "$(find "$plugin" -type l)"
test "$(cat "$HOME/.config/omarchy/shell.json")" = '{"invented": true}'
# The desktop reads this file after a login, so its command has to work from there, whatever the folder's name.
"$cli" desktop-change --name login --value on
gio launch "$HOME/.config/autostart/sh.edl.bloodbar.desktop" >"$HOME/login.log" 2>&1 &
for _ in {1..50}; do "$cli" window figures >"$HOME/figures" 2>/dev/null && break; sleep .1; done
jq -e '.version == 1' "$HOME/figures"
"$cli" window quit
"$cli" desktop-change --name login --value off
test ! -e "$HOME/.config/autostart/sh.edl.bloodbar.desktop"
# Signs in and out with a stand-in for the provider's tool, which notes what it was asked.
mkdir "$HOME/tools"
printf '#!/bin/sh\necho "$@" >>"$HOME/tools/asked"\n[ "$2" = logout ]\n' >"$HOME/tools/claude"
chmod 755 "$HOME/tools/claude"
if PATH="$HOME/tools:$PATH" "$cli" login --provider claude >"$HOME/said" 2>&1; then echo "A cancelled sign-in reported success" >&2; exit 1; fi
grep -q "claude ended with code 1" "$HOME/said"
PATH="$HOME/tools:$PATH" "$cli" logout --provider claude | grep -qx "Signed out of Claude."
printf 'auth login\nauth logout\n' | cmp - "$HOME/tools/asked"
if "$cli" login --provider openrouter 2>"$HOME/said"; then exit 1; fi
grep -q "OpenRouter has none" "$HOME/said"
echo "Linux desktop and keyring checks passed"
