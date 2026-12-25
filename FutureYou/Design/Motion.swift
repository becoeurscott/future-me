import SwiftUI

/// One set of timings for the whole app, so every screen moves the same way.
enum Motion {
    /// The gap between one component arriving and the next.
    static let step = 0.055
    static let arrive = Animation.spring(response: 0.5, dampingFraction: 0.84)
    static let pop = Animation.spring(response: 0.42, dampingFraction: 0.62)
    static let select = Animation.spring(response: 0.32, dampingFraction: 0.72)
    static let press = Animation.spring(response: 0.24, dampingFraction: 0.62)
}

/// How a component comes onto the screen. Each kind of component has its own.
enum Arrival {
    /// Cards and text: fade in while rising.
    case rise
    /// Chips, badges, icons and day marks: spring up from small.
    case pop
    /// Rows in a list: come in from the right.
    case slide
    /// Headers and alerts: come down from above.
    case drop
    /// Buttons at the bottom: come up from below.
    case lift
    /// Small print: fade only.
    case fade

    var offset: CGSize {
        switch self {
        case .rise: CGSize(width: 0, height: 18)
        case .slide: CGSize(width: 28, height: 0)
        case .drop: CGSize(width: 0, height: -14)
        case .lift: CGSize(width: 0, height: 26)
        case .pop, .fade: .zero
        }
    }

    var scale: CGFloat {
        switch self {
        case .pop: 0.6
        case .rise: 0.98
        default: 1
        }
    }

    var animation: Animation {
        switch self {
        case .pop: Motion.pop
        case .fade: .easeOut(duration: 0.35)
        default: Motion.arrive
        }
    }
}

private struct Arrive: ViewModifier {
    let order: Double
    let style: Arrival

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var shown = false

    func body(content: Content) -> some View {
        content
            .opacity(shown ? 1 : 0)
            .scaleEffect(shown || reduceMotion ? 1 : style.scale)
            .offset(shown || reduceMotion ? .zero : style.offset)
            .onAppear {
                guard !shown else { return }
                // With Reduce Motion on, everything simply fades in together.
                let animation = reduceMotion
                    ? Animation.easeOut(duration: 0.2)
                    : style.animation.delay(Motion.step * min(order, 14))
                withAnimation(animation) { shown = true }
            }
    }
}

private struct Floating: ViewModifier {
    let seed: Double

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var up = false

    func body(content: Content) -> some View {
        content
            .offset(y: reduceMotion ? 0 : (up ? -3 : 3))
            .animation(reduceMotion ? nil : .easeInOut(duration: 2.2 + seed * 0.5).repeatForever(autoreverses: true).delay(seed * 0.4),
                       value: up)
            .onAppear { up = true }
    }
}

private struct Blinking: ViewModifier {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var dim = false

    func body(content: Content) -> some View {
        content
            .opacity(dim && !reduceMotion ? 0.25 : 1)
            .animation(reduceMotion ? nil : .easeInOut(duration: 0.7).repeatForever(autoreverses: true), value: dim)
            .onAppear { dim = true }
    }
}

extension View {
    /// Brings this component onto the screen. `order` is its place in the sequence: 0 arrives first.
    func arrive(_ order: Double = 0, _ style: Arrival = .rise) -> some View {
        modifier(Arrive(order: order, style: style))
    }

    /// A slow bob up and down, for things that float around the aura.
    func floating(_ seed: Double = 0) -> some View {
        modifier(Floating(seed: seed))
    }

    /// Fades in and out, for a "live" dot.
    func blinking() -> some View {
        modifier(Blinking())
    }
}

/// A ring that keeps spreading out and fading, around something that is live.
struct PulseRing: View {
    var color: Color = Theme.accent

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var out = false

    var body: some View {
        Circle()
            .stroke(color, lineWidth: 2)
            .scaleEffect(out && !reduceMotion ? 1.5 : 1)
            .opacity(out && !reduceMotion ? 0 : 0.7)
            .animation(reduceMotion ? nil : .easeOut(duration: 1.3).repeatForever(autoreverses: false), value: out)
            .onAppear { out = true }
            .accessibilityHidden(true)
    }
}

/// A whole number that counts up from zero when it appears, and rolls to a new value when it changes.
struct CountUp: View {
    let value: Int
    var delay: Double = 0.15

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var shown = 0.0

    var body: some View {
        RollingNumber(value: reduceMotion ? Double(value) : shown)
            .onAppear {
                withAnimation(.easeOut(duration: 0.9).delay(delay)) { shown = Double(value) }
            }
            .onChange(of: value) { _, new in
                withAnimation(Motion.arrive) { shown = Double(new) }
            }
    }
}

private struct RollingNumber: View, Animatable {
    var value: Double

    var animatableData: Double {
        get { value }
        set { value = newValue }
    }

    var body: some View {
        Text("\(Int(value.rounded()))")
    }
}
