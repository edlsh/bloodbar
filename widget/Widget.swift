import SwiftUI
import WidgetKit

struct Quotas: TimelineProvider {
    func placeholder(in context: Context) -> QuotaEntry { entry(sample: true) }
    func getSnapshot(in context: Context, completion: @escaping (QuotaEntry) -> Void) { completion(entry(sample: context.isPreview)) }
    func getTimeline(in context: Context, completion: @escaping (Timeline<QuotaEntry>) -> Void) {
        let first = entry(sample: false)
        var entries = [first]
        if case .figures(let data) = first.state { entries = data.moments(from: first.date).map { QuotaEntry(date: $0, state: first.state) } }
        completion(Timeline(entries: entries, policy: .after(first.date + WidgetData.reread)))
    }

    /// Invented figures only stand in the widget gallery and behind the grey bars of a widget that is still loading.
    private func entry(sample: Bool) -> QuotaEntry {
        let now = Date()
        if sample {
            func item(_ name: String, _ label: String, _ used: Int, _ hours: Double) -> WidgetItem {
                WidgetItem(name: name, label: label, figure: "\(100 - used)%", used: used, late: used >= 90, at: now.timeIntervalSince1970 * 1000,
                           resetsAt: (now.timeIntervalSince1970 + hours * 3600) * 1000)
            }
            return QuotaEntry(date: now, state: .figures(WidgetData(items: [
                item("Claude", "Session", 92, 1.5), item("Codex", "Weekly", 41, 70), item("Grok Build", "Total", 18, 280), item("Gemini", "Daily", 7, 9),
            ])))
        }
        guard let copy = SharedCopy() else { return QuotaEntry(date: now, state: .unsupported) }
        return QuotaEntry(date: now, state: copy.read().map { .figures($0) } ?? .waiting)
    }
}

extension WidgetData {
    init(items: [WidgetItem]) { version = 1; showUsed = false; more = 0; self.items = items }
}

struct QuotaWidgetView: View {
    @Environment(\.widgetFamily) private var family
    let entry: QuotaEntry
    var body: some View { QuotaView(entry: entry, wide: family == .systemMedium).containerBackground(.background, for: .widget) }
}

struct QuotaWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "BloodBarQuotas", provider: Quotas()) { QuotaWidgetView(entry: $0) }
            .configurationDisplayName("Quotas")
            .description("The quotas that need attention first.")
            .supportedFamilies([.systemSmall, .systemMedium])
    }
}

@main
struct BloodBarWidgets: WidgetBundle {
    var body: some Widget { QuotaWidget() }
}
