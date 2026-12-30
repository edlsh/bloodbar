import AppIntents
import SwiftUI
import WidgetKit

/// Reads the shared folder for one widget. `pick` makes its lines from the figures.
private func entry(_ date: Date, _ pick: (SharedCopy, Figures) -> QuotaEntry) -> QuotaEntry {
    guard let copy = SharedCopy() else { return QuotaEntry(date: date, state: .unsupported) }
    guard let all = copy.figures() else { return QuotaEntry(date: date, state: copy.missing(copy.figuresFile, most: Figures.mostBytes)) }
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
        return QuotaEntry(date: date, state: copy.read().map { .figures($0) } ?? copy.missing(copy.file, most: WidgetData.mostBytes))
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

private func chart(_ kind: ChartEntry.Kind, _ pick: (Figures, Date) -> ChartEntry) -> ChartEntry {
    let date = Date()
    guard let copy = SharedCopy() else { return ChartEntry(date: date, kind: kind, state: .other(.unsupported)) }
    guard let all = copy.figures() else { return ChartEntry(date: date, kind: kind, state: .other(copy.missing(copy.figuresFile, most: Figures.mostBytes))) }
    return pick(all, date)
}
private func timeline(_ first: ChartEntry) -> Timeline<ChartEntry> {
    Timeline(entries: first.moments.map { ChartEntry(date: $0, kind: first.kind, state: first.state, title: first.title) }, policy: .after(first.date + WidgetData.reread))
}
private extension Sample {
    static func chart(_ kind: ChartEntry.Kind) -> ChartEntry {
        let now = Date()
        func window(_ label: String, _ used: Int, _ minutes: Int, _ gone: Double, _ points: [[Int]]) -> FigureWindow {
            FigureWindow(label: label, figure: "\(100 - used)%", used: used, late: false, minutes: minutes, resetsAt: (now.timeIntervalSince1970 + Double(minutes) * 60 * (1 - gone)) * 1000, points: points,
                         past: [62, 80, 45, 100, 71, 38, 90, 55, 76, 64].enumerated().map { [Int(now.timeIntervalSince1970 / 60) - (10 - $0.offset) * minutes, $0.element] })
        }
        let week = window("Weekly", 48, 10080, 0.6, [[100, 6], [250, 20], [400, 31], [500, 44]])
        return ChartEntry(date: now, kind: kind, state: .chart(windows: kind == .two ? [window("Session", 30, 300, 0.45, [[150, 8], [300, 21]]), week] : [week], checked: now, showUsed: false), title: "Claude")
    }
}

struct OneChart: AppIntentTimelineProvider {
    let kind: ChartEntry.Kind
    func placeholder(in context: Context) -> ChartEntry { Sample.chart(kind) }
    func snapshot(for choice: ChooseQuota, in context: Context) async -> ChartEntry { context.isPreview && choice.quota == nil ? Sample.chart(kind) : now(choice) }
    func timeline(for choice: ChooseQuota, in context: Context) async -> Timeline<ChartEntry> { BloodBarWidget.timeline(now(choice)) }
    private func now(_ choice: ChooseQuota) -> ChartEntry { chart(kind) { .quota(choice.quota?.id, kind, in: $0, date: $1) } }
}
struct PastUse: AppIntentTimelineProvider {
    func placeholder(in context: Context) -> ChartEntry { Sample.chart(.past) }
    func snapshot(for choice: ChooseHistory, in context: Context) async -> ChartEntry { context.isPreview && choice.history == nil ? Sample.chart(.past) : now(choice) }
    func timeline(for choice: ChooseHistory, in context: Context) async -> Timeline<ChartEntry> { BloodBarWidget.timeline(now(choice)) }
    private func now(_ choice: ChooseHistory) -> ChartEntry { chart(.past) { .past(choice.history?.id, in: $0, date: $1) } }
}
struct TwoCharts: AppIntentTimelineProvider {
    func placeholder(in context: Context) -> ChartEntry { Sample.chart(.two) }
    func snapshot(for choice: ChooseAccount, in context: Context) async -> ChartEntry { context.isPreview && choice.account == nil ? Sample.chart(.two) : now(choice) }
    func timeline(for choice: ChooseAccount, in context: Context) async -> Timeline<ChartEntry> { BloodBarWidget.timeline(now(choice)) }
    private func now(_ choice: ChooseAccount) -> ChartEntry { chart(.two) { .two(choice.account?.id, in: $0, date: $1) } }
}

struct OneAmount: AppIntentTimelineProvider {
    private var sample: AmountEntry { AmountEntry(date: Date(), state: .amount(text: "$42.18", about: "Balance", checked: Date()), title: "OpenRouter") }
    func placeholder(in context: Context) -> AmountEntry { sample }
    func snapshot(for choice: ChooseAmount, in context: Context) async -> AmountEntry { context.isPreview && choice.account == nil ? sample : now(choice, Date()).0 }
    func timeline(for choice: ChooseAmount, in context: Context) async -> Timeline<AmountEntry> {
        let date = Date()
        let (first, all) = now(choice, date)
        var checked: Date?
        if case .amount(_, _, let at) = first.state { checked = at }
        // Made again for each moment, because the amount of a day ends at midnight.
        let entries = all.map { all in AmountEntry.moments(from: date, checked: checked).map { AmountEntry.amount(choice.account?.id, choice.kind, in: all, date: $0) } } ?? [first]
        return Timeline(entries: entries, policy: .after(date + WidgetData.reread))
    }
    private func now(_ choice: ChooseAmount, _ date: Date) -> (AmountEntry, Figures?) {
        guard let copy = SharedCopy() else { return (AmountEntry(date: date, state: .other(.unsupported)), nil) }
        guard let all = copy.figures() else { return (AmountEntry(date: date, state: .other(copy.missing(copy.figuresFile, most: Figures.mostBytes))), nil) }
        return (.amount(choice.account?.id, choice.kind, in: all, date: date), all)
    }
}

struct ChartWidgetView: View {
    @Environment(\.widgetFamily) private var family
    let entry: ChartEntry
    var body: some View { ChartView(entry: entry, size: QuotaSize(family)).containerBackground(.background, for: .widget) }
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

struct BurnDownWidget: Widget {
    var body: some WidgetConfiguration {
        AppIntentConfiguration(kind: "BloodBarBurnDown", intent: ChooseQuota.self, provider: OneChart(kind: .burn)) { ChartWidgetView(entry: $0) }
            .configurationDisplayName("Burn-Down")
            .description("How fast a quota is used up, compared with an even pace.")
            .supportedFamilies([.systemMedium])
    }
}
struct TwoBurnDownsWidget: Widget {
    var body: some WidgetConfiguration {
        AppIntentConfiguration(kind: "BloodBarTwoBurnDowns", intent: ChooseAccount.self, provider: TwoCharts()) { ChartWidgetView(entry: $0) }
            .configurationDisplayName("Two Burn-Downs")
            .description("The short and the long quota of one account.")
            .supportedFamilies([.systemMedium])
    }
}
struct HistoryWidget: Widget {
    var body: some WidgetConfiguration {
        AppIntentConfiguration(kind: "BloodBarHistory", intent: ChooseHistory.self, provider: PastUse()) { ChartWidgetView(entry: $0) }
            .configurationDisplayName("History")
            .description("How much of a quota you used each time, or what each day used.")
            .supportedFamilies([.systemMedium, .systemLarge])
    }
}

struct AmountWidget: Widget {
    var body: some WidgetConfiguration {
        AppIntentConfiguration(kind: "BloodBarAmount", intent: ChooseAmount.self, provider: OneAmount()) { AmountView(entry: $0).containerBackground(.background, for: .widget) }
            .configurationDisplayName("Amount")
            .description("A balance or a cost. Turn on “Amounts in widgets” in BloodBar first.")
            .supportedFamilies([.systemSmall])
    }
}

@main
struct BloodBarWidgets: WidgetBundle {
    var body: some Widget { QuotaWidget(); AccountWidget(); AccountsWidget(); SwitchWidget(); BurnDownWidget(); TwoBurnDownsWidget(); HistoryWidget(); AmountWidget() }
}
