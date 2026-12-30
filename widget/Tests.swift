import Foundation

// `tools/widget.sh test`. A plain program, because the Command Line Tools have no XCTest.

var failed = 0
func check(_ name: String, _ ok: Bool) {
    print(ok ? "ok   \(name)" : "FAIL \(name)")
    if !ok { failed += 1 }
}

@main
struct Tests {
    static func main() throws {
        // The Blood tests assert that BloodBar writes exactly this file.
        let text = try Data(contentsOf: URL(fileURLWithPath: CommandLine.arguments[1]))
        let sample = WidgetData(text: text)!
        let checked = Date(timeIntervalSince1970: sample.items[0].at / 1000)
        check("reads what BloodBar writes", sample.items.map(\.name) == ["Claude · Work", "Codex", "Grok Build", "Droid"] && sample.items[3].reset == nil && sample.more == 2)

        func changed(_ from: String, _ to: String) -> Data { Data(String(decoding: text, as: UTF8.self).replacingOccurrences(of: from, with: to).utf8) }
        check("refuses another version", WidgetData(text: changed("\"version\":1", "\"version\":2")) == nil)
        check("refuses a figure outside 0 to 100", WidgetData(text: changed("\"used\":94", "\"used\":940")) == nil)
        check("refuses a long file", WidgetData(text: text + Data(repeating: 32, count: WidgetData.mostBytes)) == nil)

        let folder = FileManager.default.temporaryDirectory.appendingPathComponent("bloodbar-widget-\(UUID().uuidString)")
        do {
            // Not at the end of main, which exit() never reaches.
            defer { try? FileManager.default.removeItem(at: folder) }
            let copy = SharedCopy(folder: folder)
            check("has nothing before the first copy", copy.read() == nil)
            check("asks for a redraw at first", try copy.write(text) == .visible && copy.read() == sample)
            check("leaves the same figures alone", try copy.write(text) == .none)
            let later = changed("\"at\":1798468215000", "\"at\":1798468515000")
            check("keeps a newer time without a redraw", try copy.write(later) == .unseen && copy.read()?.items[0].at == 1798468515000)
            check("asks for a redraw when a figure changes", try copy.write(changed("\"used\":31", "\"used\":42")) == .visible)
            check("keeps the last good copy", (try? copy.write(Data("{}".utf8))) == nil && copy.read()?.items[1].used == 42)
            let mode = try FileManager.default.attributesOfItem(atPath: folder.appendingPathComponent("widget.json").path)[.posixPermissions] as? Int
            check("is readable by this user only", mode == 0o600)
        }
        check("leaves no folder behind", !FileManager.default.fileExists(atPath: folder.path))

        check("is current for two hours", sample.staleSince(checked + 7199) == nil && sample.staleSince(checked + 7200) == checked)
        // Another program can have noted a figure long before BloodBar read it.
        let mixed = changed("\"used\":0,\"late\":false,\"at\":1798468215000", "\"used\":0,\"late\":false,\"at\":1798457415000")
        let one = WidgetData(text: mixed)!
        check("tells one old figure from the others", one.items.map { $0.isStale(checked) } == [false, false, false, true] && one.staleSince(checked) == checked - 10800)
        check("does not date a figure that has no room", one.staleSince(checked, first: 3) == nil)
        // Claude's window resets 5385 seconds after the check, and the figures turn old at 7200.
        check("redraws at a reset", sample.moments(from: checked + 5000) == [checked + 5000, checked + 5385])
        check("redraws when the figures turn old", sample.moments(from: checked + 6000) == [checked + 6000, checked + 7200])
        exit(failed == 0 ? 0 : 1)
    }
}
