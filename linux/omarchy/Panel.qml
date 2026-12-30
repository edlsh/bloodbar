import QtQuick
import QtQuick.Effects
import Quickshell
import Quickshell.Io
import qs.Commons
import qs.Ui
import "Figures.js" as Figures

// Shows what BloodBar's window knows. It asks no provider and keeps nothing: the window has the settings, the checks and the notices.
Panel {
    id: root
    moduleName: "edlsh.bloodbar"
    ipcTarget: moduleName
    property var figures: null
    property string answer: ""
    readonly property int most: setting("providers", 2)
    readonly property string program: String(setting("program", Quickshell.env("HOME") + "/.local/bin/bloodbar"))
    implicitWidth: button.implicitWidth
    implicitHeight: button.implicitHeight

    function poll() { if (!reader.running) reader.running = true; }
    function run(args) { Quickshell.execDetached([program].concat(args)); }
    function show(args) { run(args); close(); }
    function refresh() { run(["window", "refresh"]); soon.restart(); }

    Component.onCompleted: Qt.callLater(poll)
    onOpenedChanged: if (opened) poll()
    Timer { interval: root.opened ? 5000 : 30000; running: true; repeat: true; onTriggered: root.poll() }
    Timer { id: soon; interval: 1000; onTriggered: root.poll() }
    Process {
        id: reader
        command: [root.program, "window", "figures"]
        stdout: StdioCollector { waitForEnd: true; onStreamFinished: root.answer = text }
        stderr: StdioCollector {}
        onExited: function(code) { root.figures = Figures.read(root.answer, code); root.answer = ""; }
    }

    WidgetButton {
        id: button
        objectName: "button"
        anchors.fill: parent
        bar: root.bar
        readonly property var segments: Figures.segments(root.figures, root.most)
        readonly property int more: Figures.hidden(root.figures, root.most)
        text: Figures.label(root.figures, root.most)
        // A bar at the side has no room for a row.
        readonly property bool row: segments.length > 0 && !vertical
        labelVisible: !row && !vertical
        fixedWidth: row ? marks.implicitWidth + scaledHorizontalMargin * 2 : -1
        tooltipText: Figures.label(root.figures, 0) + "\nClick for all quotas, middle-click to refresh"
        onPressed: function(which) { if (which === Qt.MiddleButton) root.refresh(); else root.toggle(); }
        Row {
            id: marks
            anchors.centerIn: parent
            visible: button.row
            spacing: Style.space(6)
            Repeater {
                model: button.segments
                Row {
                    id: segment
                    required property var modelData
                    spacing: Style.space(4)
                    Mark { icon: segment.modelData.icon; name: segment.modelData.name; tint: button.foreground; anchors.verticalCenter: parent.verticalCenter }
                    BarText { text: segment.modelData.text; color: segment.modelData.warn ? Color.urgent : button.foreground }
                }
            }
            BarText { visible: button.more > 0; text: "+" + button.more; color: button.foreground }
            BarText { visible: !!root.figures && root.figures.failed; text: "!"; color: Color.urgent }
        }
        Mark {
            anchors.centerIn: parent
            visible: button.vertical
            icon: button.segments.length ? button.segments[0].icon : ""
            name: button.segments.length ? button.segments[0].name : "BloodBar"
            tint: button.segments.length && button.segments[0].warn ? Color.urgent : button.foreground
        }
    }

    KeyboardPanel {
        id: popup
        anchorItem: button
        owner: root
        bar: root.bar
        open: root.opened
        focusTarget: keys
        contentWidth: fittedContentWidth(Style.space(330))
        contentHeight: fittedContentHeight(page.implicitHeight, Style.space(460))
        FocusScope {
            id: keys
            anchors.fill: parent
            Keys.onEscapePressed: root.close()
            Keys.onPressed: function(event) { if (event.key === Qt.Key_R) root.refresh(); }
            Flickable {
                anchors.fill: parent
                clip: true
                contentWidth: width
                contentHeight: page.implicitHeight
                Column {
                    id: page
                    objectName: "page"
                    width: parent.width
                    spacing: Style.space(10)
                    Words { text: Figures.state(root.figures); visible: text !== "" }
                    Repeater {
                        model: root.figures ? root.figures.providers : []
                        Column {
                            id: provider
                            required property var modelData
                            width: page.width
                            spacing: Style.space(4)
                            Row {
                                spacing: Style.space(6)
                                Mark { icon: provider.modelData.icon; name: ""; tint: Color.foreground; anchors.verticalCenter: parent.verticalCenter }
                                Text { text: provider.modelData.name; textFormat: Text.PlainText; color: Color.foreground; font.family: Style.font.family; font.pixelSize: Style.font.title; font.bold: true }
                            }
                            Words { text: Figures.alone(provider.modelData); visible: text !== "" }
                            Words { text: Figures.standing(provider.modelData, Date.now()); visible: text !== "" }
                            Repeater {
                                model: provider.modelData.quotas
                                Column {
                                    id: quota
                                    required property var modelData
                                    width: page.width
                                    spacing: Style.space(3)
                                    Words { text: quota.modelData.label + ": " + Figures.line(quota.modelData) }
                                    Rectangle {
                                        width: parent.width
                                        height: Style.space(5)
                                        color: Qt.rgba(Color.foreground.r, Color.foreground.g, Color.foreground.b, 0.15)
                                        Rectangle {
                                            objectName: "fill"
                                            width: parent.width * Figures.percent(quota.modelData) / 100
                                            height: parent.height
                                            color: quota.modelData.warn ? Color.urgent : Color.accent
                                        }
                                    }
                                    Words { text: quota.modelData.forecast; visible: text !== ""; color: Color.urgent }
                                }
                            }
                        }
                    }
                    Row {
                        spacing: Style.space(4)
                        Button { text: root.figures ? "Open BloodBar" : "Start BloodBar"; focusable: true; onClicked: root.show(["menu"]) }
                        Button { text: "Settings"; focusable: true; onClicked: root.show(["settings"]) }
                        Button { text: "Refresh"; focusable: true; enabled: !!root.figures && !root.figures.busy; onClicked: root.refresh() }
                    }
                }
            }
        }
    }

    component Words: Text {
        width: parent ? parent.width : 0
        textFormat: Text.PlainText
        wrapMode: Text.Wrap
        color: Color.foreground
        font.family: Style.font.family
        font.pixelSize: Style.font.body
    }
    component BarText: Text {
        textFormat: Text.PlainText
        font.family: Style.font.family
        font.pixelSize: Style.font.body
        anchors.verticalCenter: parent ? parent.verticalCenter : undefined
    }
    // A provider's logo in the colour of the text, or its name when there is none.
    component Mark: Item {
        id: mark
        property string icon
        property string name
        property color tint
        readonly property bool there: picture.status === Image.Ready
        readonly property int size: Math.round(Style.font.body * 1.4)
        implicitWidth: there ? size : words.implicitWidth
        implicitHeight: there ? size : words.implicitHeight
        Image { id: picture; source: mark.icon ? Qt.resolvedUrl("icons/" + mark.icon + ".svg") : ""; sourceSize: Qt.size(mark.size, mark.size); visible: false }
        // The logos are black, white or both; only their shape counts here.
        MultiEffect { anchors.fill: picture; source: picture; visible: mark.there; contrast: -1; brightness: 0.5; colorization: 1; colorizationColor: mark.tint }
        Text { id: words; visible: !mark.there; text: mark.name; textFormat: Text.PlainText; color: mark.tint; font.family: Style.font.family; font.pixelSize: Style.font.body }
    }
}
