import QtQuick
import qs.Commons

Item {
    id: root
    property var bar: null
    property string text: ""
    property string fontFamily: Style.font.family
    property real fontSize: Style.font.body
    property color foreground: Color.foreground
    property real fixedWidth: -1
    property bool labelVisible: true
    property string tooltipText: ""
    readonly property bool vertical: bar ? bar.vertical : false
    readonly property real scaledHorizontalMargin: 8.5
    signal pressed(int button)
    implicitWidth: fixedWidth > 0 ? fixedWidth : vertical ? 28 : label.implicitWidth + scaledHorizontalMargin * 2
    implicitHeight: 26
    Text { id: label; objectName: "label"; anchors.centerIn: parent; visible: root.labelVisible; text: root.text; textFormat: Text.PlainText; color: root.foreground; font.family: root.fontFamily; font.pixelSize: root.fontSize }
}
