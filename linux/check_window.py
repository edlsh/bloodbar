"""Clicks through the installed GTK window with invented figures. linux/check.sh runs it with a temporary HOME and a virtual display.

The window talks to the real program, except that a live refresh is only noted: no provider is asked.
"""
import errno
import importlib.util
import json
import os
import re
import shutil
import stat
import subprocess
import sys
import time
from pathlib import Path

root, scratch = Path(sys.argv[1]), Path(sys.argv[2])
home = Path(os.environ["HOME"])
assert home.name == "home with % and spaces" and os.environ["BLOODBAR_HOME"].startswith(str(home))
settings = Path(os.environ["BLOODBAR_HOME"])
settings.mkdir(parents=True)

spec = importlib.util.spec_from_file_location("desktop", root / "desktop.py")
desktop = importlib.util.module_from_spec(spec)
sys.dont_write_bytecode = True
spec.loader.exec_module(desktop)
Gdk, GLib, Gtk = desktop.Gdk, desktop.GLib, desktop.Gtk

asked = scratch / "asked"
asked.write_text("")
ending = scratch / "ending"
ending.write_text("")
standin = scratch / "bloodbar"
signed = scratch / "signed"
# While this file exists, every check fails, and with "all" in it also reading what is known.
broken = scratch / "broken"
# While this one exists, a check does not end. With "late" in it, the check has its figures already and only its answer is late.
slow = scratch / "slow"
# While this one exists, this build cannot save keys.
keyless = scratch / "keyless"
standin.write_text(f"""#!/bin/bash
if [[ $1 = still-asking ]]; then
    trap "echo asked-to-end >>'{ending}'; exit" TERM
    echo runs >>'{ending}'
    for _ in {{1..100}}; do sleep .1; done
    exit
fi
if [[ $1 = login || $1 = logout ]]; then printf '%s\\n' "$BLOODBAR_HOME" "$@" >'{signed}'; exit; fi
if [[ $1 = desktop-setup && -e '{keyless}' ]]; then
    '{root}/bloodbar' desktop-setup | jq '.providers |= map(.keys = [] | .keyless = "No keys in this build.")'; exit
fi
[[ $1 != desktop-data || $(cat '{broken}' 2>/dev/null) != all ]] || exit 1
if [[ $1 = desktop-data && ${{2:-}} = --set ]]; then
    echo "$3" >>'{asked}'; set -- desktop-data; [[ ! -e '{broken}' ]] || exit 1
    if [[ $(cat '{slow}' 2>/dev/null) = late ]]; then
        answer=$('{root}/bloodbar' "$@"); touch '{slow}.has'
        while [[ -e '{slow}' ]]; do sleep .02; done
        printf '%s\\n' "$answer" | jq -c '.notices += [["Claude (Work) session is low", "5% left. ada@example.com"]]'; exit
    fi
    while [[ -e '{slow}' ]]; do sleep .02; done
fi
exec '{root}/bloodbar' "$@"
""")
standin.chmod(standin.stat().st_mode | stat.S_IXUSR)
desktop.CLI = str(standin)

# Stand-ins for a terminal and for Claude Code, which only has to be there. No sign-in starts.
tools = scratch / "bin"
tools.mkdir()
for name, text in (("claude", "exit 9"), ("xdg-terminal-exec", 'exec "$@" </dev/null')):
    (tools / name).write_text(f"#!/bin/sh\n{text}\n")
    (tools / name).chmod(0o755)
os.environ["PATH"] = f"{tools}:{os.environ['PATH']}"
autostart = home / ".config/autostart/sh.edl.bloodbar.desktop"

now = time.time() * 1000
hour = 3600000


def window(used, minutes, rest):
    return {"usedPercent": used, "windowMinutes": minutes, "resetsAt": now + rest}


(settings / "config.json").write_text(json.dumps({"providers": ["claude", "exa"], "refreshSeconds": 300}))
(settings / "reports.json").write_text(json.dumps([
    {"provider": "claude", "at": now, "usage": {
        "primary": window(50, 300, 4 * hour), "secondary": window(25, 10080, 84 * hour),
        "identity": {"email": "someone@example.com", "loginMethod": "Max"},
        "details": [{"title": "Keys", "rows": [{"label": "ci", "value": "$4.00", "progress": 0.25}],
                     "chart": {"kind": "line", "title": "Requests", "points": [{"label": "Mon", "value": 3}, {"label": "Tue", "value": 9}]}}]}},
    {"provider": "exa", "at": now, "usage": {"cost": {"used": 3, "limit": 10, "balance": 7, "period": "Spend"}, "costUsage": {
        "currency": "USD", "historyDays": 30, "historyLabel": "Last 30 days", "windowEnd": time.strftime("%Y-%m-%d"),
        "entries": [{"date": time.strftime("%Y-%m-%d"), "model": "invented", "cost": 2.5, "inputTokens": 10, "requests": 2, "unpricedRequestCount": 1}]}}},
]))


def saved():
    return json.loads((settings / "config.json").read_text())


def under(view):
    yield view
    if isinstance(view, Gtk.Container):
        for child in view.get_children():
            yield from under(child)


def texts(view):
    return [x.get_text() for x in under(view) if isinstance(x, Gtk.Label) and x.get_mapped()]


def press(view, name, kind=Gtk.Button):
    found = [x for x in under(view) if isinstance(x, kind) and x.get_label() == name]
    assert len(found) == 1, (name, len(found), texts(view))
    assert found[0].is_sensitive(), name
    found[0].clicked()


def until(what, true):
    end = time.monotonic() + 20
    while not true():
        assert time.monotonic() < end, (what, texts(app.window))
        Gtk.main_iteration_do(False)
        time.sleep(0.005)


def settled():
    return not app.loading and not app.processes


def shown(text):
    return any(text in x for x in texts(app.window))


def folds(name="Details"):
    return [x for x in under(app.usage) if isinstance(x, Gtk.Expander) and x.get_label() == name]


def script(*args):
    """What a script gets from the installed program while the window runs."""
    child = subprocess.Popen([str(root / "bloodbar"), *args], stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    until(f"an answer to {args}", lambda: child.poll() is not None)
    return child.returncode, child.stdout.read(), child.stderr.read()


def pixel(path, x, y=32):
    picture = desktop.GdkPixbuf.Pixbuf.new_from_file(path)
    start = y * picture.get_rowstride() + x * picture.get_n_channels()
    return tuple(picture.get_pixels()[start:start + 3])


def bar_at(path, x, y=32):
    """Whether the bar is filled there. The empty part is grey."""
    colors = pixel(path, x, y)
    return max(colors) - min(colors) > 40


def drawn(view):
    """How many colours the chart has on the screen."""
    spot = view.get_allocation()
    x, y = view.translate_coordinates(app.window, 0, 0)
    end = time.monotonic() + 0.3
    while time.monotonic() < end:
        Gtk.main_iteration_do(False)
    whole = Gdk.pixbuf_get_from_window(app.window.get_window(), 0, 0, app.window.get_allocated_width(), app.window.get_allocated_height())
    part = whole.new_subpixbuf(max(0, x), max(0, y), min(spot.width, whole.get_width() - x), min(spot.height, whole.get_height() - y))
    data, line, size = part.get_pixels(), part.get_rowstride(), part.get_n_channels()
    return len({data[r * line + c * size:r * line + c * size + 3] for r in range(part.get_height()) for c in range(part.get_width())})


def names():
    return [x for x in texts(app.usage) if x in ("Claude", "Exa")]


def checks():
    until("the first figures", lambda: settled() and app.frame)
    assert asked.read_text().split() == ["refresh"]

    # Started as at login: running, but without a window. Scripts reach it, and opening the app shows it.
    assert not app.window.get_visible()
    code, out, _ = script("window", "figures")
    figures = json.loads(out)
    assert code == 0 and figures["version"] == 1 and not figures["busy"] and not figures["failed"], out
    assert [(x["id"], x["icon"], x["old"]) for x in figures["providers"]] == [("claude", "claude", False), ("exa", "exa", False)]
    assert (root / "icons" / "claude.svg").is_file()
    first = figures["providers"][0]["quotas"][0]
    assert (first["label"], first["used"], round(first["percent"])) == ("Session", 50, 50) and first["resetsAt"] > now
    assert "someone" not in out and "example.com" not in out
    assert not app.window.get_visible()
    code, _, said = script("window", "everything")
    assert code != 0 and "Use bloodbar window" in said
    assert script("window", "refresh")[0] == 0
    until("the check that a script asked for", settled)
    assert asked.read_text().split() == ["refresh", "refresh"] and not app.window.get_visible()
    asked.write_text("refresh\n")
    assert script("menu")[0] == 0
    until("the window", app.window.get_visible)

    # Costs in words: once for all providers, and once for the one that has some.
    assert len([x for x in texts(app.window) if x == "Today  over $2.50     7 days  over $2.50     30 days  over $2.50"]) == 2, texts(app.window)

    # Forecast in words.
    assert re.search(r"Runs out in (59m|1h( 1m)?), (3h|2h 59m) early", " ".join(texts(app.usage))), texts(app.usage)

    # Details are closed at first and stay open after a refresh.
    assert [x.get_expanded() for x in folds()] == [False, False]
    folds()[0].set_expanded(True)
    inside = texts(folds()[0])
    assert {"Plan", "Max", "Keys", "ci", "$4.00"} <= set(inside) and not shown("someone"), inside
    assert any(isinstance(x, Gtk.ProgressBar) and x.get_fraction() == 0.25 for x in under(folds()[0]))
    app.refresh_by_hand()
    until("a refresh by hand", settled)
    assert asked.read_text().split() == ["refresh", "fresh"]
    assert [x.get_expanded() for x in folds()] == [True, False]

    # Charts, drawn only when they are open.
    [chart, _] = folds("Charts")
    assert not [x for x in under(chart) if isinstance(x, desktop.Chart)]
    app.window.resize(620, 900)
    chart.set_expanded(True)
    until("the charts", lambda: "Requests" in texts(chart))
    [requests] = [x for x in under(chart) if isinstance(x, desktop.Chart) and x.chart["title"] == "Requests"]
    requests.point_at(0.9)
    assert requests.note.get_text() == "Tue · 9"
    requests.point_at(None)
    assert not requests.note.get_text()
    until("a place for the chart", lambda: requests.area.get_allocated_width() > 100)
    assert drawn(requests.area) > 3
    assert desktop.spot([{"x": 0.1}, {"x": 0.5}, {"x": 0.6}], "window", 0.95) == 2
    assert [desktop.spot([1, 2, 3], "bars", x) for x in (0, 0.5, 1)] == [0, 1, 2]

    # Copy a summary.
    press(app.window, "Copy Summary")
    copied = Gtk.Clipboard.get(Gdk.SELECTION_CLIPBOARD).wait_for_text()
    assert copied.startswith("Claude\nSession: 50% left, resets in ") and "\n\nExa\n" in copied, copied

    # Order. The accounts are asked no more than before.
    assert names() == ["Claude", "Exa"]
    app.settings("claude")
    until("the page of Claude", lambda: shown("Place 1 of 2"))
    up = [x for x in under(app.prefs) if isinstance(x, Gtk.Button) and x.get_label() == "Move Up"][0]
    assert not up.is_sensitive()
    press(app.prefs, "Move Down")
    until("the new place", lambda: settled() and shown("Place 2 of 2"))
    assert saved()["providers"] == ["exa", "claude"]
    app.present_usage()
    until("the new order", lambda: names() == ["Exa", "Claude"])

    # Sign in and out, through a terminal and the provider's own tool.
    app.settings("exa")
    until("the page of Exa", lambda: shown("Place 1 of 2"))
    assert not [x for x in under(app.prefs) if isinstance(x, Gtk.Button) and (x.get_label() or "").startswith("Sign")]
    app.settings("claude")
    until("the page of Claude", lambda: shown("Runs “claude auth login” in a terminal."))
    asked.write_text("")
    press(app.prefs, "Sign In…")
    until("the sign-in", signed.exists)
    until("its arguments", lambda: signed.read_text().split("\n") == [str(settings), "login", "--provider", "claude", ""])
    until("a check after the sign-in", lambda: settled() and asked.read_text().split() == ["refresh"])
    signed.unlink()
    for answer, does in ((Gtk.ResponseType.CANCEL, False), (Gtk.ResponseType.OK, True)):
        press(app.prefs, "Sign Out…")
        [question] = [x for x in Gtk.Window.list_toplevels() if isinstance(x, Gtk.MessageDialog)]
        question.response(answer)
        if does:
            until("the sign-out", lambda: signed.exists() and signed.read_text().split("\n")[1:2] == ["logout"])
        else:
            assert not signed.exists()
    until("a check after the sign-out", lambda: settled() and len(asked.read_text().split()) == 2)
    # Without any terminal the window says what to type.
    known, desktop.TERMINALS = desktop.TERMINALS, [["no-such-terminal"]]
    press(app.prefs, "Sign In…")
    assert shown("Run this in one: bloodbar login --provider 'claude'")
    desktop.TERMINALS = known
    asked.write_text("refresh\nfresh\n")

    # A build without a keyring has no field for a key and says why.
    app.settings("exa")
    until("the page of Exa", lambda: shown("EXA_SERVICE_KEY"))
    keyless.touch()
    app.settings("exa")
    until("why no key can be saved", lambda: shown("No keys in this build."))
    assert not shown("EXA_SERVICE_KEY") and not [x for x in under(app.prefs) if isinstance(x, Gtk.Button) and x.get_label() == "Save key"]
    keyless.unlink()

    # General settings.
    app.settings()
    until("the general page", lambda: shown("Percentages show"))
    combos = [x for x in under(app.prefs) if isinstance(x, Gtk.ComboBoxText)]
    assert [x.get_active_id() for x in combos] == ["300", "left"]
    combos[1].set_active_id("used")
    until("used", lambda: settled() and saved()["showUsed"])
    until("the page again", lambda: shown("Percentages show"))
    [x for x in under(app.prefs) if isinstance(x, Gtk.ComboBoxText)][0].set_active_id("900")
    until("the interval", lambda: settled() and saved()["refreshSeconds"] == 900)
    until("the page again", lambda: shown("Percentages show"))
    # Only by hand plans no check, and the interval comes back with one. The timer still sees when figures become old.
    [x for x in under(app.prefs) if isinstance(x, Gtk.ComboBoxText)][0].set_active_id("hand")
    until("only by hand", lambda: settled() and saved()["manual"] and app.timer and app.due == float("inf"))
    until("the page again", lambda: shown("only when you choose Refresh"))
    [x for x in under(app.prefs) if isinstance(x, Gtk.ComboBoxText)][0].set_active_id("900")
    until("the timer again", lambda: settled() and not saved()["manual"] and app.timer and app.due < desktop.clock() + 901)
    until("the page again", lambda: shown("Percentages show"))
    press(app.prefs, "Notify when a session is used up or back", Gtk.CheckButton)
    until("no notices", lambda: settled() and not saved()["notify"])
    # Warnings are off until the user turns them on. Then their percentages show, here and for each provider.
    until("the page again", lambda: shown("Percentages show"))
    assert not saved()["warn"] and not shown("warn at")
    press(app.prefs, "Notify when a quota is running low", Gtk.CheckButton)
    until("the percentages", lambda: settled() and saved()["warn"] and shown("Session: warn at"))
    for typed, kept in (("70, 101", [50, 20]), ("70, 10", [70, 10])):
        field = [x for x in under(app.prefs) if isinstance(x, Gtk.Entry) and x.get_placeholder_text() == "50, 20"][0]
        field.set_text(typed)
        field.activate()
        until("an answer", lambda: settled() and shown("Session: warn at") and shown("whole numbers from 1 to 99") == (kept == [50, 20]))
        assert saved()["warnSessionAt"] == kept, saved()["warnSessionAt"]
    # The Save button beside a field saves the same as Return.
    field = [x for x in under(app.prefs) if isinstance(x, Gtk.Entry) and x.get_placeholder_text() == "50, 20"][0]
    field.set_text("35, 15")
    [save] = [x for x in field.get_parent().get_children() if isinstance(x, Gtk.Button) and x.get_label() == "Save"]
    save.clicked()
    until("a saved list", lambda: settled() and shown("Session: warn at") and saved()["warnSessionAt"] == [35, 15])
    app.settings("claude")
    until("the warnings of Claude", lambda: shown("As in General") or any(
        isinstance(x, Gtk.ComboBoxText) and x.get_active_text() == "As in General (35, 15)" for x in under(app.prefs)))
    [x for x in under(app.prefs) if isinstance(x, Gtk.ComboBoxText) and x.get_active_id() == "general"][0].set_active_id("off")
    until("no warnings for Claude's session", lambda: settled() and saved()["warnOwn"] == {"claude/session": []})
    app.settings()
    # None of these needs new figures.
    assert asked.read_text().split() == ["refresh", "fresh"]
    until("the page again", lambda: shown("Percentages show"))
    press(app.prefs, "Show service incidents", Gtk.CheckButton)
    until("no incidents", lambda: settled() and not saved()["incidents"])
    assert asked.read_text().split() == ["refresh", "fresh"]
    until("the page again", lambda: shown("Percentages show"))
    press(app.prefs, "Show extra usage", Gtk.CheckButton)
    until("no extra usage", lambda: settled() and not saved()["optionalUsage"])
    assert asked.read_text().split() == ["refresh", "fresh", "refresh"]
    app.present_usage()
    until("used figures", lambda: shown("50% used") and shown("25% used"))

    # Start at login is off until the user turns it on.
    app.settings()
    until("the page again", lambda: shown("Percentages show"))
    assert not autostart.exists()
    press(app.prefs, "Start at login", Gtk.CheckButton)
    until("the file for the login", lambda: settled() and autostart.exists())
    assert "window background" in autostart.read_text()
    until("the page again", lambda: shown("Percentages show"))
    press(app.prefs, "Start at login", Gtk.CheckButton)
    until("no file for the login", lambda: settled() and not autostart.exists())
    # A file of the user's own stays, and the window says why.
    until("the page again", lambda: shown("Percentages show"))
    own = "[Desktop Entry]\nType=Application\nName=Mine\nExec=/my/own/wrapper\n"
    autostart.write_text(own)
    press(app.prefs, "Start at login", Gtk.CheckButton)
    until("the reason", lambda: settled() and shown("has a command that BloodBar did not write"))
    assert autostart.read_text() == own
    [switch] = [x for x in under(app.prefs) if isinstance(x, Gtk.CheckButton) and x.get_label() == "Start at login"]
    assert not switch.get_active()
    autostart.unlink()

    # The tray icon is BloodBar's own until the user wants the quotas in it.
    if app.tray:
        own = str(root / "icon.png")
        assert app.tray.get_icon() == own
        app.settings()
        until("the page again", lambda: shown("Percentages show"))
        press(app.prefs, "Show quotas in the tray icon", Gtk.CheckButton)
        until("a drawn icon", lambda: settled() and app.tray.get_icon() != own)
        assert app.tray.get_icon_desc() == "Exa: Spend 30% used", app.tray.get_icon_desc()
        first = app.tray.get_icon()
        assert stat.S_IMODE(os.stat(os.path.dirname(first)).st_mode) == 0o700
        # An earlier run could not clean up.
        assert os.listdir(os.path.dirname(first)) == [os.path.basename(first)]
        # One bar: 30 percent of its 56 points are filled.
        assert [bar_at(first, x) for x in (6, 18, 24, 58)] == [True, True, False, False]
        # Claude first: two bars, and the first one warns.
        app.settings("claude")
        until("the page of Claude", lambda: shown("Place 2 of 2"))
        press(app.prefs, "Move Up")
        until("another icon", lambda: settled() and app.tray.get_icon() != first)
        second = app.tray.get_icon()
        assert app.tray.get_icon_desc() == "Claude: Session 50% used, Weekly 25% used"
        red, green, blue = pixel(second, 10, 18)
        assert red > 200 and green < 90 and blue < 90
        assert bar_at(second, 14, 42) and not bar_at(second, 24, 42)
        # The one before may still be loading in the panel. Older ones are gone.
        assert os.path.exists(first)
        broken.touch()
        app.refresh()
        until("a failed check", lambda: settled() and app.failed)
        grey = app.tray.get_icon()
        assert grey != second and not bar_at(grey, 10, 18) and not os.path.exists(first) and os.path.exists(second), grey
        assert app.tray.get_label() == "50% used" and re.search(r"25% used. Figures from \d\d:\d\d$", app.tray.get_icon_desc()), app.tray.get_icon_desc()
        app.load(False)
        until("another drawing", settled)
        assert app.failed and app.tray.get_icon() == grey
        # Even if BloodBar never works again, the figure is gone from the tray after 30 minutes.
        broken.write_text("all")
        app.frame["rows"][0]["oldAt"] = time.time() * 1000 - 1
        app.tick()
        until("no figure", lambda: settled() and app.tray.get_label() == "–")
        assert app.failed and app.tray.get_icon() == grey
        broken.unlink()
        app.refresh()
        until("a check that works again", lambda: settled() and not app.failed)
        assert app.tray.get_icon() == second and bar_at(second, 10, 18) and app.tray.get_label() == "50% used"
        # The provider can't be reached, although BloodBar itself works. The figure from before stays, until it is old.
        good = (settings / "reports.json").read_text()
        reports = json.loads(good)
        reports[0].update(at=time.time() * 1000 - 120000, tried=now, kind="network-failure", error="No answer.")
        (settings / "reports.json").write_text(json.dumps(reports))
        app.refresh()
        until("kept figures", lambda: settled() and app.frame["rows"][0]["kept"])
        assert not app.failed and app.tray.get_icon() == grey and app.tray.get_label() == "50% used"
        assert "Not reachable · Figures from" in app.tray.get_icon_desc(), app.tray.get_icon_desc()
        assert app.tray.get_menu().get_children()[2].get_label() == "Claude   50% used"
        [claude, _] = json.loads(script("window", "figures")[1])["providers"]
        assert (claude["old"], claude["kept"], claude["summary"]) == (False, True, "50% used")
        # Old, past 30 minutes, while its 5-hour reset is still inside the window from the figure's own time.
        reports[0].update(at=now - 45 * 60000, tried=now, kind="network-failure", error="No answer.")
        (settings / "reports.json").write_text(json.dumps(reports))
        app.refresh()
        until("old figures", lambda: settled() and app.frame["rows"][0]["old"])
        assert not app.failed and app.tray.get_icon() == grey and app.tray.get_label() == "–"
        assert "Not reachable · Figures from" in app.tray.get_icon_desc(), app.tray.get_icon_desc()
        app.present_usage()
        until("their age in the window", lambda: shown("Figures from") and shown("Not reachable"))
        assert app.tray.get_menu().get_children()[2].get_label() == "Claude   –"
        app.open_small()
        assert any(re.fullmatch(r"Not reachable · Figures from (\d\d \w+ )?\d\d:\d\d", x) for x in texts(app.small)), texts(app.small)
        app.small.close()
        [claude, _] = json.loads(script("window", "figures")[1])["providers"]
        assert (claude["old"], claude["kept"], claude["summary"], claude["figure"]) == (True, True, "–", "50% used")
        (settings / "reports.json").write_text(good)
        # Without a folder for the pictures, or without room in it, BloodBar goes on and shows its own icon.
        folder = os.path.dirname(first)
        assert folder == os.environ["XDG_RUNTIME_DIR"] + "/bloodbar-tray"
        shutil.rmtree(folder)
        app.refresh()
        until("a new folder", lambda: settled() and app.tray.get_icon() == second and os.path.exists(second))
        shutil.rmtree(folder)
        Path(folder).write_text("in the way")
        app.refresh()
        until("no picture", lambda: settled() and app.tray.get_icon() == own)
        assert app.timer and app.tray.get_icon_desc() == "BloodBar"
        os.unlink(folder)
        # The disk is full in the middle of a picture.
        write = Path.write_bytes

        def half(path, data):
            write(path, data[:len(data) // 2])
            raise OSError(errno.ENOSPC, "No space left on device")
        Path.write_bytes = half
        app.refresh()
        until("no half picture", lambda: settled() and app.tray.get_icon() == own)
        Path.write_bytes = write
        app.refresh()
        until("a picture again", lambda: settled() and app.tray.get_icon() == second)
        assert bar_at(second, 10, 18) and bar_at(second, 14, 42)
        app.settings()
        until("the page again", lambda: shown("Percentages show"))
        press(app.prefs, "Show quotas in the tray icon", Gtk.CheckButton)
        until("BloodBar's own icon", lambda: settled() and app.tray.get_icon() == own)
        app.settings("claude")
        until("the page of Claude", lambda: shown("Place 1 of 2"))
        press(app.prefs, "Move Down")
        until("the old order", lambda: settled() and saved()["providers"] == ["exa", "claude"])

    # Hidden names, here with a name that the service gave, go from the window and from what scripts get.
    reports = json.loads((settings / "reports.json").read_text())
    [claude] = [x for x in reports if x["provider"] == "claude"]
    claude["usage"]["primary"]["title"] = "Seat of someone@example.com"
    (settings / "reports.json").write_text(json.dumps(reports))
    for on in (True, False):
        app.settings()
        until("the page again", lambda: shown("Percentages show"))
        press(app.prefs, "Hide personal information", Gtk.CheckButton)
        until("the choice", lambda: settled() and saved()["hidePersonal"] == on)
        app.present_usage()
        until("the figures again", lambda: shown("Seat of (hidden)" if on else "Seat of redacted@example.com"))
        assert ("(hidden)" in script("window", "figures")[1]) == on
        # The command to type has the account's name, so it goes as well.
        before = (settings / "config.json").read_text()
        (settings / "config.json").write_text(json.dumps({**json.loads(before), "accounts": ["claude@Work"]}))
        known, desktop.TERMINALS = desktop.TERMINALS, [["no-such-terminal"]]
        app.settings("claude@Work")
        until("the page of the account", lambda: shown("for this account only"))
        press(app.prefs, "Sign In…")
        assert shown("Run this in one: bloodbar login --provider 'claude@Work'") != on and shown("turn off Hide personal information") == on
        assert shown("Claude (Work)") != on and shown("Claude (Account 2)") == on
        desktop.TERMINALS = known
        (settings / "config.json").write_text(before)
    # Names go at once, also while a check is running, and an answer from before that does not bring them back.
    for late in (True, False):
        slow.write_text("late" if late else "")
        asked.write_text("")
        app.settings()
        until("the page again", lambda: shown("Percentages show"))
        app.refresh()
        until("a check that does not end", lambda: asked.read_text().split() == ["refresh"] and (not late or Path(f"{slow}.has").exists()))
        press(app.prefs, "Hide personal information", Gtk.CheckButton)
        until("hidden names beside the check", lambda: "(hidden)" in json.dumps(app.frame) and shown("Leaves out emails"))
        assert app.loading and "redacted@" not in json.dumps(app.frame)
        app.present_usage()
        until("the window without names", lambda: shown("Seat of (hidden)"))
        assert shown("Refreshing…") and not shown("redacted@")
        busy = json.loads(script("window", "figures")[1])
        assert busy["busy"] and "(hidden)" in json.dumps(busy) and "redacted@" not in json.dumps(busy)
        frames, draw = [], app.draw_frame

        def note():
            frames.append(json.dumps(app.frame))
            draw()
        app.draw_frame = note
        slow.unlink()
        until("the end of the check", settled)
        del app.draw_frame
        assert frames and not [x for x in frames if "redacted@" in x] and not shown("Refreshing…")
        assert asked.read_text().split() == ["refresh"] and app.timer
        Path(f"{slow}.has").unlink(missing_ok=True)
        app.settings()
        until("the page again", lambda: shown("Percentages show"))
        press(app.prefs, "Hide personal information", Gtk.CheckButton)
        until("names again", lambda: settled() and not saved()["hidePersonal"] and "redacted@" in json.dumps(app.frame))
    # A notice from a check whose answer arrives after the switch was saved does not go out; one from an uninterrupted check does.
    notices = []
    send, Gio = app.send_notification, desktop.Gio

    class Posted:
        def __init__(self, title):
            self.title = title

        @staticmethod
        def new(title):
            return Posted(title)

        def set_body(self, body):
            self.body = body

    class Quiet:
        Notification = Posted

        def __getattr__(self, name):
            return getattr(Gio, name)

    desktop.Gio = Quiet()
    app.send_notification = lambda _, notice: notices.append((notice.title, notice.body))
    try:
        slow.write_text("late")
        asked.write_text("")
        app.refresh()
        until("a check that does not end", lambda: asked.read_text().split() == ["refresh"] and Path(f"{slow}.has").exists())
        slow.unlink()
        until("its notice", lambda: settled() and notices)
        assert ("Claude (Work) session is low", "5% left. ada@example.com") in notices, notices
        Path(f"{slow}.has").unlink(missing_ok=True)
        notices.clear()
        slow.write_text("late")
        asked.write_text("")
        app.refresh()
        until("another check that does not end", lambda: asked.read_text().split() == ["refresh"] and Path(f"{slow}.has").exists())
        app.settings()
        until("the page again", lambda: shown("Percentages show"))
        press(app.prefs, "Hide personal information", Gtk.CheckButton)
        until("hidden names beside the check", lambda: saved()["hidePersonal"] and "(hidden)" in json.dumps(app.frame))
        slow.unlink()
        until("the end of the check", settled)
        assert not [x for x in notices if "Claude (Work)" in x[0] or "ada@example.com" in x[1]], notices
        Path(f"{slow}.has").unlink(missing_ok=True)
        app.settings()
        until("the page again", lambda: shown("Percentages show"))
        press(app.prefs, "Hide personal information", Gtk.CheckButton)
        until("names again", lambda: settled() and not saved()["hidePersonal"])
    finally:
        desktop.Gio = Gio
        app.send_notification = send

    # Another check that was asked for meanwhile still comes, once.
    slow.touch()
    asked.write_text("")
    app.refresh()
    app.refresh()
    app.load(False)
    until("a drawing beside the check", lambda: app.loading and not app.reading)
    app.refresh()
    slow.unlink()
    until("both checks", lambda: settled() and len(asked.read_text().split()) == 2)
    del claude["usage"]["primary"]["title"]
    (settings / "reports.json").write_text(json.dumps(reports))

    # A mistake while drawing neither ends the checks nor loses a notice.
    told, draw = [], app.draw_frame

    def fail():
        raise RuntimeError("drawing failed on purpose")
    app.draw_frame, app.send_notification = fail, lambda _, notice: told.append(notice)
    app.run_cli = lambda args, finish, data=None: finish(True, {**app.frame, "notices": [["Title", "Words"]]})
    app.unplan()
    try:
        app.refresh()
    except RuntimeError:
        pass
    del app.draw_frame, app.send_notification, app.run_cli
    assert app.timer and len(told) == 1 and not app.loading
    # The next check comes at its time, also when the computer slept meanwhile. Before that, only what became old is drawn again.
    asked.write_text("")
    GLib.source_remove(app.timer)
    app.tick()
    assert not app.loading and app.timer
    GLib.source_remove(app.timer)
    app.frame["rows"][0].update(old=False, oldAt=time.time() * 1000 - 1)
    app.tick()
    assert app.reading and not app.loading
    until("another drawing", lambda: settled() and app.frame["rows"][0]["oldAt"] > time.time() * 1000)
    assert not asked.read_text()
    GLib.source_remove(app.timer)
    app.due = desktop.clock()
    app.tick()
    until("the next check", lambda: settled() and asked.read_text().split() == ["refresh"])
    # An hour asleep: only this clock goes on.
    awake = time.clock_gettime
    time.clock_gettime = lambda which: awake(which) + (3600 if which == time.CLOCK_BOOTTIME else 0)
    GLib.source_remove(app.timer)
    app.tick()
    until("the check after an hour asleep", lambda: settled() and asked.read_text().split() == ["refresh", "refresh"])
    time.clock_gettime = awake

    # The small window, from a script as from the tray. It follows a refresh, and closing it leaves BloodBar running.
    asked.write_text("")
    app.window.hide()
    assert script("window", "small")[0] == 0
    until("the small window", lambda: app.small and app.small.get_visible())
    assert not app.window.get_visible()
    seen = texts(app.small)
    assert [x for x in seen if x in ("Claude", "Exa")] == ["Exa", "Claude"] and "Weekly" in seen and "someone" not in " ".join(seen), seen
    assert not asked.read_text() and not any("80% used" in x for x in seen)
    reports = json.loads((settings / "reports.json").read_text())
    [claude] = [x for x in reports if x["provider"] == "claude"]
    claude["usage"]["primary"]["usedPercent"] = 80
    (settings / "reports.json").write_text(json.dumps(reports))
    press(app.small, "Refresh")
    until("a refresh from the small window", lambda: settled() and asked.read_text().split() == ["fresh"])
    assert any("80% used" in x for x in texts(app.small)), texts(app.small)
    app.small.close()
    until("no small window", lambda: not app.small.get_visible())
    # Without a figure it says why, and Escape closes it, but no other key does.
    good = (settings / "reports.json").read_text()
    reports = json.loads(good)
    reports[1] = {"provider": "exa", "at": now, "kind": "authentication-expired", "error": "Refused."}
    (settings / "reports.json").write_text(json.dumps(reports))
    app.open_small()
    app.refresh()
    until("the reason", lambda: settled() and "Sign-in needed" in texts(app.small))
    assert "!" not in texts(app.small)
    (settings / "reports.json").write_text(good)
    broken.touch()
    app.refresh()
    until("a failed check in the small window", lambda: settled() and any("The last check failed" in x for x in texts(app.small)))
    broken.unlink()
    app.refresh()
    until("figures again", lambda: settled() and not any("The last check failed" in x for x in texts(app.small)))
    for key, stays in ((Gdk.KEY_a, True), (Gdk.KEY_Escape, False)):
        event = Gdk.Event.new(Gdk.EventType.KEY_PRESS)
        event.keyval = key
        event.window = app.small.get_window()
        app.small.emit("key-press-event", event)
        assert app.small.get_visible() == stays
    app.open_small()
    press(app.small, "Open BloodBar")
    until("the large window", lambda: app.window.get_visible() and not app.small.get_visible())
    if app.tray:
        names_in_menu = [x.get_label() for x in app.tray.get_menu().get_children()]
        assert names_in_menu[:2] == ["Usage & Spend", "Small Window"], names_in_menu
        app.tray.get_menu().get_children()[1].activate()
        until("the small window from the tray", app.small.get_visible)
        app.small.close()

    # A change that cannot be saved says so and shows what is still in the file.
    app.settings()
    until("the page again", lambda: shown("Percentages show"))
    good = (settings / "config.json").read_text()
    combos = [x for x in under(app.prefs) if isinstance(x, Gtk.ComboBoxText)]
    combos[0].append("5", "Every 5 seconds")
    combos[0].set_active_id("5")
    until("the refusal", lambda: settled() and shown("Not saved."))
    assert (settings / "config.json").read_text() == good
    assert [x for x in under(app.prefs) if isinstance(x, Gtk.ComboBoxText)][0].get_active_id() == "900"


failure = []


def run():
    # The first command line makes the window.
    if app.window is None:
        return True
    try:
        checks()
        app.run_cli(["still-asking"], lambda _ok, _value: None)
        until("the check runs", lambda: ending.read_text() == "runs\n")
        # Without a tray BloodBar ends with its window. The small one does not keep it.
        app.open_small()
        app.window.close()
        GLib.timeout_add(3000, lambda: failure.append(AssertionError("still running")) or app.quit())
    except BaseException as e:
        failure.append(e)
        app.quit()
    return False


left = Path(os.environ["XDG_RUNTIME_DIR"], "bloodbar-tray")
left.mkdir()
(left / "left.png").touch()
app = desktop.Desktop()
GLib.timeout_add(50, run)
app.run(["bloodbar", "window", "background"])
if failure:
    raise failure[0]
# A check that still runs when the window closes is asked to end, so that it can see to its programs. Killed, it could not.
for _ in range(100):
    if "asked-to-end" in ending.read_text():
        break
    time.sleep(.05)
assert ending.read_text() == "runs\nasked-to-end\n", ending.read_text()
assert not app.tray or not left.exists(), "The pictures of the tray are still there"
print("Window checks passed")
