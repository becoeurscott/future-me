import SwiftUI
import UIKit

// MARK: - 7 Voice consent

struct ConsentView: View {
    @Environment(AppState.self) private var app
    let subtitle: String
    let onBack: () -> Void
    let onAgree: () -> Void
    let onStandard: () -> Void

    @State private var agreed = false

    private let points: [(String, Color, String, String)] = [
        ("person.fill", Theme.blue, "Only your own voice",
         "You talk for 1 to 3 minutes, live, in the app. Files can't be uploaded."),
        ("arrow.up.right", Theme.amber, "Sent to our voice partner",
         "Your recording goes to ElevenLabs, an AI voice service, to create your voice copy and to write down what you said."),
        ("lock.fill", Theme.green, "Used only for your messages",
         "No one can type words for your voice to say. What you said is kept only to shape your messages."),
        ("trash.fill", Theme.rose, "Delete it anytime",
         "One tap in Settings removes your voice copy for good.")
    ]

    var body: some View {
        StepScaffold(title: "Voice consent", subtitle: subtitle, onBack: onBack) {
            VStack(spacing: 20) {
                BigHeading(title: "Your voice, your rules",
                           detail: "Your messages can be spoken in your own voice. Here is exactly what that means.")

                VStack(spacing: 16) {
                    ForEach(points.indices, id: \.self) { index in
                        let point = points[index]
                        HStack(alignment: .top, spacing: 14) {
                            IconDot(icon: point.0, tint: point.1, size: 40)
                            VStack(alignment: .leading, spacing: 3) {
                                Text(point.2).font(.fy(15, .semibold))
                                Text(point.3).font(.fy(13)).foregroundStyle(Theme.inkSoft)
                                    .fixedSize(horizontal: false, vertical: true)
                            }
                            Spacer(minLength: 0)
                        }
                        .accessibilityElement(children: .combine)
                        .arrive(4 + Double(index) * 0.9, .slide)
                    }
                }
                .card(padding: 18)
                .arrive(3)

                CheckRow(text: "I am 18 or older and I agree to create a copy of my own voice.", isOn: $agreed)
                    .card(padding: 16)
                    .arrive(7)
            }
        } footer: {
            VStack(spacing: 2) {
                PillButton(title: "Agree and record", icon: "mic.fill") {
                    Task { try? await app.api.recordVoiceConsent(version: MockAPI.consentVersion) }
                    onAgree()
                }
                .disabled(!agreed)
                TextLink(title: "Choose a ready-made voice instead", action: onStandard)
            }
        }
    }
}

// MARK: - 9 Building

struct BuildingView: View {
    @Environment(AppState.self) private var app
    let profile: Profile
    /// The user's live recording, when they chose their own voice.
    let recording: URL?
    /// The first message, the profile with what was learned from the recording, and a note if something failed.
    let onDone: (DailyMessage, Profile, String?) -> Void

    @State private var done = 0

    private var own: Bool { profile.voiceMode == .own && recording != nil }

    private var steps: [String] {
        own ? ["Checking your recording", "Writing down what you said", "Creating your voice", "Writing your first message"]
            : ["Saving your choices", "Writing your first message", "Adding the voice"]
    }

    private var percent: Int { done * 100 / steps.count }

    var body: some View {
        VStack(spacing: 0) {
            ScreenHeader(title: "Almost there", subtitle: "This takes a few seconds") {
                HeaderSpacer()
            } trailing: {
                HeaderSpacer()
            }

            VStack(alignment: .leading, spacing: 0) {
                HStack(spacing: 8) {
                    Text("Your first message").font(.fy(18, .medium))
                    // The dot blinks while work is going on and holds steady when it is done.
                    if done == steps.count {
                        Circle().fill(Theme.green).frame(width: 9, height: 9)
                    } else {
                        Circle().fill(Theme.green).frame(width: 9, height: 9).blinking()
                    }
                }
                .arrive(1)
                Text(done == steps.count ? "Ready" : "In progress")
                    .font(.fy(12))
                    .foregroundStyle(Theme.inkSoft)
                    .padding(.top, 4)
                    .contentTransition(.opacity)
                    .arrive(1.5, .fade)

                HStack(alignment: .firstTextBaseline) {
                    Text("\(percent)%")
                        .font(.fy(96, .medium))
                        .tracking(-4)
                        .monospacedDigit()
                        .contentTransition(.numericText(value: Double(percent)))
                    Spacer()
                    Text("Complete").font(.fy(16)).foregroundStyle(Theme.inkSoft)
                }
                .padding(.top, 14)
                .accessibilityElement(children: .combine)
                .arrive(2)

                TickBars(values: TickBars.wave(44), lit: done * 44 / steps.count, height: 44)
                    .padding(.top, 6)
                    .arrive(3, .fade)

                VStack(spacing: 16) {
                    ForEach(steps.indices, id: \.self) { index in
                        HStack(spacing: 12) {
                            ZStack {
                                Circle().fill(index < done ? Theme.ink : Theme.surface)
                                if index < done {
                                    Image(systemName: "checkmark").font(.system(size: 11, weight: .bold))
                                        .foregroundStyle(.white)
                                        .transition(.scale(scale: 0.2).combined(with: .opacity))
                                } else if index == done {
                                    ProgressView().controlSize(.small)
                                        .transition(.opacity)
                                }
                            }
                            .frame(width: 28, height: 28)
                            .scaleEffect(index == done ? 1.12 : 1)
                            Text(steps[index])
                                .font(.fy(15, index <= done ? .semibold : .regular))
                                .foregroundStyle(index <= done ? Theme.ink : Theme.inkSoft)
                            Spacer()
                        }
                        .arrive(5 + Double(index) * 0.8, .slide)
                    }
                }
                .card(padding: 20)
                .padding(.top, 30)
                .arrive(4)

                Spacer()
            }
            .padding(.horizontal, 20)
            .padding(.top, 28)
        }
        .task { await build() }
    }

    private func build() async {
        let api = app.api
        var updated = profile
        var note: String?

        // The server needs the profile before it takes a recording or writes a message.
        if !api.isPreview { try? await api.saveProfile(profile) }

        if own, let recording {
            advance()
            let made = await OwnVoice.make(from: recording, api: api) { advance() }
            updated.aboutMe = made.aboutMe
            updated.clonedVoiceID = made.voiceID
            note = made.problem
            if made.cloneFailed {
                updated.voiceMode = .standard
                updated.consentedAt = nil
            }
            advance()
        } else {
            advance()
        }

        try? await api.saveProfile(updated)
        let fallback = DailyMessage(situation: .dayOne, script: ScriptLibrary.first(for: updated))
        let message = (try? await api.firstMessage()) ?? fallback
        advance()

        try? await Task.sleep(nanoseconds: 1_000_000_000)
        advance()
        try? await Task.sleep(nanoseconds: 500_000_000)
        guard !Task.isCancelled else { return }
        onDone(message, updated, note)
    }

    private func advance() {
        withAnimation(Motion.pop) { done = min(done + 1, steps.count) }
    }
}

// MARK: - 10 First message

struct FirstMessageView: View {
    @Environment(AppState.self) private var app
    let message: DailyMessage
    let profile: Profile
    /// Shown when the voice or the transcript could not be made.
    let note: String?
    let onHeard: () -> Void
    let onRerecord: () -> Void
    let onChooseVoice: () -> Void
    let onNext: () -> Void

    @State private var heard = false

    var body: some View {
        let player = app.player
        let who = profile.speaker.title

        VStack(spacing: 0) {
            ScreenHeader(title: "Your first message",
                         subtitle: profile.speaker.isSomeone ? "From \(who)" : "You, one year from today") {
                HeaderSpacer()
            } trailing: {
                HeaderSpacer()
            }

            ScrollView {
                VStack(spacing: 18) {
                    MessageAura(id: message.id, text: message.script, size: 250, situation: message.situation,
                                voiceLine: profile.voiceLine)

                    // The words appear once the message has been heard to the end.
                    if heard {
                        Text(message.script)
                            .font(.fy(17, .medium))
                            .lineSpacing(5)
                            .fixedSize(horizontal: false, vertical: true)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .card(padding: 22)
                            .transition(.opacity.combined(with: .offset(y: 18)))
                    }

                    if let note {
                        Label(note, systemImage: "exclamationmark.circle.fill")
                            .font(.fy(13, .medium))
                            .foregroundStyle(Theme.accentDeep)
                            .fixedSize(horizontal: false, vertical: true)
                            .frame(maxWidth: .infinity, alignment: .leading)
                    }

                    AILabel(line: profile.voiceLine)
                        .arrive(3, .fade)

                    Group {
                        if profile.voiceMode == .own {
                            HStack(spacing: 0) {
                                TextLink(title: "Record again", action: onRerecord)
                                Text("·").foregroundStyle(Theme.inkSoft)
                                TextLink(title: "Choose a ready-made voice", action: onChooseVoice)
                            }
                        } else {
                            TextLink(title: "Choose a different voice", action: onChooseVoice)
                        }
                    }
                    .arrive(4, .fade)
                }
                .padding(.horizontal, 20)
                .padding(.top, 10)
                .padding(.bottom, 20)
            }

            PillButton(title: profile.speaker.isSomeone ? "Hear from \(who) every day" : "Hear from me every day",
                       icon: "arrow.right", action: onNext)
                .padding(.top, 8)
                .padding(.bottom, 10)
                .arrive(5, .lift)
        }
        .onChange(of: player.progress) { _, progress in
            if progress >= 1, player.isCurrent(message.id), !heard {
                withAnimation(Motion.arrive) { heard = true }
                onHeard()
            }
        }
        // Not when the voice could not be made: then they are asked after a later message.
        .asksForRating(after: heard && note == nil ? message.id : nil, heard: { [Date()] }) { player.playedWell }
        .task {
            try? await Task.sleep(nanoseconds: 700_000_000)
            if !Task.isCancelled, !player.isCurrent(message.id) {
                player.toggle(id: message.id, text: message.script, situation: message.situation)
            }
        }
    }
}
