#!/bin/sh
# Tries the static build on Alpine, as a user without any sign-in. Runs inside Alpine: alpine.sh ARCHIVE
set -eu
[ -f /etc/alpine-release ]
# Exactly what the guide names, so that a missing one shows here. Only this check needs jq.
guide=$(sed -n 's/.*`apk add \([^`]*\)`.*/\1/p' "$(dirname "$0")/../../docs/LINUX.md")
[ -n "$guide" ]
# shellcheck disable=SC2086
apk add --no-cache $guide jq >/dev/null
archive=$(realpath "$1")
adduser -D tester
cat >/tmp/try.sh <<'END'
set -eu
cd "$HOME"
tar xzf "$1"
bash BloodBar/install.sh
PATH="$HOME/.local/bin:$PATH"
test -f .local/share/applications/sh.edl.bloodbar.desktop
# A program for another C library asks for a loader that is not here. It must not take the place of the one that works.
cp -R BloodBar other
printf '#!/lib/ld-linux-of-glibc.so\n' >other/bloodbar
if bash other/install.sh >said 2>&1; then echo "Installed a program that does not run" >&2; exit 1; fi
grep -q 'nothing was installed. .*linux-musl' said
bloodbar --version | grep -q '^BloodBar [0-9]'
bloodbar providers --json | jq -e 'any(.[]; .provider == "codex" and .enabled)' >/dev/null
bloodbar disable --provider codex
bloodbar enable --provider claude
bloodbar source --provider claude --set statusline
echo '{"rate_limits":{"five_hour":{"used_percentage":20}}}' | bloodbar claude-statusline
# A refresh starts copies of the program, reads their answers and writes the reports.
bloodbar desktop-data --set refresh | jq -e 'any(.rows[]; .id == "claude" and .quotas[0].percent == 80)' >/dev/null
bloodbar usage | grep -q '80% left'
bloodbar cost --json | jq -e 'type == "array"' >/dev/null
bloodbar sessions --json >/dev/null
# There is no keyring in a static program. It says so, names the way that works, and never writes the key anywhere.
if printf invented-key | bloodbar key set --provider openrouter --name OPENROUTER_API_KEY 2>said; then exit 1; fi
grep -qx 'This build of BloodBar cannot save keys. Set OPENROUTER_API_KEY in the environment instead.' said
bloodbar desktop-setup | jq -e 'any(.providers[]; .id == "openrouter" and .keys == [] and (.keyless | contains("OPENROUTER_API_KEY")))' >/dev/null
if grep -rq invented-key "$HOME/.config"; then echo "The key was written to a file" >&2; exit 1; fi
# Requests go through the system's curl. A small server on this computer stands in for a service.
mkdir -p server/llmman server/api
echo '{"memory":16000000000,"loaded":{"invented":4000000000},"stored":{"invented":4000000000}}' >server/llmman/node
echo '{"version":"1.0"}' >server/api/version
python3 -m http.server --bind 127.0.0.1 --directory server 18434 >/dev/null 2>&1 &
server=$!
trap 'kill "$server"' EXIT
for _ in 1 2 3 4 5 6 7 8 9 10; do curl -fs http://127.0.0.1:18434/api/version >/dev/null && break; sleep 1; done
bloodbar enable --provider llmman
LLMMAN_HOST=http://127.0.0.1:18434 bloodbar usage --provider llmman | grep -q 'invented\|4.0 GB'
echo "Alpine checks passed"
END
su tester -c "sh /tmp/try.sh '$archive'"
