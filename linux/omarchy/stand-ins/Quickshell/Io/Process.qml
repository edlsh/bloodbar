import QtQuick
import Quickshell

// The test answers instead of a program.
QtObject {
    property var command: []
    property bool running: false
    property QtObject stdout
    property QtObject stderr
    signal exited(int code)
    function answer(text, code) {
        stdout.text = text;
        stdout.streamFinished();
        running = false;
        exited(code);
    }
    Component.onCompleted: Quickshell.processes = Quickshell.processes.concat([this])
}
