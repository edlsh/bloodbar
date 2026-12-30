import AppIntents
import SwiftUI
import WidgetKit

// The widgets with a chart: how a quota was used since its start and where that leads, and how the windows before it ended.

/// One quota of one account, such as "codex|Weekly". Neither part can have a "|".
struct QuotaChoice: AppEntity {
    static let typeDisplayRepresentation: TypeDisplayRepresentation = "Quota"
    static let defaultQuery = QuotaChoices()
    let id: String
    var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "\(Self.name(id, in: .shared()))") }

    static func name(_ id: String, in all: Figures?) -> String {
        guard let (a, label) = all?.parts(of: id) else { return "Quota that is not in the list" }
        return "\(a.title): \(label)"
    }
}
struct QuotaChoices: EntityQuery {
    func entities(for ids: [String]) async throws -> [QuotaChoice] { ids.map(QuotaChoice.init) }
    func suggestedEntities() async throws -> [QuotaChoice] { (Figures.shared()?.timed ?? []).map(QuotaChoice.init) }
}
struct ChooseQuota: WidgetConfigurationIntent {
    static let title: LocalizedStringResource = "Quota"
    static let description = IntentDescription("Choose the quota that the chart shows.")
    @Parameter(title: "Quota") var quota: QuotaChoice?
}

extension Figures {
    /// Every quota with a known length, once, in menu order. The others have no start, so no chart.
    var timed: [String] {
        var seen = Set<String>()
        return accounts.flatMap { a in a.windows.filter { $0.minutes != nil }.map { "\(a.id)|\($0.label)" } }.filter { seen.insert($0).inserted }
    }
    func parts(of id: String) -> (FigureAccount, String)? {
        let parts = id.split(separator: "|", maxSplits: 1).map(String.init)
        guard parts.count == 2, let a = account(parts[0]) else { return nil }
        return (a, parts[1])
    }
}

/// The course of one window. Times are parts of its length, from 0 to 1.
struct Burn: Equatable {
    struct Spot: Equatable { let time: Double, used: Double }
    /// From the start to the check.
    let line: [Spot]
    /// Where the same speed leads: the moment when nothing is left, or the reset. Only when BloodBar forecasts it.
    var ahead: Spot?
    /// When nothing is left, if that is clearly before the reset.
    var empty: Date?

    /// Nothing for a window that a longer one blocks, because its own course says nothing then.
    init?(_ w: FigureWindow, checked: Date) {
        guard w.blockedBy == nil, let minutes = w.minutes, let reset = w.reset else { return nil }
        let span = Double(minutes) * 60
        let rest = reset.timeIntervalSince(checked)
        guard rest > 0, rest <= span * 1.05 else { return nil }
        let now = max(0, 1 - rest / span)
        let used = Double(w.used)
        line = [Spot(time: 0, used: 0)] + (w.points ?? []).map { Spot(time: Double($0[0]) / 1000, used: Double($0[1])) }.filter { $0.time > 0 && $0.time < now } + [Spot(time: now, used: used)]
        switch w.forecast {
        case "short" where used > 0:
            let end = w.emptyAt.map { max(now, min(1, 1 - reset.timeIntervalSince(Date(timeIntervalSince1970: $0 / 1000)) / span)) } ?? min(1, now * 100 / used)
            (ahead, empty) = (Spot(time: end, used: 100), checked + (end - now) * span)
        // As in the menu, a little less than an even pace needs still ends at the reset.
        case "lasts" where now > 0: (ahead, empty) = (Spot(time: 1, used: w.end.map(Double.init) ?? min(100, used / now)), nil)
        default: (ahead, empty) = (nil, nil)
        }
    }
}

struct ChartEntry: TimelineEntry {
    enum Kind { case burn, two, past }
    enum State {
        case chart(windows: [FigureWindow], checked: Date, showUsed: Bool)
        case days(FigureDays, checked: Date)
        /// Said in the words of the other widgets.
        case other(QuotaEntry.State)
    }
    let date: Date
    let kind: Kind
    let state: State
    var title: String?

    /// The chosen quota. Without a choice it is the first one in the menu, and there the one that matters most.
    static func quota(_ id: String?, _ kind: Kind, in all: Figures, date: Date) -> ChartEntry {
        if let id {
            guard let (a, label) = all.parts(of: id) else { return ChartEntry(date: date, kind: kind, state: .other(all.missing)) }
            return one(a, a.windows.first { $0.label == label && $0.minutes != nil }, kind, all, date)
        }
        guard let a = all.accounts.first(where: { $0.windows.contains { $0.minutes != nil } }) else { return one(all.accounts.first, nil, kind, all, date) }
        let best = a.first.map { a.windows[$0] }
        return one(a, best?.minutes != nil ? best : a.windows.first { $0.minutes != nil }, kind, all, date)
    }
    /// The first two quotas of an account that have a length, which are the short and the long one.
    static func two(_ id: String?, in all: Figures, date: Date) -> ChartEntry {
        if let id, all.account(id) == nil { return ChartEntry(date: date, kind: .two, state: .other(all.missing)) }
        let a = id.flatMap(all.account) ?? all.accounts.first { $0.windows.filter { $0.minutes != nil }.count > 1 } ?? all.accounts.first
        return made(a, Array((a?.windows ?? []).filter { $0.minutes != nil }.prefix(2)), .two, all, date)
    }
    private static func one(_ a: FigureAccount?, _ w: FigureWindow?, _ kind: Kind, _ all: Figures, _ date: Date) -> ChartEntry { made(a, w.map { [$0] } ?? [], kind, all, date) }
    private static func made(_ a: FigureAccount?, _ windows: [FigureWindow], _ kind: Kind, _ all: Figures, _ date: Date) -> ChartEntry {
        guard let a, let at = a.at, !windows.isEmpty else { return ChartEntry(date: date, kind: kind, state: .other(a == nil ? .figures(WidgetData(items: [])) : .noChart), title: a?.title) }
        return ChartEntry(date: date, kind: kind, state: .chart(windows: windows, checked: Date(timeIntervalSince1970: at / 1000), showUsed: all.showUsed), title: a.title)
    }

    /// When the picture changes by itself before the file is read again.
    var moments: [Date] {
        if case .days(_, let checked) = state { return dayMoments(checked) }
        guard case .chart(let windows, let checked, _) = state else { return [date] }
        let all = windows.compactMap(\.reset) + windows.compactMap { Burn($0, checked: checked)?.empty } + [checked + WidgetData.stale]
        return [date] + Set(all.filter { $0 > date && $0 < date + WidgetData.reread }).sorted()
    }
}

// What the charts say. The view below only draws it.
extension ChartEntry {
    private func moment(_ t: Date) -> String { QuotaView.moment(t, now: date) }
    func isOver(_ w: FigureWindow) -> Bool { w.reset.map { $0 <= date } ?? false }
    /// How old the figures are, once they are too old to pass for current.
    var age: String? {
        switch state {
        case .chart(_, let checked, _), .days(_, let checked): QuotaView.age(checked, now: date)
        case .other: nil
        }
    }
    /// The line next to the account: which quota it is, and how old. Two quotas have their names in the chart.
    var corner: String {
        if case .days(let d, _) = state { return [d.title, age].compactMap { $0 }.joined(separator: " · ") }
        guard case .chart(let windows, _, _) = state else { return "" }
        return [kind == .two ? nil : windows[0].label, age].compactMap { $0 }.joined(separator: " · ")
    }
    /// After the reset the old figure is wrong, and the new one is not known yet.
    func figure(_ w: FigureWindow) -> String { isOver(w) ? WidgetItem.unknown : w.figure }

    /// The course to draw. A moment that has passed is no forecast any more, and nothing newer is known.
    func course(_ w: FigureWindow, _ checked: Date) -> Burn? {
        guard !isOver(w), var b = Burn(w, checked: checked) else { return nil }
        if let empty = b.empty, empty <= date { (b.ahead, b.empty) = (nil, nil) }
        return b
    }
    /// What the course says in words, and the line below that.
    func outlook(_ w: FigureWindow, _ checked: Date) -> (String, String) {
        if isOver(w) { return ("Reset", "New figure not known yet") }
        let resets = w.reset.map { "Resets \(moment($0))" } ?? ""
        if let longer = w.blockedBy { return ("Blocked by \(longer)", resets) }
        if w.used >= 100 { return ("Used up", resets) }
        if let empty = course(w, checked)?.empty { return ("Runs out \(moment(empty))", resets) }
        return (w.forecast == "start" ? "Just started" : w.forecast == "lasts" ? "Lasts until reset" : "", resets)
    }
    func spoken(_ w: FigureWindow, _ checked: Date, _ showUsed: Bool) -> String {
        let (first, second) = outlook(w, checked)
        return (isOver(w) ? [first, second] : ["\(w.figure) \(showUsed ? "used" : "left")", w.late ? "needs attention" : "", first, second]).filter { !$0.isEmpty }.joined(separator: ", ")
    }

    struct Past: Equatable {
        /// The highest percentage of each window, the oldest first.
        var bars: [Int]
        /// Whether the last bar is the present window.
        var isLast: Bool
        var start: String
        var now: String
        var full: Int { bars.dropLast(isLast ? 1 : 0).filter { $0 >= 100 }.count }
        var spoken: String { bars.enumerated().map { isLast && $0.offset == bars.count - 1 ? "now \($0.element)%" : "\($0.element)%" }.joined(separator: ", ") }
    }
    /// Every window that is over, and the present one. That one stays when its reset has passed, until BloodBar has the next figures.
    func past(_ w: FigureWindow) -> Past {
        let old = w.past ?? []
        // A longer quota that blocks this one makes it count as used up. The chart is about what this one itself used.
        let own = w.blockedBy == nil ? w.used : w.own
        // BloodBar counts a window as over as soon as it checks after its reset.
        let isCounted = w.reset.flatMap { reset in old.last.map { reset.timeIntervalSince1970 - Double($0[0]) * 60 < Double(w.minutes ?? 0) * 15 } } ?? false
        let peak = isCounted ? nil : own.map { max($0, (w.points ?? []).map { $0[1] }.max() ?? 0) }
        let isNow = peak != nil && !isOver(w)
        let blocked = isOver(w) ? nil : w.blockedBy.map { "\(isNow ? "b" : "B")locked by \($0)" }
        return Past(bars: old.map { $0[1] } + (peak.map { [$0] } ?? []), isLast: isNow,
                    start: old.first.map { "Until \(moment(Date(timeIntervalSince1970: Double($0[0]) * 60)))" } ?? "",
                    now: [isNow ? peak.map { "Now \($0)%" } : nil, blocked].compactMap { $0 }.joined(separator: " · "))
    }
}

struct ChartView: View {
    let entry: ChartEntry
    let size: QuotaSize

    var body: some View {
        switch entry.state {
        case .other(let state): QuotaView(entry: QuotaEntry(date: entry.date, state: state, title: entry.title), size: size)
        case .days(let d, _): framed { DaysChart(label: d.title, days: entry.look(d)) }
        case .chart(let windows, let checked, let showUsed):
            framed {
                switch entry.kind {
                case .burn: burn(windows[0], checked, showUsed)
                case .two: VStack(spacing: 8) { ForEach(windows.indices, id: \.self) { row(windows[$0], checked, showUsed) } }
                case .past: past(windows[0])
                }
            }
        }
    }
    private func framed(@ViewBuilder _ chart: () -> some View) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 6) {
                Text(entry.title ?? "").font(.system(size: 12, weight: .semibold)).lineLimit(1).truncationMode(.middle)
                Spacer(minLength: 0)
                Text(entry.corner).font(.system(size: 10)).foregroundStyle(.secondary).lineLimit(1).layoutPriority(1)
            }
            chart().opacity(entry.age == nil ? 1 : 0.6)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }

    private func number(_ w: FigureWindow, _ showUsed: Bool, _ size: CGFloat) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 3) {
            Text(entry.figure(w)).font(.system(size: size, weight: .semibold)).monospacedDigit()
            if !entry.isOver(w) { Text(showUsed ? "used" : "left").font(.system(size: 10)).foregroundStyle(.secondary) }
            // Also a sign, because tinted and clear widgets have no red.
            if w.late && !entry.isOver(w) { Image(systemName: "exclamationmark.circle.fill").font(.system(size: 9)).foregroundStyle(.red) }
        }
        .lineLimit(1).fixedSize()
    }

    private func burn(_ w: FigureWindow, _ checked: Date, _ showUsed: Bool) -> some View {
        let (first, second) = entry.outlook(w, checked)
        return HStack(alignment: .bottom, spacing: 14) {
            VStack(alignment: .leading, spacing: 2) {
                number(w, showUsed, 28)
                Spacer(minLength: 0)
                Text(first).font(.system(size: 11, weight: .medium)).fixedSize(horizontal: false, vertical: true)
                Text(second).font(.system(size: 9)).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            }
            .frame(width: 108, alignment: .leading)
            BurnChart(burn: entry.course(w, checked), late: w.late)
        }
        .accessibilityElement(children: .ignore).accessibilityLabel(w.label).accessibilityValue(entry.spoken(w, checked, showUsed))
    }
    private func row(_ w: FigureWindow, _ checked: Date, _ showUsed: Bool) -> some View {
        let (first, second) = entry.outlook(w, checked)
        return HStack(spacing: 14) {
            VStack(alignment: .leading, spacing: 1) {
                HStack(spacing: 6) {
                    Text(w.label).font(.system(size: 11, weight: .medium)).lineLimit(1).truncationMode(.middle)
                    number(w, showUsed, 11)
                }
                Text(first.isEmpty ? second : first).font(.system(size: 9)).foregroundStyle(.secondary).lineLimit(1)
                Text(first.isEmpty ? "" : second).font(.system(size: 9)).foregroundStyle(.secondary).lineLimit(1)
            }
            .frame(width: 136, alignment: .leading)
            BurnChart(burn: entry.course(w, checked), late: w.late)
        }
        .accessibilityElement(children: .ignore).accessibilityLabel(w.label).accessibilityValue(entry.spoken(w, checked, showUsed))
    }

    private func past(_ w: FigureWindow) -> some View {
        let p = entry.past(w)
        let times = p.full == 0 ? "never used up" : p.full == 1 ? "used up once" : "used up \(p.full) times"
        return VStack(alignment: .leading, spacing: 4) {
            Text(p.bars.count == (p.isLast ? 1 : 0) ? "The chart grows with each window that ends." : "Used per window · \(times)")
                .font(.system(size: 10)).foregroundStyle(.secondary).lineLimit(1)
            GeometryReader { g in
                let step = min(28, g.size.width / CGFloat(max(1, p.bars.count)))
                ForEach(p.bars.indices, id: \.self) { i in
                    let isNow = p.isLast && i == p.bars.count - 1
                    let high = max(1.5, g.size.height * CGFloat(p.bars[i]) / 100)
                    RoundedRectangle(cornerRadius: min(2, step / 4))
                        .fill(p.bars[i] >= 100 ? AnyShapeStyle(.red) : AnyShapeStyle(.primary.opacity(isNow ? 0.35 : 0.75)))
                        .frame(width: max(1, step - 3), height: high)
                        .position(x: g.size.width - step * (CGFloat(p.bars.count - i) - 0.5), y: g.size.height - high / 2)
                }
            }
            .widgetAccentable()
            Rectangle().fill(.primary.opacity(0.14)).frame(height: 1)
            HStack {
                Text(p.start)
                Spacer(minLength: 0)
                Text(p.now)
            }
            .font(.system(size: 9)).foregroundStyle(.secondary).lineLimit(1)
        }
        .accessibilityElement(children: .ignore).accessibilityLabel("\(w.label), used per window")
        .accessibilityValue([p.spoken, p.isLast ? "" : p.now].filter { !$0.isEmpty }.joined(separator: ", "))
    }
}

/// What is left, from full at the start down to nothing. The thin line is an even pace, the dashes are the present one.
struct BurnChart: View {
    let burn: Burn?
    let late: Bool

    var body: some View {
        GeometryReader { g in
            // Room for half of the dot.
            let box = CGRect(origin: .zero, size: g.size).insetBy(dx: 3, dy: 3)
            let at = { (s: Burn.Spot) in CGPoint(x: box.minX + box.width * s.time, y: box.minY + box.height * s.used / 100) }
            let ink = late ? AnyShapeStyle(.red) : AnyShapeStyle(.primary.opacity(0.8))
            Path { p in p.move(to: CGPoint(x: box.minX, y: box.maxY)); p.addLine(to: CGPoint(x: box.maxX, y: box.maxY)) }.stroke(.primary.opacity(0.14), lineWidth: 1)
            if let burn {
                Path { p in p.move(to: box.origin); p.addLine(to: CGPoint(x: box.maxX, y: box.maxY)) }.stroke(.primary.opacity(0.22), lineWidth: 1)
                let line = burn.line.map(at)
                Group {
                    Path { p in p.addLines(line + [CGPoint(x: line.last!.x, y: box.maxY), CGPoint(x: box.minX, y: box.maxY)]) }.fill(ink).opacity(0.1)
                    if let ahead = burn.ahead { Path { p in p.move(to: line.last!); p.addLine(to: at(ahead)) }.stroke(ink, style: StrokeStyle(lineWidth: 1.2, dash: [3, 3])).opacity(0.6) }
                    Path { p in p.addLines(line) }.stroke(ink, style: StrokeStyle(lineWidth: 2, lineCap: .round, lineJoin: .round))
                    Circle().fill(ink).frame(width: 6, height: 6).position(line.last!)
                }
                .widgetAccentable()
            }
        }
    }
}
