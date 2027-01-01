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
# HOME can name another folder. macOS still saves preferences in the home folder of the account, and the real files are there.
account=$(real "$(/usr/bin/python3 -I -c 'import os, pwd; print(pwd.getpwuid(os.getuid()).pw_dir)')")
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
# Services of macOS that save or do something for a program, outside of its sandbox: preferences (also window positions), recent documents,
# the list of known apps, notices, login items, windows to reopen, downloads in the background, the newer Keychain, and messages to other
# programs. Each is the beginning of a name. The clipboard is not here, because a test may use one of its own. See tools/clipboard.mjs.
services=(cfprefsd. coreservices.sharedfilelistd. lsd.modifydb usernotifications. usernoted. backgroundtaskmanagement xpc.smd
    appkit.restoration_storage window_proxies nsurlsessiond securityd.xpc distributed_notifications)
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
(deny file-read* file-write*$(places "$home" "$account" /Applications /opt /usr/local))
(allow file-read*$(places "${ours[@]}" "$around" "$temp" "$1/std-store" "$1/share") (literal "$1/blood") (literal "$1/blood-dev") (literal "$(dirname "$cache")"))
(allow file-read-metadata$(above "${ours[@]}" "$1/blood" "$chosen" "$around" "$temp"))
(allow file-write*$(places "$cache" "$temp"))

; Neither another computer nor a program that already runs and listens on a file.
(deny network-outbound)
(allow network-outbound (remote ip "localhost:*") (subpath "$temp"))

(deny user-preference-write)
(deny mach-lookup$(printf ' (global-name-prefix "com.apple.%s")' "${services[@]}"))
END
}
rules "$compiler" > "$temp/rules"
environment=(PATH="$compiler:/usr/bin:/bin:/usr/sbin:/sbin" HOME="$temp/home" TMPDIR="$temp/tmp" USER="${USER:-}" LANG=en_US.UTF-8 BLOOD_CACHE_DIR="$cache" DEVELOPER_DIR="$chosen")
# A busy computer can need more than Blood's own limit for one test.
[ -z "${BLOOD_TEST_TIMEOUT_MS:-}" ] || environment+=(BLOOD_TEST_TIMEOUT_MS="$BLOOD_TEST_TIMEOUT_MS")
clean() { env -i "${environment[@]}" "$@"; }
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
folders=("$home" "$account" /Applications /opt /usr/local)
# Elsewhere the rules do not hide what is next to the compiler.
case "$compiler" in "$home"/* | "$account"/* | /Applications/* | /opt/* | /usr/local/*) folders+=("$compiler") ;; esac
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
# Only looks for the services. 1100 means that the sandbox refused, also when this macOS has no such service.
inside /usr/bin/python3 -I - "${services[@]}" cfprefsd.daemon cfprefsd.agent <<'END' || leak "a service that saves something outside of the sandbox can be reached"
import ctypes, sys
system = ctypes.CDLL(None)
port = ctypes.c_uint.in_dll(system, "bootstrap_port")
for name in sys.argv[1:]:
    if system.bootstrap_look_up(port, f"com.apple.{name}".encode(), ctypes.byref(ctypes.c_uint())) != 1100:
        sys.exit(f"com.apple.{name}")
END
# The names could change with macOS, so this tries to save a preference. It would be in the real home folder, whatever HOME says.
invented="invented.bloodbar-tests.$(basename "$temp")"
inside /usr/bin/defaults write "$invented" probe invented >/dev/null 2>&1 || true
if clean /usr/bin/defaults read "$invented" >/dev/null 2>&1; then
    clean /usr/bin/defaults delete "$invented" || true
    rm -f "$account/Library/Preferences/$invented.plist"
    leak "a preference can be saved"
fi
# The user's clipboard is behind the same service as a test's own, so only the source can tell.
command -v node >/dev/null || { echo "Node is not installed. It checks that no test can reach your clipboard. No test ran." >&2; exit 1; }
node tools/clipboard.mjs || exit 1
inside blood --version >/dev/null || { echo "Blood does not start from $compiler. Install the version that package.blood names." >&2; exit 1; }
echo "Installed programs, the home folder with its Keychain and preferences, and other computers are out of the tests' reach."

# Runs the tests and stops what they left running: a detached program would go on after its folder is gone. All of it is in this sandbox,
# which lets no signal out, so whatever takes one from here was started by these tests.
cat > "$temp/watch" <<'END'
import os, signal, subprocess, sys, time

def reached(pid):
    try:
        os.kill(pid, 0)
        return True
    except OSError:
        return False

def running():
    # pgrep leaves out itself and this program.
    listed = lambda *how: subprocess.run(["/usr/bin/pgrep", "-u", str(os.getuid()), *how, "."], capture_output=True).stdout.decode(errors="replace").splitlines()
    found = {int(pid): "" for pid in listed() if reached(int(pid))}
    # Any program takes a signal while it ends and until its parent notices, also one of somebody else. Then it is no longer listed.
    if found:
        time.sleep(0.1)
        still = set(listed())
        found = {pid: "" for pid in found if str(pid) in still and reached(pid)}
    # Only for the names, because a command can have several lines.
    for line in listed("-fl") if found else ():
        pid, _, name = line.partition(" ")
        if pid.isdigit() and int(pid) in found:
            found[int(pid)] = found[int(pid)] or name
    return found

compiler_bin = os.path.join(os.environ["PATH"].split(":")[0], "blood")

def is_blood_worker(name):
    parts = name.split()
    return (
        len(parts) >= 2
        and os.path.realpath(parts[0]) == os.path.realpath(compiler_bin)
        and parts[1].startswith("--internal-")
        and parts[1].endswith("-test-worker")
    )

def stop(how, seconds, predicate=None):
    until = time.monotonic() + seconds
    while (left := {pid: name for pid, name in running().items() if predicate is None or predicate(name)}) and time.monotonic() < until:
        for pid in left if how else ():
            try:
                os.kill(pid, how)
            except OSError:
                pass
        time.sleep(0.05)
    return left

# Then the sandbox would not hold, and the clean-up would stop programs of others.
if others := running():
    sys.exit(f"Programs that these tests did not start could be stopped: {len(others)}. No test ran.")

class Stopped(Exception):
    pass

def give_up(number, frame):
    signal.signal(signal.SIGTERM, signal.SIG_IGN)
    raise Stopped

# The shell hears Ctrl-C and passes it on as this one signal.
for x in (signal.SIGINT, signal.SIGHUP):
    signal.signal(x, signal.SIG_IGN)
signal.signal(signal.SIGTERM, give_up)
tests = None
interrupted = False
try:
    tests = subprocess.Popen(sys.argv[1:])
    code = tests.wait()
    code = code if code >= 0 else 128 - code
    # Nothing interrupts the clean-up, which takes a few seconds at most.
    signal.signal(signal.SIGTERM, signal.SIG_IGN)
except Stopped:
    interrupted = True
    code = 1
    if tests:
        tests.kill()
        tests.wait()
# Blood 0.0.30 keeps an idle `--internal-*-test-worker` alive across runs when the cache is writable.
# End Blood's own worker cleanly first so it is neither left behind nor mistaken for a test leak.
if not interrupted and stop(signal.SIGTERM, 1, is_blood_worker):
    stop(signal.SIGKILL, 2, is_blood_worker)
# What is just about to end is not left behind. But whoever interrupts the tests may send a KILL soon, so nothing waits then.
if left := running() if interrupted else stop(0, 2):
    for pid in left if interrupted else ():
        try:
            os.kill(pid, signal.SIGKILL)
        except OSError:
            pass
    print("Still running after the tests, and stopped now:", file=sys.stderr)
    for pid, name in left.items():
        print(f"  {pid} {name}", file=sys.stderr)
    if stop(signal.SIGTERM, 1) and (stubborn := stop(signal.SIGKILL, 5)):
        print("These could not be stopped:", *stubborn, file=sys.stderr)
    if not interrupted:
        print("A test must end what it starts, and a stand-in must end by itself.", file=sys.stderr)
    code = code or 1
sys.exit(code)
END
# In the background, because this shell would hear a signal only after the tests.
env -i "${environment[@]}" /usr/bin/sandbox-exec -f "$temp/rules" /usr/bin/python3 -I "$temp/watch" blood test "$@" &
tests=$!
ended=
trap 'ended=130; kill -TERM "$tests" 2>/dev/null || true' INT
trap 'ended=143; kill -TERM "$tests" 2>/dev/null || true' TERM
trap 'ended=129; kill -TERM "$tests" 2>/dev/null || true' HUP
code=0
wait "$tests" || code=$?
# A signal ends the waiting, but not the clean-up.
while kill -0 "$tests" 2>/dev/null; do code=0; wait "$tests" || code=$?; done
exit "${ended:-$code}"
