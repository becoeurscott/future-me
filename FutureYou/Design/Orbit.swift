import SwiftUI

/// Rings of dots around the orb. Dots light up clockwise as `progress` goes from 0 to 1.
struct OrbitRings: View {
    var progress: Double = 1
    var spinning = false
    var rings = 4

    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        TimelineView(.animation(minimumInterval: 1.0 / 30.0, paused: !spinning || reduceMotion)) { timeline in
            Canvas { context, size in
                let time = spinning && !reduceMotion ? timeline.date.timeIntervalSinceReferenceDate : 0
                draw(in: &context, size: size, time: time)
            }
        }
        .accessibilityHidden(true)
    }

    private func draw(in context: inout GraphicsContext, size: CGSize, time: Double) {
        let center = CGPoint(x: size.width / 2, y: size.height / 2)
        let outer = min(size.width, size.height) / 2
        for ring in 0..<rings {
            let depth = Double(ring) / Double(max(rings - 1, 1))
            let radius = outer * (0.6 + 0.38 * depth)
            let dot = 5.6 - 3.4 * depth
            let count = max(12, Int(2 * Double.pi * radius / (dot * 2.5)))
            let drift = time * (0.10 - 0.04 * depth) * (ring % 2 == 0 ? 1 : -1)
            for index in 0..<count {
                let fraction = Double(index) / Double(count)
                let angle = fraction * 2 * Double.pi - Double.pi / 2 + drift
                let point = CGPoint(x: center.x + cos(angle) * radius, y: center.y + sin(angle) * radius)
                let turn = (fraction + drift / (2 * Double.pi)).truncatingRemainder(dividingBy: 1)
                let lit = (turn < 0 ? turn + 1 : turn) < progress
                let color = lit ? Theme.accent.opacity(1 - 0.62 * depth) : Theme.ink.opacity(0.13 - 0.05 * depth)
                let rect = CGRect(x: point.x - dot / 2, y: point.y - dot / 2, width: dot, height: dot)
                context.fill(Path(ellipseIn: rect), with: .color(color))
            }
        }
    }
}

/// The dark centre with a warm glow.
struct Orb: View {
    var body: some View {
        Circle()
            .fill(
                RadialGradient(
                    colors: [Color(hex: 0x0E0D0C), Color(hex: 0x1B120D), Color(hex: 0x3A1707)],
                    center: .center, startRadius: 0, endRadius: 120
                )
            )
            .overlay(Circle().strokeBorder(Theme.accent.opacity(0.9), lineWidth: 2.5).blur(radius: 1.5))
            .shadow(color: Theme.accent.opacity(0.45), radius: 18)
            .shadow(color: .black.opacity(0.25), radius: 12, y: 8)
    }
}

/// Row of thin vertical bars, the chart style used across the app.
struct TickBars: View {
    let values: [Double]
    var lit: Int?
    var height: CGFloat = 40
    var spacing: CGFloat = 3

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var grown = false

    var body: some View {
        HStack(alignment: .bottom, spacing: spacing) {
            ForEach(values.indices, id: \.self) { index in
                Capsule()
                    .fill(index < (lit ?? values.count) ? Theme.accent : Theme.track)
                    .frame(maxWidth: .infinity)
                    .frame(height: grown || reduceMotion ? max(4, height * values[index]) : 4)
                    // The orange sweeps along the bars when the lit count changes.
                    .animation(reduceMotion ? nil : .easeOut(duration: 0.22).delay(Double(index % 16) * 0.014), value: lit)
                    // The bars grow up from the baseline, left to right, when the chart appears.
                    .animation(reduceMotion ? nil : Motion.pop.delay(Double(index) * 0.012), value: grown)
            }
        }
        .frame(height: height, alignment: .bottom)
        .animation(reduceMotion ? nil : .linear(duration: 0.1), value: values)
        .onAppear { grown = true }
        .accessibilityHidden(true)
    }

    /// Even bars with a gentle wave, for progress bars.
    static func wave(_ count: Int) -> [Double] {
        (0..<count).map { 0.72 + 0.28 * abs(sin(Double($0) * 0.9)) }
    }
}
