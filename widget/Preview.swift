import SwiftUI
import WidgetKit

// `tools/widget.sh preview DIR` draws the widget from widget/sample.json, without installing or reading anything.

@main
struct Preview {
    @MainActor static func main() throws {
        let data = WidgetData(text: try Data(contentsOf: URL(fileURLWithPath: CommandLine.arguments[1])))!
        let out = URL(fileURLWithPath: CommandLine.arguments[2])
        let now = Date(timeIntervalSince1970: data.items[0].at / 1000 + 60)
        var used = data
        used.showUsed = true
        for i in used.items.indices { used.items[i].figure = "\(used.items[i].used)%" }
        let states: [(String, QuotaEntry)] = [
            ("figures", QuotaEntry(date: now, state: .figures(data))),
            ("used", QuotaEntry(date: now, state: .figures(used))),
            ("old", QuotaEntry(date: now + 3 * 3600, state: .figures(data))),
            ("empty", QuotaEntry(date: now, state: .figures(WidgetData(text: Data(#"{"version":1,"showUsed":false,"more":0,"items":[]}"#.utf8))!))),
            ("waiting", QuotaEntry(date: now, state: .waiting)),
            ("version", QuotaEntry(date: now, state: .otherVersion)),
            ("unsupported", QuotaEntry(date: now, state: .unsupported)),
        ]
        let all = Figures(text: try Data(contentsOf: URL(fileURLWithPath: CommandLine.arguments[3])))!
        for scheme in [ColorScheme.light, .dark] { try choices(all, now, scheme, out) }
        for scheme in [ColorScheme.light, .dark] { try charts(all, now, scheme, out) }
        for scheme in [ColorScheme.light, .dark] { try days(all, now, scheme, out) }
        for scheme in [ColorScheme.light, .dark] { try amounts(all, now, scheme, out) }
        for scheme in [ColorScheme.light, .dark] {
            // The sizes macOS gives a widget, with its usual margins.
            let sheet = Grid(horizontalSpacing: 16, verticalSpacing: 16) {
                ForEach(states, id: \.0) { state in
                    GridRow {
                        ForEach([false, true], id: \.self) { wide in
                            QuotaView(entry: state.1, size: wide ? .medium : .small).padding(16).frame(width: wide ? 329 : 155, height: 155)
                                .background(scheme == .dark ? Color(white: 0.13) : .white, in: RoundedRectangle(cornerRadius: 20))
                        }
                    }
                }
            }
            .padding(16).background(Color(white: scheme == .dark ? 0.3 : 0.8)).environment(\.colorScheme, scheme)
            let renderer = ImageRenderer(content: sheet)
            renderer.scale = 2
            guard let image = renderer.cgImage, let png = NSBitmapImageRep(cgImage: image).representation(using: .png, properties: [:]) else { throw CocoaError(.fileWriteUnknown) }
            try png.write(to: out.appendingPathComponent("widget-\(scheme == .dark ? "dark" : "light").png"))
            if scheme == .dark, let first = image.cropping(to: CGRect(x: 0, y: 0, width: image.width, height: 374)) {
                let sample = NSBitmapImageRep(cgImage: first).representation(using: .png, properties: [:])
                try sample?.write(to: out.appendingPathComponent("widget.png"))
            }
        }
    }

    /// The widgets with a choice, and the large size.
    @MainActor static func choices(_ all: Figures, _ now: Date, _ scheme: ColorScheme, _ out: URL) throws {
        var team = all
        for (id, used) in [("claude@Lab", 38), ("claude@Home", 12)] {
            var a = all.accounts[2]
            (a.id, a.provider, a.name, a.account, a.rank, a.first) = (id, "claude", "Claude", String(id.dropFirst(7)), 4, 0)
            a.windows[0].used = used
            a.windows[0].figure = "\(100 - used)%"
            team.accounts.append(a)
        }
        func tile(_ e: QuotaEntry, _ size: QuotaSize) -> some View {
            QuotaView(entry: e, size: size).padding(16).frame(width: size == .small ? 155 : 329, height: size == .large ? 345 : 155)
                .background(scheme == .dark ? Color(white: 0.13) : .white, in: RoundedRectangle(cornerRadius: 20))
        }
        let sheet = HStack(alignment: .top, spacing: 16) {
            VStack(alignment: .leading, spacing: 16) {
                HStack(spacing: 16) {
                    tile(.account(all.accounts[1].id, in: all, size: .small, date: now), .small)
                    tile(.page("codex", in: all, size: .small, date: now), .small)
                    tile(.account("gone", in: all, size: .small, date: now), .small)
                }
                HStack(spacing: 16) {
                    tile(.provider("claude", in: team, size: .medium, date: now), .medium)
                    tile(.account("openrouter", in: all, size: .small, date: now), .small)
                }
                HStack(spacing: 16) {
                    tile(.page(all.accounts[1].id, in: all, size: .medium, date: now), .medium)
                    tile(.account(all.accounts[1].id, in: all, size: .small, date: now + 3 * 3600), .small)
                }
            }
            tile(QuotaEntry(date: now, state: .figures(all.urgent(room: 12))), .large)
            tile(.provider("claude", in: team, size: .large, date: now), .large)
        }
        .padding(16).background(Color(white: scheme == .dark ? 0.3 : 0.8)).environment(\.colorScheme, scheme)
        let renderer = ImageRenderer(content: sheet)
        renderer.scale = 2
        guard let image = renderer.cgImage, let png = NSBitmapImageRep(cgImage: image).representation(using: .png, properties: [:]) else { throw CocoaError(.fileWriteUnknown) }
        try png.write(to: out.appendingPathComponent("widget-choices-\(scheme == .dark ? "dark" : "light").png"))
    }

    /// The widgets with a chart.
    @MainActor static func charts(_ all: Figures, _ now: Date, _ scheme: ColorScheme, _ out: URL) throws {
        // The example file has a use that goes down again, to test the points. A real one only grows.
        var all = all
        all.accounts[1].windows[1].points = [[40, 4], [120, 15], [210, 22], [300, 38]]
        var long = all
        // Twelve weeks that are over, and one that lasts.
        long.accounts[2].windows[1].past = [62, 80, 45, 100, 71, 38, 90, 55, 100, 76, 64, 83].enumerated().map { [Int(now.timeIntervalSince1970 / 60) - (12 - $0.offset) * 10080, $0.element] }
        long.accounts[2].windows[1].points = [[60, 3], [150, 8], [230, 21], [330, 24]]
        var blocked = all
        blocked.accounts[1].windows[0].resetsAt = blocked.accounts[1].windows[1].resetsAt
        blocked.accounts[1].windows[0].used = 100
        blocked.accounts[1].windows[0].figure = "0%"
        blocked.accounts[1].windows[0].blockedBy = "Weekly"
        blocked.accounts[1].windows[0].own = 20
        blocked.accounts[1].windows[0].points = nil
        blocked.accounts[1].windows[0].forecast = nil
        blocked.accounts[1].windows[1].used = 100
        blocked.accounts[1].windows[1].figure = "0%"
        blocked.accounts[1].windows[1].forecast = nil
        // The first minutes of a session, in which much was used at once.
        var early = all
        early.accounts[1].windows[0] = FigureWindow(label: "Session", figure: "80%", used: 20, late: false, minutes: 300, resetsAt: (now.timeIntervalSince1970 + 286 * 60) * 1000, forecast: "start", points: [[20, 8]])
        func tile(_ e: ChartEntry, _ size: QuotaSize = .medium) -> some View {
            ChartView(entry: e, size: size).padding(16).frame(width: 329, height: size == .large ? 345 : 155)
                .background(scheme == .dark ? Color(white: 0.13) : .white, in: RoundedRectangle(cornerRadius: 20))
        }
        let sheet = HStack(alignment: .top, spacing: 16) {
            VStack(spacing: 16) {
                tile(.quota("\(all.accounts[1].id)|Session", .burn, in: all, date: now))
                tile(.quota("codex|Weekly", .burn, in: long, date: now))
                tile(.quota("\(all.accounts[1].id)|Weekly", .burn, in: all, date: now + 3 * 3600))
            }
            VStack(spacing: 16) {
                tile(.two(all.accounts[1].id, in: all, date: now))
                tile(.two(all.accounts[1].id, in: blocked, date: now))
                tile(.quota("kimi|Spend", .burn, in: all, date: now))
            }
            VStack(spacing: 16) {
                tile(.quota("codex|Weekly", .past, in: long, date: now))
                tile(.quota("\(all.accounts[1].id)|Session", .past, in: all, date: now))
                tile(.quota("factory|Weekly", .past, in: all, date: now))
            }
            VStack(spacing: 16) {
                tile(.quota("codex|Weekly", .past, in: long, date: now), .large)
                tile(.quota("\(all.accounts[1].id)|Session", .burn, in: early, date: now))
            }
            VStack(spacing: 16) {
                tile(.quota("\(all.accounts[1].id)|Session", .past, in: blocked, date: now))
                tile(.quota("\(all.accounts[1].id)|Session", .past, in: all, date: now + 95 * 60))
                tile(.quota("\(all.accounts[1].id)|Session", .burn, in: all, date: now + 95 * 60))
            }
        }
        .padding(16).background(Color(white: scheme == .dark ? 0.3 : 0.8)).environment(\.colorScheme, scheme)
        let renderer = ImageRenderer(content: sheet)
        renderer.scale = 2
        guard let image = renderer.cgImage, let png = NSBitmapImageRep(cgImage: image).representation(using: .png, properties: [:]) else { throw CocoaError(.fileWriteUnknown) }
        try png.write(to: out.appendingPathComponent("widget-charts-\(scheme == .dark ? "dark" : "light").png"))
    }

    /// History with the use of each day.
    @MainActor static func days(_ all: Figures, _ now: Date, _ scheme: ColorScheme, _ out: URL) throws {
        var costs = all, scan = all, few = all
        let use = [12, 30, 0, 0, 44, 51, 38, 27, 60, 0, 0, 35, 71, 80, 42, 39, 0, 0, 66, 58, 100, 47, 52, 0, 8, 61, 74, 69, 55, 23]
        costs.accounts[2].days = FigureDays(end: "2026-12-28", bars: use, unit: "cost", peak: "$48.20", low: [13, 26], unknown: [16], listed: true)
        let read = use.enumerated().map { $0.offset < 22 ? 0 : $0.element * 100 / 74 }
        scan.accounts[2].days = FigureDays(end: "2026-12-28", bars: read, unit: "tokens", peak: "over 41M tokens", low: read.indices.filter { read[$0] > 0 }, unknown: read.indices.filter { read[$0] == 0 }, partial: true)
        few.accounts[2].days = FigureDays(end: "2026-12-28", bars: use.map { $0 / 2 + ($0 == 100 ? 50 : 0) }, unit: "tokens", peak: "41M tokens")
        func tile(_ all: Figures, _ size: QuotaSize = .medium, at date: Date? = nil, id: String = "codex") -> some View {
            ChartView(entry: .past("\(id)|per day", in: all, date: date ?? now), size: size).padding(16).frame(width: 329, height: size == .large ? 345 : 155)
                .background(scheme == .dark ? Color(white: 0.13) : .white, in: RoundedRectangle(cornerRadius: 20))
        }
        let sheet = HStack(alignment: .top, spacing: 16) {
            VStack(spacing: 16) { tile(few); tile(costs) }
            VStack(spacing: 16) { tile(scan); tile(few, at: now + 3 * 3600) }
            tile(costs, .large)
            VStack(spacing: 16) { tile(all); tile(all, id: "zai") }
        }
        .padding(16).background(Color(white: scheme == .dark ? 0.3 : 0.8)).environment(\.colorScheme, scheme)
        let renderer = ImageRenderer(content: sheet)
        renderer.scale = 2
        guard let image = renderer.cgImage, let png = NSBitmapImageRep(cgImage: image).representation(using: .png, properties: [:]) else { throw CocoaError(.fileWriteUnknown) }
        try png.write(to: out.appendingPathComponent("widget-days-\(scheme == .dark ? "dark" : "light").png"))
    }

    /// The widget with one amount.
    @MainActor static func amounts(_ all: Figures, _ now: Date, _ scheme: ColorScheme, _ out: URL) throws {
        var rich = all
        rich.amounts = true
        rich.accounts[2].money = FigureMoney(left: "1,234,567.89 credits", today: "$1.25", sum: "over $1,280.40", days: 30, listed: true)
        rich.accounts[3].money = FigureMoney(left: "$42.18")
        let states: [AmountEntry] = [
            .amount("openrouter", .left, in: rich, date: now), .amount("codex", .today, in: rich, date: now), .amount("codex", .sum, in: rich, date: now), .amount("codex", .left, in: rich, date: now),
            .amount("openrouter", .today, in: rich, date: now), .amount("codex", .today, in: rich, date: now + 86400), .amount("gone", .left, in: rich, date: now), .amount("openrouter", .left, in: all, date: now),
        ]
        let sheet = Grid(horizontalSpacing: 16, verticalSpacing: 16) {
            ForEach([0, 4], id: \.self) { start in
                GridRow {
                    ForEach(start..<start + 4, id: \.self) { i in
                        AmountView(entry: states[i]).padding(16).frame(width: 155, height: 155)
                            .background(scheme == .dark ? Color(white: 0.13) : .white, in: RoundedRectangle(cornerRadius: 20))
                    }
                }
            }
        }
        .padding(16).background(Color(white: scheme == .dark ? 0.3 : 0.8)).environment(\.colorScheme, scheme)
        let renderer = ImageRenderer(content: sheet)
        renderer.scale = 2
        guard let image = renderer.cgImage, let png = NSBitmapImageRep(cgImage: image).representation(using: .png, properties: [:]) else { throw CocoaError(.fileWriteUnknown) }
        try png.write(to: out.appendingPathComponent("widget-amounts-\(scheme == .dark ? "dark" : "light").png"))
    }
}
