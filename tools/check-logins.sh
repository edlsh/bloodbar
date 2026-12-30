#!/bin/sh
# Real CLI boundary: invented status lines and a local stand-in; never signs in to a service.
set -eu
cd "$(dirname "$0")/.."
bb=${1:-build/bb}
case "$bb" in /*) ;; *) bb="$PWD/$bb";; esac
test -x "$bb"
made=$(mktemp -d) || exit 1
# `cd ""` stays where it is, and the project would be deleted at the end.
[ -n "$made" ] || { echo "There is no temporary folder." >&2; exit 1; }
temp=$(cd "$made" && pwd -P)
trap 'rm -rf "$temp"' EXIT
# BloodBar also looks for programs in the usual folders. Whatever goes wrong here, none that is installed on this Mac may start.
real=$(cd "$(dirname "$bb")" && pwd -P)/$(basename "$bb")
cat > "$temp/rules" <<END
(version 1)
(allow default)
(deny process-exec (subpath "/Applications") (subpath "/opt") (subpath "/usr/local") (subpath "$(cd "$HOME" && pwd -P)"))
(allow process-exec (subpath "$temp") (literal "$real"))
END
printf '#!/bin/sh\nexec /usr/bin/sandbox-exec -f "%s" "%s" "$@"\n' "$temp/rules" "$real" > "$temp/bloodbar"
chmod 700 "$temp/bloodbar"
bb="$temp/bloodbar"
export HOME="$temp/home" BLOODBAR_HOME="$temp/desk" SHELL=/nothing
mkdir -p "$HOME" "$temp/bin"
# No account, a whole provider list, or no item must never start a Keychain dialog.
for scope in '' all 'claude,factory' factory; do
    if "$bb" allow --provider "$scope" >"$temp/denied" 2>&1; then echo "Accepted a bulk approval" >&2; exit 1; fi
    grep -q 'Bulk approval is not supported' "$temp/denied"
done
if "$bb" allow --provider all --name saved >"$temp/denied" 2>&1; then exit 1; fi
grep -q 'Bulk approval is not supported' "$temp/denied"
echo "Bulk and unnamed approvals refused."

provider='claude@My Work'
"$bb" account add --provider claude --name 'My Work'
for id in claude "$provider"; do "$bb" source --provider "$id" --set statusline; done
echo '{"rate_limits":{"five_hour":{"used_percentage":20}}}' | "$bb" claude-statusline
echo '{"rate_limits":{"five_hour":{"used_percentage":93}}}' | "$bb" claude-statusline --provider "$provider"
check() {
    "$bb" guard --provider "$1" --window session --json | node -e '
        const v = JSON.parse(require("fs").readFileSync(0, "utf8"));
        if (v.provider !== process.argv[1] || v.remainingPercent !== +process.argv[2])
          throw new Error("Incorrect status line for " + process.argv[1]);
    ' "$1" "$2"
}
check claude 80
check "$provider" 7
for id in 'claude@Ghost' 'codex' '../escape'; do
    if echo '{}' | "$bb" claude-statusline --provider "$id"; then echo "Accepted unknown account" >&2; exit 1; fi
done
check claude 80
check "$provider" 7
echo "Main and added account status lines stayed separate."

# agy also sends events without a quota, for example while it signs in. The last quota stays, with its time.
"$bb" source --provider antigravity --set statusline
line="$BLOODBAR_HOME/antigravity-statusline.json"
"$bb" antigravity-statusline <<'JSON'
{"quota":{}}
JSON
test ! -e "$line"
echo '{"quota":{"gemini-5h":{"remaining_fraction":0.25,"reset_in_seconds":36000000}}}' | "$bb" antigravity-statusline
touch -t 202601010000 "$line"
cp -p "$line" "$temp/line"
for event in '{}' '{"quota":{}}' '{"quota":{"gemini-5h":{"disabled":true}}}'; do echo "$event" | "$bb" antigravity-statusline; done
if echo 'no json' | "$bb" antigravity-statusline; then echo "Accepted a broken status line" >&2; exit 1; fi
cmp "$line" "$temp/line"
test ! "$line" -nt "$temp/line"
"$bb" usage --provider antigravity | grep -q 'Last updated .* ago'
echo '{"quota":{"gemini-5h":{"remaining_fraction":0.75,"reset_in_seconds":36000000}}}' | "$bb" antigravity-statusline
check antigravity 75
echo "Antigravity's last quota stayed until the next one, with its age."

# Before a check BloodBar looks for the provider's tool, and asks the login shell when it is nowhere else. Only for a provider that is
# on, or when the user asks by hand. `guard` asks no status page. Lumo's check never starts its tool, so only that search can ask.
cat > "$temp/shell" <<SH
#!/bin/sh
echo x >> "$temp/asked"
SH
chmod 700 "$temp/shell"
asked() { if [ -e "$temp/asked" ]; then wc -l < "$temp/asked" | tr -d ' '; else echo 0; fi; }
for id in lumo muse; do
    for folder in /opt/homebrew/bin /usr/local/bin /usr/bin /bin; do
        if [ -e "$folder/$id" ]; then echo "$id is installed here, so the search for it cannot be checked." >&2; exit 1; fi
    done
done
look() { SHELL="$temp/shell" BLOODBAR_HOME="$temp/look" "$bb" guard "$@" >/dev/null 2>&1 || :; }
look --provider muse
test "$(asked)" = 0
SHELL="$temp/shell" BLOODBAR_HOME="$temp/look" "$bb" enable --provider lumo
test "$(asked)" = 0
look --provider lumo
look --provider lumo
test "$(asked)" = 1
rm -r "$temp/look" "$temp/asked"
look --provider muse --fresh
test "$(asked)" = 1
echo "The login shell was asked once, and only for a provider that is on or by hand."

# Where the guard against the browser cannot be made, no tool starts, and the user reads why.
mkdir -p "$temp/shut"
: > "$temp/shut/no-browser"
BLOODBAR_HOME="$temp/shut" "$bb" usage --provider lumo --no-cost >"$temp/out" 2>&1 || :
grep -q "BloodBar can't start any tools" "$temp/out"
if grep -q "$temp" "$temp/out"; then echo "The reason shows a path." >&2; exit 1; fi
echo "Without the guard against the browser the user reads why no tool starts."

# Stop the simulated login before any quota request. If the command is wrong, the
# directory changes, or a real credential variable leaks, the witness won't exist.
# Installers leave a link to the program, often with a relative path.
cat > "$temp/codex-program" <<'SH'
#!/bin/sh
set -eu
[ "$#" = 1 ] && [ "$1" = login ] || exit 9
[ "$PWD" -ef "$HOME" ] && [ "$CODEX_HOME" = "$HOME/.codex" ] || exit 8
[ -z "${OPENAI_API_KEY:-}" ] || exit 7
: > "$CODEX_HOME/login-witness"
exit 6
SH
chmod 700 "$temp/codex-program"
ln -s ../codex-program "$temp/bin/codex"
"$bb" account add --provider codex --name 'My Work'
if PATH="$temp/bin:$PATH" OPENAI_API_KEY=sentinel "$bb" login --provider 'codex@My Work' --with tool >"$temp/out"; then
    echo "A cancelled sign-in reported success" >&2; exit 1
fi
test -f "$BLOODBAR_HOME/accounts/codex@My+Work/.codex/login-witness"
test ! -e "$HOME/.codex/login-witness"
echo "The sign-in command used the added account’s folder and honored cancellation."
