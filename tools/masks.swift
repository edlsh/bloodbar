// Draws every SVG in assets/icons as a 32 x 32 shape and writes them as src/app/masks_data.blood.
// The menu then needs no SVG code. Run from the project's folder: swift tools/masks.swift
import AppKit

let side = 32
let folder = "assets/icons"
let names = try FileManager.default.contentsOfDirectory(atPath: folder).filter { $0.hasSuffix(".svg") }.sorted()
var out = "// Written by tools/masks.swift from assets/icons. Do not edit.\nnamespace bloodbar\n\n"
out += "/// A provider's icon: 32 rows of 32 bytes from the bottom up, 0 where it is solid and 255 where it is clear, as base64.\n"
out += "pub fn icon_mask(name: str) -> str {\n    match name {\n"
for file in names {
    guard let image = NSImage(contentsOfFile: folder + "/" + file),
          let context = CGContext(data: nil, width: side, height: side, bitsPerComponent: 8, bytesPerRow: side * 4,
                                  space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
    else { fatalError(file) }
    context.interpolationQuality = .high
    NSGraphicsContext.current = NSGraphicsContext(cgContext: context, flipped: false)
    image.draw(in: NSRect(x: 0, y: 0, width: side, height: side), from: .zero, operation: .copy, fraction: 1)
    let pixels = context.data!.assumingMemoryBound(to: UInt8.self)
    var mask = [UInt8]()
    for y in 0..<side { for x in 0..<side { mask.append(255 - pixels[((side - 1 - y) * side + x) * 4 + 3]) } }
    guard mask.contains(where: { $0 < 128 }) else { fatalError(file + " is empty") }
    out += "        \"\(file.dropLast(4))\" => \"\(Data(mask).base64EncodedString())\"\n"
}
out += "        _ => \"\"\n    }\n}\n"
try out.write(toFile: "src/app/masks_data.blood", atomically: true, encoding: .utf8)
print(names.count, "icons")
