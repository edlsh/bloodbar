"""Replace, refuse and roll back an app with the updater's own code, in a copy whose app is not in Applications."""
from pathlib import Path
import shutil
import subprocess
import tempfile

APP = "/Applications/BloodBar.app"
TEST = r'''namespace bloodbar

priv const WORKER: str = """
here=/HERE
echo "$$1" >> "$$here/asked"
[ "$$(cat "$$here/fails")" != "$$1" ] || exit "$$(cat "$$here/code")"
"""
priv fn mark(app: str) -> str needs { std.sys.Fs } { std.sys.Fs.read_text("$app/mark") ?? "none" }
priv fn bundle(path: str, name: str) needs { std.sys.Fs } fails { std.sys.IoError } {
    std.sys.Fs.make_dir_all("$path/Contents/Resources")?
    std.sys.write_text("$path/mark", name)?
    std.sys.write_text("$path/Contents/Resources/update.sh", WORKER)?
}
test "installing an update" {
    provide { std.sys.Host } {
        let here = "/HERE"
        let program = "$INSTALLED_APP/Contents/MacOS/BloodBar"
        for (fails, status, clicked, code, installed, kind) in [
            ("nothing", "0", true, 0u8, "new", ""), ("nothing", "0", false, 0, "new", ""),
            // Something is open.
            ("idle", "23", true, AUTO_BUSY, "old", NOTE_FOUND), ("idle", "23", false, AUTO_BUSY, "old", NOTE_FOUND),
            // Another updater was faster.
            ("idle", "25", true, 1, "old", NOTE_FAILED),
            // The files changed since they were verified.
            ("recheck", "1", true, 1, "old", NOTE_FAILED),
            // The new version does not start.
            ("restart", "1", true, 1, "old", NOTE_FAILED), ("restart", "1", false, 1, "old", NOTE_FAILED)] {
            let stage = "/private/tmp/bloodbar-${std.sys.Process.pid()}-${std.sys.Clock.now()}"
            let at = Place { home: "$here/home", folder: "$here/home/settings" }
            for old in [INSTALLED_APP.clone(), at.home.clone(), "$here/asked", "$here/opened"] { let _ = try std.sys.Fs.remove_tree(old); let _ = try std.sys.Fs.remove(old) }
            std.sys.Fs.make_dir_all("${at.home}/.Trash")?
            std.sys.Fs.make_dir_all(at.folder)?
            bundle(INSTALLED_APP, "old")?
            bundle("$stage/BloodBar.app", "new")?
            std.sys.write_text("$here/fails", fails)?
            std.sys.write_text("$here/code", status)?
            assert save_auto(at.folder, AutoState { at: auto_now(), version: "9999.0.0", folder: stage.clone(), ready: true, worked: 5.0, seen: "0.0.1" })
            // A person may ask for it with automatic updates off.
            std.sys.write_text("${at.folder}/config.json", if clicked { "{\"updates\":\"off\"}" } else { "{}" })?
            let mode = (load_settings(at.folder) ?? Settings {}).updates
            assert finish_update(at, program, mode, 99, clicked) == code
            assert mark(INSTALLED_APP) == installed
            let k = load_auto(at.folder)
            assert k.seen == "0.0.1" && k.worked == 5.0
            assert update_note(k, AutoPlan { next: 0.0 }, UPDATES_INSTALL, false).kind == kind
            // The old app is in the Trash only once the new one runs, and what was prepared stays only while it waits.
            assert ((std.sys.Fs.list("${at.home}/.Trash")?).len() == 1) == (code == 0)
            assert (std.sys.Fs.exists(stage)?) == (code == AUTO_BUSY)
            assert (std.sys.Fs.exists("$here/opened")?) == (fails == "restart")
            // One that did not start is never tried again by itself.
            assert (k.refused == "9999.0.0") == (fails == "restart")
            let _ = try std.sys.Fs.remove_tree(stage)
        }
    }
}
'''
root = Path(__file__).resolve().parent.parent
with tempfile.TemporaryDirectory(prefix="bb-install-") as t:
    here = Path(t).resolve()
    copy = here / "copy"
    for name in ["src", "native", "linux", "assets"]:
        shutil.copytree(root / name, copy / name)
    for name in ["package.blood", "package.lock"]:
        shutil.copy(root / name, copy / name)
    opener = here / "open"
    opener.write_text(f'#!/bin/sh\necho "$@" > "{here}/opened"\n')
    opener.chmod(0o755)
    for path in copy.rglob("*.blood"):
        text = path.read_text()
        path.write_text(text.replace(APP, str(here / "Installed.app")).replace('"/usr/bin/open"', f'"{opener}"'))
        # Never run a copy that could still reach the app in use.
        assert APP not in path.read_text()
    (copy / "src/app/install_check_tests.blood").write_text(TEST.replace("/HERE", str(here)))
    run = subprocess.run(["blood", "test", "bloodbar.installing an update", "--engine", "native"], cwd=copy, capture_output=True, text=True)
    if run.returncode or "passed=1 failed=0" not in run.stdout + run.stderr:
        raise SystemExit(run.stdout + run.stderr)
print("Installed, refused and rolled back an update in a copy.")
