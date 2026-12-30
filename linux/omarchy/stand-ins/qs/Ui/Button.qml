import QtQuick
import qs.Commons

Rectangle {
    property string text
    property bool focusable: false
    signal clicked()
    implicitWidth: words.implicitWidth + 20
    implicitHeight: words.implicitHeight + 12
    color: "#e2e2de"
    opacity: enabled ? 1 : 0.5
    Text { id: words; anchors.centerIn: parent; text: parent.text; textFormat: Text.PlainText; color: Color.foreground; font.family: Style.font.family; font.pixelSize: Style.font.body }
}
