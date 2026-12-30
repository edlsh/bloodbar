import Foundation

// figures.json: every account that is on, with all its quotas and how they were used, written by src/app/widget_figures.blood.
// Keys that this version does not know are ignored and new ones are optional, so each version can read the other's file.

struct FigureWindow: Codable, Equatable {
    var label: String
    var figure: String
    var used: Int
    var late: Bool
    var minutes: Int?
    /// Milliseconds since 1970.
    var resetsAt: Double?
    /// Where the present speed leads, as BloodBar decided it: "short", "lasts", or "start" when it is too early to say. Nothing for a quota
    /// that BloodBar does not forecast.
    var forecast: String?
    /// When nothing is left, in milliseconds since 1970, or the percentage used at the reset, where the way there is no straight line.
    var emptyAt: Double?
    var end: Int?
    /// The longer quota that blocks this one, which then counts as used up, and what this one itself has used.
    var blockedBy: String?
    var own: Int?
    /// Pairs: the thousandths of the window's time that had passed, and the percentage used.
    var points: [[Int]]?
    /// Pairs: the minute since 1970 when an earlier window ended, and its highest percentage.
    var past: [[Int]]?

    var reset: Date? { resetsAt.map { Date(timeIntervalSince1970: $0 / 1000) } }

    fileprivate var isSound: Bool {
        func pairs(_ all: [[Int]]?, _ most: Int, _ first: ClosedRange<Int>) -> Bool {
            (all ?? []).count <= most && (all ?? []).allSatisfy { $0.count == 2 && first.contains($0[0]) && (0...100).contains($0[1]) }
        }
        return (0...100).contains(used) && (0...100).contains(own ?? 0) && (0...100).contains(end ?? 0) && (forecast ?? "").count <= 40 && (blockedBy ?? "").count <= 80 && label.count <= 40 && figure.count <= 8 && (minutes ?? 1) > 0
            && pairs(points, 60, 0...1000) && pairs(past, 30, 0...Int(Int32.max))
    }
}

/// Finished texts, such as "$12.50". One that is missing is not reported by the provider.
struct FigureMoney: Codable, Equatable {
    static let notKnown = "Not known"

    var left: String?
    var today: String?
    /// The day of `today` by this Mac's clock, such as "2026-12-28".
    var day: String?
    /// Over the last `days`.
    var sum: String?
    var days: Int?
    /// Added up from the session logs at list prices.
    var listed: Bool?
    /// Not all logs were read yet.
    var partial: Bool?
    /// When the logs were read, in milliseconds since 1970, if that is not the time of the account's figures.
    var at: Double?

    fileprivate var isSound: Bool { [left, today, day, sum].allSatisfy { ($0 ?? "").count <= 40 } && (1...366).contains(days ?? 1) }
}

/// What each day used, for the chart in History.
struct FigureDays: Codable, Equatable {
    /// The last day, such as "2026-12-28", and one bar for each day up to it, in percent of the highest.
    var end: String
    var bars: [Int]
    /// "cost" or "tokens", and the highest day in words.
    var unit: String
    var peak: String
    /// Places in `bars`: days of which something is missing, and days of which nothing is known.
    var low: [Int]?
    var unknown: [Int]?
    /// Not all logs were read yet.
    var partial: Bool?
    /// Added up from the session logs at list prices.
    var listed: Bool?
    /// When the logs were read, in milliseconds since 1970, if that is not the time of the account's figures.
    var at: Double?

    var title: String { unit == "cost" ? "Cost per day" : "Tokens per day" }

    fileprivate var isSound: Bool {
        (2...62).contains(bars.count) && bars.allSatisfy((0...100).contains) && Day.date(end) != nil && unit.count <= 40 && peak.count <= 40
            && ((low ?? []) + (unknown ?? [])).allSatisfy(bars.indices.contains)
    }
}
extension FigureDays {
    var timeless: FigureDays { var d = self; d.at = nil; return d }
}
/// Days as BloodBar writes them, whatever calendar the user prefers.
enum Day {
    private static func days(_ zone: TimeZone) -> Calendar {
        var days = Calendar(identifier: .gregorian)
        days.timeZone = zone
        return days
    }
    static func name(_ date: Date, _ calendar: Calendar = .current) -> String {
        let d = days(calendar.timeZone).dateComponents([.year, .month, .day], from: date)
        return String(format: "%04d-%02d-%02d", d.year!, d.month!, d.day!)
    }
    /// Noon of that day, which has the same date also when the clock changes.
    static func date(_ name: String, _ calendar: Calendar = .current) -> Date? {
        let parts = name.split(separator: "-").compactMap { Int($0) }
        guard name.count == 10, parts.count == 3 else { return nil }
        let date = days(calendar.timeZone).date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2], hour: 12))
        return date.flatMap { Self.name($0, calendar) == name ? $0 : nil }
    }
}

struct FigureAccount: Codable, Equatable {
    /// BloodBar's own, without the name of an added account. A widget's settings remember it.
    var id: String
    var provider: String
    var name: String
    /// The name that the user gave an added account, or "Account 2" while names are hidden.
    var account: String?
    /// Milliseconds since 1970. Nothing before the first figures.
    var at: Double?
    /// Its place when the most urgent account goes first.
    var rank: Int?
    /// The window that matters most.
    var first: Int?
    var windows: [FigureWindow]
    var money: FigureMoney?
    var days: FigureDays?

    var title: String { account.map { "\(name) · \($0)" } ?? name }

    fileprivate var isSound: Bool {
        !id.isEmpty && id.count <= 80 && provider.count <= 40 && name.count <= 40 && (account ?? "").count <= 40 && (rank ?? 0) >= 0
            && windows.count <= 8 && first.map(windows.indices.contains) != false && windows.allSatisfy(\.isSound) && money?.isSound != false && days?.isSound != false
    }
}

struct Figures: Codable, Equatable {
    static let mostBytes = 262144

    var version: Int
    var showUsed: Bool
    /// Accounts that had no room.
    var more: Int
    /// Whether the user lets widgets show amounts of money.
    var amounts: Bool?
    var accounts: [FigureAccount]

    init?(text: Data) {
        guard text.count <= Self.mostBytes, let data = try? JSONDecoder().decode(Self.self, from: text),
              data.version == 1, data.more >= 0, data.accounts.allSatisfy(\.isSound),
              Set(data.accounts.map(\.id)).count == data.accounts.count
        else { return nil }
        self = data
    }

    /// Whether the Amount widget would look the same with `other`.
    func costsLike(_ other: Figures) -> Bool {
        guard amounts == true || other.amounts == true else { return true }
        // Every account counts, because the widget also says when one is off or has no amount.
        func timeless(_ d: Figures) -> [FigureAccount] {
            d.accounts.map { a in
                var a = a
                (a.windows, a.rank, a.first, a.at) = ([], nil, nil, a.at.map { _ in 0 })
                a.days = nil
                if a.money?.at != nil { a.money?.at = 0 }
                return a
            }
        }
        return amounts == other.amounts && (more > 0) == (other.more > 0) && timeless(self) == timeless(other)
    }
    /// Whether every chart of days would look the same with `other`.
    func daysLike(_ other: Figures) -> Bool {
        func days(_ d: Figures) -> [String: FigureDays] { Dictionary(uniqueKeysWithValues: d.accounts.compactMap { a in a.days.map { (a.id, $0.timeless) } }) }
        return days(self) == days(other)
    }
    /// Whether every other widget would look the same with `other`. See WidgetData.looksLike.
    func looksLike(_ other: Figures) -> Bool {
        func timeless(_ d: Figures) -> Figures {
            var d = d
            d.amounts = nil
            for i in d.accounts.indices {
                d.accounts[i].money = nil
                d.accounts[i].days = nil
                d.accounts[i].at = d.accounts[i].at.map { _ in 0 }
                for k in d.accounts[i].windows.indices { d.accounts[i].windows[k].points = nil }
            }
            return d
        }
        return timeless(self) == timeless(other)
    }
}

// The figures of one widget, as the lines that QuotaView draws.
extension Figures {
    private func line(_ a: FigureAccount, _ w: FigureWindow, name: String, label: String) -> WidgetItem {
        WidgetItem(name: name, label: label, figure: w.figure, used: w.used, late: w.late, at: a.at ?? 0, resetsAt: w.resetsAt)
    }
    private var ranked: [FigureAccount] { accounts.filter { $0.rank != nil && $0.first != nil }.sorted { $0.rank! < $1.rank! } }
    private func lines(_ all: [WidgetItem], room: Int, more: Int = 0) -> WidgetData {
        var out = WidgetData(items: Array(all.prefix(room)))
        out.showUsed = showUsed
        out.more = more + max(0, all.count - room)
        return out
    }

    /// The quotas that need attention first: all of them when they fit, otherwise the most important one of each account.
    func urgent(room: Int) -> WidgetData {
        let all = ranked.flatMap { a in a.leading.map { line(a, $0, name: a.title, label: $0.label) } }
        if all.count <= room { return lines(all, room: room, more: more) }
        return lines(ranked.map { a in line(a, a.windows[a.first!], name: a.title, label: a.windows[a.first!].label) }, room: room, more: more)
    }
    /// All quotas of one account, in the provider's order. When there is no room for all, the most important one is among them.
    func quotas(of a: FigureAccount, room: Int) -> WidgetData {
        let shown = a.windows.count <= room ? a.windows : a.leading
        return lines(shown.map { line(a, $0, name: $0.label, label: "") }, room: room)
    }
    /// Each account of one provider with its most important quota, the most urgent account first, and at the end those without a quota.
    func accounts(of provider: String, room: Int, now: Date) -> WidgetData {
        func name(_ a: FigureAccount) -> String { a.account ?? "Main account" }
        let known = ranked.filter { $0.provider == provider }.map { a in line(a, a.windows[a.first!], name: name(a), label: a.windows[a.first!].label) }
        let silent = accounts.filter { $0.provider == provider && ($0.first == nil || $0.rank == nil) }.map {
            WidgetItem(name: name($0), label: $0.at == nil ? "No figures yet" : "No quota", figure: WidgetItem.unknown, used: 0, late: false, at: now.timeIntervalSince1970 * 1000)
        }
        return lines(known + silent, room: room)
    }
}
private extension FigureAccount {
    /// The most important quota, then those that need attention, and then the others, each in the provider's order.
    var leading: [FigureWindow] {
        guard let first else { return windows.filter(\.late) + windows.filter { !$0.late } }
        let rest = windows.enumerated().filter { $0.offset != first }.map(\.element)
        return [windows[first]] + rest.filter(\.late) + rest.filter { !$0.late }
    }
}

extension SharedCopy {
    var figuresFile: URL { folder.appendingPathComponent("figures.json") }

    /// Nothing also when an older BloodBar wrote the folder, which has only widget.json.
    func figures() -> Figures? { contents(of: figuresFile, most: Figures.mostBytes).flatMap(Figures.init(text:)) }

    func write(figures text: Data) throws -> Change {
        let old = figures()
        do {
            guard let new = Figures(text: text) else { throw CocoaError(.coderInvalidValue) }
            if old == new { return .none }
            try replace(figuresFile, with: text)
            return old.map(new.looksLike) == true ? .unseen : .visible
        } catch {
            // No figures are better than amounts that the user has turned off.
            struct Switch: Decodable { var amounts: Bool? }
            let isOn = (try? JSONDecoder().decode(Switch.self, from: text))?.amounts == true
            if !isOn && (old == nil || old?.amounts == true) { try? FileManager.default.removeItem(at: figuresFile) }
            throw error
        }
    }
}
