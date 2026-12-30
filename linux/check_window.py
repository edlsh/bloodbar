"""Clicks through the installed GTK window with invented figures. linux/check.sh runs it with a temporary HOME and a virtual display.

The window talks to the real program, except that a live refresh is only noted: no provider is asked.
"""
import importlib.util
import json
import os
import re
import stat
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
standin.write_text(f"""#!/bin/bash
if [[ $1 = still-asking ]]; then
    trap "echo asked-to-end >>'{ending}'; exit" TERM
    echo runs >>'{ending}'
    for _ in {{1..100}}; do sleep .1; done
    exit
fi
if [[ $1 = desktop-data && ${{2:-}} = --set ]]; then echo "$3" >>'{asked}'; set -- desktop-data; fi
exec '{root}/bloodbar' "$@"
""")
standin.chmod(standin.stat().st_mode | stat.S_IXUSR)
desktop.CLI = str(standin)

now = time.time() * 1000
hour = 3600000


def window(used, minutes, rest):
    return {"usedPercent": used, "windowMinutes": minutes, "resetsAt": now + rest}


(settings / "config.json").write_text(json.dumps({"providers": ["claude", "exa"], "refreshSeconds": 300}))
(settings / "reports.json").write_text(json.dumps([
    {"provider": "claude", "at": now, "usage": {
        "primary": window(50, 300, 4 * hour), "secondary": window(25, 10080, 84 * hour),
        "identity": {"email": "someone@example.com", "loginMethod": "Max"},
        "details": [{"title": "Keys", "rows": [{"label": "ci", "value": "$4.00", "progress": 0.25}]}]}},
    {"provider": "exa", "at": now, "usage": {"cost": {"used": 3, "balance": 7, "period": "Spend"}}},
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


def folds():
    return [x for x in under(app.usage) if isinstance(x, Gtk.Expander)]


def names():
    return [x for x in texts(app.usage) if x in ("Claude", "Exa")]


def checks():
    until("the first figures", lambda: settled() and app.frame)
    assert asked.read_text().split() == ["refresh"]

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
    press(app.prefs, "Notify when a session is used up or back", Gtk.CheckButton)
    until("no notices", lambda: settled() and not saved()["notify"])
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
    except BaseException as e:
        failure.append(e)
    app.quit()
    return False


app = desktop.Desktop()
GLib.timeout_add(50, run)
app.run(["bloodbar"])
if failure:
    raise failure[0]
# A check that still runs when the window closes is asked to end, so that it can see to its programs. Killed, it could not.
for _ in range(100):
    if "asked-to-end" in ending.read_text():
        break
    time.sleep(.05)
assert ending.read_text() == "runs\nasked-to-end\n", ending.read_text()
print("Window checks passed")
