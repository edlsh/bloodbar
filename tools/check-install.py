"""Replace, refuse and roll back an app with the updater's own code, in a copy whose app is not in Applications."""
import json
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
[ "$$1" != check ] || cp "$$here/manifest" manifest.json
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
            // Another updater was faster. The menu says that itself, see AutoPlan.look_around.
            ("idle", "25", true, 1, "old", NOTE_FOUND),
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
test "installing an update from Settings" {
    provide { std.sys.Host } {
        let here = "/HERE"
        let program = "$INSTALLED_APP/Contents/MacOS/BloodBar"
        for (code, installed) in [(0u8, "new"), (1, "old")] {
            let stage = "/private/tmp/bloodbar-${std.sys.Process.pid()}-${std.sys.Clock.now()}"
            let prepared = "/private/tmp/bloodbar-${std.sys.Process.pid()}-${std.sys.Clock.now() + 1}"
            let at = Place { home: "$here/home", folder: "$here/home/settings" }
            for old in [INSTALLED_APP.clone(), at.home.clone(), "$here/asked"] { let _ = try std.sys.Fs.remove_tree(old); let _ = try std.sys.Fs.remove(old) }
            std.sys.Fs.make_dir_all("${at.home}/.Trash")?
            std.sys.Fs.make_dir_all(at.folder)?
            bundle(INSTALLED_APP, "old")?
            bundle("$stage/BloodBar.app", "new")?
            bundle("$prepared/BloodBar.app", "new")?
            std.sys.write_text("$here/fails", "nothing")?
            // The background had prepared the same version.
            assert save_auto(at.folder, AutoState { at: auto_now(), version: "9999.0.0", folder: prepared.clone(), ready: true, worked: 5.0 })
            let u = Update { phase: .Installing, version: "9999.0.0", folder: stage.clone(), go: true }
            assert !u.settle(0, program, 1.0, at) && mark(INSTALLED_APP) == "new"
            // Whether the new one started.
            assert u.settle(code, program, 2.0, at) == (code == 0) && mark(INSTALLED_APP) == installed
            // After a success the window does that when it closes.
            if code == 0 { u.discard() }
            if code != 0 {
                let k = load_auto(at.folder)
                assert k.refused == "9999.0.0" && update_note(k, AutoPlan { next: 0.0 }, UPDATES_INSTALL, false).kind == NOTE_FAILED
                let again = known_update(k)
                assert again.caption(0.0) == ("Update to 9999.0.0 failed", "Restart failed. The previous version was restored.", "Try Again") && again.open()
                // The background leaves it alone.
                assert stage_update(at, program, UPDATES_INSTALL, false) == AUTO_NOTHING
                assert (std.sys.Fs.read_text("$here/asked") ?? "") == "check\n"
                assert finish_update(at, program, UPDATES_INSTALL, 99, false) == AUTO_NOTHING && mark(INSTALLED_APP) == "old"
                assert update_note(load_auto(at.folder), AutoPlan { next: 0.0 }, UPDATES_INSTALL, false).kind == NOTE_FAILED
                assert !std.sys.Fs.exists(prepared)?
            }
            assert !std.sys.Fs.exists(stage)?
            let _ = try std.sys.Fs.remove_tree(prepared)
        }
    }
}
'''
root = Path(__file__).resolve().parent.parent


def check_access(here):
    """The worker's own script: without write access it ends before it asks GitHub for the file."""
    apps = here / "Apps"
    app = apps / "BloodBar.app"
    work = here / "work"
    app.mkdir(parents=True)
    work.mkdir()
    curl = here / "curl"
    curl.write_text(f'#!/bin/sh\ntouch "{here}/asked-github"\nexit 9\n')
    curl.chmod(0o755)
    text = (root / "tools/update.sh").read_text().replace(APP, str(app)).replace("/usr/bin/curl", str(curl))
    assert APP not in text and text.count(str(curl)) == 1
    worker = here / "worker.sh"
    worker.write_text(text)
    # An account that is no administrator, an app that belongs to someone else, and the usual case.
    for folder, bundle, allowed in [(0o555, 0o755, False), (0o755, 0o555, False), (0o755, 0o755, True)]:
        apps.chmod(folder)
        app.chmod(bundle)
        try:
            code = subprocess.run(["/bin/bash", str(worker), "download", "1.2.3"], cwd=work, capture_output=True).returncode
        finally:
            apps.chmod(0o755)
            app.chmod(0o755)
        asked = (here / "asked-github").exists()
        assert (code != 27) == allowed and asked == (allowed and code != 26), (oct(folder), oct(bundle), code, asked)
    # What GitHub answers, or 000 without a connection. The app has other words for "too many requests".
    for status, expected in [("200", 0), ("403", 20), ("429", 20), ("404", 21), ("000", 21)]:
        curl.write_text(f'#!/bin/sh\nprintf {status}\n[ {status} = 200 ] || exit 22\nprintf "{{}}" > release.json\n')
        code = subprocess.run(["/bin/bash", str(worker), "check"], cwd=work, capture_output=True).returncode
        assert code == expected, (status, code)
    assert json.loads((work / "manifest.json").read_text())["release"] == {}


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
    (here / "manifest").write_text('{"arch":"arm64","release":{"tag_name":"v9999.0.0","draft":false,"prerelease":false,"assets":[{"name":"BloodBar-9999.0.0-macos-arm64.zip",'
                                   '"id":781,"size":9,"digest":"sha256:' + "ab" * 32 + '"}]}}')
    check_access(here)
    # One after the other: both replace the same app.
    for name in ["installing an update", "installing an update from Settings"]:
        run = subprocess.run(["blood", "test", f"bloodbar.{name}", "--engine", "native"], cwd=copy, capture_output=True, text=True)
        # A failed test does not get to its own cleaning up. Only its folders name this one.
        for stage in Path("/private/tmp").glob("bloodbar-[0-9]*-[0-9]*"):
            script = stage / "BloodBar.app/Contents/Resources/update.sh"
            if script.is_file() and str(here) in script.read_text():
                shutil.rmtree(stage)
        if run.returncode or "passed=1 failed=0" not in run.stdout + run.stderr:
            raise SystemExit(run.stdout + run.stderr)
print("Installed, refused and rolled back an update in a copy.")
