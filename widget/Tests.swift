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
        check("reads every account that is on", all.accounts.map(\.id) == ["claude", "claude@30d071d20d62", "codex", "openrouter", "factory", "kimi", "zai"] && work.title == "Claude · Work" && all.accounts[0].title == "Claude")
        check("reads all quotas of an account and their history", work.windows.map(\.label) == ["Session", "Weekly", "Daily Routines"] && work.windows[0].points?.last == [701, 94] && work.windows[0].past?.count == 2 && all.accounts[4].windows[0].points == nil)
        check("reads a newer file with more in it", Figures(text: changed("\"provider\":", "\"later\":{\"x\":1},\"provider\":"))?.accounts.count == 7)
        check("refuses figures of another version", Figures(text: changed("\"version\":1", "\"version\":2")) == nil)
        check("refuses a point outside its chart", Figures(text: changed("[701,94]", "[1001,94]")) == nil && Figures(text: changed("[701,94]", "[701,101]")) == nil && Figures(text: changed("[701,94]", "[701]")) == nil)
        check("refuses a first quota that is not there", Figures(text: changed("\"first\":0", "\"first\":3")) == nil)
        check("refuses one account twice", Figures(text: changed("\"id\":\"claude@30d071d20d62\"", "\"id\":\"claude\"")) == nil)
        check("refuses figures that are too long", Figures(text: text + Data(repeating: 32, count: Figures.mostBytes)) == nil)

        let folder = FileManager.default.temporaryDirectory.appendingPathComponent("bloodbar-figures-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: folder) }
        let copy = SharedCopy(folder: folder)
        _ = try copy.write(sample)
        check("has no figures while an older BloodBar writes the folder", copy.figures() == nil && copy.read() != nil)
        check("keeps the figures", try copy.write(figures: text) == .visible && copy.figures() == all)
        check("leaves the same figures as they are", try copy.write(figures: text) == .none)
        check("keeps newer times and points without a redraw", try copy.write(figures: changed("[701,94]", "[705,94]")) == .unseen)
        check("asks for a redraw when any quota changes", try copy.write(figures: changed("\"used\":10,", "\"used\":11,")) == .visible)
        _ = try copy.write(figures: text)
        check("keeps the last good figures", (try? copy.write(figures: Data("{}".utf8))) == nil && copy.figures() == all)
        check("leaves the file of older widgets alone", FileManager.default.contents(atPath: folder.appendingPathComponent("widget.json").path) == sample)
        let mode = try FileManager.default.attributesOfItem(atPath: folder.appendingPathComponent("figures.json").path)[.posixPermissions] as? Int
        check("lets only this user read the figures", mode == 0o600)

        check("redraws only the kinds of widgets that can show a change", WidgetData.redrawn(quotas: .visible, figures: .none, large: false) == ["BloodBarQuotas"]
            && WidgetData.redrawn(quotas: .unseen, figures: .visible, large: false) == ["BloodBarAccount", "BloodBarAccounts", "BloodBarSwitch"]
            && WidgetData.redrawn(quotas: .unseen, figures: .visible, large: true).first == "BloodBarQuotas" && WidgetData.redrawn(quotas: .unseen, figures: .unseen, large: true).isEmpty)

        // What each widget shows for a choice.
        let now = Date(timeIntervalSince1970: work.at! / 1000 + 60)
        func lines(_ e: QuotaEntry) -> [String] { if case .figures(let d) = e.state { d.items.map { "\($0.name) \($0.figure)" } } else { [] } }
        func more(_ e: QuotaEntry) -> Int { if case .figures(let d) = e.state { d.more } else { -1 } }
        func isOff(_ e: QuotaEntry) -> Bool { if case .off = e.state { true } else { false } }
        let codex = QuotaEntry.account("codex", in: all, size: .medium, date: now)
        check("shows the chosen provider", codex.title == "Codex" && lines(codex) == ["Session 97%", "Weekly 69%"])
        let pinned = QuotaEntry.account(work.id, in: all, size: .medium, date: now)
        check("shows the chosen account and not the main one", pinned.title == "Claude · Work" && lines(pinned) == ["Session 6%", "Weekly 53%", "Daily Routines 90%"])
        let small = QuotaEntry.account(work.id, in: all, size: .small, date: now)
        check("counts the quotas that have no room", lines(small) == ["Session 6%", "Weekly 53%"] && more(small) == 1)
        var last = all
        last.accounts[1].first = 2
        check("keeps the most important quota when there is little room", lines(.account(work.id, in: last, size: .small, date: now)) == ["Daily Routines 90%", "Session 6%"])
        var model = all
        model.accounts[1].windows[1].late = false
        model.accounts[1].windows[2].label = "Fable only"
        model.accounts[1].windows[2].late = true
        check("puts a model's limit that is nearly used up before a calm one", lines(.account(work.id, in: model, size: .small, date: now)) == ["Session 6%", "Fable only 90%"])
        check("says that a chosen account is off, and shows no other", isOff(.account("claude@Home", in: all, size: .small, date: now)) && isOff(.provider("gemini", in: all, size: .medium, date: now)))
        check("starts with the first account in the menu", QuotaEntry.account(nil, in: all, size: .small, date: now).title == "Claude")

        var team = all
        for (id, rank, used) in [("claude@Lab", 4, 20), ("claude@Home", 5, 60)] {
            var a = all.accounts[2]
            (a.id, a.provider, a.name, a.account, a.rank, a.first) = (id, "claude", "Claude", String(id.dropFirst(7)), rank, 0)
            a.windows[0].used = used
            a.windows[0].figure = "\(100 - used)%"
            team.accounts.append(a)
        }
        let every = QuotaEntry.provider("claude", in: team, size: .medium, date: now)
        check("shows all accounts of one provider, the most urgent first", every.title == "Claude" && lines(every) == ["Work 6%", "Lab 80%", "Home 40%", "Main account –"] && more(every) == 0)
        check("says why an account has no figure, and does not call it old", { if case .figures(let d) = every.state { d.items.last?.label == "No figures yet" && d.staleSince(now + 60) == nil } else { false } }())
        check("lists each provider once", team.providers.map(\.id) == ["claude", "codex", "openrouter", "factory", "kimi", "zai"])

        let large = all.urgent(room: QuotaSize.large.room(titled: false))
        check("shows more than four quotas in the large size", large.items.map(\.name) == ["Claude · Work", "Claude · Work", "Claude · Work", "Codex", "Codex", "Droid", "Kimi Code"] && large.items.map(\.label).prefix(3) == ["Session", "Weekly", "Daily Routines"] && large.more == 0)
        check("shows one quota for each account when not all fit", all.urgent(room: 5).items.map(\.name) == ["Claude · Work", "Codex", "Droid", "Kimi Code"])

        check("starts to switch at the first account", copy.page() == nil && Pager(all, at: nil)?.shown.id == "claude")
        copy.turn(to: Pager(all, at: "claude")!.next)
        let page = QuotaEntry.page(copy.page(), in: all, size: .small, date: now)
        check("switches to the next account and remembers it", copy.page() == work.id && page.title == "Claude · Work" && page.pager?.place == 2 && page.pager?.count == 7)
        check("goes around at both ends", Pager(all, at: "claude")?.previous == "zai" && Pager(all, at: "zai")?.next == "claude")
        check("goes back to the first account when the shown one is off", Pager(all, at: "gone")?.shown.id == "claude")
        copy.turn(to: String(repeating: "x", count: 400))
        check("does not remember what is no account", copy.page() == work.id)
        let rights = try FileManager.default.attributesOfItem(atPath: folder.appendingPathComponent("page.txt").path)[.posixPermissions] as? Int
        check("lets only this user read which account is shown", rights == 0o600)
        check("names a choice only while it is on", AccountChoice.name(work.id, in: all) == "Claude · Work" && AccountChoice.name(work.id, in: nil) == "Account that is off" && ProviderChoice.name("factory", in: all) == "Droid")
    }
}
