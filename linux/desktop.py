"""GTK desktop for BloodBar. The Blood CLI owns refreshes, accounts and key storage."""
import io
import json
import os
import shutil
import signal
import subprocess
import sys
import time
from datetime import datetime
from pathlib import Path

APP = "sh.edl.bloodbar"


def ask_window(args):
    """Hands a command to the window that is open, through the user's own D-Bus session. Scripts call this often, so it loads no GTK."""
    try:
        from gi.repository import Gio, GLib
    except ImportError:
        sys.exit("Install python3-gi.")
    client = Gio.Application(application_id=APP, flags=Gio.ApplicationFlags.IS_LAUNCHER | Gio.ApplicationFlags.HANDLES_COMMAND_LINE)
    try:
        client.register(None)
        there = client.get_is_remote()
    except GLib.Error:
        there = False
    # Without a D-Bus session, as in a cron job, registering works although no window is there.
    if not there:
        sys.exit("BloodBar's window is not running. Start it with bloodbar menu.")
    sys.exit(client.run(["bloodbar", *args]))


if __name__ == "__main__" and sys.argv[1:2] == ["window"] and sys.argv[2:3] not in (["background"], ["small"]):
    ask_window(sys.argv[1:])

try:
    import gi
    gi.require_version("Gtk", "3.0")
    gi.require_version("Gdk", "3.0")
    gi.require_version("GdkPixbuf", "2.0")
    from gi.repository import Gdk, GdkPixbuf, Gio, GLib, Gtk
except (ImportError, ValueError):
    sys.exit("Install python3-gi and gir1.2-gtk-3.0, or use bloodbar usage in a terminal.")

try:
    gi.require_version("AyatanaAppIndicator3", "0.1")
    from gi.repository import AyatanaAppIndicator3 as Indicator
except (ImportError, ValueError):
    Indicator = None

try:
    gi.require_foreign("cairo")
    CAN_DRAW = True
except ImportError:
    CAN_DRAW = False

ROOT = Path(__file__).resolve().parent
CLI = str(ROOT / "bloodbar")
# How each takes a command. The first two are the user's own choice of a terminal.
TERMINALS = [["xdg-terminal-exec"], ["x-terminal-emulator", "-e"], ["gnome-terminal", "--"], ["konsole", "-e"], ["xterm", "-e"]]
# The window stays open so that the result can be read, and BloodBar checks again.
IN_TERMINAL = '"$0" "$@"; "$0" window refresh >/dev/null 2>&1; printf "\\nPress Enter to close this window. "; read -r _'


def box(vertical=False, gap=8):
    return Gtk.Box(orientation=Gtk.Orientation.VERTICAL if vertical else Gtk.Orientation.HORIZONTAL, spacing=gap)


def label(text, align=0):
    view = Gtk.Label(label=text, xalign=align)
    view.set_line_wrap(True)
    return view


def button(text, action):
    view = Gtk.Button(label=text)
    view.connect("clicked", lambda _: action())
    return view


def clear(view):
    for item in view.get_children():
        item.destroy()


def scroll(child):
    pane = Gtk.ScrolledWindow()
    pane.set_policy(Gtk.PolicyType.NEVER, Gtk.PolicyType.AUTOMATIC)
    pane.add(child)
    return pane


def clock():
    """Seconds that also pass while the computer sleeps."""
    return time.clock_gettime(time.CLOCK_BOOTTIME)


def taken(row):
    """When the figures are from, in the time of this computer."""
    seen = datetime.fromtimestamp((row["seen"] or row["at"]) / 1000)
    day = "" if seen.date() == datetime.now().date() else "%d %b "
    return seen.strftime(("Figures from " if row["seen"] or row["old"] or row["kept"] else "Checked ") + day + "%H:%M")


def draw_tray(path, quotas, accent, old):
    """An icon with a bar for each of these one or two quotas. Panels scale it, so it has only a few large shapes."""
    import cairo
    surface = cairo.ImageSurface(cairo.FORMAT_ARGB32, 64, 64)
    pen = cairo.Context(surface)
    for i, q in enumerate(quotas):
        top = 24 if len(quotas) == 1 else 12 + 24 * i
        for wide, color in ((56, (.5, .5, .5, .55)), (56 * q["percent"] / 100, (.65, .65, .65, 1) if old else (.9, .2, .24, 1) if q["warn"] else accent)):
            pen.set_source_rgba(*color)
            pen.rectangle(4, top, wide, 16)
            pen.fill()
    picture = io.BytesIO()
    surface.write_to_png(picture)
    # A disk that is full must not leave half a picture under the right name.
    new = path.with_suffix(".new")
    new.write_bytes(picture.getvalue())
    new.replace(path)


def spot(points, kind, share):
    """The point under the pointer, which is at this share of the width."""
    if kind == "window":
        return min(range(len(points)), key=lambda i: abs(points[i]["x"] - share))
    return max(0, min(len(points) - 1, int(share * len(points))))


class Chart(Gtk.Box):
    """One chart. The words come from the CLI; pointing at a place shows its figures."""
    def __init__(self, chart):
        super().__init__(orientation=Gtk.Orientation.VERTICAL, spacing=2)
        self.set_margin_top(6)
        self.chart = chart
        self.points = chart["points"]
        self.at = None
        head = box()
        head.pack_start(label(chart["title"]), True, True, 0)
        self.note = label("", 1)
        self.note.get_style_context().add_class("bloodbar-secondary")
        head.add(self.note)
        self.add(head)
        self.area = Gtk.DrawingArea()
        self.area.set_size_request(-1, 56)
        self.area.add_events(Gdk.EventMask.POINTER_MOTION_MASK | Gdk.EventMask.LEAVE_NOTIFY_MASK)
        self.area.connect("draw", self.draw)
        self.area.connect("motion-notify-event", lambda area, event: self.point_at(event.x / max(1, area.get_allocated_width())))
        self.area.connect("leave-notify-event", lambda *_: self.point_at(None))
        self.area.get_accessible().set_name(f"{chart['title']}. {self.points[-1]['note']}")
        self.add(self.area)
        ends = box()
        for text, side in ((chart["first"], 0), (chart["last"], 1)):
            end = label(text, side)
            end.get_style_context().add_class("bloodbar-secondary")
            ends.pack_start(end, True, True, 0)
        self.add(ends)

    def point_at(self, share):
        self.at = None if share is None else spot(self.points, self.chart["kind"], share)
        self.note.set_text("" if self.at is None else self.points[self.at]["note"])
        self.area.queue_draw()

    def draw(self, area, pen):
        wide, high = area.get_allocated_width(), area.get_allocated_height()
        style = area.get_style_context()
        ink = style.get_color(style.get_state())
        found, accent = style.lookup_color("theme_selected_bg_color")
        accent = accent if found else ink
        kind, points = self.chart["kind"], self.points
        values = [p["value"] for p in points]
        low, top = min(0, *values), self.chart["top"] or max(0, *values)
        unit = (high - 2) / ((top - low) or 1)
        base = 1 + top * unit
        step = wide / len(points)

        def paint(color, alpha):
            pen.set_source_rgba(color.red, color.green, color.blue, alpha)
        paint(ink, .25)
        pen.rectangle(0, base, wide, 1)
        pen.fill()
        if kind == "bars":
            for i, value in enumerate(values):
                paint(accent, 1 if self.at in (None, i) else .5)
                tall = max(1, abs(value) * unit) if value else 0
                gap = min(3, step / 4)
                pen.rectangle(step * i + gap / 2, base - (tall if value > 0 else 0), step - gap, tall)
                pen.fill()
            return False
        if kind == "window":
            # Even use from the start to the reset.
            pen.set_line_width(1)
            pen.move_to(0, 1)
            pen.line_to(wide, base)
            pen.stroke()
        spots = [(wide * p["x"] if kind == "window" else step * (i + .5), base - p["value"] * unit) for i, p in enumerate(points)]
        paint(accent, 1)
        pen.set_line_width(2)
        for x, y in spots:
            pen.line_to(x, y)
        pen.stroke()
        x, y = spots[-1 if self.at is None else self.at]
        pen.arc(max(3, min(wide - 3, x)), max(3, min(high - 3, y)), 3, 0, 6.2832)
        pen.fill()
        return False


class Desktop(Gtk.Application):
    def __init__(self):
        super().__init__(application_id=APP, flags=Gio.ApplicationFlags.HANDLES_COMMAND_LINE)
        self.window = self.small = self.tray = self.feed = self.timer = None
        # Drawn tray icons, in a folder that only this user can read, and the last ones. A panel may still be loading the one before.
        self.icons = Path(GLib.get_user_runtime_dir()) / "bloodbar-tray"
        self.drawn = []
        self.choices_revision = 0
        # Whether a check runs, whether another one is wanted after it, and whether what is known is being read.
        self.loading = self.queued = self.reading = False
        # Grows with each saved setting and each check that ended. What was read before that may be out of date.
        self.news = 0
        self.asked = self.due = 0
        self.by_hand = False
        self.focus_id = ""
        self.problem = ""
        self.failed = self.had_tray = False
        self.opened = set()
        self.frame = None
        self.processes = set()

    def do_command_line(self, request):
        command, what = (request.get_arguments()[1:] + ["", ""])[:2]
        if self.window is None:
            self.build()
            self.load(False)
            self.refresh()
        elif command == "window" and what == "refresh":
            # Not as by hand: a script may ask often, and some answers cost money.
            self.refresh()
        if command == "window":
            if what == "figures":
                request.print_literal(json.dumps(self.figures()) + "\n")
            elif what == "small":
                self.open_small()
            elif what == "quit":
                # The one who asked gets the answer first.
                GLib.idle_add(self.quit)
            return 0
        if command == "settings":
            self.settings(what)
        else:
            self.stack.set_visible_child_name("usage")
        self.window.present()
        return 0

    def figures(self):
        """What scripts get. docs/LINUX.md describes it. Nothing here says who is signed in."""
        frame = self.frame or {"rows": [], "text": ""}
        return {"version": 1, "busy": self.loading, "failed": self.failed, "text": frame["text"], "spending": frame.get("spending"),
                "providers": [{key: row[key] for key in ("id", "name", "icon", "figure", "summary", "note", "at", "seen", "old", "kept", "quotas")}
                              for row in frame["rows"]]}

    def build(self):
        self.window = Gtk.ApplicationWindow(application=self, title="BloodBar")
        self.window.set_default_size(570, 480)
        style = Gtk.CssProvider()
        style.load_from_data(b"""
            .bloodbar-provider { font-weight: 600; font-size: 1.1em; }
            .bloodbar-heading { font-weight: 600; }
            .bloodbar-secondary { opacity: .72; }
            .bloodbar-mark { background: #303033; border-radius: 5px; padding: 4px; }
            .bloodbar-limit trough, .bloodbar-limit progress { min-height: 5px; border-radius: 3px; }
            .bloodbar-warning progress, progressbar.bloodbar-warning > trough > progress { background: #e5343d; border-color: #e5343d; }
            .bloodbar-warning label { font-weight: bold; }
            .bloodbar-early { color: #e5343d; }
        """)
        Gtk.StyleContext.add_provider_for_screen(Gdk.Screen.get_default(), style,
                                                 Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION)
        self.window.set_icon_from_file(str(ROOT / "icon.png"))
        top = Gtk.HeaderBar(title="BloodBar", show_close_button=True)
        self.window.set_titlebar(top)
        self.reload = button("Refresh", self.refresh_by_hand)
        top.pack_start(self.reload)
        top.pack_end(button("Quit", self.quit))
        self.stack = Gtk.Stack()
        self.window.add(self.stack)
        self.status = label("Loading…")
        self.usage = box(True)
        page = box(True)
        page.set_border_width(12)
        head = box()
        head.pack_start(self.status, True, True, 0)
        self.copy = button("Copy Summary", self.copy_summary)
        self.copy.set_sensitive(False)
        head.add(self.copy)
        page.pack_start(head, False, False, 0)
        page.pack_start(scroll(self.usage), True, True, 0)
        self.stack.add_named(page, "usage")
        self.prefs = box(True)
        self.prefs.set_border_width(12)
        self.stack.add_named(self.prefs, "settings")
        self.switch = button("Settings", self.toggle)
        top.pack_end(self.switch)
        self.stack.connect("notify::visible-child-name", lambda *_: self.switch.set_label(
            "Usage" if self.stack.get_visible_child_name() == "settings" else "Settings"))
        # The window itself opens later, or never when BloodBar starts at login.
        top.show_all()
        self.stack.show_all()
        if Indicator:
            self.tray = Indicator.Indicator.new("bloodbar", str(ROOT / "icon.png"),
                                              Indicator.IndicatorCategory.APPLICATION_STATUS)
            self.tray.set_status(Indicator.IndicatorStatus.ACTIVE)
            self.tray.connect("connection-changed", self.connection_changed)
            self.window.connect("delete-event", self.hide_if_tray)

    def connection_changed(self, _tray, connected):
        # A tray that goes away must not leave BloodBar out of reach. One that was never there is no reason to open a window.
        if self.had_tray and not connected and not self.window.get_visible():
            self.window.present()
        self.had_tray = connected

    def hide_if_tray(self, window, _event):
        if self.tray.get_property("connected"):
            window.hide()
            return True
        return False

    def run_cli(self, args, finish, data=None):
        flags = Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_SILENCE
        if data is not None:
            flags |= Gio.SubprocessFlags.STDIN_PIPE
        child = Gio.Subprocess.new([CLI, *args], flags)
        self.processes.add(child)

        def done(process, result):
            self.processes.discard(process)
            try:
                _, out, _ = process.communicate_utf8_finish(result)
                ok = process.get_successful()
                value = json.loads(out) if out.strip() else None
            except (GLib.Error, ValueError):
                ok, value = False, None
            finish(ok, value)
        child.communicate_utf8_async(data, None, done)

    def manual_setting(self):
        """Only the user's choice, for when no frame has said it yet. The folder follows settings_folder in settings.blood."""
        own = os.environ.get("BLOODBAR_HOME", "")
        folder = Path(own) if own.startswith("/") else Path.home() / ".config" / "bloodbar"
        try:
            return json.loads((folder / "config.json").read_text(encoding="utf-8")).get("manual") is True
        except (OSError, ValueError):
            return False

    def refresh_by_hand(self):
        # Only then may BloodBar pay again for an answer that costs money.
        self.by_hand = True
        self.refresh()

    def refresh(self):
        self.load(True)

    def load(self, live):
        """Draws what is known, also beside a check that is running. Only a live load asks the providers."""
        if live and self.loading:
            self.queued = True
            return
        if not live and self.reading:
            self.news += 1
            return
        if live:
            self.loading = True
            self.reload.set_sensitive(False)
            self.status.set_text("Refreshing…")
            self.unplan()
        else:
            self.reading = True
        began = self.news

        def done(ok, frame):
            works = bool(ok and frame)
            # Otherwise this can still have the names that the user hides meanwhile, or figures from before a check.
            current = began == self.news
            if live:
                self.loading = False
                self.reload.set_sensitive(True)
                self.asked = clock()
                self.news += 1
            else:
                self.reading = False
            # Reading what is known already does not make up for a check that failed.
            if live or not works:
                self.failed = not works
            if works and current:
                self.frame = frame
            for row in self.frame["rows"] if self.failed and self.frame else []:
                row["kept"] = row["old"] or bool(row["oldAt"])
                if row["oldAt"] and row["oldAt"] / 1000 <= time.time():
                    row.update(old=True, summary="–")
            # Before anything is drawn, so that a mistake there cannot end the checks. A redraw in between does not put off the next one.
            # 0 means only by hand, also after a refresh that failed. The timer goes on, because figures still become old.
            if not self.loading:
                pause = self.frame["seconds"] if self.frame else (0 if self.manual_setting() else 300)
                self.due = self.asked + (pause if works else 300) if pause else float("inf")
                self.plan()
            for title, body in frame["notices"] if works and current else []:
                notice = Gio.Notification.new(title)
                notice.set_body(body)
                self.send_notification(None, notice)
            try:
                if self.frame and (current or not works):
                    self.draw_frame()
                if self.loading:
                    self.status.set_text("Refreshing…")
                elif self.failed:
                    self.status.set_text("Refresh failed. Check the configuration with bloodbar providers.")
                if works and current:
                    self.serve_feed(frame["feed"])
            finally:
                if not current:
                    self.load(False)
                if live and self.queued:
                    self.queued = False
                    self.load(True)

        how = "fresh" if self.by_hand else "refresh"
        self.by_hand &= not live
        self.run_cli(["desktop-data"] + (["--set", how] if live else []), done)

    def copy_summary(self):
        if self.frame and self.frame["text"]:
            Gtk.Clipboard.get(Gdk.SELECTION_CLIPBOARD).set_text(self.frame["text"], -1)

    def ages(self):
        """In how many seconds each of the figures will be too old to look like new ones."""
        return [row["oldAt"] / 1000 - time.time() for row in self.frame["rows"] if row["oldAt"] and not row["old"]] if self.frame else []

    def unplan(self):
        if self.timer:
            GLib.source_remove(self.timer)
            self.timer = None

    def plan(self):
        self.unplan()
        # A timer stands still while the computer sleeps, so none is long.
        self.timer = GLib.timeout_add_seconds(max(1, int(min(60, self.due - clock(), *self.ages())) + 1), self.tick)

    def tick(self):
        self.timer = None
        if clock() >= self.due:
            self.refresh()
        elif min(self.ages(), default=1) <= 0:
            self.load(False)
        else:
            self.plan()
        return False

    def serve_feed(self, enabled):
        if self.feed and (not enabled or self.feed.poll() is not None):
            self.feed.stdin.close()
            self.feed = None
        if enabled and not self.feed:
            self.feed = subprocess.Popen([CLI, "feed", "serve"], stdin=subprocess.PIPE)

    def draw_frame(self):
        clear(self.usage)
        rows = self.frame["rows"]
        self.copy.set_sensitive(bool(self.frame["text"]))
        self.status.set_text(self.frame["spent"] or ("Usage" if rows else "Enable a provider in Settings."))
        if self.frame["charts"]:
            self.usage.add(self.fold("Spending charts", "charts", self.chart_page(self.frame["charts"])))
        for row in rows:
            content = box(True, 5)
            content.set_border_width(10)
            title = self.heading(row)
            if row["at"]:
                when = label(taken(row))
                when.get_style_context().add_class("bloodbar-secondary")
                title.add(when)
            title.add(button("Configure", lambda ident=row["id"]: self.settings(ident)))
            content.add(title)
            if not row["quotas"]:
                content.add(label(row["figure"]))
            for q in row["quotas"]:
                content.add(self.quota_line(q, 110))
                if q["forecast"]:
                    early = label(q["forecast"])
                    early.set_margin_start(118)
                    early.get_style_context().add_class("bloodbar-early")
                    content.add(early)
            if row["spent"]:
                costs = label(row["spent"])
                costs.get_style_context().add_class("bloodbar-secondary")
                content.add(costs)
            for text in row.get("managed", []):
                line = label(text)
                line.get_style_context().add_class("bloodbar-secondary")
                content.add(line)
            if row["note"]:
                content.add(label(row["note"]))
            if row["details"]:
                content.add(self.fold("Details", row["id"], lambda page, r=row: self.details(page, r)))
            if row["charts"]:
                content.add(self.fold("Charts", row["id"] + "/charts", self.chart_page(row["charts"])))
            panel = Gtk.Frame()
            panel.add(content)
            self.usage.add(panel)
        self.usage.show_all()
        if self.small and self.small.get_visible():
            self.draw_small()
        if self.tray:
            self.draw_icon()
            menu = Gtk.Menu()
            for name, action in [("Usage & Spend", self.present_usage), ("Small Window", self.open_small), *[
                (row["name"] + "   " + row["summary"], lambda ident=row["id"]: self.settings(ident)) for row in rows
            ], ("Refresh", self.refresh_by_hand), ("Copy Summary", self.copy_summary), ("Settings", self.settings), ("Quit", self.quit)]:
                item = Gtk.MenuItem(label=name)
                item.connect("activate", lambda _, run=action: run())
                menu.append(item)
                if action == self.open_small:
                    small = item
            menu.show_all()
            # For panels that pass on a middle click. The tray must let go of the old item before its menu goes away.
            self.tray.set_secondary_activate_target(None)
            self.tray.set_menu(menu)
            self.tray.set_secondary_activate_target(small)
            self.tray.set_label(rows[0]["summary"] if rows else "", "")

    def heading(self, row):
        title = box()
        icon = ROOT / "icons" / (row["icon"] + ".svg")
        if icon.is_file():
            try:
                mark = GdkPixbuf.Pixbuf.new_from_file_at_scale(str(icon), 18, 18, True)
            except GLib.Error:
                pass  # A system without the SVG loader still has the full name.
            else:
                image = Gtk.Image.new_from_pixbuf(mark)
                image.set_valign(Gtk.Align.CENTER)
                image.get_style_context().add_class("bloodbar-mark")
                title.add(image)
        provider = label(row["name"])
        provider.get_style_context().add_class("bloodbar-provider")
        title.pack_start(provider, True, True, 0)
        return title

    def quota_line(self, q, room):
        line = box()
        name = label(q["label"])
        name.set_size_request(room, -1)
        line.add(name)
        bar = Gtk.ProgressBar(fraction=q["percent"] / 100, valign=Gtk.Align.CENTER)
        bar.get_style_context().add_class("bloodbar-limit")
        if q["warn"]:
            line.get_style_context().add_class("bloodbar-warning")
        line.pack_start(bar, True, True, 0)
        remaining = ("⚠ " if q["warn"] else "") + q["figure"]
        if q["reset"]:
            remaining += " · " + q["reset"]
        figure = label(remaining, 1)
        figure.set_size_request(146, -1)
        line.add(figure)
        return line

    def draw_icon(self):
        """The quotas of the first provider as the tray icon, when the user wants that. Otherwise BloodBar's own icon."""
        rows = self.frame["rows"]
        quotas = rows[0]["quotas"][:2] if rows and self.frame["tray"] and CAN_DRAW else []
        path, words = ROOT / "icon.png", "BloodBar"
        if quotas:
            try:
                path = self.quota_icon(quotas, rows[0]["old"] or rows[0]["kept"])
                words = rows[0]["name"] + ": " + ", ".join(f"{q['label']} {q['figure']}" for q in quotas)
                if rows[0]["old"] or rows[0]["kept"]:
                    words += ". " + self.standing(rows[0])
            except OSError:
                pass  # No room or no folder for a picture. BloodBar's own icon is better than an old one.
        if self.tray.get_icon() != str(path) or self.tray.get_icon_desc() != words:
            self.tray.set_icon_full(str(path), words)

    def quota_icon(self, quotas, old):
        found, color = self.window.get_style_context().lookup_color("theme_selected_bg_color")
        accent = (color.red, color.green, color.blue, 1) if found else (.21, .52, .89, 1)
        # Panels remember an icon by its name, so another picture needs another name.
        state = [f"{round(q['percent'])}{'w' if q['warn'] else ''}" for q in quotas]
        path = self.icons / f"{'-'.join(state)}-{'old' if old else ''.join(f'{round(255 * x):02x}' for x in accent[:3])}.png"
        if not self.drawn:
            # What a run left that could not clean up, perhaps of another version.
            shutil.rmtree(self.icons, ignore_errors=True)
        self.icons.mkdir(mode=0o700, parents=True, exist_ok=True)
        if not path.exists():
            draw_tray(path, quotas, accent, old)
        self.drawn = [x for x in self.drawn if x != path] + [path]
        for before in self.drawn[:-2]:
            before.unlink(missing_ok=True)
        self.drawn = self.drawn[-2:]
        return path

    def standing(self, row):
        """What is wrong with a provider or its figures, or nothing."""
        return " · ".join(x for x in (row["note"], taken(row) if row["old"] or row["kept"] else "") if x)

    def open_small(self):
        if not self.small:
            # Not one of the application's windows: BloodBar must not go on out of reach because this one still exists.
            self.small = Gtk.Window(title="BloodBar", type_hint=Gdk.WindowTypeHint.UTILITY, skip_taskbar_hint=True,
                                    window_position=Gtk.WindowPosition.MOUSE, default_width=360)
            self.small.set_icon_from_file(str(ROOT / "icon.png"))
            self.small.connect("delete-event", lambda window, _: window.hide() or True)
            self.small.connect("key-press-event", lambda window, event: window.hide() if event.keyval == Gdk.KEY_Escape else None)
            page = box(True)
            page.set_border_width(10)
            self.glance = box(True, 5)
            pane = scroll(self.glance)
            pane.set_propagate_natural_height(True)
            pane.set_max_content_height(560)
            page.pack_start(pane, True, True, 0)
            line = box()
            line.pack_start(button("Open BloodBar", lambda: (self.small.hide(), self.present_usage())), True, True, 0)
            line.pack_start(button("Refresh", self.refresh_by_hand), True, True, 0)
            page.add(line)
            self.small.add(page)
            page.show_all()
        self.draw_small()
        self.small.present()

    def draw_small(self):
        clear(self.glance)
        rows = self.frame["rows"] if self.frame else []
        if not rows:
            self.glance.add(label("Enable a provider in Settings." if self.frame else "Loading…"))
        elif self.failed:
            self.glance.add(label("The last check failed. These figures are older."))
        for row in rows:
            self.glance.add(self.heading(row))
            for q in row["quotas"]:
                self.glance.add(self.quota_line(q, 80))
            if not row["quotas"] and not (row["figure"] == "!" and row["note"]):
                self.glance.add(label(row["figure"]))
            if self.standing(row):
                note = label(self.standing(row))
                note.get_style_context().add_class("bloodbar-secondary")
                self.glance.add(note)
        self.glance.show_all()

    def fold(self, title, key, fill):
        """A closed part that stays open after a refresh. `fill` makes its content once it is open."""
        fold = Gtk.Expander(label=title, expanded=key in self.opened)
        page = box(True, 4)
        page.set_margin_start(14)
        fold.add(page)

        def turned(*_):
            (self.opened.add if fold.get_expanded() else self.opened.discard)(key)
            if fold.get_expanded() and not page.get_children():
                fill(page)
                page.show_all()
        fold.connect("notify::expanded", turned)
        turned()
        return fold

    def chart_page(self, charts):
        def fill(page):
            for chart in charts if CAN_DRAW else []:
                page.add(Chart(chart))
            if not CAN_DRAW:
                page.add(label("Install python3-gi-cairo to see charts."))
        return fill

    def details(self, page, row):
        for part in row["details"]:
            if part["title"]:
                title = label(part["title"])
                title.set_margin_top(6)
                title.get_style_context().add_class("bloodbar-heading")
                page.add(title)
            if part["note"]:
                page.add(label(part["note"]))
            for fact in part["rows"]:
                line = box(gap=12)
                line.pack_start(label(fact["label"]), True, True, 0)
                value = label(fact["value"], 1)
                if fact["warn"]:
                    value.get_style_context().add_class("bloodbar-early")
                line.pack_start(value, True, True, 0)
                page.add(line)
                if fact.get("share") is not None:
                    bar = Gtk.ProgressBar(fraction=fact["share"])
                    bar.get_style_context().add_class("bloodbar-limit")
                    if fact["warn"]:
                        bar.get_style_context().add_class("bloodbar-warning")
                    page.add(bar)
                if fact["more"]:
                    more = label(fact["more"])
                    more.get_style_context().add_class("bloodbar-secondary")
                    page.add(more)

    def present_usage(self):
        self.stack.set_visible_child_name("usage")
        self.window.present()

    def toggle(self):
        if self.stack.get_visible_child_name() == "settings":
            self.present_usage()
        else:
            self.settings()

    def settings(self, ident=""):
        self.focus_id = ident
        self.stack.set_visible_child_name("settings")
        self.window.present()
        self.choices_revision += 1
        revision = self.choices_revision
        self.run_cli(["desktop-setup"], lambda ok, data:
                     self.choices(ok, data) if revision == self.choices_revision else None)

    def choices(self, ok, setup):
        clear(self.prefs)
        if not ok or not setup:
            self.prefs.add(label("Could not read the provider list."))
            self.prefs.show_all()
            return
        find = Gtk.SearchEntry(placeholder_text="Find a provider")
        self.prefs.add(find)
        body = box()
        listing = Gtk.ListBox()
        listing.set_selection_mode(Gtk.SelectionMode.SINGLE)
        listing.set_filter_func(lambda row: find.get_text().casefold() in row.provider["name"].casefold())
        find.connect("search-changed", lambda _: listing.invalidate_filter())
        side = scroll(listing)
        side.set_size_request(200, -1)
        body.add(side)
        detail = box(True)
        detail.set_border_width(6)
        body.pack_start(scroll(detail), True, True, 0)
        self.prefs.pack_start(body, True, True, 0)
        focus = None
        # Those that are on come first, in the user's order.
        providers = sorted(setup["providers"], key=lambda x: (not x["on"], "" if x["on"] else x["name"].casefold()))
        for p in [{"id": "general", "name": "General", "lines": setup["general"]}, *providers]:
            row = Gtk.ListBoxRow()
            row.provider = p
            row.set_border_width(5)
            row.add(label(p["name"] if p["id"] == "general" else ("● " if p["on"] else "○ ") + p["name"]))
            listing.add(row)
            if p["id"] == self.focus_id:
                focus = row
        listing.connect("row-selected", lambda _, row: self.show_choice(detail, row.provider) if row else None)
        self.prefs.show_all()
        listing.select_row(focus or listing.get_row_at_index(0))

    def show_choice(self, detail, p):
        clear(detail)
        detail.add(label(p["name"]))
        message = label(self.problem)
        self.problem = ""
        detail.add(message)
        if p["id"] == "general":
            self.general(detail, "general", p["lines"])
        else:
            self.configure(detail, p, message)
        detail.show_all()

    def change(self, detail, page, key, text="", ask=False):
        """Saves one setting, then shows what is in the file. `ask` also gets new figures from the providers."""
        detail.set_sensitive(False)

        def done(ok, answer):
            why = answer.get("error") if isinstance(answer, dict) else None
            self.problem = "" if ok else "Not saved. " + (why or "Check the configuration with bloodbar providers.")
            self.settings(page)
            if ok:
                # At once, because someone who hides the names may be about to share the screen.
                self.news += 1
                self.load(False)
                if ask:
                    self.load(True)
        self.run_cli(["desktop-change", "--json", "--name", key, "--value", text], done)

    def general(self, detail, page, lines):
        for line in lines:
            key = line["key"]
            if line.get("hint") is not None:
                control = box()
                field = Gtk.Entry(text=line["now"], placeholder_text=line["hint"])
                control.pack_start(field, True, True, 0)

                def store(k=key, entry=field):
                    self.change(detail, page, k, entry.get_text())
                field.connect("activate", lambda _, run=store: run())
                control.add(button("Save", store))
                title = label(line["title"])
                title.set_mnemonic_widget(field)
                detail.add(title)
            elif line["options"]:
                control = Gtk.ComboBoxText()
                for value, title in line["options"]:
                    control.append(value, title)
                control.set_active_id(line["now"])
                control.connect("changed", lambda sel, k=key: self.change(detail, page, k, sel.get_active_id()))
                title = label(line["title"])
                title.set_mnemonic_widget(control)
                detail.add(title)
            else:
                control = Gtk.CheckButton(label=line["title"], active=line["now"] == "on")
                # Only these change what the providers are asked. Without incidents there is nothing new to ask.
                control.connect("toggled", lambda sel, k=key: self.change(
                    detail, page, k, "on" if sel.get_active() else "off",
                    k == "extra" or (k == "incidents" and sel.get_active())))
            detail.add(control)
            if line["note"]:
                note = label(line["note"])
                note.set_margin_bottom(8)
                note.get_style_context().add_class("bloodbar-secondary")
                detail.add(note)

    def configure(self, detail, p, message):
        ident = p["id"]

        def save(args, data=None):
            detail.set_sensitive(False)

            def done(ok, _):
                detail.set_sensitive(True)
                if ok:
                    self.settings(ident)
                    self.refresh()
                else:
                    message.set_text("Not saved. Check your input and unlock your desktop keyring.")
            self.run_cli([*args, "--provider", ident], done, data)

        active = Gtk.CheckButton(label="Show in BloodBar", active=p["on"])
        active.connect("toggled", lambda toggle: save(["enable" if toggle.get_active() else "disable"]))
        detail.add(active)
        if p.get("place"):
            line = box()
            line.pack_start(label(f"Place {p['place']} of {p['places']}"), True, True, 0)
            for name, way, able in [("Move Up", "up", p["place"] > 1), ("Move Down", "down", p["place"] < p["places"])]:
                move = button(name, lambda w=way: self.change(detail, ident, f"{w}/{ident}"))
                move.set_sensitive(able)
                line.add(move)
            detail.add(line)
        if p.get("sign"):
            line = box()
            for name, able, action in [("Sign In…", p["sign"]["ready"], lambda: self.sign("login", p, message)),
                                       ("Sign Out…", p["sign"]["leaves"], lambda: self.sign_out(p, message))]:
                if able or name == "Sign In…":
                    act = button(name, action)
                    act.set_sensitive(able)
                    line.add(act)
            detail.add(line)
            note = label(p["sign"]["note"])
            note.get_style_context().add_class("bloodbar-secondary")
            detail.add(note)
        if p["modes"]:
            detail.add(label("Source"))
            source = Gtk.ComboBoxText()
            for mode in p["modes"]:
                source.append(mode, mode)
            source.set_active_id(p["source"])
            source.connect("changed", lambda sel: save(["source", "--set", sel.get_active_id()]))
            detail.add(source)
        if p.get("keyless"):
            detail.add(label(p["keyless"]))
        for key in p["keys"]:
            detail.add(label(key))
            field = Gtk.Entry(visibility=False, placeholder_text="Save to Secret Service")
            detail.add(field)

            def store(k=key, entry=field):
                value = entry.get_text()
                entry.set_text("")
                if value:
                    save(["key", "set", "--name", k], value)
            detail.add(button("Save key", store))
        self.general(detail, ident, p["lines"])
        if "@" not in ident:
            name = Gtk.Entry(placeholder_text="New account name")
            detail.add(name)
            detail.add(button("Add account", lambda: save(["account", "add", "--name", name.get_text()])))

    def sign(self, command, p, message):
        """Runs the provider's own tool in a terminal, where it can ask its questions."""
        own = os.environ.get("BLOODBAR_HOME")
        run = [*(["env", "BLOODBAR_HOME=" + own] if own else []), "/bin/sh", "-c", IN_TERMINAL, CLI, command, "--provider", p["id"]]
        for terminal in TERMINALS:
            path = shutil.which(terminal[0])
            if not path:
                continue
            try:
                Gio.Subprocess.new([path, *terminal[1:], *run], Gio.SubprocessFlags.NONE)
            except GLib.Error:
                continue
            message.set_text("Go on in the terminal. BloodBar checks again when it is done.")
            return
        message.set_text(p["sign"]["manual"].replace("LOGIN", command))

    def sign_out(self, p, message):
        ask = Gtk.MessageDialog(transient_for=self.window, modal=True, message_type=Gtk.MessageType.QUESTION,
                                buttons=Gtk.ButtonsType.CANCEL, text=f"Sign out of {p['name']}?")
        ask.format_secondary_text("This account's own folder is signed out, not your main account." if "@" in p["id"]
                                  else "This signs out the provider's own tool on this computer, also for your other programs.")
        ask.add_button("Sign Out", Gtk.ResponseType.OK)

        def answered(_, answer):
            ask.destroy()
            if answer == Gtk.ResponseType.OK:
                self.sign("logout", p, message)
        ask.connect("response", answered)
        ask.show()

    def do_shutdown(self):
        if self.drawn:
            shutil.rmtree(self.icons, ignore_errors=True)
        if self.feed:
            self.feed.stdin.close()
        # Asked, not killed: a check then sees to the programs that it started.
        for child in self.processes:
            child.send_signal(signal.SIGTERM)
        Gtk.Application.do_shutdown(self)


if __name__ == "__main__":
    raise SystemExit(Desktop().run(sys.argv))
