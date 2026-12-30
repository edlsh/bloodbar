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
    fileprivate func parts(of id: String) -> (FigureAccount, String)? {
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
    /// Where the same speed leads: the moment when nothing is left, or the reset. Nothing right after the start, which says little.
    let ahead: Spot?
    /// When nothing is left, if that is clearly before the reset. The rule is the one of pace_of in src/app/quota.blood.
    let empty: Date?

    /// Nothing for a window that a longer one blocks, because it then ends with that one.
    init?(_ w: FigureWindow, checked: Date) {
        guard let minutes = w.minutes, let reset = w.reset else { return nil }
        let span = Double(minutes) * 60
        let rest = reset.timeIntervalSince(checked)
        guard rest > 0, rest <= span * 1.05 else { return nil }
        let now = max(0, 1 - rest / span)
        let used = Double(w.used)
        line = [Spot(time: 0, used: 0)] + (w.points ?? []).map { Spot(time: Double($0[0]) / 1000, used: Double($0[1])) }.filter { $0.time > 0 && $0.time < now } + [Spot(time: now, used: used)]
        let even = now * 100
        guard even >= 3, used < 100 else { (ahead, empty) = (nil, nil); return }
        let end = used > 0 ? now * 100 / used : .infinity
        ahead = end <= 1 ? Spot(time: end, used: 100) : Spot(time: 1, used: used / now)
        empty = end < 1 && used - even > 2 && (even >= 10 || used >= 25) ? checked + (end - now) * span : nil
    }
}

struct ChartEntry: TimelineEntry {
    enum Kind { case burn, two, past }
    enum State {
        case chart(windows: [FigureWindow], checked: Date, showUsed: Bool)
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
        guard case .chart(let windows, let checked, _) = state else { return [date] }
        let all = windows.compactMap(\.reset) + windows.compactMap { Burn($0, checked: checked)?.empty } + [checked + WidgetData.stale]
        return [date] + Set(all.filter { $0 > date && $0 < date + WidgetData.reread }).sorted()
    }
}

struct ChartView: View {
    let entry: ChartEntry
    let size: QuotaSize

    var body: some View {
        switch entry.state {
        case .other(let state): QuotaView(entry: QuotaEntry(date: entry.date, state: state, title: entry.title), size: size)
        case .chart(let windows, let checked, let showUsed):
            let stale = entry.date >= checked + WidgetData.stale
            VStack(alignment: .leading, spacing: 8) {
                HStack(spacing: 6) {
                    Text(entry.title ?? "").font(.system(size: 12, weight: .semibold)).lineLimit(1).truncationMode(.middle)
                    Spacer(minLength: 0)
                    Text(stale ? "Checked \(moment(checked))" : entry.kind == .two ? "" : windows[0].label).font(.system(size: 10)).foregroundStyle(.secondary).lineLimit(1).layoutPriority(1)
                }
                Group {
                    switch entry.kind {
                    case .burn: burn(windows[0], checked, showUsed)
                    case .two: VStack(spacing: 8) { ForEach(windows.indices, id: \.self) { row(windows[$0], checked, showUsed) } }
                    case .past: past(windows[0])
                    }
                }
                .opacity(stale ? 0.6 : 1)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        }
    }

    private func moment(_ t: Date) -> String { QuotaView.moment(t, now: entry.date) }
    private func isOver(_ w: FigureWindow) -> Bool { w.reset.map { $0 <= entry.date } ?? false }

    /// What the course says in words, and the line below that.
    private func outlook(_ w: FigureWindow, _ checked: Date) -> (String, String) {
        guard let reset = w.reset else { return ("", "") }
        let resets = "Resets \(moment(reset))"
        if isOver(w) { return ("Reset", "New figure not known yet") }
        if w.used >= 100 { return ("Used up", resets) }
        guard let b = Burn(w, checked: checked) else { return ("", resets) }
        guard b.ahead != nil else { return ("Just started", resets) }
        guard let empty = b.empty else { return ("Lasts until reset", resets) }
        return (empty <= entry.date ? "May be used up now" : "Runs out \(moment(empty))", resets)
    }
    private func number(_ w: FigureWindow, _ showUsed: Bool, _ size: CGFloat) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 3) {
            Text(isOver(w) ? WidgetItem.unknown : w.figure).font(.system(size: size, weight: .semibold)).monospacedDigit()
            if !isOver(w) { Text(showUsed ? "used" : "left").font(.system(size: 10)).foregroundStyle(.secondary) }
            // Also a sign, because tinted and clear widgets have no red.
            if w.late && !isOver(w) { Image(systemName: "exclamationmark.circle.fill").font(.system(size: 9)).foregroundStyle(.red) }
        }
        .lineLimit(1).fixedSize()
    }
    private func spoken(_ w: FigureWindow, _ checked: Date, _ showUsed: Bool) -> String {
        let (first, second) = outlook(w, checked)
        return [isOver(w) ? "" : "\(w.figure) \(showUsed ? "used" : "left")", first, second].filter { !$0.isEmpty }.joined(separator: ", ")
    }

    private func burn(_ w: FigureWindow, _ checked: Date, _ showUsed: Bool) -> some View {
        let (first, second) = outlook(w, checked)
        return HStack(alignment: .bottom, spacing: 14) {
            VStack(alignment: .leading, spacing: 2) {
                number(w, showUsed, 28)
                Spacer(minLength: 0)
                Text(first).font(.system(size: 11, weight: .medium)).fixedSize(horizontal: false, vertical: true)
                Text(second).font(.system(size: 9)).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            }
            .frame(width: 108, alignment: .leading)
            BurnChart(burn: isOver(w) ? nil : Burn(w, checked: checked), late: w.late)
        }
        .accessibilityElement(children: .ignore).accessibilityLabel(w.label).accessibilityValue(spoken(w, checked, showUsed))
    }
    private func row(_ w: FigureWindow, _ checked: Date, _ showUsed: Bool) -> some View {
        let (first, second) = outlook(w, checked)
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
            BurnChart(burn: isOver(w) ? nil : Burn(w, checked: checked), late: w.late)
        }
        .accessibilityElement(children: .ignore).accessibilityLabel(w.label).accessibilityValue(spoken(w, checked, showUsed))
    }

    /// The highest percentage of each window that is over, and last the present one.
    private func past(_ w: FigureWindow) -> some View {
        let old = w.past ?? []
        let now = max(w.used, (w.points ?? []).map { $0[1] }.max() ?? 0)
        let bars = old.map { $0[1] } + (isOver(w) ? [] : [now])
        let full = old.filter { $0[1] >= 100 }.count
        return VStack(alignment: .leading, spacing: 4) {
            Text(old.isEmpty ? "The chart grows with each window that ends." : "Used per window · \(full == 0 ? "never used up" : full == 1 ? "used up once" : "used up \(full) times")")
                .font(.system(size: 10)).foregroundStyle(.secondary).lineLimit(1)
            GeometryReader { g in
                let step = min(28, g.size.width / CGFloat(max(1, bars.count)))
                ForEach(bars.indices, id: \.self) { i in
                    let isNow = !isOver(w) && i == bars.count - 1
                    let high = max(1.5, g.size.height * CGFloat(bars[i]) / 100)
                    RoundedRectangle(cornerRadius: min(2, step / 4))
                        .fill(bars[i] >= 100 ? AnyShapeStyle(.red) : AnyShapeStyle(.primary.opacity(isNow ? 0.35 : 0.75)))
                        .frame(width: max(1, step - 3), height: high)
                        .position(x: g.size.width - step * (CGFloat(bars.count - i) - 0.5), y: g.size.height - high / 2)
                }
            }
            .widgetAccentable()
            Rectangle().fill(.primary.opacity(0.14)).frame(height: 1)
            HStack {
                if let first = old.first { Text("Until \(moment(Date(timeIntervalSince1970: Double(first[0]) * 60)))") }
                Spacer(minLength: 0)
                Text(isOver(w) ? "" : "Now \(now)%")
            }
            .font(.system(size: 9)).foregroundStyle(.secondary).lineLimit(1)
        }
        .accessibilityElement(children: .ignore).accessibilityLabel("\(w.label), used per window")
        .accessibilityValue(bars.map { "\($0)%" }.joined(separator: ", "))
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
