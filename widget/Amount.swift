import AppIntents
import SwiftUI
import WidgetKit

// One amount of money or credits. figures.json has any only while "Amounts in widgets" is on in BloodBar's settings.

enum AmountKind: String, AppEnum {
    case left, today, sum
    static let typeDisplayRepresentation: TypeDisplayRepresentation = "Amount"
    static let caseDisplayRepresentations: [AmountKind: DisplayRepresentation] = [.left: "Balance", .today: "Cost today", .sum: "Cost of the last days"]
}
struct ChooseAmount: WidgetConfigurationIntent {
    static let title: LocalizedStringResource = "Amount"
    static let description = IntentDescription("Choose the account and the amount that the widget shows.")
    @Parameter(title: "Account") var account: AccountChoice?
    @Parameter(title: "Amount", default: .left) var kind: AmountKind
}

struct AmountEntry: TimelineEntry {
    enum State {
        /// `text` is nothing when the provider does not report this amount, and never when it is only not known.
        case amount(text: String?, about: String, checked: Date)
        case switchedOff
        case other(QuotaEntry.State)
    }
    let date: Date
    let state: State
    var title: String?

    /// Without a choice it is the first account in the menu whose amount is known, or else one that at least reports it.
    static func amount(_ id: String?, _ kind: AmountKind, in all: Figures, date: Date, calendar: Calendar = .current) -> AmountEntry {
        guard all.amounts == true else { return AmountEntry(date: date, state: .switchedOff) }
        if let id, all.account(id) == nil { return AmountEntry(date: date, state: .other(all.missing)) }
        func first(_ fits: (String) -> Bool) -> FigureAccount? { all.accounts.first { $0.money?.text(kind).map(fits) == true } }
        guard let a = id.flatMap(all.account) ?? first({ $0 != FigureMoney.notKnown }) ?? first({ _ in true }) ?? all.accounts.first else {
            return AmountEntry(date: date, state: .other(.noAmount))
        }
        // Costs from the logs can be newer than the account's own figures.
        guard let at = kind == .left ? a.at ?? a.money?.at : a.money?.at ?? a.at else { return AmountEntry(date: date, state: .other(.noAmount), title: a.title) }
        let checked = Date(timeIntervalSince1970: at / 1000)
        // After midnight the last check says nothing about the new day.
        let isPast = kind == .today && (a.money?.day.map { $0 != day(date, calendar) } ?? !calendar.isDate(checked, inSameDayAs: date))
        let note = a.money?.listed == true && kind != .left ? " · list prices, not billed" : ""
        let about = switch kind {
        case .left: "Balance"
        case .today: isPast ? "Today · not checked yet" : "Today\(note)"
        case .sum: a.money?.days.map { ($0 == 1 ? "Last day" : "Last \($0) days") + (a.money?.partial == true ? " so far" : "") + note } ?? "Cost of the last days"
        }
        let text = a.money?.text(kind)
        return AmountEntry(date: date, state: .amount(text: text == nil ? nil : isPast ? WidgetItem.unknown : text, about: about, checked: checked), title: a.title)
    }
    /// As BloodBar writes it, whatever calendar the user prefers.
    private static func day(_ date: Date, _ calendar: Calendar) -> String {
        var days = Calendar(identifier: .gregorian)
        days.timeZone = calendar.timeZone
        let d = days.dateComponents([.year, .month, .day], from: date)
        return String(format: "%04d-%02d-%02d", d.year!, d.month!, d.day!)
    }
    /// How old the amount is, once it is too old to pass for current.
    var age: String? { if case .amount(_, _, let checked) = state { QuotaView.age(checked, now: date) } else { nil } }
    /// When the picture changes by itself before the file is read again.
    static func moments(from date: Date, checked: Date?, calendar: Calendar = .current) -> [Date] {
        let midnight = calendar.date(byAdding: .day, value: 1, to: calendar.startOfDay(for: date))
        let all = [midnight, checked.map { $0 + WidgetData.stale }].compactMap { $0 }
        return [date] + Set(all.filter { $0 > date && $0 < date + WidgetData.reread }).sorted()
    }
}
extension FigureMoney {
    func text(_ kind: AmountKind) -> String? {
        switch kind {
        case .left: left
        case .today: today
        case .sum: sum
        }
    }
}

struct AmountView: View {
    let entry: AmountEntry

    var body: some View {
        switch entry.state {
        case .other(let state): QuotaView(entry: QuotaEntry(date: entry.date, state: state, title: entry.title), size: .small)
        case .switchedOff: QuotaView.message("Amounts are off", "Turn on “Amounts in widgets” under General in BloodBar's settings.")
        case .amount(let text, let about, _):
            VStack(alignment: .leading, spacing: 2) {
                Text(entry.title ?? "").font(.system(size: 12, weight: .semibold)).lineLimit(1).truncationMode(.middle)
                Spacer(minLength: 0)
                Text(text ?? WidgetItem.unknown).font(.system(size: 28, weight: .semibold)).monospacedDigit().lineLimit((text ?? "").count > 12 ? 2 : 1).minimumScaleFactor(0.5).widgetAccentable()
                Text(text == nil ? "The provider does not report this amount." : about).font(.system(size: 10)).foregroundStyle(.secondary).lineLimit(2)
                Spacer(minLength: 0)
                if let age = entry.age { Text(age).font(.system(size: 9)).foregroundStyle(.secondary).lineLimit(1) }
            }
            .opacity(entry.age == nil ? 1 : 0.6)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            .accessibilityElement(children: .combine)
        }
    }
}
