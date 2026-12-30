"""GTK desktop for BloodBar. The Blood CLI owns refreshes, accounts and key storage."""
import json
import subprocess
import sys
from datetime import datetime
from pathlib import Path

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

ROOT = Path(__file__).resolve().parent
CLI = str(ROOT / "bloodbar")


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


def spend(amount):
    return f"Today  ${amount['today']:,.2f}     7 days  ${amount['week']:,.2f}     30 days  ${amount['month']:,.2f}"


class Desktop(Gtk.Application):
    def __init__(self):
        super().__init__(application_id="sh.edl.bloodbar", flags=Gio.ApplicationFlags.HANDLES_COMMAND_LINE)
        self.window = self.tray = self.feed = self.timer = None
        self.choices_revision = 0
        self.loading = False
        self.recheck = False
        self.by_hand = False
        self.focus_id = ""
        self.frame = None
        self.processes = set()

    def do_command_line(self, request):
        args = request.get_arguments()[1:]
        if self.window is None:
            self.build()
            self.refresh(False)
        if args and args[0] == "settings":
            self.settings(args[1] if len(args) > 1 else "")
        else:
            self.stack.set_visible_child_name("usage")
        self.window.present()
        return 0

    def build(self):
        self.window = Gtk.ApplicationWindow(application=self, title="BloodBar")
        self.window.set_default_size(570, 480)
        style = Gtk.CssProvider()
        style.load_from_data(b"""
            .bloodbar-provider { font-weight: 600; font-size: 1.1em; }
            .bloodbar-secondary { opacity: .72; }
            .bloodbar-mark { background: #303033; border-radius: 5px; padding: 4px; }
            .bloodbar-limit trough, .bloodbar-limit progress { min-height: 5px; border-radius: 3px; }
            .bloodbar-warning progress { background: #e5343d; border-color: #e5343d; }
            .bloodbar-warning label { font-weight: bold; }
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
        page.pack_start(self.status, False, False, 0)
        page.pack_start(scroll(self.usage), True, True, 0)
        self.stack.add_named(page, "usage")
        self.prefs = box(True)
        self.prefs.set_border_width(12)
        self.stack.add_named(self.prefs, "settings")
        self.switch = button("Settings", self.toggle)
        top.pack_end(self.switch)
        self.stack.connect("notify::visible-child-name", lambda *_: self.switch.set_label(
            "Usage" if self.stack.get_visible_child_name() == "settings" else "Settings"))
        self.window.show_all()
        if Indicator:
            self.tray = Indicator.Indicator.new("bloodbar", str(ROOT / "icon.png"),
                                              Indicator.IndicatorCategory.APPLICATION_STATUS)
            self.tray.set_status(Indicator.IndicatorStatus.ACTIVE)
            self.tray.connect("connection-changed", self.connection_changed)
            self.window.connect("delete-event", self.hide_if_tray)

    def connection_changed(self, _tray, connected):
        if not connected and not self.window.get_visible():
            self.window.present()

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
                value = json.loads(out) if ok and out.strip() else None
            except (GLib.Error, ValueError):
                ok, value = False, None
            finish(ok, value)
        child.communicate_utf8_async(data, None, done)

    def refresh_by_hand(self):
        # Only then may BloodBar pay again for an answer that costs money.
        self.by_hand = True
        self.refresh()

    def refresh(self, live=True):
        if self.loading:
            self.recheck |= live
            return
        self.loading = True
        self.reload.set_sensitive(False)
        self.status.set_text("Refreshing…" if live else "Loading…")
        if self.timer:
            GLib.source_remove(self.timer)
            self.timer = None

        def done(ok, frame):
            self.loading = False
            self.reload.set_sensitive(True)
            if ok and frame:
                self.frame = frame
                self.draw_frame()
                self.serve_feed(frame["feed"])
                for title, body in frame["notices"]:
                    notice = Gio.Notification.new(title)
                    notice.set_body(body)
                    self.send_notification(None, notice)
            else:
                self.status.set_text("Refresh failed. Check the configuration with bloodbar providers.")
            if self.recheck or (ok and not live):
                self.recheck = False
                self.refresh()
            else:
                # 0 means only by hand, also after a refresh that failed.
                seconds = frame["seconds"] if ok and frame else 300 if not self.frame or self.frame["seconds"] else 0
                if seconds:
                    self.timer = GLib.timeout_add_seconds(seconds, self.tick)

        how = "fresh" if self.by_hand else "refresh"
        self.by_hand &= not live
        self.run_cli(["desktop-data"] + (["--set", how] if live else []), done)

    def tick(self):
        self.timer = None
        self.refresh()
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
        totals = self.frame.get("spending")
        self.status.set_text(spend(totals) if totals else ("Usage" if rows else "Enable a provider in Settings."))
        for row in rows:
            content = box(True, 5)
            content.set_border_width(10)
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
            if row["at"]:
                when = label(datetime.fromtimestamp(row["at"] / 1000).strftime("Checked %H:%M"))
                when.get_style_context().add_class("bloodbar-secondary")
                title.add(when)
            title.add(button("Configure", lambda ident=row["id"]: self.settings(ident)))
            content.add(title)
            if not row["quotas"]:
                content.add(label(row["summary"]))
            for q in row["quotas"]:
                line = box()
                name = label(q["label"])
                name.set_size_request(110, -1)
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
                content.add(line)
            if row.get("spending"):
                costs = label(spend(row["spending"]))
                costs.get_style_context().add_class("bloodbar-secondary")
                content.add(costs)
            for text in row.get("managed", []):
                line = label(text)
                line.get_style_context().add_class("bloodbar-secondary")
                content.add(line)
            if row["note"]:
                content.add(label(row["note"]))
            panel = Gtk.Frame()
            panel.add(content)
            self.usage.add(panel)
        self.usage.show_all()
        if self.tray:
            menu = Gtk.Menu()
            for name, action in [("Usage & Spend", self.present_usage), *[
                (row["name"] + "   " + row["summary"], lambda ident=row["id"]: self.settings(ident)) for row in rows
            ], ("Refresh", self.refresh_by_hand), ("Settings", self.settings), ("Quit", self.quit)]:
                item = Gtk.MenuItem(label=name)
                item.connect("activate", lambda _, run=action: run())
                menu.append(item)
            menu.show_all()
            self.tray.set_menu(menu)
            self.tray.set_label(rows[0]["summary"] if rows else "", "")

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
        self.run_cli(["desktop-choices"], lambda ok, data:
                     self.choices(ok, data) if revision == self.choices_revision else None)

    def choices(self, ok, choices):
        clear(self.prefs)
        if not ok or not choices:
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
        for p in sorted(choices, key=lambda x: (not x["on"], x["name"].casefold())):
            row = Gtk.ListBoxRow()
            row.provider = p
            row.set_border_width(5)
            row.add(label(("● " if p["on"] else "○ ") + p["name"]))
            listing.add(row)
            if p["id"] == self.focus_id:
                focus = row
        listing.connect("row-selected", lambda _, row: self.configure(detail, row.provider) if row else None)
        self.prefs.show_all()
        listing.select_row(focus or listing.get_row_at_index(0))

    def configure(self, detail, p):
        clear(detail)
        ident = p["id"]
        detail.add(label(p["name"]))
        message = label("")
        detail.add(message)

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
        if p["modes"]:
            detail.add(label("Source"))
            source = Gtk.ComboBoxText()
            for mode in p["modes"]:
                source.append(mode, mode)
            source.set_active_id(p["source"])
            source.connect("changed", lambda sel: save(["source", "--set", sel.get_active_id()]))
            detail.add(source)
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
        if "@" not in ident:
            name = Gtk.Entry(placeholder_text="New account name")
            detail.add(name)
            detail.add(button("Add account", lambda: save(["account", "add", "--name", name.get_text()])))
        detail.show_all()

    def do_shutdown(self):
        if self.feed:
            self.feed.stdin.close()
        for child in self.processes:
            child.force_exit()
        Gtk.Application.do_shutdown(self)


if __name__ == "__main__":
    raise SystemExit(Desktop().run(sys.argv))
