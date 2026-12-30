#!/bin/bash
# Install the unpacked tarball for this user, without privileges. With --omarchy also the panel for Omarchy's bar.
set -euo pipefail
cd "$(dirname "$0")"
panel=
case "${1:-}" in
    '') ;;
    --omarchy) panel=$HOME/.config/omarchy/plugins/edlsh.bloodbar ;;
    *) echo "Usage: install.sh [--omarchy]" >&2; exit 64 ;;
esac
if [[ -n $panel && ! -d $HOME/.config/omarchy ]]; then echo "Omarchy is not set up for this user." >&2; exit 1; fi
if [[ -L $panel ]]; then echo "$panel is a link. Remove it first." >&2; exit 1; fi
if ! command -v python3 >/dev/null; then echo "Install python3 first." >&2; exit 1; fi
# The program for another C library, or one without its libraries, must not take the place of one that works.
if ! ./bloodbar --version >/dev/null; then
    echo "This bloodbar does not run here, so nothing was installed. Install the packages that the Linux guide names. On Alpine and other musl systems choose the archive with linux-musl in its name." >&2
    exit 1
fi
data=${XDG_DATA_HOME:-}
[[ $data = /* ]] || data=$HOME/.local/share
dir=$data/bloodbar
bin=$HOME/.local/bin
mkdir -p "$dir" "$bin" "$data/applications"
if [[ -e "$bin/bloodbar" || -L "$bin/bloodbar" ]]; then
    [[ -L "$bin/bloodbar" && $(readlink "$bin/bloodbar") == "$dir/bloodbar" ]] || {
        echo "Another bloodbar already exists at $bin/bloodbar" >&2
        exit 1
    }
fi
install -m 755 bloodbar "$dir/bloodbar.new"
install -m 644 desktop.py icon.png "$dir/"
mkdir -p "$dir/icons"
install -m 644 icons/*.svg "$dir/icons/"
cp -R plugins "$dir/"
mv -f "$dir/bloodbar.new" "$dir/bloodbar"
ln -sfn "$dir/bloodbar" "$bin/bloodbar"
python3 -I - "$dir" "$data/applications/sh.edl.bloodbar.desktop" <<'PY'
import pathlib, sys
root, desktop = sys.argv[1:]
if any(ord(c) < 32 for c in root):
    raise SystemExit("Invalid desktop path")
# Exec has both desktop value escapes and quoting. Percent introduces field codes.
exe = root.replace('\\', '\\\\')
for c in '"$`':
    exe = exe.replace(c, '\\' + c)
exe = exe.replace('%', '%%').replace('\\', '\\\\')
# GLib looks for the program before it turns "%%" into "%", so it refuses a launcher whose program has a percent sign in its path.
shell = r'/bin/sh -c "exec \\"\\$0\\" \\"\\$@\\"" ' if '%' in root else ''
icon = root.replace('\\', '\\\\')
pathlib.Path(desktop).write_text(f"""[Desktop Entry]
Type=Application
Name=BloodBar
Comment=AI usage, spending and reset times
Exec={shell}"{exe}/bloodbar" menu
Icon={icon}/icon.png
Terminal=false
Categories=Utility;
""")
PY
echo "Installed $bin/bloodbar. Use bloodbar menu for the desktop app."
if [[ -n $panel ]]; then
    mkdir -p "$panel/icons"
    install -m 644 omarchy/{manifest.json,Panel.qml,Figures.js} "$panel/"
    install -m 644 icons/*.svg "$panel/icons/"
    echo "Installed the panel. Turn it on with: omarchy plugin enable edlsh.bloodbar"
fi
