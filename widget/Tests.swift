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

        try figures(sample: text)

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

    /// The second file, which only newer widgets read.
    static func figures(sample: Data) throws {
        let text = try Data(contentsOf: URL(fileURLWithPath: CommandLine.arguments[2]))
        func changed(_ from: String, _ to: String) -> Data {
            let old = String(decoding: text, as: UTF8.self)
            precondition(old.contains(from))
            return Data(old.replacingOccurrences(of: from, with: to).utf8)
        }
        let all = Figures(text: text)!
        let work = all.accounts[1]
        check("reads every account that is on", all.accounts.map(\.id) == ["claude", "claude@Work", "codex", "openrouter", "factory", "kimi", "zai"] && work.title == "Claude · Work" && all.accounts[0].title == "Claude")
        check("reads all quotas of an account and their history", work.windows.map(\.label) == ["Session", "Weekly", "Daily Routines"] && work.windows[0].points?.last == [701, 94] && work.windows[0].past?.count == 2 && all.accounts[4].windows[0].points == nil)
        check("reads a newer file with more in it", Figures(text: changed("\"provider\":", "\"later\":{\"x\":1},\"provider\":"))?.accounts.count == 7)
        check("refuses figures of another version", Figures(text: changed("\"version\":1", "\"version\":2")) == nil)
        check("refuses a point outside its chart", Figures(text: changed("[701,94]", "[1001,94]")) == nil && Figures(text: changed("[701,94]", "[701,101]")) == nil && Figures(text: changed("[701,94]", "[701]")) == nil)
        check("refuses a first quota that is not there", Figures(text: changed("\"first\":0", "\"first\":3")) == nil)
        check("refuses one account twice", Figures(text: changed("\"id\":\"claude@Work\"", "\"id\":\"claude\"")) == nil)
        check("refuses figures that are too long", Figures(text: text + Data(repeating: 32, count: Figures.mostBytes)) == nil)

        let folder = FileManager.default.temporaryDirectory.appendingPathComponent("bloodbar-figures-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: folder) }
        let copy = SharedCopy(folder: folder)
        _ = try copy.write(sample)
        check("has no figures while an older BloodBar writes the folder", copy.figures() == nil && copy.read() != nil)
        check("keeps the figures", try copy.write(figures: text) && copy.figures() == all)
        check("leaves the same figures as they are", try !copy.write(figures: text))
        check("keeps the last good figures", (try? copy.write(figures: Data("{}".utf8))) == nil && copy.figures() == all)
        check("leaves the file of older widgets alone", FileManager.default.contents(atPath: folder.appendingPathComponent("widget.json").path) == sample)
        let mode = try FileManager.default.attributesOfItem(atPath: folder.appendingPathComponent("figures.json").path)[.posixPermissions] as? Int
        check("lets only this user read the figures", mode == 0o600)
    }
}
