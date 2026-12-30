import AppIntents
import SwiftUI
import WidgetKit

// What each day used, as the second kind of chart in History. An account without any quota can have this one.

/// A quota such as "codex|Weekly", or the days of an account, "codex|per day". No quota has that name.
struct HistoryChoice: AppEntity {
    static let typeDisplayRepresentation: TypeDisplayRepresentation = "Chart"
    static let defaultQuery = HistoryChoices()
    static let days = "per day"
    let id: String
    var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "\(Self.name(id, in: .shared()))") }

    static func name(_ id: String, in all: Figures?) -> String {
        guard let (a, label) = all?.parts(of: id) else { return "Chart that is not in the list" }
        return "\(a.title): \(label == days ? a.days?.title ?? "Use per day" : label)"
    }
}
struct HistoryChoices: EntityQuery {
    func entities(for ids: [String]) async throws -> [HistoryChoice] { ids.map(HistoryChoice.init) }
    func suggestedEntities() async throws -> [HistoryChoice] { (Figures.shared()?.histories ?? []).map(HistoryChoice.init) }
}
struct ChooseHistory: WidgetConfigurationIntent {
    static let title: LocalizedStringResource = "Chart"
    static let description = IntentDescription("Choose a quota, or what an account used each day.")
    @Parameter(title: "Chart") var history: HistoryChoice?
}

extension Figures {
    /// Every chart that History can show, in menu order.
    var histories: [String] {
        let quotas = timed
        return accounts.flatMap { a in quotas.filter { parts(of: $0)?.0.id == a.id } + (a.days == nil ? [] : ["\(a.id)|\(HistoryChoice.days)"]) }
    }
}

extension ChartEntry {
    /// The chosen chart. Without a choice it is a quota, or the days of the first account that has any when there is no quota with a length.
    static func past(_ id: String?, in all: Figures, date: Date) -> ChartEntry {
        if let id {
            guard let (a, label) = all.parts(of: id), label == HistoryChoice.days else { return quota(id, .past, in: all, date: date) }
            return days(a, date)
        }
        if all.timed.isEmpty, let a = all.accounts.first(where: { $0.days != nil }) { return days(a, date) }
        return quota(nil, .past, in: all, date: date)
    }
    private static func days(_ a: FigureAccount, _ date: Date) -> ChartEntry {
        guard let d = a.days, let at = d.at ?? a.at else { return ChartEntry(date: date, kind: .past, state: .other(.noDays), title: a.title) }
        return ChartEntry(date: date, kind: .past, state: .days(d, checked: Date(timeIntervalSince1970: at / 1000)), title: a.title)
    }
    func dayMoments(_ checked: Date, _ calendar: Calendar = .current) -> [Date] {
        let midnight = calendar.date(byAdding: .day, value: 1, to: calendar.startOfDay(for: date))
        let all = [midnight, checked + WidgetData.stale].compactMap { $0 }
        return [date] + Set(all.filter { $0 > date && $0 < date + WidgetData.reread }).sorted()
    }

    /// What the chart of days says. The view below only draws it.
    func look(_ d: FigureDays, _ calendar: Calendar = .current) -> DaysLook {
        let low = Set(d.low ?? []), unknown = Set(d.unknown ?? [])
        let end = Day.date(d.end, calendar) ?? date
        func name(_ i: Int) -> String {
            var style = Date.FormatStyle.dateTime.day().month(.abbreviated)
            style.timeZone = calendar.timeZone
            return (calendar.date(byAdding: .day, value: i + 1 - d.bars.count, to: end) ?? end).formatted(style)
        }
        let days = d.bars.indices.map { DaysLook.Bar(high: d.bars[$0], mark: unknown.contains($0) ? .unknown : low.contains($0) ? .low : .whole) }
        let words = days.enumerated().map { i, day in
            "\(name(i)) \(day.mark == .unknown ? "not known" : day.mark == .low ? "over \(day.high)%" : "\(day.high)%")"
        }
        return DaysLook(
            bars: days, isLastToday: d.end == Day.name(date, calendar),
            title: "Last \(d.bars.count) days\(d.partial == true ? " so far" : "")\(d.listed == true ? " · list prices, not billed" : "")", peak: "Highest \(d.peak)",
            start: name(0), end: name(d.bars.count - 1),
            legend: [low.isEmpty ? nil : "outline: too low", unknown.isEmpty ? nil : "circle: not known"].compactMap { $0 }.joined(separator: " · "),
            spoken: "Highest \(d.peak). In percent of that: \(words.joined(separator: ", "))")
    }
}

struct DaysLook: Equatable {
    struct Bar: Equatable {
        enum Mark { case whole, low, unknown }
        var high: Int
        var mark: Mark
    }
    var bars: [Bar]
    /// The day is not over yet, so its bar is lighter, like the present window's in the other chart.
    var isLastToday: Bool
    var title: String
    var peak: String
    var start: String
    var end: String
    var legend: String
    var spoken: String
}

struct DaysChart: View {
    let label: String
    let days: DaysLook

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(spacing: 6) {
                Text(days.title).lineLimit(1)
                Spacer(minLength: 0)
                Text(days.peak).fontWeight(.medium).monospacedDigit().lineLimit(1).layoutPriority(1)
            }
            .font(.system(size: 10)).foregroundStyle(.secondary)
            GeometryReader { g in
                let step = g.size.width / CGFloat(days.bars.count)
                let width = max(1, step - (step < 6 ? 1 : 3))
                ForEach(days.bars.indices, id: \.self) { i in
                    let bar = days.bars[i]
                    let x = step * (CGFloat(i) + 0.5)
                    let ink = Color.primary.opacity(days.isLastToday && i == days.bars.count - 1 ? 0.35 : 0.75)
                    if bar.mark == .unknown {
                        let size = min(5, width)
                        Circle().strokeBorder(Color.primary.opacity(0.55), lineWidth: 1).frame(width: size, height: size).position(x: x, y: g.size.height - size / 2)
                    } else if bar.high > 0 {
                        let high = max(2, g.size.height * CGFloat(bar.high) / 100)
                        let shape = RoundedRectangle(cornerRadius: min(2, width / 4))
                        Group { if bar.mark == .low { shape.strokeBorder(ink, lineWidth: 1).background(shape.fill(ink.opacity(0.3))) } else { shape.fill(ink) } }
                            .frame(width: width, height: high).position(x: x, y: g.size.height - high / 2)
                    }
                }
            }
            .widgetAccentable()
            Rectangle().fill(.primary.opacity(0.14)).frame(height: 1)
            HStack(spacing: 6) {
                Text(days.start)
                Spacer(minLength: 0)
                Text(days.legend)
                Spacer(minLength: 0)
                Text(days.end)
            }
            .font(.system(size: 9)).foregroundStyle(.secondary).lineLimit(1)
        }
        .accessibilityElement(children: .ignore).accessibilityLabel("\(label), \(days.title)").accessibilityValue(days.spoken)
    }
}
