"""GTK desktop for BloodBar. The Blood CLI owns refreshes, accounts and key storage."""
import json
import subprocess
import sys
import time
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
        # What to do after the load that is running: None, "draw" or "ask".
        self.queued = None
        self.asked = 0
        self.by_hand = False
        self.focus_id = ""
        self.problem = ""
        self.opened = set()
        self.frame = None
        self.processes = set()

    def do_command_line(self, request):
        args = request.get_arguments()[1:]
        if self.window is None:
            self.build()
            self.load(False)
            self.refresh()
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

    def refresh(self):
        self.load(True)

    def load(self, live):
        """Draws what is known. Only a live load asks the providers."""
        if self.loading:
            if live or not self.queued:
                self.queued = "ask" if live else "draw"
            return
        self.loading = True
        self.reload.set_sensitive(False)
        if live:
            self.status.set_text("Refreshing…")
        if self.timer:
            GLib.source_remove(self.timer)
            self.timer = None

        def done(ok, frame):
            self.loading = False
            self.reload.set_sensitive(True)
            if live:
                self.asked = time.monotonic()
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
            queued, self.queued = self.queued, None
            if queued:
                self.load(queued == "ask")
            else:
                # 0 means only by hand, also after a refresh that failed.
                known = frame if ok and frame else self.frame
                pause = known["seconds"] if known and (known is frame or not known["seconds"]) else 300
                if pause:
                    # A redraw in between does not put off the next check.
                    left = self.asked + pause - time.monotonic()
                    self.timer = GLib.timeout_add_seconds(max(1, int(left)), self.tick)

        how = "fresh" if self.by_hand else "refresh"
        self.by_hand &= not live
        self.run_cli(["desktop-data"] + (["--set", how] if live else []), done)

    def copy_summary(self):
        if self.frame and self.frame["text"]:
            Gtk.Clipboard.get(Gdk.SELECTION_CLIPBOARD).set_text(self.frame["text"], -1)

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
        self.copy.set_sensitive(bool(self.frame["text"]))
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
                seen = datetime.fromtimestamp((row["seen"] or row["at"]) / 1000)
                day = "" if seen.date() == datetime.now().date() else "%d %b "
                when = label(seen.strftime(("Figures from " if row["seen"] else "Checked ") + day + "%H:%M"))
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
                if q["forecast"]:
                    early = label(q["forecast"])
                    early.set_margin_start(118)
                    early.get_style_context().add_class("bloodbar-early")
                    content.add(early)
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
            if row["details"]:
                content.add(self.details(row))
            panel = Gtk.Frame()
            panel.add(content)
            self.usage.add(panel)
        self.usage.show_all()
        if self.tray:
            menu = Gtk.Menu()
            for name, action in [("Usage & Spend", self.present_usage), *[
                (row["name"] + "   " + row["summary"], lambda ident=row["id"]: self.settings(ident)) for row in rows
            ], ("Refresh", self.refresh_by_hand), ("Copy Summary", self.copy_summary), ("Settings", self.settings), ("Quit", self.quit)]:
                item = Gtk.MenuItem(label=name)
                item.connect("activate", lambda _, run=action: run())
                menu.append(item)
            menu.show_all()
            self.tray.set_menu(menu)
            self.tray.set_label(rows[0]["summary"] if rows else "", "")

    def details(self, row):
        fold = Gtk.Expander(label="Details", expanded=row["id"] in self.opened)
        fold.connect("notify::expanded", lambda *_: (
            self.opened.add if fold.get_expanded() else self.opened.discard)(row["id"]))
        page = box(True, 4)
        page.set_margin_start(14)
        fold.add(page)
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
        return fold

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
            row.add(label(p["name"] if "lines" in p else ("● " if p["on"] else "○ ") + p["name"]))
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
        if "lines" in p:
            self.general(detail, p["lines"])
        else:
            self.configure(detail, p, message)
        detail.show_all()

    def change(self, detail, page, key, text="", ask=False):
        """Saves one setting, then shows what is in the file. `ask` also gets new figures from the providers."""
        detail.set_sensitive(False)

        def done(ok, _):
            self.problem = "" if ok else "Not saved. Check the configuration with bloodbar providers."
            self.settings(page)
            if ok:
                self.load(ask)
        self.run_cli(["desktop-change", "--name", key, "--value", text], done)

    def general(self, detail, lines):
        for line in lines:
            key = line["key"]
            if line["options"]:
                control = Gtk.ComboBoxText()
                for value, title in line["options"]:
                    control.append(value, title)
                control.set_active_id(line["now"])
                control.connect("changed", lambda sel, k=key: self.change(detail, "general", k, sel.get_active_id()))
                title = label(line["title"])
                title.set_mnemonic_widget(control)
                detail.add(title)
            else:
                control = Gtk.CheckButton(label=line["title"], active=line["now"] == "on")
                # Only these change what the providers are asked. Without incidents there is nothing new to ask.
                control.connect("toggled", lambda sel, k=key: self.change(
                    detail, "general", k, "on" if sel.get_active() else "off",
                    k == "extra" or (k == "incidents" and sel.get_active())))
            detail.add(control)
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

    def do_shutdown(self):
        if self.feed:
            self.feed.stdin.close()
        for child in self.processes:
            child.force_exit()
        Gtk.Application.do_shutdown(self)


if __name__ == "__main__":
    raise SystemExit(Desktop().run(sys.argv))
