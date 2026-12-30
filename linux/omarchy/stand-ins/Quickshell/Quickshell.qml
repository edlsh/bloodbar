pragma Singleton
import QtQuick

// Starts nothing. The test looks at what the panel wanted to start.
QtObject {
    property var started: []
    property var processes: []
    function env(name) { return name === "HOME" ? "/home/invented" : ""; }
    function execDetached(command) { started = started.concat([command]); }
}
