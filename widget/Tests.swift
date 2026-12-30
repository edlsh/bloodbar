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
        func why(_ text: Data?) throws -> String {
            let other = SharedCopy(folder: folder.appendingPathComponent("other"))
            try? FileManager.default.removeItem(at: other.folder)
            if let text { try other.replace(other.figuresFile, with: text) }
            return QuotaEntry(date: Date(), state: other.missing(other.figuresFile, most: Figures.mostBytes)).words.0
        }
        check("says when another version wrote the figures", try why(changed("\"version\":1", "\"version\":2")) == "Another version" && why(Data("{\"version\":7}".utf8)) == "Another version")
        check("waits when there are no figures yet, or none that can be read", try why(nil) == "Waiting for BloodBar" && why(Data("{\"vers".utf8)) == "Waiting for BloodBar" && why(changed("\"more\":0", "\"more\":-1")) == "Waiting for BloodBar")
        check("replaces the figures of another version", try { let other = SharedCopy(folder: folder.appendingPathComponent("other")); try other.replace(other.figuresFile, with: changed("\"version\":1", "\"version\":2")); return try other.write(figures: text) == .visible && other.figures() == all }())
        check("leaves the file of older widgets alone", FileManager.default.contents(atPath: folder.appendingPathComponent("widget.json").path) == sample)
        let mode = try FileManager.default.attributesOfItem(atPath: folder.appendingPathComponent("figures.json").path)[.posixPermissions] as? Int
        check("lets only this user read the figures", mode == 0o600)

        check("redraws only the kinds of widgets that can show a change", WidgetData.redrawn(quotas: .visible, figures: .none, large: false) == ["BloodBarQuotas"]
            && WidgetData.redrawn(quotas: .unseen, figures: .visible, large: false) == ["BloodBarAccount", "BloodBarAccounts", "BloodBarSwitch", "BloodBarBurnDown", "BloodBarTwoBurnDowns", "BloodBarHistory"]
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
        // The user turned amounts off, and the new file cannot be written.
        let rich = changed("\"more\":0,", "\"more\":0,\"amounts\":true,")
        _ = try copy.write(figures: rich)
        check("keeps the last amounts while they are on", (try? copy.write(figures: changed("\"more\":0,", "\"more\":-1,\"amounts\":true,"))) == nil && copy.figures()?.amounts == true)
        check("removes amounts that are turned off when the new figures are refused", (try? copy.write(figures: changed("\"more\":0,", "\"more\":-1,"))) == nil && copy.figures() == nil)
        // As on a full disk: no file of this program may grow beyond 100 bytes for a moment.
        func full(_ work: () -> Bool) -> Bool {
            signal(SIGXFSZ, SIG_IGN)
            var usual = rlimit()
            getrlimit(RLIMIT_FSIZE, &usual)
            var small = rlimit(rlim_cur: 100, rlim_max: usual.rlim_max)
            setrlimit(RLIMIT_FSIZE, &small)
            defer { setrlimit(RLIMIT_FSIZE, &usual) }
            return work()
        }
        _ = try copy.write(figures: rich)
        let isGone = full { (try? copy.write(figures: text)) == nil && copy.figures() == nil }
        _ = try copy.write(figures: text)
        let isKept = full { (try? copy.write(figures: changed("\"used\":10,", "\"used\":11,"))) == nil && copy.figures() == all }
        check("removes amounts that are turned off when the disk is full, and otherwise keeps the last figures", isGone && isKept)
        _ = try copy.write(figures: text)
        try charts(all, now)
        days(all, now)
        amounts(all)
        placed(all)
        check("names a choice only while it is on", AccountChoice.name(work.id, in: all) == "Claude · Work" && AccountChoice.name(work.id, in: nil) == "Account that is not in the list" && ProviderChoice.name("factory", in: all) == "Droid")
    }

    static func charts(_ all: Figures, _ now: Date) throws {
        let work = all.accounts[1]
        let checked = Date(timeIntervalSince1970: work.at! / 1000)
        func labels(_ e: ChartEntry) -> [String] { if case .chart(let w, _, _) = e.state { w.map(\.label) } else { [] } }
        func isOff(_ e: ChartEntry) -> Bool { if case .other(.off) = e.state { true } else { false } }

        // A window of 100 minutes makes the numbers easy: 40 minutes are over.
        func window(_ used: Int, gone: Double, minutes: Int = 100, _ forecast: String? = nil, by longer: String? = nil, own: Int? = nil) -> FigureWindow {
            FigureWindow(label: "Session", figure: "\(100 - used)%", used: used, late: false, minutes: minutes, resetsAt: (checked.timeIntervalSince1970 + Double(minutes) * 60 * (1 - gone)) * 1000,
                         forecast: forecast, blockedBy: longer, own: own, points: [[200, 10], [900, 99]])
        }
        let fast = Burn(window(80, gone: 0.4, "short"), checked: checked)!
        check("draws the course from the start through the points to the check", fast.line.map(\.used) == [0, 10, 80] && fast.line[1].time == 0.2 && abs(fast.line[2].time - 0.4) < 1e-9)
        check("says when a fast quota runs out", abs((fast.empty ?? checked).timeIntervalSince(checked) - 600) < 1e-6 && abs((fast.ahead?.time ?? 0) - 0.5) < 1e-9 && fast.ahead?.used == 100)
        let slow = Burn(window(20, gone: 0.4, "lasts"), checked: checked)!
        check("shows how much a slow quota will use until its reset", slow.empty == nil && slow.ahead?.time == 1 && abs((slow.ahead?.used ?? 0) - 50) < 1e-9)
        // What the widget says, `later` seconds after the check.
        func said(_ w: FigureWindow, _ kind: ChartEntry.Kind = .burn, later: Double = 60) -> ChartEntry { ChartEntry(date: checked + later, kind: kind, state: .chart(windows: [w], checked: checked, showUsed: false), title: "Claude") }
        check("foretells only what BloodBar does", Burn(window(80, gone: 0.4), checked: checked)!.ahead == nil && said(window(80, gone: 0.4)).outlook(window(80, gone: 0.4), checked).0.isEmpty
            && Burn(window(80, gone: 0.4, "later word"), checked: checked)!.ahead == nil)
        check("draws no line ahead while it says that the window just started", Burn(window(20, gone: 0.046, "start"), checked: checked)!.ahead == nil && Burn(window(20, gone: 0.046, "start"), checked: checked)!.empty == nil
            && said(window(20, gone: 0.046, "start")).outlook(window(20, gone: 0.046, "start"), checked).0 == "Just started")
        var worked = window(80, gone: 0.4, "short")
        worked.emptyAt = (checked.timeIntervalSince1970 + 1800) * 1000
        var calm5 = window(20, gone: 0.4, "lasts")
        calm5.end = 35
        check("follows BloodBar where the working days count", abs((Burn(worked, checked: checked)!.empty ?? checked).timeIntervalSince(checked) - 1800) < 1e-6 && abs(Burn(worked, checked: checked)!.ahead!.time - 0.7) < 1e-9
            && Burn(calm5, checked: checked)!.ahead == .init(time: 1, used: 35))
        check("leads to the reset when it says that the quota lasts", said(window(41, gone: 0.4, "lasts")).outlook(window(41, gone: 0.4, "lasts"), checked).0 == "Lasts until reset" && Burn(window(41, gone: 0.4, "lasts"), checked: checked)!.ahead == .init(time: 1, used: 100))
        check("says that a quota is used up only when nothing is left", said(window(99, gone: 0.4)).outlook(window(99, gone: 0.4), checked).0.isEmpty && said(window(100, gone: 0.4)).outlook(window(100, gone: 0.4), checked).0 == "Used up")
        let held = window(100, gone: 0.4, by: "Weekly", own: 20)
        check("draws no course for a window that a longer one blocks, whenever it ends", Burn(held, checked: checked) == nil && said(held).outlook(held, checked).0 == "Blocked by Weekly" && Burn(window(100, gone: -3), checked: checked) == nil)
        var ended = window(94, gone: 0.4, "short")
        ended.past = [[1000, 100], [1100, 35]]
        check("does not show the old figure after the reset", said(ended, later: 3599).figure(ended) == "6%" && said(ended, later: 3600).figure(ended) == "–" && said(ended, later: 3600).outlook(ended, checked).0 == "Reset")
        check("says how old a chart is and still which quota it shows", said(ended, later: 7199).age == nil && said(ended, later: 7199).corner == "Session"
            && said(ended, later: 7200).age == "From \(QuotaView.moment(checked, now: checked + 7200))" && said(ended, later: 7200).corner == "Session · From \(QuotaView.moment(checked, now: checked + 7200))")

        var red = window(91, gone: 0.4, "lasts")
        let calm = said(red).spoken(red, checked, false)
        red.late = true
        check("speaks the red sign like the other widgets, and only while it is there", calm.hasPrefix("9% left, Lasts until reset, Resets ") && said(red).spoken(red, checked, false).hasPrefix("9% left, needs attention, Lasts until reset, Resets ")
            && said(red, later: 3600).spoken(red, checked, false) == "Reset, New figure not known yet")
        check("has no course after the reset", said(red, later: 3599).course(red, checked) != nil && said(red, later: 3600).course(red, checked) == nil)
        let soon = window(80, gone: 0.4, "short")
        check("promises no moment that has passed", said(soon, later: 599).outlook(soon, checked).0.hasPrefix("Runs out") && said(soon, later: 599).course(soon, checked)?.ahead != nil
            && said(soon, later: 600).outlook(soon, checked).0.isEmpty && said(soon, later: 600).course(soon, checked)?.ahead == nil && said(soon, later: 600).course(soon, checked)?.line.count == 3 && said(soon, later: 599).moments.contains(checked + 600))

        // The points of the example window reach 99, which counts as its highest use.
        ended.points = [[200, 10], [380, 80]]
        let running = said(ended, .past).past(ended)
        check("shows the present window last and says which one it is", running.bars == [100, 35, 94] && running.isLast && running.now == "Now 94%" && running.full == 1 && running.spoken == "100%, 35%, now 94%")
        let over = said(ended, .past, later: 3600).past(ended)
        check("keeps a window that just ended", over.bars == [100, 35, 94] && !over.isLast && over.now.isEmpty && over.spoken == "100%, 35%, 94%")
        var known = ended
        known.past = [[1000, 100], [Int((checked.timeIntervalSince1970 + 3600) / 60), 94]]
        check("does not show a window twice that BloodBar counts as over", said(known, .past, later: 3600).past(known).bars == [100, 94])
        var stopped = held
        (stopped.past, stopped.points) = ([[1000, 40]], nil)
        check("shows what a blocked window itself has used, and what blocks it", said(stopped, .past).past(stopped).bars == [40, 20] && said(stopped, .past).past(stopped).now == "Now 20% · blocked by Weekly" && said(stopped, .past).past(stopped).full == 0)
        stopped.own = nil
        check("leaves a blocked window out when its own use is not known", said(stopped, .past).past(stopped).bars == [40] && said(stopped, .past).past(stopped).now == "Blocked by Weekly")

        check("offers every quota with a length for a chart", all.timed == ["\(work.id)|Session", "\(work.id)|Weekly", "\(work.id)|Daily Routines", "codex|Session", "codex|Weekly", "factory|Weekly"])
        check("names a quota with its account", QuotaChoice.name("\(work.id)|Weekly", in: all) == "Claude · Work: Weekly" && QuotaChoice.name("gone|Weekly", in: all) == "Quota that is not in the list")
        let chosen = ChartEntry.quota("codex|Weekly", .burn, in: all, date: now)
        check("draws the chosen quota", chosen.title == "Codex" && labels(chosen) == ["Weekly"])
        check("draws the most important quota of the first account without a choice", labels(.quota(nil, .burn, in: all, date: now)) == ["Session"] && ChartEntry.quota(nil, .burn, in: all, date: now).title == "Claude · Work")
        check("draws no other quota when the chosen account is off", isOff(.quota("gone|Weekly", .past, in: all, date: now)) && isOff(.two("gone", in: all, date: now)))
        check("has no chart for a quota that the account does not have now", { if case .other(.noChart) = ChartEntry.quota("codex|Monthly", .burn, in: all, date: now).state { true } else { false } }())
        let both = ChartEntry.two(work.id, in: all, date: now)
        check("draws the short and the long quota together", labels(both) == ["Session", "Weekly"] && labels(.two(nil, in: all, date: now)) == ["Session", "Weekly"])
        check("redraws a chart at the reset", ChartEntry(date: checked + 5000, kind: .two, state: both.state).moments.contains(checked + 5385))
    }

    static func days(_ all: Figures, _ now: Date) {
        var utc = Calendar(identifier: .gregorian)
        utc.timeZone = TimeZone(identifier: "UTC")!
        let codex = all.accounts[2]
        let d = codex.days!
        func kept(_ e: ChartEntry) -> FigureDays? { if case .days(let d, _) = e.state { d } else { nil } }
        func words(_ e: ChartEntry) -> String { if case .other(let s) = e.state { QuotaEntry(date: now, state: s).words.0 } else { "" } }
        check("reads what each day used", d.bars.count == 30 && d.bars.suffix(4) == [50, 0, 100, 25] && d.unit == "tokens" && d.low == [26] && d.unknown == [21])
        func sound(_ change: (inout FigureDays) -> Void) -> Bool {
            var all = all
            change(&all.accounts[2].days!)
            return Figures(text: try! JSONEncoder().encode(all)) != nil
        }
        check("refuses days that cannot be", sound { _ in } && !sound { $0.bars[3] = 101 } && !sound { $0.low = [30] } && !sound { $0.unknown = [-1] } && !sound { $0.end = "2026-02-30" } && !sound { $0.end = "28.12.2026" }
            && !sound { $0.bars = [5] } && !sound { $0.bars = Array(repeating: 1, count: 63) } && !sound { $0.peak = String(repeating: "9", count: 41) })

        check("offers the days next to the quotas, and only in History", all.histories == ["\(all.accounts[1].id)|Session", "\(all.accounts[1].id)|Weekly", "\(all.accounts[1].id)|Daily Routines", "codex|Session", "codex|Weekly", "codex|per day", "factory|Weekly"]
            && !all.timed.contains("codex|per day"))
        var paid = all
        paid.accounts[2].days!.unit = "cost"
        check("names the days by what they count", HistoryChoice.name("codex|per day", in: all) == "Codex: Tokens per day" && HistoryChoice.name("codex|per day", in: paid) == "Codex: Cost per day" && HistoryChoice.name("codex|Weekly", in: all) == "Codex: Weekly"
            && HistoryChoice.name("zai|per day", in: all) == "z.ai / GLM: Use per day" && HistoryChoice.name("gone|per day", in: all) == "Chart that is not in the list")
        let chosen = ChartEntry.past("codex|per day", in: all, date: now)
        check("draws the chosen days", kept(chosen) == d && chosen.title == "Codex" && chosen.corner == "Tokens per day")
        check("says why there are no days", words(.past("zai|per day", in: all, date: now)) == "No chart" && words(.past("gone|per day", in: all, date: now)) == "Turned off" && kept(.past("codex|Weekly", in: all, date: now)) == nil)
        // Signed out and without any quota, but the logs are there.
        var alone = all
        for i in alone.accounts.indices { alone.accounts[i].windows = []; alone.accounts[i].first = nil }
        alone.accounts[2].at = nil
        alone.accounts[2].days!.at = 1798468215000
        check("shows the days of an account without a quota also without a choice", kept(.past(nil, in: alone, date: now)) != nil && kept(.past(nil, in: all, date: now)) == nil)

        let look = chosen.look(d, utc)
        check("tells days that are too low and days that are not known from the others", look.bars[26] == .init(high: 50, mark: .low) && look.bars[21] == .init(high: 0, mark: .unknown) && look.bars[20] == .init(high: 0, mark: .whole) && look.legend == "outline: too low · circle: not known")
        check("speaks each day with its date", look.spoken.hasPrefix("Highest 1.6M tokens.") && look.spoken.contains("\(look.start) 0%") && look.spoken.contains(" over 50%") && look.spoken.components(separatedBy: "not known").count == 2 && look.spoken.hasSuffix("\(look.end) 25%"))
        // In the words of the user's own language and calendar.
        func short(_ day: String) -> String {
            var style = Date.FormatStyle.dateTime.day().month(.abbreviated)
            style.timeZone = utc.timeZone
            return Day.date(day, utc)!.formatted(style)
        }
        let noon = Day.date("2026-12-28", utc)!
        check("has the dates of the first and the last day", Day.name(noon, utc) == "2026-12-28" && look.start == short("2026-11-29") && look.end == short("2026-12-28") && look.start != look.end)
        func on(_ day: String) -> DaysLook { ChartEntry(date: Day.date(day, utc)!, kind: .past, state: chosen.state).look(d, utc) }
        check("marks the last day only while it lasts", on("2026-12-28").isLastToday && !on("2026-12-29").isLastToday)
        var some = d
        (some.partial, some.listed, some.peak, some.low, some.unknown) = (true, true, "over $2.50", nil, nil)
        check("says when the days are not complete or nobody is billed for them", chosen.look(some, utc).title == "Last 30 days so far · list prices, not billed" && chosen.look(some, utc).peak == "Highest over $2.50" && chosen.look(some, utc).legend.isEmpty && look.title == "Last 30 days")
        let old = ChartEntry.past("codex|per day", in: all, date: now + 7200)
        check("says how old the days are", old.corner == "Tokens per day · From \(QuotaView.moment(now - 60, now: now + 7200))")
        let late = utc.date(from: DateComponents(year: 2026, month: 12, day: 28, hour: 23, minute: 50))!
        let early = utc.date(from: DateComponents(year: 2026, month: 12, day: 28, hour: 9))!
        check("redraws the days once they are old", ChartEntry(date: early, kind: .past, state: chosen.state).dayMoments(early + 60 - WidgetData.stale, utc) == [early, early + 60])
        var twice = all
        twice.accounts[2].days!.at = now.timeIntervalSince1970 * 1000 - 9 * 3600000
        check("dates the days by their own source before the account's figures", ChartEntry.past("codex|per day", in: twice, date: now).age == "From \(QuotaView.moment(now - 9 * 3600, now: now))" && chosen.age == nil)
        var both = d
        (both.low, both.unknown) = ([26], [26])
        check("does not call a day too low when nothing is known about it", chosen.look(both, utc).bars[26].mark == .unknown)
        check("redraws the days at midnight", ChartEntry(date: late, kind: .past, state: chosen.state).dayMoments(late, utc) == [late, late + 600])

        var later = all, more = all
        later.accounts[2].days!.at = 1798468999000
        more.accounts[2].days!.bars[29] = 30
        let placed = [Placed(kind: "BloodBarHistory", size: .medium, choice: .quota("codex|per day"))], other = [Placed(kind: "BloodBarHistory", size: .medium, choice: .quota("codex|Weekly"))]
        func redrawn(_ p: [Placed], _ new: Figures) -> [String] { Placed.redrawn(p, possible: WidgetData.redrawn(quotas: .none, written: .unseen, from: all, to: new, large: true), quotas: false, from: all, to: new, page: nil, date: now) }
        check("redraws only the widget that shows the days when they change", WidgetData.redrawn(quotas: .none, written: .unseen, from: all, to: more, large: true) == ["BloodBarHistory"] && redrawn(placed, more) == ["BloodBarHistory"] && redrawn(other, more).isEmpty && more.looksLike(all))
        check("redraws no days for a newer time", later.daysLike(all) && redrawn(placed, later).isEmpty)
        var before = all, after = more
        (before.amounts, after.amounts) = (true, true)
        check("does not redraw amounts when only the days change", after.costsLike(before) && WidgetData.redrawn(quotas: .none, written: .unseen, from: before, to: after, large: true) == ["BloodBarHistory"])
        // z.ai has no days here.
        let silent = [Placed(kind: "BloodBarHistory", size: .medium, choice: .quota("zai|per day"))]
        var found = all, gone = all
        found.accounts[6].days = d
        found.accounts[6].days!.at = 1798468215000
        gone.accounts.remove(at: 6)
        check("redraws a chart without days only when there are some, or its account goes", redrawn(silent, more).isEmpty && !redrawn(silent, found).isEmpty
            && !Placed.redrawn(silent, possible: ["BloodBarHistory"], quotas: false, from: all, to: gone, page: nil, date: now).isEmpty)
        let states: [QuotaEntry.State] = [.figures(WidgetData(items: [])), .off, .unlisted, .noChart, .noDays, .noAmount, .waiting, .otherVersion, .unsupported]
        check("tells every reason for an empty widget from the others", states.indices.allSatisfy { i in states.indices.allSatisfy { states[i].looksLike(states[$0]) == (i == $0) } })
    }

    static func amounts(_ all: Figures) {
        let checked = Date(timeIntervalSince1970: all.accounts[1].at! / 1000)
        var days = Calendar(identifier: .gregorian)
        days.timeZone = TimeZone(identifier: "UTC")!
        func text(_ e: AmountEntry) -> String { if case .amount(let t, let about, _) = e.state { "\(t ?? "nothing") | \(about)" } else { "" } }
        func isOff(_ e: AmountEntry) -> Bool { if case .switchedOff = e.state { true } else { false } }
        var rich = all
        rich.amounts = true
        rich.accounts[2].money = FigureMoney(today: "$1.25", sum: "$80.00", days: 30, listed: true)
        rich.accounts[3].money = FigureMoney(left: "$42.18")
        func says(_ e: AmountEntry) -> String { if case .other(let state) = e.state { QuotaEntry(date: checked, state: state).words.0 } else { "" } }
        check("shows no amount until the user allows it", isOff(.amount("openrouter", .left, in: all, date: checked, calendar: days)))
        check("shows the balance", text(.amount("openrouter", .left, in: rich, date: checked, calendar: days)) == "$42.18 | Balance" && AmountEntry.amount(nil, .left, in: rich, date: checked, calendar: days).title == "OpenRouter")
        check("shows what today and the last days cost, and that nobody is billed for it", text(.amount("codex", .today, in: rich, date: checked, calendar: days)) == "$1.25 | Today · list prices, not billed"
            && text(.amount("codex", .sum, in: rich, date: checked, calendar: days)) == "$80.00 | Last 30 days · list prices, not billed")
        check("says when a provider does not report an amount", text(.amount("codex", .left, in: rich, date: checked, calendar: days)).hasPrefix("nothing"))
        let midnight = days.date(byAdding: .day, value: 1, to: days.startOfDay(for: checked))!
        check("does not show yesterday's cost as today's", text(.amount("codex", .today, in: rich, date: midnight, calendar: days)) == "– | Today · not checked yet"
            && text(.amount("codex", .sum, in: rich, date: midnight, calendar: days)).hasPrefix("$80.00"))
        check("redraws an amount at midnight", AmountEntry.moments(from: midnight - 60, checked: nil, calendar: days) == [midnight - 60, midnight])
        check("says how old an amount is", AmountEntry.amount("openrouter", .left, in: rich, date: checked + 7199, calendar: days).age == nil
            && AmountEntry.amount("openrouter", .left, in: rich, date: checked + 7200, calendar: days).age == "From \(QuotaView.moment(checked, now: checked + 7200))")
        // Signed out, but the logs of this Mac still say what was spent.
        var alone = rich
        alone.accounts[2].at = nil
        alone.accounts[2].windows = []
        alone.accounts[2].money = FigureMoney(left: FigureMoney.notKnown, today: "over $1.25", day: "2026-12-28", sum: "over $80.00", days: 30, listed: true, partial: true, at: checked.timeIntervalSince1970 * 1000)
        check("shows the costs of an account that is signed out", text(.amount("codex", .today, in: alone, date: checked, calendar: days)) == "over $1.25 | Today · list prices, not billed" && text(.amount("codex", .left, in: alone, date: checked, calendar: days)) == "Not known | Balance")
        check("says when not all logs were read yet", text(.amount("codex", .sum, in: alone, date: checked, calendar: days)) == "over $80.00 | Last 30 days so far · list prices, not billed")
        check("starts with an account whose balance is known", AmountEntry.amount(nil, .left, in: alone, date: checked, calendar: days).title == "OpenRouter")
        check("says that an account without any figures has no amount yet", says(.amount("claude", .left, in: rich, date: checked)) == "No amount" && says(.amount("gone", .left, in: rich, date: checked)) == "Turned off")
        check("goes by the day of the costs, not by the time of the check", text(.amount("codex", .today, in: alone, date: midnight, calendar: days)) == "– | Today · not checked yet")
        check("redraws only the Amount widget when an amount changes", rich.looksLike(all) && !rich.costsLike(all) && WidgetData.redrawn(quotas: .none, figures: .unseen, money: true, large: true) == ["BloodBarAmount"])
    }

    /// Which widgets on the desktop a change redraws.
    static func placed(_ old: Figures) {
        let date = Date(timeIntervalSince1970: old.accounts[1].at! / 1000 + 60)
        let work = old.accounts[1].id
        let kinds = WidgetData.redrawn(quotas: .visible, figures: .visible, money: true, large: true)
        func redrawn(_ all: [Placed], _ new: Figures, quotas: Bool = false, from: Figures?, page: String? = nil) -> [String] {
            Placed.redrawn(all, possible: kinds, quotas: quotas, from: from, to: new, page: page, date: date)
        }
        func each(_ id: String, _ provider: String, _ quota: String) -> [Placed] {
            [Placed(kind: "BloodBarAccount", size: .small, choice: .account(id)), Placed(kind: "BloodBarAccounts", size: .medium, choice: .provider(provider)), Placed(kind: "BloodBarSwitch", size: .small, choice: .none),
             Placed(kind: "BloodBarBurnDown", size: .medium, choice: .quota("\(id)|\(quota)")), Placed(kind: "BloodBarTwoBurnDowns", size: .medium, choice: .account(id)), Placed(kind: "BloodBarHistory", size: .medium, choice: .quota("\(id)|\(quota)"))]
        }
        let claude = each(work, "claude", "Weekly"), codex = each("codex", "codex", "Weekly")
        var new = old
        new.accounts[2].windows[1].used = 32
        new.accounts[2].windows[1].figure = "68%"
        check("does not redraw the widgets of other accounts", redrawn(claude, new, from: old, page: work).isEmpty)
        check("redraws every widget of the account that changed", redrawn(codex, new, from: old, page: "codex") == ["BloodBarAccount", "BloodBarAccounts", "BloodBarSwitch", "BloodBarBurnDown", "BloodBarTwoBurnDowns", "BloodBarHistory"])
        check("redraws a kind once when one of its widgets changed", redrawn(claude + codex, new, from: old, page: work) == ["BloodBarAccount", "BloodBarAccounts", "BloodBarBurnDown", "BloodBarTwoBurnDowns", "BloodBarHistory"])
        check("redraws only the chart of the quota that changed", redrawn(each("codex", "codex", "Session"), new, from: old, page: work) == ["BloodBarAccount", "BloodBarAccounts", "BloodBarTwoBurnDowns"])
        check("redraws a widget whose choice macOS does not tell", redrawn([Placed(kind: "BloodBarAccount", size: .small, choice: .unknown)], new, from: old) == ["BloodBarAccount"])
        check("redraws everything after the first figures", redrawn(claude, old, from: nil).count == 6)
        let sizes = [Placed(kind: "BloodBarQuotas", size: .small, choice: .none)], large = [Placed(kind: "BloodBarQuotas", size: .large, choice: .none)]
        check("redraws the first widget by the file that it reads", redrawn(sizes, new, from: old).isEmpty && redrawn(sizes, old, quotas: true, from: old) == ["BloodBarQuotas"] && redrawn(large, new, from: old) == ["BloodBarQuotas"])
        var later = old
        for i in later.accounts.indices { later.accounts[i].at = later.accounts[i].at.map { $0 + 300000 } }
        later.accounts[1].windows[0].points = [[1, 1]]
        check("redraws nothing for a newer time or a new point", redrawn(claude + codex + large, later, from: old, page: work).isEmpty)
        var used = old
        used.showUsed = true
        check("redraws every widget but History, which always shows it, when they should show what is used", redrawn(claude + large, used, from: old, page: work) == ["BloodBarQuotas", "BloodBarAccount", "BloodBarAccounts", "BloodBarSwitch", "BloodBarBurnDown", "BloodBarTwoBurnDowns"])
        var fewer = old
        fewer.accounts.removeLast()
        check("redraws only the Switcher when an account goes that no other widget shows", redrawn(claude, fewer, from: old, page: work) == ["BloodBarSwitch"])
        var rich = old
        rich.amounts = true
        rich.accounts[3].money = FigureMoney(left: "$42.18")
        var richer = rich
        richer.accounts[3].money = FigureMoney(left: "$41.00")
        func amount(_ id: String, _ kind: AmountKind) -> [Placed] { [Placed(kind: "BloodBarAmount", size: .small, choice: .amount(id, kind))] }
        check("redraws an amount only when it is the one that changed", redrawn(amount("openrouter", .left), richer, from: rich) == ["BloodBarAmount"]
            && redrawn(amount("openrouter", .today), richer, from: rich).isEmpty && redrawn(amount("codex", .left), richer, from: rich).isEmpty && redrawn(claude, richer, from: rich, page: work).isEmpty)

        // Turning amounts on or off, also while no account has one, and the accounts themselves.
        var on = old
        on.amounts = true
        check("notices that amounts were turned on while no account has one", !on.costsLike(old) && WidgetData.redrawn(quotas: .none, written: .unseen, from: old, to: on, large: true) == ["BloodBarAmount"] && redrawn(amount("codex", .left), on, from: old) == ["BloodBarAmount"])
        var less = on
        less.accounts.removeAll { $0.id == "kimi" }
        check("notices that an account without any amount was turned off", !less.costsLike(on) && redrawn(amount("kimi", .left), less, from: on) == ["BloodBarAmount"] && redrawn(amount("codex", .left), less, from: on).isEmpty)
        check("does not count accounts while amounts are off", fewer.costsLike(old))
        // The first check of a new day, with the same amount as the day before.
        var dayOne = on, dayTwo = on
        dayOne.accounts[2].money = FigureMoney(today: "$0.00", day: "2026-12-28", sum: "$80.00", days: 30, listed: true)
        dayTwo.accounts[2].money = FigureMoney(today: "$0.00", day: "2026-12-29", sum: "$80.00", days: 30, listed: true)
        let morning = Day.date("2026-12-29")!
        check("redraws the cost of today on a new day with the same amount", !dayTwo.costsLike(dayOne)
            && Placed.redrawn(amount("codex", .today), possible: ["BloodBarAmount"], quotas: false, from: dayOne, to: dayTwo, page: nil, date: morning) == ["BloodBarAmount"]
            && Placed.redrawn(amount("codex", .sum), possible: ["BloodBarAmount"], quotas: false, from: dayOne, to: dayTwo, page: nil, date: morning).isEmpty)
        var moved = old
        moved.accounts[2].windows[1].resetsAt! += 60000
        check("does not redraw History when only the reset moved by a minute", redrawn(codex, moved, from: old, page: work) == ["BloodBarAccount", "BloodBarAccounts", "BloodBarBurnDown", "BloodBarTwoBurnDowns"])
        moved.accounts[2].windows[1].past = [[29000000, 40]]
        check("redraws History when a window is over", redrawn(codex, moved, from: old, page: work).last == "BloodBarHistory")
        check("redraws everything when the figures are gone", WidgetData.redrawn(quotas: .unseen, written: nil, from: on, to: nil, large: true).count == 8 && WidgetData.redrawn(quotas: .unseen, written: nil, from: on, to: on, large: true).isEmpty)

        func says(_ e: QuotaEntry) -> String { switch e.state { case .off: "off"; case .unlisted: "unlisted"; default: "figures" } }
        // The accounts of a full list changed, so the missing one may be on after all.
        for p in [Placed(kind: "BloodBarAccount", size: .small, choice: .account("gone")), Placed(kind: "BloodBarBurnDown", size: .medium, choice: .quota("gone|Weekly")), Placed(kind: "BloodBarAmount", size: .small, choice: .amount("gone", .left))] {
            var before = old, after = old
            after.more = 3
            (before.amounts, after.amounts) = (true, true)
            check("redraws \(p.kind) when an account that was off may only have no room", redrawn([p], after, from: before) == [p.kind] && redrawn([p], before, from: before).isEmpty)
        }
        let off = QuotaEntry(date: date, state: .off).words, unlisted = QuotaEntry(date: date, state: .unlisted).words
        check("has other words for an account that is off than for one that had no room", off.0 == "Turned off" && unlisted.0 == "Not in the list" && off.1 != unlisted.1)
        var full = old
        full.more = 3
        check("does not say that an account is off when it may only have no room", says(.account("gone", in: old, size: .small, date: date)) == "off" && says(.account("gone", in: full, size: .small, date: date)) == "unlisted"
            && says(.provider("gone", in: full, size: .medium, date: date)) == "unlisted" && says(.account("codex", in: full, size: .small, date: date)) == "figures")
    }
}
