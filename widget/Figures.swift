import Foundation

// figures.json: every account that is on, with all its quotas and how they were used, written by src/app/widget_figures.blood.
// Keys that this version does not know are ignored and new ones are optional, so each version can read the other's file.

struct FigureWindow: Codable, Equatable {
    var label: String
    var figure: String
    var used: Int
    var late: Bool
    var minutes: Int?
    /// Milliseconds since 1970.
    var resetsAt: Double?
    /// Pairs: the thousandths of the window's time that had passed, and the percentage used.
    var points: [[Int]]?
    /// Pairs: the minute since 1970 when an earlier window ended, and its highest percentage.
    var past: [[Int]]?

    var reset: Date? { resetsAt.map { Date(timeIntervalSince1970: $0 / 1000) } }

    fileprivate var isSound: Bool {
        func pairs(_ all: [[Int]]?, _ most: Int, _ first: ClosedRange<Int>) -> Bool {
            (all ?? []).count <= most && (all ?? []).allSatisfy { $0.count == 2 && first.contains($0[0]) && (0...100).contains($0[1]) }
        }
        return (0...100).contains(used) && label.count <= 40 && figure.count <= 8 && (minutes ?? 1) > 0
            && pairs(points, 60, 0...1000) && pairs(past, 30, 0...Int(Int32.max))
    }
}

struct FigureAccount: Codable, Equatable {
    /// BloodBar's own, without the name of an account. A widget's settings remember it.
    var id: String
    var provider: String
    var name: String
    /// The name that the user gave an added account, or "Account 2" while names are hidden.
    var account: String?
    /// Milliseconds since 1970. Nothing before the first figures.
    var at: Double?
    /// Its place when the most urgent account goes first.
    var rank: Int?
    /// The window that matters most.
    var first: Int?
    var windows: [FigureWindow]

    var title: String { account.map { "\(name) · \($0)" } ?? name }

    fileprivate var isSound: Bool {
        !id.isEmpty && id.count <= 80 && provider.count <= 40 && name.count <= 40 && (account ?? "").count <= 40 && (rank ?? 0) >= 0
            && windows.count <= 8 && first.map(windows.indices.contains) != false && windows.allSatisfy(\.isSound)
    }
}

struct Figures: Codable, Equatable {
    static let mostBytes = 262144

    var version: Int
    var showUsed: Bool
    /// Accounts that had no room.
    var more: Int
    var accounts: [FigureAccount]

    init?(text: Data) {
        guard text.count <= Self.mostBytes, let data = try? JSONDecoder().decode(Self.self, from: text),
              data.version == 1, data.more >= 0, data.accounts.allSatisfy(\.isSound),
              Set(data.accounts.map(\.id)).count == data.accounts.count
        else { return nil }
        self = data
    }
}

extension SharedCopy {
    private var figuresFile: URL { folder.appendingPathComponent("figures.json") }

    /// Nothing also when an older BloodBar wrote the folder, which has only widget.json.
    func figures() -> Figures? { contents(of: figuresFile, most: Figures.mostBytes).flatMap(Figures.init(text:)) }

    /// Whether the file is new.
    func write(figures text: Data) throws -> Bool {
        guard let new = Figures(text: text) else { throw CocoaError(.coderInvalidValue) }
        if figures() == new { return false }
        try replace(figuresFile, with: text)
        return true
    }
}
