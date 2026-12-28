// Makes the app icon from assets/icon.png, a square picture without corners, on Apple's icon grid.
// Run from the project's folder: swift tools/icon.swift
import AppKit
import SwiftUI

let art = NSImage(contentsOfFile: "assets/icon.png")!
let space = CGColorSpace(name: CGColorSpace.sRGB)!

func icon(_ size: Int) -> CGImage {
    let n = CGFloat(size), one = n / 1024
    let c = CGContext(data: nil, width: size, height: size, bitsPerComponent: 8, bytesPerRow: 0, space: space, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
    c.interpolationQuality = .high
    // The grid: a tile of 824 points in 1024, with room for its shadow.
    let tile = CGRect(x: 100 * one, y: 100 * one, width: 824 * one, height: 824 * one)
    let shape = RoundedRectangle(cornerRadius: 185.4 * one, style: .continuous).path(in: tile).cgPath
    c.saveGState()
    c.setShadow(offset: CGSize(width: 0, height: -10 * one), blur: 22 * one, color: CGColor(gray: 0, alpha: 0.35))
    c.addPath(shape); c.setFillColor(CGColor(gray: 0.1, alpha: 1)); c.fillPath()
    c.restoreGState()
    c.saveGState()
    c.addPath(shape); c.clip()
    NSGraphicsContext.current = NSGraphicsContext(cgContext: c, flipped: false)
    // Small sizes show the bars larger, so that they stay readable.
    let zoom: CGFloat = size <= 32 ? 1.22 : size <= 64 ? 1.1 : 1.0
    art.draw(in: tile.insetBy(dx: -tile.width * (zoom - 1) / 2, dy: -tile.height * (zoom - 1) / 2), from: .zero, operation: .copy, fraction: 1)
    // A thin light edge, brighter at the top.
    c.addPath(shape); c.setLineWidth(size <= 32 ? 1 : 10 * one); c.replacePathWithStrokedPath(); c.clip()
    let edge = CGGradient(colorsSpace: space, colors: [CGColor(gray: 1, alpha: 0.05), CGColor(gray: 1, alpha: 0.3)] as CFArray, locations: [0, 1])!
    c.drawLinearGradient(edge, start: CGPoint(x: 0, y: tile.minY), end: CGPoint(x: 0, y: tile.maxY), options: [])
    c.restoreGState()
    return c.makeImage()!
}
func save(_ image: CGImage, _ path: String) { try! NSBitmapImageRep(cgImage: image).representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: path)) }

let folder = NSTemporaryDirectory() + "BloodBar.iconset"
try? FileManager.default.removeItem(atPath: folder)
try FileManager.default.createDirectory(atPath: folder, withIntermediateDirectories: true)
for size in [16, 32, 128, 256, 512] {
    save(icon(size), "\(folder)/icon_\(size)x\(size).png")
    save(icon(size * 2), "\(folder)/icon_\(size)x\(size)@2x.png")
}
let tool = try Process.run(URL(fileURLWithPath: "/usr/bin/iconutil"), arguments: ["-c", "icns", folder, "-o", "assets/BloodBar.icns"])
tool.waitUntilExit()
try FileManager.default.createDirectory(atPath: "docs/images", withIntermediateDirectories: true)
save(icon(512), "docs/images/icon.png")
print(tool.terminationStatus == 0 ? "assets/BloodBar.icns" : "iconutil failed")
