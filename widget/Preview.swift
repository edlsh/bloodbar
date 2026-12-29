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
            ("unsupported", QuotaEntry(date: now, state: .unsupported)),
        ]
        for scheme in [ColorScheme.light, .dark] {
            // The sizes macOS gives a widget, with its usual margins.
            let sheet = Grid(horizontalSpacing: 16, verticalSpacing: 16) {
                ForEach(states, id: \.0) { state in
                    GridRow {
                        ForEach([false, true], id: \.self) { wide in
                            QuotaView(entry: state.1, wide: wide).padding(16).frame(width: wide ? 329 : 155, height: 155)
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
}
