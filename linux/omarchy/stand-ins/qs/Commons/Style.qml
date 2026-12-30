pragma Singleton
import QtQuick

QtObject {
    function space(px) { return Math.max(1, Math.round(px)); }
    function spaceReal(px) { return px; }
    readonly property QtObject font: QtObject {
        readonly property string family: "DejaVu Sans"
        readonly property int body: 12
        readonly property int title: 14
    }
}
