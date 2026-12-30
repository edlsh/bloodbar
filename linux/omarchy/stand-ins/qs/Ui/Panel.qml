import QtQuick

Item {
    property QtObject bar: null
    property string moduleName: ""
    property var settings: ({})
    property string ipcTarget: ""
    property bool opened: false
    function open() { opened = true; }
    function close() { opened = false; }
    function toggle() { opened = !opened; }
    function setting(name, fallback) {
        var value = settings ? settings[name] : undefined;
        return value === undefined || value === null ? fallback : value;
    }
}
