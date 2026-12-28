// Puts pictures of cards or windows side by side on one background: swift tools/shots.swift OUT.png PICTURE...
// Pictures have two pixels per point. Used by tools/shots.sh.
import AppKit
import SwiftUI

let args = Array(CommandLine.arguments.dropFirst())
let pictures = args.dropFirst().map { NSBitmapImageRep(data: try! Data(contentsOf: URL(fileURLWithPath: $0)))!.cgImage! }
let margin = 96, gap = 56
let width = pictures.map(\.width).reduce(0, +) + gap * (pictures.count - 1) + margin * 2
let height = pictures.map(\.height).max()! + margin * 2
let space = CGColorSpace(name: CGColorSpace.sRGB)!
let c = CGContext(data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0, space: space, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
func color(_ r: Double, _ g: Double, _ b: Double) -> CGColor { CGColor(srgbRed: r, green: g, blue: b, alpha: 1) }

// The icon's crimson, fading to black.
c.addPath(RoundedRectangle(cornerRadius: 48, style: .continuous).path(in: CGRect(x: 0, y: 0, width: width, height: height)).cgPath)
c.clip()
let back = CGGradient(colorsSpace: space, colors: [color(0.42, 0.06, 0.10), color(0.17, 0.03, 0.06), color(0.06, 0.05, 0.07)] as CFArray, locations: [0, 0.5, 1])!
c.drawLinearGradient(back, start: CGPoint(x: 0, y: height), end: CGPoint(x: width, y: 0), options: [])

var x = margin
for p in pictures {
    let at = CGRect(x: x, y: height - margin - p.height, width: p.width, height: p.height)
    let shape = RoundedRectangle(cornerRadius: 26, style: .continuous).path(in: at).cgPath
    c.saveGState()
    c.setShadow(offset: CGSize(width: 0, height: -18), blur: 60, color: CGColor(gray: 0, alpha: 0.55))
    c.addPath(shape); c.setFillColor(CGColor(gray: 0.1, alpha: 1)); c.fillPath()
    c.restoreGState()
    c.saveGState()
    c.addPath(shape); c.clip(); c.draw(p, in: at)
    c.addPath(shape); c.setStrokeColor(CGColor(gray: 1, alpha: 0.16)); c.setLineWidth(3); c.strokePath()
    c.restoreGState()
    x += p.width + gap
}
try! NSBitmapImageRep(cgImage: c.makeImage()!).representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: args[0]))
