#!/bin/bash
# Runs `blood test` with the same arguments, in a macOS sandbox. A test that finds an installed Codex or Claude Code would start it with the
# real sign-in of whoever runs the tests. Here only the system's programs, the compiler and what a test wrote itself can start, so a new
# place for programs is blocked from the beginning. The home folder with its Keychain, the apps and other computers are out of reach.
set -euo pipefail
cd "$(dirname "$0")/.."
[ "$(uname -s)" = Darwin ] || { echo "Only macOS has this sandbox. Without it a test could start an installed program." >&2; exit 1; }
# `cd ""` stays where it is, and the name of the project would come back.
real() { [ -n "$1" ] && (cd "$1" && pwd -P); }
repo=$(pwd -P)
home=$(real "$HOME")
# The version that package.blood names, because Blood would look for it in the home folder.
version=$(sed -n 's/^ *toolchain: "\(.*\)"$/\1/p' package.blood)
compiler="$HOME/.blood/toolchains/v$version"
if [ ! -x "$compiler/blood" ]; then
    found=$(command -v blood) || { echo "Blood is not installed. Install version $version, which package.blood names." >&2; exit 1; }
    compiler=$(dirname "$(realpath "$found")")
fi
compiler=$(real "$compiler")
cache=${BLOOD_CACHE_DIR:-${XDG_CACHE_HOME:-$HOME/.cache}/blood}
mkdir -p "$cache"
cache=$(real "$cache")
chosen=$(xcode-select -p)
tools=$(real "$chosen")
# Xcode is an app itself, and the compiler reads files next to its developer folder.
around=$tools
case "$tools" in *.app/Contents/Developer) around=$(dirname "$tools") ;; esac
made=$(mktemp -d) || exit 1
temp=$(real "$made") || { echo "There is no temporary folder." >&2; exit 1; }
trap 'rm -rf "$temp"' EXIT
# A folder that no rule names, for the stand-in of an installed program.
made=$(mktemp -d) || exit 1
strange=$(real "$made") || { echo "There is no temporary folder." >&2; exit 1; }
trap 'rm -rf "$temp" "$strange"' EXIT
mkdir -p "$temp/tmp" "$temp/home/Library/Keychains" "$temp/home/Library/Preferences"

places() { for x in "$@"; do printf ' (subpath "%s")' "$x"; done; }
# Reading a path takes a look at each folder above it.
above() { for x in "$@"; do while x=$(dirname "$x"); [ "$x" != / ]; do printf ' (literal "%s")' "$x"; done; done; }
ours=("$repo" "$cache")
# The compiler can be in a folder with other programs, so only its own files count. $1 is that folder.
rules() { cat <<END
(version 1)
(allow default)

(deny process-exec*)
(allow process-exec*$(places /bin /sbin /usr/bin /usr/sbin /usr/libexec "$tools" "$cache" "$temp") (literal "$1/blood") (literal "$1/blood-dev"))
; These would ask macOS to start something outside of this sandbox.
(deny process-exec* (literal "/usr/bin/open") (literal "/usr/bin/osascript") (literal "/bin/launchctl"))
(deny lsopen appleevent-send job-creation)
; A test can stop only what it started.
(deny signal)
(allow signal (target same-sandbox))

; The Keychain is a file in the home folder, which each program reads itself.
(deny file-read* file-write*$(places "$home" /Applications /opt /usr/local))
(allow file-read*$(places "${ours[@]}" "$around" "$temp" "$1/std-store" "$1/share") (literal "$1/blood") (literal "$1/blood-dev") (literal "$(dirname "$cache")"))
(allow file-read-metadata$(above "${ours[@]}" "$1/blood" "$chosen" "$around" "$temp"))
(allow file-write*$(places "$cache" "$temp"))

; Neither another computer nor a program that already runs and listens on a file.
(deny network-outbound)
(allow network-outbound (remote ip "localhost:*") (subpath "$temp"))
END
}
rules "$compiler" > "$temp/rules"
clean() { env -i PATH="$compiler:/usr/bin:/bin:/usr/sbin:/sbin" HOME="$temp/home" TMPDIR="$temp/tmp" USER="${USER:-}" LANG=en_US.UTF-8 BLOOD_CACHE_DIR="$cache" DEVELOPER_DIR="$chosen" "$@"; }
inside() { clean /usr/bin/sandbox-exec -f "$temp/rules" "$@"; }

# The tests start only when the most important rules hold. The stand-in for an installed program leaves a trace whenever it runs.
leak() { echo "The sandbox does not hold: $1. No test ran." >&2; exit 1; }
mkdir "$temp/bin"
printf '#!/bin/sh\necho started >> "%s/started"\n' "$temp" | tee "$strange/claude" > "$temp/bin/allowed"
chmod 700 "$strange/claude" "$temp/bin/allowed"
ln -s "$strange/claude" "$temp/bin/claude"
inside "$temp/bin/allowed" && [ -s "$temp/started" ] || leak "not even a test's own program starts"
rm "$temp/started"
for way in "$strange/claude" "$temp/bin/claude" "/usr/bin/env $strange/claude" "/bin/sh -c $temp/bin/claude"; do
    # shellcheck disable=SC2086
    if inside $way 2>/dev/null || [ -e "$temp/started" ]; then leak "a program in another folder starts with: $way"; fi
done
# The same rules for a compiler that shares its folder with an installed program.
mkdir "$strange/bin"
cp "$temp/bin/allowed" "$strange/bin/blood"
cp "$temp/bin/allowed" "$strange/bin/codex"
rules "$strange/bin" > "$temp/shared"
shared() { clean /usr/bin/sandbox-exec -f "$temp/shared" "$@"; }
if ! shared "$strange/bin/blood" || [ ! -s "$temp/started" ]; then leak "the compiler itself does not start"; fi
rm "$temp/started"
if shared "$strange/bin/codex" 2>/dev/null || [ -e "$temp/started" ]; then leak "a program next to the compiler starts"; fi
if inside /bin/kill -0 $$ 2>/dev/null; then leak "a program outside can be stopped"; fi
# Harmless even when they start: they only print something. sandbox-exec ends with 71 when macOS refuses to start a program.
for way in "/bin/ps -p $$" /usr/bin/open "/usr/bin/osascript -e 1" "/bin/launchctl version"; do
    code=0
    # shellcheck disable=SC2086
    inside $way >/dev/null 2>&1 || code=$?
    [ "$code" = 71 ] || leak "a program that works outside of the sandbox starts with: $way"
done
folders=("$home" /Applications /opt /usr/local)
# Elsewhere the rules do not hide what is next to the compiler.
case "$compiler" in "$home"/* | /Applications/* | /opt/* | /usr/local/*) folders+=("$compiler") ;; esac
for folder in "${folders[@]}"; do
    if inside /bin/ls "$folder" >/dev/null 2>&1; then leak "$folder can be read"; fi
done
# The Keychain test gets a Keychain of its own, which is the only one with this home folder.
if clean security default-keychain >/dev/null 2>&1; then leak "the stand-in home folder already has a Keychain"; fi
clean security create-keychain -p invented "$temp/home/Library/Keychains/login.keychain-db"
# macOS would lock it after five minutes without use, in the middle of a long run. Always with its full path: without one this would change
# the default Keychain.
clean security set-keychain-settings "$temp/home/Library/Keychains/login.keychain-db"
[[ "$(clean security default-keychain)" == *"$temp/home/Library/Keychains/login.keychain-db"* ]] || leak "the tests would use another Keychain"
# 192.0.2.1 is nobody's address. The sandbox refuses at once, and a network that lets it through would only time out.
inside /usr/bin/python3 -I - <<'END' || leak "another computer can be reached"
import errno, socket, sys
for address, wanted in (("192.0.2.1", errno.EPERM), ("127.0.0.1", errno.ECONNREFUSED)):
    s = socket.socket()
    s.settimeout(3)
    if s.connect_ex((address, 9)) != wanted:
        sys.exit(1)
END
inside blood --version >/dev/null || { echo "Blood does not start from $compiler. Install the version that package.blood names." >&2; exit 1; }
echo "Installed programs, the home folder with its Keychain and other computers are out of the tests' reach."

inside blood test "$@"
