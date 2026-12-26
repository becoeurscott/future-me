import AVFoundation
import SwiftUI

/// What is seen, very faintly, behind the aura while a message speaks. Each one is a short silent
/// clip in Resources/Scenes, named after its case. A clip that isn't there is simply not shown.
enum Backdrop: String, CaseIterable {
    case dawn, climb, move, work, study, money, faith, together, calm, rain

    /// The words that bring a scene up. Whole words only.
    private var words: Set<String> {
        switch self {
        case .faith: ["pray", "prayer", "praying", "god", "lord", "bible", "scripture", "quran", "psalm", "faith", "worship"]
        case .together: ["family", "kids", "children", "daughter", "son", "mother", "father", "mom", "dad", "friend", "friends",
                         "wife", "husband", "partner", "together", "love", "loved"]
        case .move: ["train", "training", "workout", "gym", "shoes", "walk", "walking", "running", "moving", "body", "stretch"]
        case .study: ["study", "studying", "exam", "learn", "learning", "read", "reading", "book", "page", "pages", "language", "lesson"]
        case .money: ["money", "savings", "budget", "spending", "debt", "bills", "income"]
        case .work: ["work", "working", "project", "business", "idea", "clients", "customer", "desk", "career", "job", "office",
                     "write", "notes", "email", "draft"]
        case .calm: ["breathe", "breath", "rest", "resting", "quiet", "calm", "peace", "sleep", "gentle", "slow"]
        case .rain: ["hard", "heavy", "tired", "missed", "miss", "hurt", "hurts", "lonely", "alone", "lost", "afraid", "fear", "struggling"]
        case .climb: ["further", "stronger", "strong", "proud", "prouder", "progress", "habit", "built", "building", "effort", "courage", "climb"]
        case .dawn: ["morning", "start", "starting", "begin", "beginning", "new", "again", "tomorrow", "year"]
        }
    }

    /// Where the message settles when its words point nowhere in particular.
    private static func home(for situation: Situation) -> Backdrop {
        switch situation {
        case .struggling, .restDay: .calm
        case .afterMiss: .rain
        case .onStreak, .recap: .climb
        case .dayOne, .gymDay: .dawn
        }
    }

    struct Cue: Equatable {
        /// How far into the message it comes up, from 0 to 1.
        let start: Double
        let scene: Backdrop
    }

    /// About eight seconds of speech. A scene stays at least this long, so nothing flickers by.
    private static let shortest = 18

    /// The scenes of a message, in the order its words call for them.
    static func cues(for script: String, situation: Situation) -> [Cue] {
        #if DEBUG
        // Every picture in turn, for checking how they look: launch with `-scenes YES`.
        if UserDefaults.standard.bool(forKey: "scenes") {
            return allCases.enumerated().map { Cue(start: Double($0.offset) / Double(allCases.count), scene: $0.element) }
        }
        #endif
        // On a hard day the picture stays still and quiet, whatever is said.
        if situation == .struggling { return [Cue(start: 0, scene: .calm)] }

        var sentences: [(at: Int, scene: Backdrop?)] = []
        var count = 0
        script.enumerateSubstrings(in: script.startIndex..., options: .bySentences) { sentence, _, _, _ in
            let words = (sentence ?? "").lowercased().components(separatedBy: CharacterSet.letters.inverted).filter { !$0.isEmpty }
            // The scene most of the words belong to. The more particular one wins a tie.
            var best: (scene: Backdrop, hits: Int)?
            for scene in particularFirst {
                let hits = words.filter(scene.words.contains).count
                if hits > (best?.hits ?? 0) { best = (scene, hits) }
            }
            sentences.append((count, best?.scene))
            count += words.count
        }
        guard count > 0 else { return [Cue(start: 0, scene: home(for: situation))] }

        var cues: [(at: Int, scene: Backdrop)] = [(0, home(for: situation))]
        var opened = false
        for sentence in sentences {
            guard let scene = sentence.scene, let last = cues.last else { continue }
            if sentence.at - last.at < shortest {
                // What the message turns to first is what it opens on.
                if !opened, cues.count == 1 { cues[0].scene = scene }
                opened = true
            } else if scene != last.scene, count - sentence.at >= shortest / 2 {
                opened = true
                cues.append((sentence.at, scene))
            }
        }
        return cues.map { Cue(start: Double($0.at) / Double(count), scene: $0.scene) }
    }

    private static let particularFirst: [Backdrop] = [.faith, .together, .move, .study, .money, .work, .calm, .rain, .climb, .dawn]

    var clip: URL? {
        Bundle.main.url(forResource: "scene-\(rawValue)", withExtension: "mp4")
    }
}

/// The faint moving picture behind the aura. It follows what is being said and never makes a sound.
struct SceneBackdrop: View {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.accessibilityReduceTransparency) private var plain

    let text: String
    let situation: Situation
    /// How far into the message the voice is, from 0 to 1.
    let position: () -> Double
    let speaking: Bool

    @State private var scene: Backdrop?

    var body: some View {
        ZStack {
            if let clip = scene?.clip, !plain, !ProcessInfo.processInfo.isLowPowerModeEnabled {
                LoopingClip(url: clip, playing: speaking && !reduceMotion)
                    .id(clip)
                    .transition(.opacity)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .saturation(0.75)
        // Clearer towards the edges, so the light in the middle and the label below stay easy to see.
        .mask {
            RadialGradient(colors: [.black.opacity(0.5), .black], center: .center, startRadius: 90, endRadius: 340)
        }
        .animation(.easeInOut(duration: 1.2)) { $0.opacity(speaking ? 0.62 : 0.2) }
        .overlay(alignment: .bottom) {
            LinearGradient(colors: [Theme.bg.opacity(0), Theme.bg.opacity(0.85)], startPoint: .top, endPoint: .bottom)
                .frame(height: 130)
        }
        .allowsHitTesting(false)
        .accessibilityHidden(true)
        // Follows the voice, and stays where it is while the message is paused.
        .task(id: speaking) {
            let cues = Backdrop.cues(for: text, situation: situation)
            while speaking, !Task.isCancelled {
                let now = position()
                let next = cues.last { $0.start <= now }?.scene
                if next != scene { withAnimation(.easeInOut(duration: 1.6)) { scene = next } }
                try? await Task.sleep(nanoseconds: 400_000_000)
            }
        }
    }
}

/// One silent clip, filling its space and starting over without a gap.
private struct LoopingClip: UIViewRepresentable {
    let url: URL
    let playing: Bool

    func makeUIView(context: Context) -> ClipView { ClipView(url: url) }
    func updateUIView(_ view: ClipView, context: Context) { view.setPlaying(playing) }
    static func dismantleUIView(_ view: ClipView, coordinator: ()) { view.setPlaying(false) }

    final class ClipView: UIView {
        override static var layerClass: AnyClass { AVPlayerLayer.self }
        private let player = AVQueuePlayer()
        private let looper: AVPlayerLooper

        init(url: URL) {
            looper = AVPlayerLooper(player: player, templateItem: AVPlayerItem(url: url))
            super.init(frame: .zero)
            player.isMuted = true
            // The message is what plays: the clip never holds the screen awake or takes over AirPlay.
            player.preventsDisplaySleepDuringVideoPlayback = false
            player.allowsExternalPlayback = false
            let layer = layer as? AVPlayerLayer
            layer?.videoGravity = .resizeAspectFill
            layer?.player = player
        }

        @available(*, unavailable)
        required init?(coder: NSCoder) { nil }

        func setPlaying(_ playing: Bool) {
            if playing { player.play() } else { player.pause() }
        }
    }
}
