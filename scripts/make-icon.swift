// Draws the app icon: the dark orb with its orange glow and rings of dots, as on the first screen.
// Run: swift scripts/make-icon.swift FutureYou/Assets.xcassets/AppIcon.appiconset/icon-1024.png
import AppKit
import CoreGraphics

let side = 1024
let out = CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : "icon-1024.png"
let space = CGColorSpace(name: CGColorSpace.sRGB)!
// No transparency: Apple refuses icons with an alpha channel.
let ctx = CGContext(data: nil, width: side, height: side, bitsPerComponent: 8, bytesPerRow: 0, space: space,
                    bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!

func color(_ hex: UInt32, _ alpha: CGFloat = 1) -> CGColor {
    CGColor(srgbRed: CGFloat((hex >> 16) & 0xFF) / 255, green: CGFloat((hex >> 8) & 0xFF) / 255,
            blue: CGFloat(hex & 0xFF) / 255, alpha: alpha)
}

let center = CGPoint(x: 512, y: 512)

// Ground: the app's warm grey, a little lighter at the top.
let ground = CGGradient(colorsSpace: space, colors: [color(0xF6F5F1), color(0xE2E1DC)] as CFArray, locations: [0, 1])!
ctx.drawLinearGradient(ground, start: CGPoint(x: 0, y: 1024), end: CGPoint(x: 0, y: 0), options: [])

// A soft orange light behind the orb.
let halo = CGGradient(colorsSpace: space, colors: [color(0xFF5A16, 0.34), color(0xFF5A16, 0.10), color(0xFF5A16, 0)] as CFArray,
                      locations: [0, 0.55, 1])!
ctx.drawRadialGradient(halo, startCenter: center, startRadius: 150, endCenter: center, endRadius: 470, options: [])

// Rings of dots, brightest near the orb.
let rings = 4
for ring in 0..<rings {
    let depth = Double(ring) / Double(rings - 1)
    let radius = 290 + 150 * depth
    let dot = 30 - 17 * depth
    let count = Int(2 * Double.pi * radius / (dot * 2.4))
    for index in 0..<count {
        let angle = Double(index) / Double(count) * 2 * Double.pi + Double(ring) * 0.21
        let point = CGPoint(x: 512 + cos(angle) * radius, y: 512 + sin(angle) * radius)
        ctx.setFillColor(color(0xFF5A16, 1 - 0.6 * depth))
        ctx.fillEllipse(in: CGRect(x: point.x - dot / 2, y: point.y - dot / 2, width: dot, height: dot))
    }
}

// The orb: dark, with a warm core and a glowing rim.
let orbRadius: CGFloat = 212
let orb = CGRect(x: 512 - orbRadius, y: 512 - orbRadius, width: orbRadius * 2, height: orbRadius * 2)
ctx.saveGState()
ctx.setShadow(offset: CGSize(width: 0, height: -18), blur: 46, color: color(0x000000, 0.30))
ctx.setFillColor(color(0x0E0D0C))
ctx.fillEllipse(in: orb)
ctx.restoreGState()

ctx.saveGState()
ctx.addEllipse(in: orb)
ctx.clip()
let core = CGGradient(colorsSpace: space, colors: [color(0x0E0D0C), color(0x1B120D), color(0x4A1D08)] as CFArray,
                      locations: [0, 0.55, 1])!
ctx.drawRadialGradient(core, startCenter: center, startRadius: 0, endCenter: center, endRadius: orbRadius, options: [])
// Dawn: light rising from the lower edge.
let dawnCenter = CGPoint(x: 512, y: 512 - orbRadius * 0.95)
let dawn = CGGradient(colorsSpace: space, colors: [color(0xFFB37A, 0.95), color(0xFF5A16, 0.55), color(0xFF5A16, 0)] as CFArray,
                      locations: [0, 0.4, 1])!
ctx.drawRadialGradient(dawn, startCenter: dawnCenter, startRadius: 0, endCenter: dawnCenter, endRadius: orbRadius * 1.15, options: [])
ctx.restoreGState()

ctx.saveGState()
ctx.setShadow(offset: .zero, blur: 34, color: color(0xFF5A16, 0.9))
ctx.setStrokeColor(color(0xFF6A2A))
ctx.setLineWidth(11)
ctx.strokeEllipse(in: orb.insetBy(dx: 5.5, dy: 5.5))
ctx.restoreGState()

let image = ctx.makeImage()!
let rep = NSBitmapImageRep(cgImage: image)
try! rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: out))
print("wrote", out)
