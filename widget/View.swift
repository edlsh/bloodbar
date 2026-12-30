import SwiftUI
import WidgetKit

struct QuotaEntry: TimelineEntry {
    enum State { case figures(WidgetData), waiting, unsupported }
    let date: Date
    let state: State
}

struct QuotaView: View {
    let entry: QuotaEntry
    let wide: Bool

    var body: some View {
        switch entry.state {
        case .figures(let data) where !data.items.isEmpty: figures(data)
        case .figures: message("No quotas", "No provider that is on has a quota to show.")
        case .waiting: message("Waiting for BloodBar", "Open BloodBar to see your quotas here.")
        case .unsupported: message("Not in this build", "The widget needs a signed release of BloodBar.")
        }
    }

    private func figures(_ data: WidgetData) -> some View {
        let shown = Array(data.items.prefix(wide ? 4 : 3))
        let more = data.more + data.items.count - shown.count
        let stale = data.staleSince(entry.date, first: shown.count)
        return VStack(alignment: .leading, spacing: 0) {
            if wide {
                Grid(horizontalSpacing: 18, verticalSpacing: 16) {
                    ForEach(Array(stride(from: 0, to: shown.count, by: 2)), id: \.self) { i in
                        GridRow {
                            row(shown[i], data.showUsed)
                            if i + 1 < shown.count { row(shown[i + 1], data.showUsed) } else if shown.count > 1 { Color.clear.frame(height: 1) }
                        }
                    }
                }
            } else {
                VStack(spacing: 7) { ForEach(shown.indices, id: \.self) { row(shown[$0], data.showUsed) } }
            }
            Spacer(minLength: 0)
            if stale != nil || more > 0 {
                HStack(spacing: 4) {
                    if let stale { Text("\(shown.count > 1 ? "Oldest: " : "From ")\(moment(stale))") }
                    Spacer(minLength: 0)
                    if more > 0 { Text("+\(more) more") }
                }
                .font(.system(size: 9)).foregroundStyle(.secondary).lineLimit(1)
            }
        }
    }

    private func row(_ item: WidgetItem, _ showUsed: Bool) -> some View {
        // After the reset the old figure is wrong, and the new one is not known yet.
        let over = item.reset.map { $0 <= entry.date } ?? false
        let late = item.late && !over
        let part = Double(showUsed ? item.used : 100 - item.used) / 100
        let detail = over ? "\(item.label) · reset" : item.reset.map { "\(item.label) · \(moment($0))" } ?? item.label
        return VStack(alignment: .leading, spacing: 3) {
            HStack(spacing: 3) {
                Text(item.name).font(.system(size: 11, weight: .medium)).lineLimit(1).truncationMode(.middle)
                Spacer(minLength: 2)
                // Also a sign, because tinted and clear widgets have no red.
                if late { Image(systemName: "exclamationmark.circle.fill").font(.system(size: 8)).foregroundStyle(.red) }
                Text(over ? "–" : item.figure).font(.system(size: 11, weight: .semibold)).monospacedDigit().fixedSize()
            }
            GeometryReader { g in
                Capsule().fill(.primary.opacity(0.14))
                if !over && part > 0 {
                    Capsule().fill(late ? AnyShapeStyle(.red) : AnyShapeStyle(.primary.opacity(0.75)))
                        .frame(width: max(g.size.height, g.size.width * part)).widgetAccentable()
                }
            }
            .frame(height: 4)
            HStack(spacing: 4) {
                Text(detail)
                Spacer(minLength: 0)
                if wide && !over { Text(showUsed ? "used" : "left") }
            }
            .font(.system(size: 9)).foregroundStyle(.secondary).lineLimit(1)
        }
        .opacity(item.isStale(entry.date) ? 0.6 : 1)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(item.name)
        .accessibilityValue(over ? "\(item.label), reset, new figure not known yet"
            : "\(item.label), \(item.figure) \(showUsed ? "used" : "left")\(late ? ", needs attention" : "")\(item.reset.map { ", resets \(moment($0))" } ?? "")\(item.isStale(entry.date) ? ", from \(moment(item.seen))" : "")")
    }

    /// "14:00" today, "Thu 14:00" this week, otherwise "17 Jan".
    private func moment(_ t: Date) -> String {
        let far = abs(t.timeIntervalSince(entry.date))
        if Calendar.current.isDate(t, inSameDayAs: entry.date) { return t.formatted(date: .omitted, time: .shortened) }
        return far < 6 * 86400 ? t.formatted(.dateTime.weekday(.abbreviated).hour().minute()) : t.formatted(.dateTime.day().month(.abbreviated))
    }

    private func message(_ title: String, _ text: String) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(title).font(.system(size: 12, weight: .semibold))
            Text(text).font(.system(size: 11)).foregroundStyle(.secondary)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }
}
