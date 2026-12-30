import SwiftUI
import WidgetKit

struct QuotaEntry: TimelineEntry {
    enum State { case figures(WidgetData), off, unlisted, noChart, noDays, noAmount, waiting, otherVersion, unsupported }
    let date: Date
    let state: State
    /// Whose quotas these are, when the widget shows only one account or provider.
    var title: String?
    var pager: Pager?
}

enum QuotaSize {
    case small, medium, large
    init(_ family: WidgetFamily) { self = family == .systemSmall ? .small : family == .systemMedium ? .medium : .large }
    /// How many quotas have room, below a title or without one.
    func room(titled: Bool) -> Int {
        switch self {
        case .small: titled ? 2 : 3
        case .medium: 4
        case .large: 12
        }
    }
}

struct QuotaView: View {
    let entry: QuotaEntry
    let size: QuotaSize
    private var wide: Bool { size != .small }

    var body: some View {
        if let title = entry.title {
            VStack(alignment: .leading, spacing: size == .small ? 7 : 10) {
                HStack(spacing: 6) {
                    Text(title).font(.system(size: 12, weight: .semibold)).lineLimit(1).truncationMode(.middle)
                    Spacer(minLength: 0)
                    if let pager = entry.pager, pager.count > 1 { arrows(pager) }
                }
                content
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        } else { content }
    }

    private func arrows(_ p: Pager) -> some View {
        HStack(spacing: size == .small ? 2 : 4) {
            Button(intent: TurnPage(p.previous)) { arrow("chevron.left") }.accessibilityLabel("Previous account")
            if wide { Text("\(p.place)/\(p.count)").font(.system(size: 9)).monospacedDigit().foregroundStyle(.secondary) }
            Button(intent: TurnPage(p.next)) { arrow("chevron.right") }.accessibilityLabel("Next account")
        }
        .buttonStyle(.plain).fixedSize()
    }
    private func arrow(_ name: String) -> some View {
        Image(systemName: name).font(.system(size: 9, weight: .semibold)).foregroundStyle(.secondary).frame(width: 18, height: 16).contentShape(Rectangle())
    }

    @ViewBuilder private var content: some View {
        if case .figures(let data) = entry.state, !data.items.isEmpty { figures(data) } else { Self.message(entry.words.0, entry.words.1) }
    }

    private func figures(_ data: WidgetData) -> some View {
        let shown = Array(data.items.prefix(size.room(titled: entry.title != nil)))
        // One column is easier to read, but has less room.
        let across = size == .medium || shown.count > 6 ? 2 : 1
        let more = data.more + data.items.count - shown.count
        let stale = data.staleSince(entry.date, first: shown.count)
        return VStack(alignment: .leading, spacing: 0) {
            if wide {
                Grid(horizontalSpacing: 18, verticalSpacing: entry.title == nil ? 16 : 12) {
                    ForEach(Array(stride(from: 0, to: shown.count, by: across)), id: \.self) { i in
                        GridRow {
                            row(shown[i], data.showUsed)
                            if across == 2 { if i + 1 < shown.count { row(shown[i + 1], data.showUsed) } else if shown.count > 1 { Color.clear.frame(height: 1) } }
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
        let blank = over || item.figure == WidgetItem.unknown
        let late = item.late && !over
        let part = Double(showUsed ? item.used : 100 - item.used) / 100
        // A widget for one account has its quota's name in the first line already.
        let detail = item.label.isEmpty ? (over ? "Reset" : item.reset.map { "Resets \(moment($0))" } ?? " ")
            : over ? "\(item.label) · reset" : item.reset.map { "\(item.label) · \(moment($0))" } ?? item.label
        let spoken = item.label.isEmpty ? "" : "\(item.label), "
        return VStack(alignment: .leading, spacing: 3) {
            HStack(spacing: 3) {
                Text(item.name).font(.system(size: 11, weight: .medium)).lineLimit(1).truncationMode(.middle)
                Spacer(minLength: 2)
                // Also a sign, because tinted and clear widgets have no red.
                if late { Image(systemName: "exclamationmark.circle.fill").font(.system(size: 8)).foregroundStyle(.red) }
                Text(over ? WidgetItem.unknown : item.figure).font(.system(size: 11, weight: .semibold)).monospacedDigit().fixedSize()
            }
            GeometryReader { g in
                Capsule().fill(.primary.opacity(0.14))
                if !blank && part > 0 {
                    Capsule().fill(late ? AnyShapeStyle(.red) : AnyShapeStyle(.primary.opacity(0.75)))
                        .frame(width: max(g.size.height, g.size.width * part)).widgetAccentable()
                }
            }
            .frame(height: 4)
            HStack(spacing: 4) {
                Text(detail)
                Spacer(minLength: 0)
                if wide && !blank { Text(showUsed ? "used" : "left") }
            }
            .font(.system(size: 9)).foregroundStyle(.secondary).lineLimit(1)
        }
        .opacity(item.isStale(entry.date) ? 0.6 : 1)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(item.name)
        .accessibilityValue(over ? "\(spoken)reset, new figure not known yet" : blank ? item.label
            : "\(spoken)\(item.figure) \(showUsed ? "used" : "left")\(late ? ", needs attention" : "")\(item.reset.map { ", resets \(moment($0))" } ?? "")\(item.isStale(entry.date) ? ", from \(moment(item.seen))" : "")")
    }

    /// "14:00" today, "Thu 14:00" this week, otherwise "17 Jan".
    private func moment(_ t: Date) -> String { Self.moment(t, now: entry.date) }
    static func moment(_ t: Date, now: Date) -> String {
        let far = abs(t.timeIntervalSince(now))
        if Calendar.current.isDate(t, inSameDayAs: now) { return t.formatted(date: .omitted, time: .shortened) }
        return far < 6 * 86400 ? t.formatted(.dateTime.weekday(.abbreviated).hour().minute()) : t.formatted(.dateTime.day().month(.abbreviated))
    }

    /// "From 9:30 AM", once figures are too old to pass for current. They are pale then, too, and can be older than the check that
    /// brought them.
    static func age(_ seen: Date, now: Date) -> String? { now >= seen + WidgetData.stale ? "From \(moment(seen, now: now))" : nil }

    static func message(_ title: String, _ text: String) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(title).font(.system(size: 12, weight: .semibold))
            Text(text).font(.system(size: 11)).foregroundStyle(.secondary)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }
}

extension QuotaEntry {
    /// What the widget says when it has no quota to draw.
    var words: (String, String) {
        switch state {
        case .figures: title == nil ? ("No quotas", "No provider that is on has a quota to show.") : ("No quota", "There is nothing to show yet, or the provider has no quota.")
        case .noChart: ("No chart", "This account has no such quota now, or its quota has no fixed length.")
        case .noDays: ("No chart", "BloodBar does not know what this account used each day.")
        case .noAmount: ("No amount", "BloodBar has no figures to show here yet.")
        case .unlisted: ("Not in the list", "It is turned off, or BloodBar has too many accounts to share them all.")
        case .off: ("Turned off", "Turn it on in BloodBar, or edit this widget and choose another one.")
        case .waiting: ("Waiting for BloodBar", "Open BloodBar to see your quotas here.")
        case .otherVersion: ("Another version", "A newer or older BloodBar wrote the figures. Open BloodBar to get new ones.")
        case .unsupported: ("Not in this build", "The widget needs a signed release of BloodBar.")
        }
    }
}
extension SharedCopy {
    /// Why there are no figures in this file. After an update or a step back, it can still be the one of the other version.
    func missing(_ file: URL, most: Int) -> QuotaEntry.State {
        struct Header: Decodable { var version: Int }
        guard let text = contents(of: file, most: most), let header = try? JSONDecoder().decode(Header.self, from: text) else { return .waiting }
        return header.version == 1 ? .waiting : .otherVersion
    }
}
extension Figures {
    /// Why a chosen account is not there. When some had no room, nobody can tell whether it is one of them.
    var missing: QuotaEntry.State { more > 0 ? .unlisted : .off }
}

// What each widget shows for a choice. Without one it is the first in menu order.
extension QuotaEntry {
    static func account(_ id: String?, in all: Figures, size: QuotaSize, date: Date) -> QuotaEntry {
        guard let a = id.map(all.account) ?? all.accounts.first else {
            return id == nil ? QuotaEntry(date: date, state: .figures(WidgetData(items: []))) : QuotaEntry(date: date, state: all.missing)
        }
        return QuotaEntry(date: date, state: .figures(all.quotas(of: a, room: size.room(titled: true))), title: a.title)
    }
    static func provider(_ id: String?, in all: Figures, size: QuotaSize, date: Date) -> QuotaEntry {
        guard let p = id.map({ id in all.providers.first { $0.id == id } }) ?? all.providers.first else {
            return id == nil ? QuotaEntry(date: date, state: .figures(WidgetData(items: []))) : QuotaEntry(date: date, state: all.missing)
        }
        return QuotaEntry(date: date, state: .figures(all.accounts(of: p.id, room: size.room(titled: true), now: date)), title: p.name)
    }
    static func page(_ id: String?, in all: Figures, size: QuotaSize, date: Date) -> QuotaEntry {
        guard let pager = Pager(all, at: id) else { return QuotaEntry(date: date, state: .figures(WidgetData(items: []))) }
        var out = account(pager.shown.id, in: all, size: size, date: date)
        out.pager = pager
        return out
    }
}
