import Foundation
import WidgetKit

/// A widget on the desktop, as WidgetSync hears of it from macOS.
struct Placed {
    enum Choice {
        case account(String), provider(String), quota(String), amount(String, AmountKind)
        /// This kind has nothing to choose.
        case none
        /// macOS did not say what the widget is set to, or nothing is chosen. The two cannot be told apart for certain.
        case unknown
    }
    let kind: String
    let size: QuotaSize
    let choice: Choice

    /// The kinds with a widget that would look different now. macOS redraws all widgets of a kind together.
    /// `possible` has those that any widget could show, and decides for a widget whose choice is not known.
    static func redrawn(_ all: [Placed], possible: [String], quotas: Bool, from old: Figures?, to new: Figures?, page: String?, date: Date) -> [String] {
        possible.filter { kind in
            all.contains { $0.kind == kind && $0.changes(quotas: quotas, from: old, to: new, page: page, date: date) }
        }
    }

    private func changes(quotas: Bool, from old: Figures?, to new: Figures?, page: String?, date: Date) -> Bool {
        if kind == "BloodBarQuotas" && size != .large { return quotas }
        guard let old, let new else { return true }
        func lines(_ make: (Figures) -> QuotaEntry) -> Bool { !make(old).looksLike(make(new)) }
        func chart(_ make: (Figures) -> ChartEntry) -> Bool { !make(old).looksLike(make(new)) }
        switch (kind, choice) {
        case ("BloodBarQuotas", _): return !old.urgent(room: size.room(titled: false)).looksLike(new.urgent(room: size.room(titled: false)))
        case ("BloodBarSwitch", _): return lines { .page(page, in: $0, size: size, date: date) }
        case ("BloodBarAccount", .account(let id)): return lines { .account(id, in: $0, size: size, date: date) }
        case ("BloodBarAccounts", .provider(let id)): return lines { .provider(id, in: $0, size: size, date: date) }
        case ("BloodBarBurnDown", .quota(let id)): return chart { .quota(id, .burn, in: $0, date: date) }
        case ("BloodBarHistory", .quota(let id)): return chart { .past(id, in: $0, date: date) }
        case ("BloodBarTwoBurnDowns", .account(let id)): return chart { .two(id, in: $0, date: date) }
        case ("BloodBarAmount", .amount(let id, let kind)):
            return !AmountEntry.amount(id, kind, in: old, date: date).looksLike(.amount(id, kind, in: new, date: date))
        default: return true
        }
    }
}

extension Placed {
    init(_ info: WidgetInfo) {
        let choice: Choice? = switch info.kind {
        case "BloodBarQuotas", "BloodBarSwitch": Choice.none
        case "BloodBarAccount", "BloodBarTwoBurnDowns": info.widgetConfigurationIntent(of: ChooseAccount.self).flatMap { $0.account.map { .account($0.id) } }
        case "BloodBarAccounts": info.widgetConfigurationIntent(of: ChooseProvider.self).flatMap { $0.provider.map { .provider($0.id) } }
        case "BloodBarHistory": info.widgetConfigurationIntent(of: ChooseHistory.self).flatMap { $0.history.map { .quota($0.id) } }
        case "BloodBarBurnDown": info.widgetConfigurationIntent(of: ChooseQuota.self).flatMap { $0.quota.map { .quota($0.id) } }
        case "BloodBarAmount": info.widgetConfigurationIntent(of: ChooseAmount.self).flatMap { choice in choice.account.map { .amount($0.id, choice.kind) } }
        default: nil
        }
        self.init(kind: info.kind, size: QuotaSize(info.family), choice: choice ?? .unknown)
    }
}

// Whether two pictures are the same, but for the time of the check and the points of a course. See WidgetData.looksLike.
private extension QuotaEntry.State {
    func looksLike(_ other: Self) -> Bool {
        switch (self, other) {
        case (.figures(let a), .figures(let b)): a.looksLike(b)
        case (.off, .off), (.unlisted, .unlisted), (.noChart, .noChart), (.noDays, .noDays), (.noAmount, .noAmount), (.waiting, .waiting), (.otherVersion, .otherVersion), (.unsupported, .unsupported): true
        default: false
        }
    }
}
private extension QuotaEntry {
    func looksLike(_ other: QuotaEntry) -> Bool {
        func arrows(_ p: Pager?) -> [String] { p.map { ["\($0.place)", "\($0.count)", $0.previous, $0.next] } ?? [] }
        return title == other.title && arrows(pager) == arrows(other.pager) && state.looksLike(other.state)
    }
}
private extension ChartEntry {
    func looksLike(_ other: ChartEntry) -> Bool {
        func pointless(_ all: [FigureWindow]) -> [FigureWindow] { all.map { var w = $0; w.points = nil; return w } }
        /// The time of the reset is not in this chart, so a small move of it does not count.
        func samePast(_ a: FigureWindow, _ b: FigureWindow) -> Bool {
            let moved = a.reset.flatMap { x in b.reset.map { abs($0.timeIntervalSince(x)) } }
            return a.label == b.label && past(a) == other.past(b) && (moved.map { $0 < 300 } ?? (a.reset == b.reset))
        }
        guard title == other.title else { return false }
        switch (state, other.state) {
        case (.days(let a, _), .days(let b, _)): return a.timeless == b.timeless
        case (.chart(let a, _, _), .chart(let b, _, _)) where kind == .past: return samePast(a[0], b[0])
        case (.chart(let a, _, let used), .chart(let b, _, let otherUsed)): return used == otherUsed && pointless(a) == pointless(b)
        case (.other(let a), .other(let b)): return a.looksLike(b)
        default: return false
        }
    }
}
private extension AmountEntry {
    func looksLike(_ other: AmountEntry) -> Bool {
        guard title == other.title else { return false }
        switch (state, other.state) {
        case (.amount(let a, let about, _), .amount(let b, let otherAbout, _)): return a == b && about == otherAbout
        case (.switchedOff, .switchedOff): return true
        case (.other(let a), .other(let b)): return a.looksLike(b)
        default: return false
        }
    }
}
