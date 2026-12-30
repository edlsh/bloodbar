import QtQuick
import qs.Commons

Rectangle {
    property Item anchorItem
    property var owner
    property QtObject bar
    property bool open: false
    property Item focusTarget
    property int contentWidth
    property int contentHeight
    default property alias content: holder.children
    function fittedContentWidth(width, cap) { return width; }
    function fittedContentHeight(height, cap) { return Math.min(height, cap); }
    visible: open
    y: 34
    width: contentWidth + 24
    height: contentHeight + 24
    color: Color.background
    border.color: Color.accent
    Item { id: holder; x: 12; y: 12; width: parent.contentWidth; height: parent.contentHeight }
}
