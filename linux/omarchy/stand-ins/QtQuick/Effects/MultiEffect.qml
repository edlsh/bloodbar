import QtQuick

// Ubuntu 24.04 has a Qt without this one. It shows the picture as it is.
Item {
    property Item source
    property real contrast
    property real brightness
    property real colorization
    property color colorizationColor
    Image { anchors.fill: parent; source: parent.source ? parent.source.source : ""; sourceSize: Qt.size(width, height) }
}
