// Pictures for the README, used by tools/shots.sh:
//   swift tools/art.swift row OUT.png CARD.png ...    cards or windows side by side, two pixels per point
//   swift tools/art.swift wall OUT.png                every provider icon in its own colour, from src/app/looks_data.blood
//   swift tools/art.swift drops OUT.png ICONS.png 100 74 ...   the menu bar icons that the preview drew, with their figures
//   swift tools/art.swift bars OUT.png docs/benchmarks.json   the comparison that tools/bench/run.py measured
//   swift tools/art.swift tour OUT.png CARD.png ...           cards one after another, as an animated PNG
import AppKit
import SwiftUI

let args = Array(CommandLine.arguments.dropFirst())
let space = CGColorSpace(name: CGColorSpace.sRGB)!
func color(_ r: Double, _ g: Double, _ b: Double, _ a: Double = 1) -> CGColor { CGColor(srgbRed: r, green: g, blue: b, alpha: a) }

func canvas(_ width: Int, _ height: Int) -> CGContext {
    let c = CGContext(data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0, space: space, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
    c.addPath(RoundedRectangle(cornerRadius: 48, style: .continuous).path(in: CGRect(x: 0, y: 0, width: width, height: height)).cgPath)
    c.clip()
    // The icon's crimson, fading to black from the top left. CGGradient adds noise, which makes a PNG five times as large.
    let stops: [(Double, Double, Double)] = [(0.42, 0.06, 0.10), (0.17, 0.03, 0.06), (0.06, 0.05, 0.07)]
    let w = Double(width), h = Double(height)
    var pixels = [UInt8](repeating: 255, count: width * height * 4)
    for y in 0..<height {
        for x in 0..<width {
            let t = (Double(x) * w + Double(y) * h) / (w * w + h * h) * 2
            let i = min(Int(t), 1), k = t - Double(i), a = stops[i], b = stops[i + 1], at = (y * width + x) * 4
            pixels[at] = UInt8((a.0 + (b.0 - a.0) * k) * 255 + 0.5)
            pixels[at + 1] = UInt8((a.1 + (b.1 - a.1) * k) * 255 + 0.5)
            pixels[at + 2] = UInt8((a.2 + (b.2 - a.2) * k) * 255 + 0.5)
        }
    }
    let back = CGImage(width: width, height: height, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: width * 4, space: space, bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.noneSkipLast.rawValue), provider: CGDataProvider(data: Data(pixels) as CFData)!, decode: nil, shouldInterpolate: false, intent: .defaultIntent)!
    c.draw(back, in: CGRect(x: 0, y: 0, width: width, height: height))
    return c
}
func save(_ c: CGContext) { try! NSBitmapImageRep(cgImage: c.makeImage()!).representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: args[1])) }
func picture(_ path: String) -> CGImage { NSBitmapImageRep(data: try! Data(contentsOf: URL(fileURLWithPath: path)))!.cgImage! }
/// A card or window with its shadow and edge. Its top is at `margin`.
func place(_ p: CGImage, on c: CGContext, x: Int, margin: Int) {
    let at = CGRect(x: x, y: c.height - margin - p.height, width: p.width, height: p.height)
    let shape = RoundedRectangle(cornerRadius: 26, style: .continuous).path(in: at).cgPath
    c.saveGState(); c.setShadow(offset: CGSize(width: 0, height: -18), blur: 60, color: color(0, 0, 0, 0.55))
    c.addPath(shape); c.setFillColor(color(0.1, 0.1, 0.1)); c.fillPath(); c.restoreGState()
    c.saveGState(); c.addPath(shape); c.clip(); c.draw(p, in: at)
    c.addPath(shape); c.setStrokeColor(color(1, 1, 1, 0.16)); c.setLineWidth(3); c.strokePath(); c.restoreGState()
}
func within(_ c: CGContext, _ draw: () -> Void) {
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = NSGraphicsContext(cgContext: c, flipped: false)
    draw()
    NSGraphicsContext.restoreGraphicsState()
}

if args[0] == "row" {
    let cards = args.dropFirst(2).map(picture), margin = 96, gap = 56
    let c = canvas(cards.map(\.width).reduce(0, +) + gap * (cards.count - 1) + margin * 2, cards.map(\.height).max()! + margin * 2)
    var x = margin
    for p in cards { place(p, on: c, x: x, margin: margin); x += p.width + gap }
    save(c)
} else if args[0] == "wall" {
    let source = try! String(contentsOfFile: "src/app/looks_data.blood", encoding: .utf8)
    var seen = Set<String>(), icons: [(String, UInt32)] = []
    for m in source.matches(of: #/color: 0x([0-9a-f]{6}), icon: "([^"]+)"/#) where seen.insert(String(m.2)).inserted { icons.append((String(m.2), UInt32(m.1, radix: 16)!)) }
    let columns = 18, cell = 104, size = 52, margin = 72
    let rows = (icons.count + columns - 1) / columns
    let c = canvas(columns * cell + margin * 2, rows * cell + margin * 2)
    for (i, (name, rgb)) in icons.enumerated() {
        let row = i / columns
        // The last row stands in the middle.
        let indent = row == rows - 1 ? (columns * rows - icons.count) * cell / 2 : 0
        let at = CGRect(x: margin + indent + i % columns * cell + (cell - size) / 2, y: c.height - margin - (row + 1) * cell + (cell - size) / 2, width: size, height: size)
        let icon = NSImage(contentsOfFile: "assets/icons/\(name).svg")!
        let k = min(CGFloat(size) / icon.size.width, CGFloat(size) / icon.size.height)
        let box = CGRect(x: at.midX - icon.size.width * k / 2, y: at.midY - icon.size.height * k / 2, width: icon.size.width * k, height: icon.size.height * k)
        // Dark brand colours would vanish on the background.
        var parts = [16, 8, 0].map { Double((rgb >> $0) & 255) / 255 }
        let light = 0.2126 * parts[0] + 0.7152 * parts[1] + 0.0722 * parts[2]
        if light < 0.45 { let t = (0.45 - light) / (1 - light); parts = parts.map { $0 + (1 - $0) * t } }
        c.saveGState()
        c.beginTransparencyLayer(auxiliaryInfo: nil)
        within(c) { icon.draw(in: box) }
        c.setBlendMode(.sourceIn); c.setFillColor(color(parts[0], parts[1], parts[2])); c.fill(at)
        c.endTransparencyLayer()
        c.restoreGState()
    }
    save(c)
} else if args[0] == "bars" {
    let all = try! JSONSerialization.jsonObject(with: Data(contentsOf: URL(fileURLWithPath: args[2]))) as! [String: Any]
    func pair(_ key: String, _ field: String? = nil, _ other: String = "CodexBar") -> (Double, Double) {
        let row = all[key] as! [String: Any]
        func one(_ name: String) -> Double { ((field.map { (row[name] as! [String: Any])[$0]! } ?? row[name]!) as! NSNumber).doubleValue }
        return (one("BloodBar"), one(other))
    }
    func megabytes(_ v: Double) -> String { v < 10 ? String(format: "%.1f MB", v) : String(format: "%.0f MB", v) }
    func milliseconds(_ v: Double) -> String { String(format: "%.0f ms", v) }
    // Half of the logs are Codex's, the other half Claude Code's.
    let logs = Int(((all["log bytes"] as! NSNumber).doubleValue / 2e6).rounded())
    let app = all["app"] as! [String: [String: Any]]
    func resting(_ name: String) -> Double { ((app[name]!["median"] as! [String: Any])["memory at rest MB"] as! NSNumber).doubleValue }
    let rest = (resting("BloodBar"), resting("CodexBar")), rounds = (app["BloodBar"]!["rounds"] as! [Any]).count
    let size = pair("installed bytes", nil, "CodexBar without Intel code")
    let charts: [(String, String, (Double, Double), (Double) -> String, String)] = [
        ("App size", "Apple silicon code only", (size.0 / 1e6, size.1 / 1e6), megabytes, "smaller"),
        ("Memory at rest", "six providers, median of \(rounds) rounds", rest, megabytes, "less"),
        ("Reading \(logs) MB of Codex logs", "first time, same total to the cent", pair("codex logs, first time", "ms"), milliseconds, "faster"),
        ("Memory while reading them", "highest", pair("codex logs, first time", "MB"), megabytes, "less"),
        ("Reading them again", "only what is new", pair("codex logs, again", "ms"), milliseconds, "faster"),
        ("Asking one provider", "command line, local server", pair("one provider, command line", "ms"), milliseconds, "faster"),
    ]
    let versions = all["versions"] as! [String: String]
    let wide = 2164, margin = 96, gap = 88, tall = 268
    let column = (wide - margin * 2 - gap) / 2
    let c = canvas(wide, margin * 2 + tall * 3 - 40)
    func say(_ text: String, _ x: CGFloat, _ y: CGFloat, _ size: CGFloat, _ weight: NSFont.Weight, _ alpha: Double, right: Bool = false) {
        within(c) {
            let words = NSAttributedString(string: text, attributes: [.font: NSFont.monospacedDigitSystemFont(ofSize: size, weight: weight), .foregroundColor: NSColor(white: 1, alpha: alpha)])
            words.draw(at: NSPoint(x: right ? x - words.size().width : x, y: y))
        }
    }
    func bar(_ x: Int, _ y: Int, _ w: CGFloat, _ fill: CGColor) {
        let at = CGRect(x: CGFloat(x), y: CGFloat(y), width: max(w, 30), height: 30)
        c.addPath(RoundedRectangle(cornerRadius: 15, style: .continuous).path(in: at).cgPath); c.setFillColor(fill); c.fillPath()
    }
    for (i, chart) in charts.enumerated() {
        let x = margin + (i % 2) * (column + gap), top = c.height - margin - (i / 2) * tall
        let (ours, theirs) = chart.2
        let track = CGFloat(column - 380)
        say(chart.0, CGFloat(x), CGFloat(top - 46), 38, .semibold, 1)
        say(chart.1, CGFloat(x), CGFloat(top - 84), 26, .regular, 0.6)
        say(String(format: theirs / ours >= 10 ? "%.0f× " : "%.1f× ", theirs / ours) + chart.4, CGFloat(x + column), CGFloat(top - 50), 38, .bold, 1, right: true)
        for (row, v, name, fill) in [(0, ours, "BloodBar", color(0.93, 0.18, 0.24)), (1, theirs, "CodexBar", color(1, 1, 1, 0.38))] {
            let y = top - 136 - row * 48
            say(name, CGFloat(x), CGFloat(y - 3), 28, .medium, row == 0 ? 1 : 0.7)
            bar(x + 170, y, track * v / max(ours, theirs), fill)
            say(chart.3(v), CGFloat(x + column), CGFloat(y - 3), 28, .semibold, row == 0 ? 1 : 0.7, right: true)
        }
    }
    say("BloodBar \(versions["BloodBar"]!) and CodexBar \(versions["CodexBar"]!) on the same Mac, with the same invented data. Shorter is better.", CGFloat(margin), 48, 26, .regular, 0.5)
    save(c)
} else if args[0] == "tour" {
    let cards = args.dropFirst(2).map(picture), margin = 72
    let to = CGImageDestinationCreateWithURL(URL(fileURLWithPath: args[1]) as CFURL, "public.png" as CFString, cards.count, nil)!
    CGImageDestinationSetProperties(to, [kCGImagePropertyPNGDictionary: [kCGImagePropertyAPNGLoopCount: 0]] as CFDictionary)
    for p in cards {
        let c = canvas(cards.map(\.width).max()! + margin * 2, cards.map(\.height).max()! + margin * 2)
        place(p, on: c, x: margin, margin: margin)
        CGImageDestinationAddImage(to, c.makeImage()!, [kCGImagePropertyPNGDictionary: [kCGImagePropertyAPNGDelayTime: 2.2]] as CFDictionary)
    }
    precondition(CGImageDestinationFinalize(to))
} else {
    // The preview draws them black on white, 100 points apart, two pixels per point.
    let icons = picture(args[2])
    let labels = Array(args.dropFirst(3)), step = 330, tall = 260
    let gray = CGContext(data: nil, width: icons.width, height: icons.height, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue)!
    gray.draw(icons, in: CGRect(x: 0, y: 0, width: icons.width, height: icons.height))
    // Black becomes solid, white becomes clear.
    let from = gray.makeImage()!
    let mask = CGImage(maskWidth: from.width, height: from.height, bitsPerComponent: 8, bitsPerPixel: 8, bytesPerRow: from.bytesPerRow, provider: from.dataProvider!, decode: nil, shouldInterpolate: true)!
    let c = canvas(labels.count * step + 60, tall)
    for (i, text) in labels.enumerated() {
        let one = mask.cropping(to: CGRect(x: 20 + 200 * i, y: 20, width: 180, height: 180))!
        let at = CGRect(x: 40 + i * step, y: (tall - 130) / 2, width: 130, height: 130)
        c.saveGState(); c.clip(to: at, mask: one); c.setFillColor(color(1, 1, 1)); c.fill(at); c.restoreGState()
        within(c) {
            let words = NSAttributedString(string: text + "%", attributes: [.font: NSFont.monospacedDigitSystemFont(ofSize: 64, weight: .medium), .foregroundColor: NSColor.white])
            words.draw(at: NSPoint(x: at.maxX + 6, y: CGFloat(tall) / 2 - words.size().height / 2))
        }
    }
    save(c)
}
