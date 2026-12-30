import QtQuick
import QtTest
import Quickshell

// Loads the real panel in Qt. stand-ins has the few parts of Omarchy's shell that it uses, so the real ones are not tested here.
Item {
    id: stage
    width: 380
    height: 520
    Rectangle { anchors.fill: parent; color: "white" }
    QtObject { id: side; property bool vertical: true }
    Component { id: panel; Panel {} }

    TestCase {
        name: "Panel"
        when: windowShown
        property var one

        function quota(label, used, more) {
            return Object.assign({label: label, used: used, percent: 100 - used, figure: (100 - used) + "% left", reset: "3h", warn: false, forecast: ""}, more || {});
        }
        function figures(more) {
            return JSON.stringify(Object.assign({version: 1, busy: false, failed: false, providers: [
                {id: "codex", name: "Codex", icon: "codex", figure: "76% left", summary: "76% left", note: "", old: false, kept: false, quotas: [quota("Session", 24), quota("Weekly", 60, {warn: true, reset: "4d 9h", forecast: "Runs out in 3d 18h, 14h 21m early"})]},
                {id: "claude", name: "Claude", icon: "claude", figure: "38% left", summary: "38% left", note: "", old: false, kept: false, quotas: [quota("Session", 62), quota("Weekly", 31)]},
                {id: "exa", name: "Exa", icon: "no-such-icon", figure: "$7.00", summary: "$7.00", note: "", old: false, kept: false, quotas: []}]}, more || {}));
        }
        function all(item, found) {
            found = found || [];
            found.push(item);
            for (var i = 0; i < item.children.length; ++i) all(item.children[i], found);
            return found;
        }
        // Only what is drawn: a button has a property with the same name.
        function words(item) { return all(item).filter(x => x.visible && x.textFormat !== undefined && x.text !== "").map(x => x.text); }
        function reader() { return Quickshell.processes[Quickshell.processes.length - 1]; }
        function press(text) { all(one).filter(x => x.text === text && x.clicked)[0].clicked(); }

        function init() {
            Quickshell.started = [];
            one = createTemporaryObject(panel, stage, {settings: {}});
            verify(one);
            tryCompare(reader(), "running", true);
        }

        function test_asks_only_the_running_window() {
            compare(reader().command, ["/home/invented/.local/bin/bloodbar", "window", "figures"]);
            compare(Quickshell.started, []);
            reader().answer("", 1);
            compare(findChild(one, "label").text, "BloodBar —");
            one.open();
            verify(words(one).indexOf("BloodBar is not running.") >= 0);
            press("Start BloodBar");
            compare(Quickshell.started, [["/home/invented/.local/bin/bloodbar", "menu"]]);
            compare(one.opened, false);
        }
        function test_bar_and_panel() {
            reader().answer(figures(), 0);
            var button = findChild(one, "button");
            compare(words(button), ["76%", "38%", "+1"]);
            // Codex has a quota that runs low.
            compare(all(button).filter(x => x.text === "76%" || x.text === "38%").map(x => Qt.colorEqual(x.color, "#e5343d")), [true, false]);
            tryVerify(() => button.width > 60 || button.implicitWidth > 60);
            button.pressed(Qt.LeftButton);
            compare(one.opened, true);
            var page = words(findChild(one, "page"));
            for (var text of ["Codex", "Session: 76% left · resets in 3h", "Weekly: 40% left · resets in 4d 9h", "Runs out in 3d 18h, 14h 21m early", "Claude", "Exa", "$7.00"]) verify(page.indexOf(text) >= 0, text);
            var fills = all(one).filter(x => x.objectName === "fill");
            compare(fills.length, 4);
            compare(Math.round(fills[1].width / fills[1].parent.width * 100), 40);
            verify(Qt.colorEqual(fills[1].color, "#e5343d") && Qt.colorEqual(fills[0].color, "#3584e4"));
            wait(200);
            grabImage(stage).save("panel.png");
        }
        function test_refresh_and_settings() {
            reader().answer(figures(), 0);
            findChild(one, "button").pressed(Qt.MiddleButton);
            compare(Quickshell.started, [["/home/invented/.local/bin/bloodbar", "window", "refresh"]]);
            compare(one.opened, false);
            one.open();
            press("Settings");
            compare(Quickshell.started[1], ["/home/invented/.local/bin/bloodbar", "settings"]);
        }
        function test_old_figures() {
            var data = JSON.parse(figures());
            Object.assign(data.providers[0], {old: true, summary: "–", note: "Not reachable", at: Date.now()});
            reader().answer(JSON.stringify(data), 0);
            compare(words(findChild(one, "button")), ["–", "38%", "+1"]);
            verify(!all(findChild(one, "button")).some(x => x.text === "–" && Qt.colorEqual(x.color, "#e5343d")));
            one.open();
            verify(words(findChild(one, "page")).some(x => /^Not reachable · Figures from \d\d:\d\d$/.test(x)));
        }
        function test_names_are_plain_text_and_stand_in_for_a_logo() {
            var data = JSON.parse(figures());
            var name = "<b>Exa</b><img src='https://example.com/x.png'>";
            data.providers = [Object.assign(data.providers[2], {name: name, note: name, quotas: [quota(name, 10, {forecast: name})]})];
            reader().answer(JSON.stringify(data), 0);
            one.open();
            compare(words(findChild(one, "button")), [name, "90%"]);
            compare(words(findChild(one, "page")).filter(x => x === name).length, 3);
            var texts = all(one).filter(x => x.textFormat !== undefined);
            verify(texts.length > 5);
            for (var x of texts) compare(x.textFormat, Text.PlainText, x.text);
        }
        function test_keys() {
            reader().answer(figures(), 0);
            one.open();
            all(one).filter(x => x.focusTarget !== undefined)[0].focusTarget.forceActiveFocus();
            keyClick(Qt.Key_R);
            compare(Quickshell.started, [["/home/invented/.local/bin/bloodbar", "window", "refresh"]]);
            compare(one.opened, true);
            keyClick(Qt.Key_Escape);
            compare(one.opened, false);
        }
        function test_asks_one_question_at_a_time() {
            compare(reader().starts, 1);
            one.poll();
            one.open();
            compare(reader().starts, 1);
            reader().answer(figures(), 0);
            one.poll();
            compare(reader().starts, 2);
        }
        function test_asks_rarely_while_closed() {
            function pauses() { return Array.from(one.data).filter(x => x.repeat === true && x.running).map(x => x.interval); }
            compare(pauses(), [30000]);
            one.open();
            compare(pauses(), [5000]);
            one.close();
            compare(pauses(), [30000]);
        }
        function test_own_choices_and_a_bar_at_the_side() {
            one.settings = {providers: 1, program: "/opt/other/bloodbar"};
            reader().answer(figures({failed: true}), 0);
            compare(words(findChild(one, "button")), ["76%", "+2", "!"]);
            one.poll();
            compare(reader().command[0], "/opt/other/bloodbar");
            one.bar = side;
            compare(words(findChild(one, "button")), []);
        }
    }
}
