import SwiftUI

/// One instant of the aura: how far it has swollen and how it trembles.
struct AuraBeat {
    /// Seconds, for the slow drift.
    let time: Double
    /// Seconds since the current word began.
    let since: Double
    /// 1 as a word starts, fading to 0 before the next one.
    let hit: Double
    /// 0 while quiet, up to 1 on a word.
    let energy: Double
    /// A small tremble, each axis between -1 and 1.
    let shake: CGSize
    let speaking: Bool
    /// False when the person asked for reduced motion: no fading, no particles.
    let moves: Bool
    /// True when the beat follows real loudness instead of word starts.
    private var loud = false

    init(now: Date, speaking: Bool, still: Bool, level: Double? = nil) {
        self.speaking = speaking
        moves = !still
        if still {
            time = 0
            since = 1
            hit = speaking ? 0.4 : 0
            energy = speaking ? 0.6 : 0
            shake = .zero
            return
        }
        let seconds = now.timeIntervalSinceReferenceDate.truncatingRemainder(dividingBy: 3600)
        time = seconds
        if speaking, let level {
            loud = true
            since = 0
            hit = min(1, level * 1.15)
            energy = min(1, 0.24 + 0.8 * level)
        } else {
            since = 1
            hit = 0
            energy = speaking ? 0.36 : 0
        }
        shake = CGSize(width: sin(seconds * 47) * 0.6 + sin(seconds * 71) * 0.4,
                       height: sin(seconds * 53 + 1.3) * 0.6 + sin(seconds * 83) * 0.4)
    }

    /// The same pulse, arriving a little later the further out it travels.
    func ripple(delay: Double) -> Double {
        if loud { return hit }
        guard speaking, since >= delay else { return 0 }
        return exp(-(since - delay) / 0.24)
    }
}

/// The glow itself: drifting warm light with rings of dots that ripple on each word.
struct AuraGlow: View {
    let beat: AuraBeat
    /// True when the glow should spread over the whole screen instead of sitting inside the rings.
    var fills = false

    private static let lobes = [Theme.accent, Color(hex: 0xFFA04A), Color(hex: 0xFF6F7D)]
    private static let core = Gradient(colors: [
        Color(hex: 0xFFFCF8), Color(hex: 0xFFE7D4), Color(hex: 0xFFC29E).opacity(0)
    ])

    var body: some View {
        Canvas { context, size in
            let center = CGPoint(x: size.width / 2, y: size.height / 2)
            let ringEdge = min(size.width, size.height) / 2 * (fills ? 0.9 : 1)
            let outer = fills ? max(size.width, size.height) * 0.5 : ringEdge
            let breath = sin(beat.time * 1.1) * 0.5 + 0.5
            let swell = 1 + 0.07 * breath + 0.09 * beat.energy + 0.04 * beat.hit
            // While quiet the light slowly fades out and back in. While speaking it stays bright.
            let quiet = beat.moves ? 0.42 + 0.58 * breath : 1
            let fade = quiet + (1 - quiet) * beat.energy

            drawDots(in: &context, center: center, outer: ringEdge)

            context.drawLayer { layer in
                layer.opacity = fade
                layer.addFilter(.blur(radius: outer * 0.15))
                layer.fill(circle(center, outer * 0.48 * swell),
                           with: .color(Theme.accent.opacity(0.26 + 0.24 * beat.energy)))
                for index in Self.lobes.indices {
                    let turn = index % 2 == 0 ? 1.0 : -1.0
                    let angle = beat.time * (0.34 + 0.12 * Double(index)) * turn + Double(index) * 2.1
                    let reach = outer * (0.13 + 0.05 * beat.energy)
                    let point = CGPoint(x: center.x + cos(angle) * reach, y: center.y + sin(angle) * reach)
                    layer.fill(circle(point, outer * 0.34 * swell),
                               with: .color(Self.lobes[index].opacity(0.5 + 0.22 * beat.energy)))
                }
            }

            if beat.moves { drawEmission(in: &context, center: center, outer: outer) }

            context.drawLayer { layer in
                layer.opacity = 0.55 + 0.45 * fade
                layer.addFilter(.blur(radius: outer * 0.04))
                let radius = outer * 0.4 * swell + beat.shake.width * outer * 0.012 * beat.energy
                layer.fill(circle(center, radius),
                           with: .radialGradient(Self.core, center: center, startRadius: 0, endRadius: radius))
            }
        }
        .accessibilityHidden(true)
    }

    /// Soft rings and small sparks that leave the light, fading in as they set off and out as they go.
    private func drawEmission(in context: inout GraphicsContext, center: CGPoint, outer: CGFloat) {
        func fraction(_ value: Double) -> Double { value - value.rounded(.down) }

        context.drawLayer { layer in
            layer.addFilter(.blur(radius: outer * 0.035))
            for wave in 0..<2 {
                let phase = fraction(beat.time * 0.17 + Double(wave) * 0.5)
                let radius = outer * (0.4 + 0.58 * phase)
                let strength = sin(Double.pi * phase) * (0.3 + 0.3 * beat.energy)
                layer.stroke(circle(center, radius), with: .color(Theme.accent.opacity(strength)),
                             lineWidth: outer * 0.05)
            }
        }

        context.drawLayer { layer in
            layer.addFilter(.blur(radius: 0.7))
            for index in 0..<(fills ? 40 : 26) {
                let seed = Double(index)
                let phase = fraction(beat.time * (0.09 + 0.08 * fraction(seed * 0.618)) + fraction(seed * 0.377))
                let eased = 1 - (1 - phase) * (1 - phase)
                let curl = phase * 0.7 * (index % 2 == 0 ? 1 : -1)
                let angle = seed * 2.399963 + curl
                let distance = outer * (0.3 + 0.72 * eased)
                let dot = (3 + 4.5 * fraction(seed * 0.71)) * (1 - 0.4 * phase) * (1 + 0.5 * beat.energy)
                let strength = sin(Double.pi * phase) * (0.7 + 0.25 * beat.energy)
                let rect = CGRect(x: center.x + cos(angle) * distance - dot / 2,
                                  y: center.y + sin(angle) * distance - dot / 2,
                                  width: dot, height: dot)
                layer.fill(Path(ellipseIn: rect), with: .color(Self.lobes[index % Self.lobes.count].opacity(strength)))
            }
        }
    }

    private func drawDots(in context: inout GraphicsContext, center: CGPoint, outer: CGFloat) {
        let rings = 3
        for ring in 0..<rings {
            let depth = Double(ring) / Double(rings - 1)
            let ripple = beat.ripple(delay: 0.05 + 0.09 * Double(ring))
            let radius = outer * (0.7 + 0.27 * depth) + outer * 0.014 * ripple
            let dot = 4.6 - 2.2 * depth + 1.2 * ripple
            let count = max(12, Int(2 * Double.pi * radius / ((4.6 - 2.2 * depth) * 2.7)))
            let drift = beat.time * (0.05 - 0.02 * depth) * (ring % 2 == 0 ? 1 : -1)
            let color = Theme.ink.opacity(0.13 - 0.05 * depth)
            let glow = Theme.accent.opacity((0.85 - 0.3 * depth) * ripple)
            for index in 0..<count {
                let angle = Double(index) / Double(count) * 2 * Double.pi + drift
                let rect = CGRect(x: center.x + cos(angle) * radius - dot / 2,
                                  y: center.y + sin(angle) * radius - dot / 2,
                                  width: dot, height: dot)
                let path = Path(ellipseIn: rect)
                context.fill(path, with: .color(color))
                if ripple > 0.02 { context.fill(path, with: .color(glow)) }
            }
        }
    }

    private func circle(_ center: CGPoint, _ radius: CGFloat) -> Path {
        Path(ellipseIn: CGRect(x: center.x - radius, y: center.y - radius, width: radius * 2, height: radius * 2))
    }
}

/// A message as light rather than a player. Tap it and the aura takes over the screen and speaks.
struct MessageAura: View {
    @Environment(AppState.self) private var app
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    let id: UUID
    let text: String
    var size: CGFloat = 290
    var hint = "Tap to hear"
    /// The moment the message is for. It sets how the voice sounds.
    var situation: Situation = .dayOne
    /// The voice named on the AI label. Defaults to the one saved in the profile.
    var voiceLine: String?
    /// True once there is nothing more to hear for now: the aura rests and does not open.
    var locked = false
    /// Audio that ships with the app, for the sample on the first screen.
    var recording: URL?

    @State private var showFull = false
    @State private var arrived = false

    var body: some View {
        let player = app.player
        let speaking = player.isCurrent(id) && player.isSpeaking

        Button {
            showFull = true
            if !speaking { player.toggle(id: id, text: text, situation: situation, recording: recording) }
        } label: {
            TimelineView(.animation(minimumInterval: 1.0 / 60.0, paused: reduceMotion)) { timeline in
                ZStack {
                    AuraGlow(beat: AuraBeat(now: timeline.date, speaking: false, still: reduceMotion))
                    Text(hint)
                        .font(.fy(15, .semibold))
                        .foregroundStyle(Theme.ink)
                }
            }
            .frame(width: size, height: size)
            .contentShape(Circle())
        }
        .buttonStyle(PressStyle())
        .disabled(locked)
        .accessibilityLabel(locked ? hint : "Hear message")
        .opacity(arrived ? 1 : 0)
        .scaleEffect(arrived || reduceMotion ? 1 : 0.9)
        .onAppear {
            withAnimation(.easeOut(duration: reduceMotion ? 0.2 : 0.9)) { arrived = true }
        }
        .onChange(of: speaking || (player.isCurrent(id) && player.isLoading)) { _, now in
            if now { showFull = true }
        }
        .fullScreenCover(isPresented: $showFull) {
            AuraScreen(id: id, text: text, situation: situation, voiceLine: voiceLine ?? app.profile.voiceLine,
                       recording: recording)
                .environment(app)
        }
    }
}

/// The aura on its own, filling the screen while the message is spoken. No words, no controls:
/// tap anywhere to pause or go on, and it closes by itself when the message ends.
struct AuraScreen: View {
    @Environment(AppState.self) private var app
    @Environment(\.dismiss) private var dismiss
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    let id: UUID
    let text: String
    let situation: Situation
    let voiceLine: String
    var recording: URL?

    var body: some View {
        let player = app.player
        let current = player.isCurrent(id)
        let speaking = current && player.isSpeaking
        let loading = current && player.isLoading
        let paused = current && player.isPaused
        let finished = current && !speaking && player.progress >= 1
        let problem = current && !finished ? player.voiceNote : nil

        ZStack {
            Theme.bg.ignoresSafeArea()

            if problem == nil {
                SceneBackdrop(text: text, situation: situation, position: player.position, speaking: speaking)
                    .ignoresSafeArea()
            }

            Button {
                player.toggle(id: id, text: text, situation: situation, recording: recording)
            } label: {
                TimelineView(.animation(minimumInterval: 1.0 / 60.0, paused: reduceMotion)) { timeline in
                    AuraGlow(beat: AuraBeat(now: timeline.date, speaking: speaking, still: reduceMotion,
                                            level: speaking ? player.loudness() : nil),
                             fills: true)
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .disabled(problem != nil)
            .accessibilityHidden(problem != nil)
            .ignoresSafeArea()
            .accessibilityLabel(speaking ? "Pause message" : loading ? "Getting your voice" : "Go on with message")

            VStack(spacing: 14) {
                HStack {
                    Spacer()
                    CircleButton(icon: "xmark", label: "Close") { dismiss() }
                }
                if let problem {
                    unplayed(problem)
                } else {
                    Spacer()
                    Text(loading ? "Getting your voice" : "Tap to go on")
                        .font(.fy(15, .semibold))
                        .opacity(loading || paused ? 1 : 0)
                        .accessibilityHidden(!loading)
                    AILabel(line: voiceLine)
                }
            }
            .padding(.horizontal, 20)
            .padding(.top, 10)
            .padding(.bottom, 12)
        }
        .foregroundStyle(Theme.ink)
        .onChange(of: finished) { _, done in
            if done { dismiss() }
        }
        .onDisappear { player.stop() }
    }

    /// The voice can't be reached: no other voice steps in, so the message is there to read.
    private func unplayed(_ problem: String) -> some View {
        VStack(spacing: 16) {
            Label(problem, systemImage: "exclamationmark.circle.fill")
                .font(.fy(13, .medium))
                .foregroundStyle(Theme.accentDeep)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
            ScrollView {
                CaptionText(text: text).card(padding: 22)
                    .padding(.bottom, 20)
            }
            .scrollClipDisabled()
            PillButton(title: "Try again", icon: "arrow.clockwise") {
                app.player.toggle(id: id, text: text, situation: situation, recording: recording)
            }
            TextLink(title: "I've read it") { app.player.markRead() }
        }
    }
}
