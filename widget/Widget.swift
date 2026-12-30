import AppIntents
import SwiftUI
import WidgetKit

extension QuotaSize {
    init(_ family: WidgetFamily) { self = family == .systemSmall ? .small : family == .systemMedium ? .medium : .large }
}

/// Reads the shared folder for one widget. `pick` makes its lines from the figures.
private func entry(_ date: Date, _ pick: (SharedCopy, Figures) -> QuotaEntry) -> QuotaEntry {
    guard let copy = SharedCopy() else { return QuotaEntry(date: date, state: .unsupported) }
    guard let all = copy.figures() else { return QuotaEntry(date: date, state: .waiting) }
    return pick(copy, all)
}
private func timeline(_ first: QuotaEntry) -> Timeline<QuotaEntry> {
    var entries = [first]
    if case .figures(let data) = first.state { entries = data.moments(from: first.date).map { QuotaEntry(date: $0, state: first.state, title: first.title, pager: first.pager) } }
    return Timeline(entries: entries, policy: .after(first.date + WidgetData.reread))
}

/// Invented figures only stand in the widget gallery and behind the grey bars of a widget that is still loading.
private enum Sample {
    static func item(_ name: String, _ label: String, _ used: Int, _ hours: Double) -> WidgetItem {
        let now = Date().timeIntervalSince1970
        return WidgetItem(name: name, label: label, figure: "\(100 - used)%", used: used, late: used >= 90, at: now * 1000, resetsAt: (now + hours * 3600) * 1000)
    }
    static var quotas: QuotaEntry { QuotaEntry(date: Date(), state: .figures(WidgetData(items: [
        item("Claude", "Session", 92, 1.5), item("Codex", "Weekly", 41, 70), item("Grok Build", "Total", 18, 280), item("Gemini", "Daily", 7, 9),
    ]))) }
    static var account: QuotaEntry { QuotaEntry(date: Date(), state: .figures(WidgetData(items: [
        item("Session", "", 38, 1.5), item("Weekly", "", 61, 70),
    ])), title: "Claude") }
    static var accounts: QuotaEntry { QuotaEntry(date: Date(), state: .figures(WidgetData(items: [
        item("Work", "Session", 92, 1.5), item("Main account", "Weekly", 41, 70), item("Lab", "Weekly", 12, 90),
    ])), title: "Claude") }
}

struct Quotas: TimelineProvider {
    func placeholder(in context: Context) -> QuotaEntry { Sample.quotas }
    func getSnapshot(in context: Context, completion: @escaping (QuotaEntry) -> Void) { completion(context.isPreview ? Sample.quotas : now(context)) }
    func getTimeline(in context: Context, completion: @escaping (Timeline<QuotaEntry>) -> Void) { completion(timeline(now(context))) }

    private func now(_ context: Context) -> QuotaEntry {
        let date = Date()
        guard let copy = SharedCopy() else { return QuotaEntry(date: date, state: .unsupported) }
        // The smaller sizes need only the short file, and so does a folder that an older BloodBar wrote.
        if context.family == .systemLarge, let all = copy.figures() { return QuotaEntry(date: date, state: .figures(all.urgent(room: QuotaSize.large.room(titled: false)))) }
        return QuotaEntry(date: date, state: copy.read().map { .figures($0) } ?? .waiting)
    }
}

struct OneAccount: AppIntentTimelineProvider {
    func placeholder(in context: Context) -> QuotaEntry { Sample.account }
    func snapshot(for choice: ChooseAccount, in context: Context) async -> QuotaEntry { context.isPreview && choice.account == nil ? Sample.account : now(choice, context) }
    func timeline(for choice: ChooseAccount, in context: Context) async -> Timeline<QuotaEntry> { BloodBarWidget.timeline(now(choice, context)) }

    private func now(_ choice: ChooseAccount, _ context: Context) -> QuotaEntry {
        entry(Date()) { _, all in .account(choice.account?.id, in: all, size: QuotaSize(context.family), date: Date()) }
    }
}

struct AllAccounts: AppIntentTimelineProvider {
    func placeholder(in context: Context) -> QuotaEntry { Sample.accounts }
    func snapshot(for choice: ChooseProvider, in context: Context) async -> QuotaEntry { context.isPreview && choice.provider == nil ? Sample.accounts : now(choice, context) }
    func timeline(for choice: ChooseProvider, in context: Context) async -> Timeline<QuotaEntry> { BloodBarWidget.timeline(now(choice, context)) }

    private func now(_ choice: ChooseProvider, _ context: Context) -> QuotaEntry {
        entry(Date()) { _, all in .provider(choice.provider?.id, in: all, size: QuotaSize(context.family), date: Date()) }
    }
}

struct Switching: TimelineProvider {
    func placeholder(in context: Context) -> QuotaEntry { Sample.account }
    func getSnapshot(in context: Context, completion: @escaping (QuotaEntry) -> Void) { completion(context.isPreview ? Sample.account : now(context)) }
    func getTimeline(in context: Context, completion: @escaping (Timeline<QuotaEntry>) -> Void) { completion(BloodBarWidget.timeline(now(context))) }

    private func now(_ context: Context) -> QuotaEntry {
        entry(Date()) { copy, all in .page(copy.page(), in: all, size: QuotaSize(context.family), date: Date()) }
    }
}

struct QuotaWidgetView: View {
    @Environment(\.widgetFamily) private var family
    let entry: QuotaEntry
    var body: some View { QuotaView(entry: entry, size: QuotaSize(family)).containerBackground(.background, for: .widget) }
}

struct QuotaWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "BloodBarQuotas", provider: Quotas()) { QuotaWidgetView(entry: $0) }
            .configurationDisplayName("Quotas")
            .description("The quotas that need attention first.")
            .supportedFamilies([.systemSmall, .systemMedium, .systemLarge])
    }
}
struct AccountWidget: Widget {
    var body: some WidgetConfiguration {
        AppIntentConfiguration(kind: "BloodBarAccount", intent: ChooseAccount.self, provider: OneAccount()) { QuotaWidgetView(entry: $0) }
            .configurationDisplayName("One Account")
            .description("All quotas of the provider or account that you choose.")
            .supportedFamilies([.systemSmall, .systemMedium, .systemLarge])
    }
}
struct AccountsWidget: Widget {
    var body: some WidgetConfiguration {
        AppIntentConfiguration(kind: "BloodBarAccounts", intent: ChooseProvider.self, provider: AllAccounts()) { QuotaWidgetView(entry: $0) }
            .configurationDisplayName("All Accounts")
            .description("Every account of one provider, the most urgent first.")
            .supportedFamilies([.systemMedium, .systemLarge])
    }
}
struct SwitchWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "BloodBarSwitch", provider: Switching()) { QuotaWidgetView(entry: $0) }
            .configurationDisplayName("Switcher")
            .description("One account at a time, with arrows to the others.")
            .supportedFamilies([.systemSmall, .systemMedium, .systemLarge])
    }
}

@main
struct BloodBarWidgets: WidgetBundle {
    var body: some Widget { QuotaWidget(); AccountWidget(); AccountsWidget(); SwitchWidget() }
}
