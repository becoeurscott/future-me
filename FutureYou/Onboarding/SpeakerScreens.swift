import SwiftUI
import UIKit

// MARK: - Who speaks

struct SpeakerView: View {
    @Binding var profile: Profile
    let onBack: () -> Void
    let onNext: () -> Void

    var body: some View {
        StepScaffold(title: "Who speaks to you", onBack: onBack) {
            VStack(spacing: 22) {
                BigHeading(title: "Who do you want to hear from?",
                           detail: "This is who speaks in your daily message.")

                VStack(spacing: 12) {
                    OptionRow(icon: "sparkles", tint: Theme.accentDeep, title: "Future me",
                              subtitle: "You, a year from now, in your own voice",
                              selected: profile.speaker.kind == .futureMe) {
                        profile.speaker.kind = .futureMe
                    }
                    .arrive(3, .slide)
                    OptionRow(icon: "heart.fill", tint: Theme.rose, title: "Someone who believes in me",
                              subtitle: "Your partner, a parent, a coach, a friend. You describe them.",
                              selected: profile.speaker.kind == .someone) {
                        profile.speaker.kind = .someone
                    }
                    .arrive(4, .slide)
                }
            }
        } footer: {
            PillButton(title: "Continue", icon: "arrow.right", action: onNext)
        }
    }
}

// MARK: - Describe them

struct DescribeView: View {
    @Binding var profile: Profile
    let onBack: () -> Void
    let onNext: () -> Void

    @State private var showSupport = false
    @FocusState private var focus: Int?

    private static let partners = ["Girlfriend", "Boyfriend", "Wife", "Husband", "Partner"]
    private static let others = ["Mum", "Dad", "Best friend", "Coach", "Grandma", "Brother", "Sister"]
    /// What most people call these by.
    private static let names: Set<String> = ["Mum", "Dad", "Coach", "Grandma"]

    private var isPartner: Bool { Self.partners.contains(profile.speaker.relation) }

    private var ready: Bool {
        !profile.speaker.name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            && profile.speaker.personality.trimmingCharacters(in: .whitespacesAndNewlines).count >= 20
    }

    private func choose(_ relation: String) {
        if profile.speaker.name.isEmpty || Self.names.contains(profile.speaker.name) {
            profile.speaker.name = Self.names.contains(relation) ? relation : ""
        }
        profile.speaker.relation = relation
    }

    var body: some View {
        StepScaffold(title: "About them", onBack: onBack) {
            VStack(spacing: 18) {
                BigHeading(title: "Tell me about them",
                           detail: "Your messages are written in their way of speaking. Real detail keeps them from sounding generic.")

                VStack(alignment: .leading, spacing: 12) {
                    Text("Who are they to you?").font(.fy(15, .semibold)).padding(.horizontal, 20)
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 8) {
                            ForEach(Self.partners + Self.others, id: \.self) { relation in
                                let selected = profile.speaker.relation == relation
                                Button { choose(relation) } label: {
                                    Text(relation)
                                        .font(.fy(13, .medium))
                                        .padding(.horizontal, 14)
                                        .frame(minHeight: 44)
                                        .background(selected ? Theme.accentWash : Theme.surface, in: Capsule())
                                        .foregroundStyle(selected ? Theme.accentDeep : Theme.ink)
                                }
                                .buttonStyle(PressStyle())
                                .accessibilityAddTraits(selected ? .isSelected : [])
                            }
                        }
                        .padding(.horizontal, 20)
                        .animation(Motion.select, value: profile.speaker.relation)
                    }
                    Text("What do you call them?").font(.fy(15, .semibold)).padding(.horizontal, 20).padding(.top, 6)
                    TextField("Their name, or your name for them", text: $profile.speaker.name)
                        .font(.fy(17))
                        .textInputAutocapitalization(.words)
                        .focused($focus, equals: 1)
                        .accessibilityLabel("What do you call them?")
                        .padding(.horizontal, 20)
                }
                .padding(.vertical, 20)
                .card(padding: 0)
                .arrive(3)

                VStack(alignment: .leading, spacing: 10) {
                    Text("How do they talk to you?").font(.fy(15, .semibold))
                    TextField(isPartner ? "Soft and playful. Teases me when I overthink. Believes in me before I do."
                                        : "Calm and direct. Never lets me make excuses, but always has my back.",
                              text: $profile.speaker.personality, axis: .vertical)
                        .font(.fy(16))
                        .lineLimit(4...9)
                        .focused($focus, equals: 2)
                        .accessibilityLabel("How do they talk to you?")
                    Text("How they speak. What they'd say on a hard day. What they believe about you.")
                        .font(.fy(12))
                        .foregroundStyle(Theme.inkSoft)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .card(padding: 20)
                .overlay(RoundedRectangle(cornerRadius: 26, style: .continuous)
                    .strokeBorder(Theme.ink, lineWidth: 1.5)
                    .opacity(focus == 2 ? 1 : 0))
                .animation(Motion.select, value: focus)
                .contentShape(Rectangle())
                .onTapGesture { focus = 2 }
                .arrive(4)

                Text("Make it feel like them").font(.fy(17, .semibold))
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.top, 6)
                    .arrive(5)
                VStack(spacing: 10) {
                    WritingCard(label: "What do they call you?", placeholder: isPartner ? "babe, my love, a nickname" : "champ, a nickname",
                                text: $profile.speaker.callsYou, lines: 1...1, limit: 40)
                    WritingCard(label: "Things they always say", placeholder: "One day at a time. You've got this.",
                                text: $profile.speaker.sayings, lines: 1...4, limit: 400)
                    WritingCard(label: "A moment you two share", placeholder: "A trip, a walk, a joke only you know",
                                text: $profile.speaker.memory, lines: 1...4, limit: 400)
                    Text("All three are optional. Messages are written to mention only the moment you share here, and never to make one up.")
                        .font(.fy(12)).foregroundStyle(Theme.inkSoft)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
                .arrive(5)

                Label("Written and spoken by AI in their style. It is not really them.", systemImage: "info.circle")
                    .font(.fy(12, .medium))
                    .foregroundStyle(Theme.inkSoft)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .arrive(5, .fade)
            }
        } footer: {
            PillButton(title: "Continue", icon: "arrow.right") {
                if SafetyFilter.needsSupport(profile.speaker.typedText) {
                    showSupport = true
                } else {
                    onNext()
                }
            }
            .disabled(!ready)
        }
        .fullScreenCover(isPresented: $showSupport) { SupportView() }
    }
}

// MARK: - Change who speaks, from Settings

struct ChangeSpeakerView: View {
    enum Step { case who, describe, voice }

    @Environment(AppState.self) private var app
    @Environment(\.dismiss) private var dismiss

    @State private var draft: Profile
    @State private var step = Step.who

    private let onChange: (Speaker) -> Void

    init(profile: Profile, onChange: @escaping (Speaker) -> Void) {
        _draft = State(initialValue: profile)
        self.onChange = onChange
    }

    var body: some View {
        ZStack {
            Theme.bg.ignoresSafeArea()
            switch step {
            case .who:
                SpeakerView(profile: $draft, onBack: close) {
                    if draft.speaker.isSomeone {
                        // Coming from future me, their voice is still to be chosen.
                        if !app.profile.speaker.isSomeone {
                            draft.speaker.voiceID = nil
                            draft.speaker.voiceName = nil
                        }
                        step = .describe
                    } else if draft.hasOwnVoice {
                        done()
                    } else {
                        step = .voice
                    }
                }
            case .describe:
                DescribeView(profile: $draft, onBack: { step = .who }) { step = .voice }
            case .voice:
                VoicePickView(profile: $draft, onBack: { step = draft.speaker.isSomeone ? .describe : .who }, onNext: done)
            }
        }
        .foregroundStyle(Theme.ink)
        .animation(Motion.select, value: step)
    }

    private func close() {
        // Hearing the voices told the server about the draft, so it gets the real profile back.
        if draft != app.profile { app.update { _ in } }
        dismiss()
    }

    private func done() {
        dismiss()
        onChange(draft.speaker)
    }
}

// MARK: - Pick a voice

struct VoicePickView: View {
    @Environment(AppState.self) private var app
    @Binding var profile: Profile
    let onBack: () -> Void
    let onNext: () -> Void

    @State private var options: [VoiceOption] = []
    @State private var loading = true
    /// Why the last sample couldn't be played.
    private var problem: String? {
        options.contains { app.player.isCurrent($0.token) } ? app.player.voiceNote : nil
    }

    private var sample: String {
        ScriptLibrary.sampleLine(speaker: profile.speaker)
    }

    var body: some View {
        StepScaffold(title: "Choose a voice", subtitle: "Nearly there", onBack: {
            app.player.stop()
            onBack()
        }) {
            VStack(spacing: 14) {
                BigHeading(title: profile.speaker.isSomeone ? "Which voice sounds like \(profile.speaker.title)?"
                                                            : "Pick a voice for future you",
                           detail: "Tap play to hear each one say hello to you.")

                if loading {
                    ProgressView().frame(maxWidth: .infinity, minHeight: 120)
                        .transition(.opacity)
                }
                if let problem {
                    Label(problem, systemImage: "exclamationmark.circle.fill")
                        .font(.fy(13, .medium))
                        .foregroundStyle(Theme.accentDeep)
                        .fixedSize(horizontal: false, vertical: true)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
                ForEach(Array(options.enumerated()), id: \.element.id) { index, option in
                    row(option)
                        .arrive(Double(min(index, 8)) * 0.8)
                }
            }
        } footer: {
            PillButton(title: "Use this voice", icon: "arrow.right") {
                app.player.stop()
                onNext()
            }
            .disabled(profile.speaker.voiceID == nil)
        }
        .task { await load() }
        .onDisappear { app.player.stop() }
    }

    private func row(_ option: VoiceOption) -> some View {
        let selected = profile.speaker.voiceID == option.id
        let playing = app.player.isCurrent(option.token) && (app.player.isSpeaking || app.player.isLoading)
        return HStack(spacing: 14) {
            CircleButton(icon: playing ? "stop.fill" : "play.fill",
                         label: playing ? "Stop \(option.name)" : "Hear \(option.name)", filled: playing) {
                if playing {
                    app.player.stop()
                } else {
                    app.player.toggle(id: option.token, text: sample, situation: .dayOne, speaker: option.id)
                }
            }
            Button {
                profile.speaker.voiceID = option.id
                profile.speaker.voiceName = option.name
            } label: {
                HStack(spacing: 10) {
                    VStack(alignment: .leading, spacing: 3) {
                        Text(option.name).font(.fy(16, .semibold))
                        Text(option.detail).font(.fy(12)).foregroundStyle(Theme.inkSoft)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    Spacer(minLength: 0)
                    Image(systemName: selected ? "checkmark.circle.fill" : "circle")
                        .font(.system(size: 22))
                        .contentTransition(.symbolEffect(.replace))
                        .foregroundStyle(selected ? Theme.accent : Theme.track)
                }
                .frame(minHeight: 44)
                .contentShape(Rectangle())
            }
            .buttonStyle(PressStyle())
            .accessibilityAddTraits(selected ? .isSelected : [])
        }
        .card(padding: 14)
        // The chosen voice gets an outline.
        .overlay(RoundedRectangle(cornerRadius: 26, style: .continuous)
            .strokeBorder(Theme.ink, lineWidth: 1.5)
            .opacity(selected ? 1 : 0))
        .animation(Motion.select, value: selected)
        .sensoryFeedback(.selection, trigger: selected)
    }

    private func load() async {
        defer { withAnimation(.easeOut(duration: 0.2)) { loading = false } }
        if !app.api.isPreview {
            // The server makes each voice's hello, so it needs to know who it is for first.
            try? await app.api.saveProfile(profile)
            // A server that has not been updated may still list retired voices. They are never shown.
            let list = (try? await app.api.readyVoices())?.filter { VoiceOption.currentID($0.id) == $0.id } ?? []
            if !list.isEmpty {
                options = list
                return
            }
        }
        options = VoiceOption.ready
    }
}

// MARK: - Talk: one live recording, 1 to 3 minutes

/// The user talks freely about what they want. The recording becomes their voice copy, and what they
/// said is written down to shape their messages. Live recording only: there is no file import.
struct TalkView: View {
    let subtitle: String
    let onBack: () -> Void
    let onDone: (URL) -> Void

    @State private var recorder = VoiceRecorder()
    @State private var ready = false
    @State private var problem: String?

    private static let longest = 180.0
    private static var shortest: Double {
        #if DEBUG
        // Shorter minimum for testing: launch with `-quickTalk YES`.
        if UserDefaults.standard.bool(forKey: "quickTalk") { return 5 }
        #endif
        return 60
    }

    private var file: URL {
        FileManager.default.temporaryDirectory.appendingPathComponent("future-you-talk.m4a")
    }

    /// The question to think about next, moving on every 25 seconds.
    private var current: Int {
        Int(recorder.elapsed / 25) % ScriptLibrary.talkPrompts.count
    }

    var body: some View {
        StepScaffold(title: "Record your voice", subtitle: subtitle, onBack: {
            recorder.stop()
            onBack()
        }) {
            VStack(spacing: 14) {
                VStack(alignment: .leading, spacing: 10) {
                    HStack {
                        Text("Talk freely for 1 to 3 minutes").font(.fy(15, .semibold))
                        Spacer()
                        TagPill(text: "Not a script")
                    }
                    Text("Your copy talks the way you talk here. Find a quiet place and speak slowly and warmly, as you would to someone you love.")
                        .font(.fy(13))
                        .foregroundStyle(Theme.inkSoft)
                        .fixedSize(horizontal: false, vertical: true)
                    ForEach(ScriptLibrary.talkPrompts.indices, id: \.self) { index in
                        let active = recorder.isRecording && index == current
                        HStack(alignment: .top, spacing: 10) {
                            Circle()
                                .fill(active ? Theme.accent : Theme.track)
                                .frame(width: 7, height: 7)
                                .scaleEffect(active ? 1.6 : 1)
                                .padding(.top, 7)
                            Text(ScriptLibrary.talkPrompts[index])
                                .font(.fy(15, active ? .semibold : .regular))
                                .foregroundStyle(active || !recorder.isRecording ? Theme.ink : Theme.inkSoft)
                                .fixedSize(horizontal: false, vertical: true)
                        }
                        // The prompt to think about next lights up as the recording moves on.
                        .animation(Motion.select, value: active)
                        .animation(Motion.select, value: recorder.isRecording)
                    }
                }
                .card(padding: 20)
                .arrive(1)

                meter.arrive(2)
            }
        } footer: {
            controls
        }
        .onChange(of: recorder.elapsed) { _, elapsed in
            if recorder.isRecording, elapsed >= Self.longest { finish() }
        }
        .onDisappear { recorder.stop() }
    }

    private var meter: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack(alignment: .firstTextBaseline, spacing: 6) {
                if recorder.isRecording {
                    Circle().fill(Theme.rose).frame(width: 9, height: 9).blinking()
                    Text("Recording").font(.fy(13, .semibold))
                } else {
                    Text(ready ? "Recorded" : "Ready").font(.fy(13, .semibold))
                }
                Spacer()
                Text(clock(Int(recorder.elapsed)))
                    .font(.fy(30, .medium))
                    .monospacedDigit()
                    .contentTransition(.numericText())
                Text("/ \(clock(Int(Self.longest)))")
                    .font(.fy(14))
                    .foregroundStyle(Theme.inkSoft)
            }
            .accessibilityElement(children: .combine)

            TickBars(values: recorder.levels.map { max(0.08, $0) },
                     lit: recorder.isRecording || ready ? nil : 0, height: 40)

            Label(status.text, systemImage: status.icon)
                .font(.fy(13, .medium))
                .foregroundStyle(status.warning ? Theme.accentDeep : Theme.inkSoft)
                .fixedSize(horizontal: false, vertical: true)
                .contentTransition(.opacity)
                .animation(.easeOut(duration: 0.2), value: status.text)

            if recorder.permissionDenied, let url = URL(string: UIApplication.openSettingsURLString) {
                Link("Open Settings", destination: url)
                    .font(.fy(14, .semibold))
                    .frame(minHeight: 44)
            }
        }
        .card(padding: 20)
    }

    private var controls: some View {
        VStack(spacing: 2) {
            if ready {
                PillButton(title: "Use this recording", icon: "arrow.right") { onDone(file) }
                    .transition(.scale(scale: 0.9).combined(with: .opacity))
                TextLink(title: "Start over", action: startOver)
                    .transition(.opacity)
            } else {
                Button(action: toggle) {
                    ZStack {
                        // A ring keeps spreading out from the button while the microphone is live.
                        if recorder.isRecording {
                            PulseRing().frame(width: 84, height: 84).transition(.opacity)
                        }
                        Circle().fill(Theme.card).frame(width: 84, height: 84).softShadow()
                        if recorder.isRecording {
                            RoundedRectangle(cornerRadius: 7, style: .continuous)
                                .fill(Theme.accent).frame(width: 28, height: 28)
                                .transition(.scale(scale: 0.3).combined(with: .opacity))
                        } else {
                            ZStack {
                                Circle().fill(Theme.accent).frame(width: 62, height: 62)
                                Image(systemName: "mic.fill").font(.system(size: 22, weight: .semibold))
                                    .foregroundStyle(Theme.ink)
                            }
                            .transition(.scale(scale: 0.3).combined(with: .opacity))
                        }
                    }
                    .animation(Motion.pop, value: recorder.isRecording)
                }
                .buttonStyle(PressStyle())
                .sensoryFeedback(.impact, trigger: recorder.isRecording)
                .accessibilityLabel(recorder.isRecording ? "Stop recording" : "Start recording")
                .transition(.scale(scale: 0.8).combined(with: .opacity))

                Text(recorder.isRecording ? "Tap to stop when you're done" : "A quiet room works best")
                    .font(.fy(13))
                    .foregroundStyle(Theme.inkSoft)
                    .frame(minHeight: 44)
                    .contentTransition(.opacity)
                    .animation(.easeOut(duration: 0.2), value: recorder.isRecording)
                    .transition(.opacity)
            }
        }
        .animation(Motion.arrive, value: ready)
    }

    private var status: (text: String, icon: String, warning: Bool) {
        if recorder.permissionDenied {
            return ("Microphone access is off. Turn it on in Settings to record your voice.", "mic.slash.fill", true)
        }
        if let problem {
            return (problem, "exclamationmark.circle.fill", true)
        }
        if ready {
            return ("Sounds good. \(clock(Int(recorder.elapsed))) recorded.", "checkmark.circle.fill", false)
        }
        guard recorder.isRecording else {
            return ("Tap the microphone and start talking.", "mic.fill", false)
        }
        if recorder.elapsed > 2.5, recorder.peak < 0.12 {
            return ("We can't hear you. Hold your phone a little closer.", "speaker.slash.fill", true)
        }
        if recorder.elapsed > 2.5, recorder.noiseFloor > 0.4 {
            return ("There's background noise. A quieter room will sound better.", "waveform.badge.exclamationmark", true)
        }
        if recorder.elapsed < Self.shortest {
            return ("Keep going. At least one minute.", "waveform", false)
        }
        return ("That's enough to work with. Stop whenever you're done.", "checkmark.circle", false)
    }

    private func toggle() {
        if recorder.isRecording {
            finish()
        } else {
            problem = nil
            Task { await recorder.start(to: file) }
        }
    }

    /// On-device check before anything is sent: long enough and loud enough.
    private func finish() {
        recorder.stop()
        #if targetEnvironment(simulator)
        let loudEnough = true // The simulator often has no usable microphone.
        #else
        let loudEnough = recorder.peak >= 0.12
        #endif
        if recorder.elapsed < Self.shortest {
            problem = "That was a little short. Talk for at least a minute."
            try? FileManager.default.removeItem(at: file)
        } else if !loudEnough {
            problem = "That was too quiet to use. Try again a little closer to your phone."
            try? FileManager.default.removeItem(at: file)
        } else {
            ready = true
        }
    }

    private func startOver() {
        try? FileManager.default.removeItem(at: file)
        ready = false
        problem = nil
        recorder.reset()
    }
}
