import Foundation
import Security

// What BloodBar hands to the desktop widget: a few finished words and percentages, written by src/app/widget.blood.
// Both sides reach it through the App Group of their own signature, and through nothing else.

struct WidgetItem: Codable, Equatable {
    var name: String
    var label: String
    var figure: String
    var used: Int
    var late: Bool
    /// Milliseconds since 1970, as everywhere in BloodBar.
    var at: Double
    var resetsAt: Double?

    /// The figure of an account that has none.
    static let unknown = "–"

    var reset: Date? { resetsAt.map { Date(timeIntervalSince1970: $0 / 1000) } }
    var seen: Date { Date(timeIntervalSince1970: at / 1000) }
    func isStale(_ now: Date) -> Bool { now >= seen + WidgetData.stale }
}

extension WidgetData {
    init(items: [WidgetItem]) { version = 1; showUsed = false; more = 0; self.items = items }

    /// The kinds of widgets that can look different after a copy. `written` is nothing when the figures could not be written, and `now` is
    /// nothing when they had to go.
    static func redrawn(quotas: SharedCopy.Change, written: SharedCopy.Change?, from before: Figures?, to now: Figures?, large: Bool) -> [String] {
        let isGone = before != nil && now == nil
        return redrawn(quotas: quotas, figures: isGone ? .visible : written ?? .none, money: isGone || now.map { n in before.map(n.costsLike) != true } ?? false,
                       days: now.map { n in before.map(n.daysLike) != true } ?? false, large: large)
    }
    /// The kinds of widgets that can look different now. macOS redraws each only a few dozen times a day. Which account a widget is set to
    /// does not count here, so a change of one account also redraws the widgets of the others.
    static func redrawn(quotas: SharedCopy.Change, figures: SharedCopy.Change, money: Bool = false, days: Bool = false, large: Bool) -> [String] {
        (quotas == .visible || (figures == .visible && large) ? ["BloodBarQuotas"] : []) + (figures == .visible ? ["BloodBarAccount", "BloodBarAccounts", "BloodBarSwitch", "BloodBarBurnDown", "BloodBarTwoBurnDowns", "BloodBarHistory"] : days ? ["BloodBarHistory"] : []) + (money ? ["BloodBarAmount"] : [])
    }
}

struct WidgetData: Codable, Equatable {
    static let mostBytes = 16384
    static let mostItems = 4

    var version: Int
    var showUsed: Bool
    var more: Int
    var items: [WidgetItem]

    /// Nothing when the text is not exactly what this version writes.
    init?(text: Data) {
        guard text.count <= Self.mostBytes, let data = try? JSONDecoder().decode(Self.self, from: text),
              data.version == 1, data.more >= 0, data.items.count <= Self.mostItems,
              data.items.allSatisfy({ (0...100).contains($0.used) && $0.name.count <= 80 && $0.label.count <= 40 && $0.figure.count <= 8 })
        else { return nil }
        self = data
    }

    /// Whether a widget would look the same with `other`. The time of the check alone is not worth a redraw:
    /// macOS allows only a few dozen a day, and the widget reads the file again by itself.
    func looksLike(_ other: WidgetData) -> Bool {
        func timeless(_ d: WidgetData) -> WidgetData {
            var d = d
            for i in d.items.indices { d.items[i].at = 0 }
            return d
        }
        return timeless(self) == timeless(other)
    }

    /// The oldest of the first `count` figures, once it is too old to pass for current.
    func staleSince(_ now: Date, first count: Int = mostItems) -> Date? { items.prefix(count).filter { $0.isStale(now) }.map(\.seen).min() }
    static let stale: TimeInterval = 2 * 3600
    static let reread: TimeInterval = 1800

    /// When the picture changes by itself before the file is read again.
    func moments(from now: Date) -> [Date] {
        var all = items.compactMap(\.reset)
        all += items.map { $0.seen + Self.stale }
        return [now] + Set(all.filter { $0 > now && $0 < now + Self.reread }).sorted()
    }
}

struct SharedCopy {
    enum Change { case none, unseen, visible }

    let folder: URL
    private var file: URL { folder.appendingPathComponent("widget.json") }

    init(folder: URL) { self.folder = folder }

    /// The App Group in this program's own signature. A build without one, such as a development build,
    /// must not touch the folder: macOS would ask the user about "data from other apps".
    init?() {
        guard let task = SecTaskCreateFromSelf(nil),
              let groups = SecTaskCopyValueForEntitlement(task, "com.apple.security.application-groups" as CFString, nil) as? [String],
              let group = groups.first(where: { $0.hasSuffix(".sh.edl.bloodbar") }),
              let folder = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group)
        else { return nil }
        self.folder = folder
    }

    func read() -> WidgetData? { contents(of: file, most: WidgetData.mostBytes).flatMap(WidgetData.init(text:)) }

    func contents(of file: URL, most: Int) -> Data? {
        guard let handle = try? FileHandle(forReadingFrom: file) else { return nil }
        defer { try? handle.close() }
        return try? handle.read(upToCount: most + 1)
    }

    func replace(_ file: URL, with text: Data) throws {
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        try text.write(to: file, options: .atomic)
        try FileManager.default.setAttributes([.posixPermissions: 0o600], ofItemAtPath: file.path)
    }

    func write(_ text: Data) throws -> Change {
        guard let new = WidgetData(text: text) else { throw CocoaError(.coderInvalidValue) }
        let old = read()
        if old == new { return .none }
        try replace(file, with: text)
        return old.map(new.looksLike) == true ? .unseen : .visible
    }
}
