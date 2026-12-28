#!/bin/bash
# Bootstrap the updater from the latest stable GitHub Release. No Blood compiler needed.
set -euo pipefail
umask 077
export PATH=/usr/bin:/bin:/usr/sbin:/sbin
cd "$(dirname "$0")/.."
worker="$PWD/tools/update.sh"
target=/Applications/BloodBar.app
program="$target/Contents/MacOS/BloodBar"
stage=$(mktemp -d /private/tmp/bloodbar-install.XXXXXXXX)
candidate="$stage/BloodBar.app"
cleanup() {
    if [[ ${swapped:-no} == yes ]]; then
        echo "Recovery copy: $candidate" >&2
    else
        rm -rf "$stage"
    fi
}
trap cleanup EXIT
cd "$stage"
/bin/bash "$worker" check
# Only the documented release asset is eligible. Do not trust file paths from the response.
python3 -I - "$target" > selection <<'PY'
import json, pathlib, plistlib, re, sys
app = pathlib.Path(sys.argv[1])
def number(text):
    if not re.fullmatch(r"(?:0|[1-9][0-9]{0,3})(?:\.(?:0|[1-9][0-9]{0,3})){2}", text):
        raise SystemExit("Invalid release version.")
    return tuple(map(int, text.split(".")))
with open("manifest.json") as f:
    data = json.load(f)
tag = data["tag"]
if data["draft"] or data["preview"] or not tag.startswith("v"):
    raise SystemExit("Not a published stable release.")
version = tag[1:]
release = number(version)
if app.is_symlink():
    raise SystemExit("Refusing to replace an application symlink.")
if app.exists():
    with (app / "Contents/Info.plist").open("rb") as f:
        installed = plistlib.load(f)
    if installed["CFBundleIdentifier"] != "sh.edl.bloodbar":
        raise SystemExit("An unrelated app is installed at this path.")
    if release <= number(installed["CFBundleShortVersionString"]):
        raise SystemExit("No newer release to install.")
asset, = [a for a in data["assets"] if a["name"] == f"BloodBar-{version}-macos-arm64.zip"]
if not 0 < asset["size"] <= 67108864 or not re.fullmatch("sha256:[a-f0-9]{64}", asset["digest"] or ""):
    raise SystemExit("Invalid release asset.")
print(version, asset["id"], asset["digest"][7:])
PY
read -r version asset digest < selection
echo "Downloading BloodBar $version…"
/bin/bash "$worker" download "$asset"
/bin/bash "$worker" verify "$version" "$digest"
[[ $("$candidate/Contents/MacOS/BloodBar" --version) == "BloodBar $version" ]]
if pgrep -f "^$program (settings|login|allow)( |$)" >/dev/null; then
    echo 'Close BloodBar Settings and finish any sign-in before updating.' >&2
    exit 1
fi
exchange() {
    python3 -I - "$target" "$candidate" <<'PY'
import ctypes, os, sys
# RENAME_SWAP: replace both entries or neither, even if interrupted.
rename = ctypes.CDLL(None, use_errno=True).renamex_np
if rename(os.fsencode(sys.argv[1]), os.fsencode(sys.argv[2]), 2):
    raise OSError(ctypes.get_errno(), os.strerror(ctypes.get_errno()))
PY
}
if [[ -d "$target" ]]; then
    swapped=yes
    exchange
else
    mv "$candidate" "$target"
fi
if ! /bin/bash "$worker" restart; then
    if [[ ${swapped:-no} == yes ]]; then
        exchange
        swapped=no
        open -g -n "$target"
        echo "The previous version was restored." >&2
    else
        mv "$target" "$candidate"
    fi
    exit 1
fi
if [[ ${swapped:-no} == yes ]]; then
    mv "$candidate" "$HOME/.Trash/BloodBar before $version $(date +%s)-$$.app"
    swapped=no
fi
echo "BloodBar $version is running."
