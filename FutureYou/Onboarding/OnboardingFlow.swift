import SwiftUI

/// First-time setup, screens 2 to 11. It ends with the user hearing their first
/// message. The plans come next, shown by RootView until a subscription is active.
struct OnboardingFlow: View {
    enum Step: String {
        case welcome, speaker, goal, why, schedule, account, consent, talk, describe, voice,
             building, firstMessage, notifications
    }

    @Environment(AppState.self) private var app
    @State private var step: Step = .welcome
    @State private var draft = Profile()
    @State private var recording: URL?
    @State private var firstMessage: DailyMessage?
    @State private var buildNote: String?
    @State private var buildID = UUID()

    var body: some View {
        screen
            .id(step)
            // The old screen fades back; the new one's components arrive one by one (see Motion.swift).
            .transition(.asymmetric(insertion: .opacity, removal: .opacity.combined(with: .scale(scale: 0.97))))
            .onAppear(perform: applyDebugStep)
    }

    @ViewBuilder
    private var screen: some View {
        switch step {
        case .welcome:
            WelcomeView { go(.speaker) }
        case .speaker:
            SpeakerView(profile: $draft, onBack: { go(.welcome) }, onNext: { go(.goal) })
        case .goal:
            GoalView(profile: $draft, onBack: { go(.speaker) }, onNext: { go(.why) })
        case .why:
            WhyView(profile: $draft, onBack: { go(.goal) }, onNext: { go(.schedule) })
        case .schedule:
            ScheduleView(profile: $draft, onBack: { go(.why) }, onNext: { go(.account) })
        case .account:
            AccountView(profile: $draft, onBack: { go(.schedule) },
                        onNext: { go(draft.speaker.isSomeone ? .describe : .consent) })
        case .consent:
            // Future me: the user's own voice, from a live recording.
            ConsentView(
                subtitle: "Step 6 of 7",
                onBack: { go(.account) },
                onAgree: {
                    draft.consentedAt = Date()
                    draft.voiceMode = .own
                    go(.talk)
                },
                onStandard: { go(.voice) }
            )
        case .talk:
            TalkView(subtitle: "Step 7 of 7", onBack: { go(.consent) }) { file in
                dropClone()
                recording = file
                rebuild()
            }
        case .describe:
            // Someone else: described by the user, spoken in a voice they pick.
            DescribeView(profile: $draft, onBack: { go(.account) }, onNext: { go(.voice) })
        case .voice:
            VoicePickView(profile: $draft, onBack: { go(draft.speaker.isSomeone ? .describe : .consent) }) {
                dropClone()
                draft.voiceMode = .standard
                draft.consentedAt = nil
                recording = nil
                rebuild()
            }
        case .building:
            BuildingView(profile: draft, recording: recording) { message, updated, note in
                draft = updated
                buildNote = note
                firstMessage = message
                app.player.voiceID = draft.speechVoiceID
                go(.firstMessage)
            }
            .id(buildID)
        case .firstMessage:
            FirstMessageView(
                message: firstMessage ?? DailyMessage(situation: .dayOne, script: ScriptLibrary.sample),
                profile: draft,
                note: buildNote,
                onHeard: {
                    firstMessage?.listened = true
                    firstMessage?.heardOn = Date()
                },
                onRerecord: { go(.talk) },
                onChooseVoice: { go(.voice) },
                onNext: { go(.notifications) }
            )
        case .notifications:
            NotificationsView(profile: draft) {
                app.completeOnboarding(profile: draft, firstMessage: firstMessage)
            }
        }
    }

    /// Removes a voice copy made earlier in setup, when the user records again or picks another voice.
    private func dropClone() {
        guard let id = draft.clonedVoiceID else { return }
        draft.clonedVoiceID = nil
        Task { try? await ElevenLabsVoice.configured?.remove(voiceID: id) }
    }

    private func go(_ next: Step) {
        app.player.stop()
        withAnimation(.easeOut(duration: 0.3)) { step = next }
    }

    private func rebuild() {
        buildID = UUID()
        go(.building)
    }

    private func applyDebugStep() {
        #if DEBUG
        // Jump straight to one setup screen: launch with `-step schedule`.
        if let name = UserDefaults.standard.string(forKey: "step"), let target = Step(rawValue: name), step == .welcome {
            draft.goal = .consistent
            draft.isAdult = true
            if target == .describe || target == .voice { draft.speaker.kind = .someone }
            if target == .voice { draft.speaker.name = "Dad" }
            step = target
        }
        #endif
    }
}

/// Shared layout for a setup screen: header, scrolling content, button at the bottom.
struct StepScaffold<Content: View, Footer: View>: View {
    let title: String
    var subtitle: String?
    var onBack: (() -> Void)?
    @ViewBuilder var content: () -> Content
    @ViewBuilder var footer: () -> Footer

    var body: some View {
        VStack(spacing: 0) {
            ScreenHeader(title: title, subtitle: subtitle) {
                if let onBack {
                    CircleButton(icon: "arrow.left", label: "Back", action: onBack)
                } else {
                    HeaderSpacer()
                }
            } trailing: {
                HeaderSpacer()
            }

            ScrollView {
                content()
                    .padding(.horizontal, 20)
                    .padding(.top, 22)
                    .padding(.bottom, 24)
            }
            .scrollBounceBehavior(.basedOnSize)
            .scrollDismissesKeyboard(.interactively)

            footer()
                .padding(.horizontal, 20)
                .padding(.top, 8)
                .padding(.bottom, 10)
                .arrive(5, .lift)
        }
    }
}

// MARK: - 1 Splash

struct SplashView: View {
    @Environment(AppState.self) private var app
    @Environment(Store.self) private var store
    @State private var lit = 0

    var body: some View {
        VStack(spacing: 0) {
            Spacer()

            ZStack {
                OrbitRings(progress: 1, spinning: true).frame(width: 220, height: 220)
                    .arrive(0, .fade)
                Orb().frame(width: 108, height: 108)
                    .arrive(1, .pop)
            }

            Text("Morrow me")
                .font(.fy(38, .medium))
                .tracking(-1)
                .padding(.top, 34)
                .arrive(3)
            Text("Hear from the person you are becoming.")
                .font(.fy(16))
                .foregroundStyle(Theme.inkSoft)
                .multilineTextAlignment(.center)
                .padding(.top, 8)
                .arrive(4)

            Spacer()

            VStack(spacing: 12) {
                TickBars(values: TickBars.wave(36), lit: lit, height: 22)
                    .frame(width: 200)
                Text("Getting your message ready")
                    .font(.fy(13))
                    .foregroundStyle(Theme.inkSoft)
            }
            .padding(.bottom, 40)
            .arrive(6, .fade)
        }
        .padding(.horizontal, 32)
        .task {
            withAnimation(.easeInOut(duration: 1.2)) { lit = 36 }
            // Apple's purchase records are read before the first screen, so a subscriber never sees the plans.
            await store.refresh()
            await app.start()
        }
    }
}

// MARK: - 2 Welcome

struct WelcomeView: View {
    let onNext: () -> Void

    @State private var page = 0

    private static let sample = DailyMessage(situation: .dayOne, script: ScriptLibrary.sample)
    /// Caleb reading the sample. It ships with the app because nobody is signed in yet on this screen.
    private static let recording = Bundle.main.url(forResource: "welcome", withExtension: "mp3")

    private let cards: [(String, String, String)] = [
        ("01", "A message from future you",
         "Each morning, a one-minute message written as if you recorded it a year from now."),
        ("02", "Spoken in your own voice",
         "Read a few lines aloud once. After that, your messages sound like you."),
        ("03", "Shaped by your week",
         "Check in after training. Tomorrow's message follows what actually happened.")
    ]

    var body: some View {
        VStack(spacing: 0) {
            ScreenHeader(title: "Morrow me", subtitle: "A message from you, to you") {
                HeaderSpacer()
            } trailing: {
                HeaderSpacer()
            }

            Spacer(minLength: 8)

            MessageAura(id: Self.sample.id, text: Self.sample.script, size: 264, hint: "Tap to hear a sample",
                        recording: Self.recording)

            Spacer(minLength: 8)

            TabView(selection: $page) {
                ForEach(cards.indices, id: \.self) { index in
                    card(cards[index]).padding(.horizontal, 20).padding(.bottom, 14).tag(index)
                }
            }
            .tabViewStyle(.page(indexDisplayMode: .never))
            .frame(height: 176)
            .arrive(3)

            HStack(spacing: 6) {
                ForEach(cards.indices, id: \.self) { index in
                    Capsule()
                        .fill(index == page ? Theme.accent : Theme.track)
                        .frame(width: index == page ? 22 : 8, height: 6)
                }
            }
            .animation(.snappy, value: page)
            .accessibilityHidden(true)
            .arrive(4, .fade)

            PillButton(title: "Get started", icon: "arrow.right", action: onNext)
                .padding(.top, 22)
                .padding(.bottom, 10)
                .arrive(5, .lift)
        }
    }

    private func card(_ item: (String, String, String)) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(item.0).font(.fy(12, .semibold)).foregroundStyle(Theme.accentDeep)
            Text(item.1).font(.fy(20, .medium)).tracking(-0.3)
            Text(item.2).font(.fy(14)).foregroundStyle(Theme.inkSoft).fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxHeight: .infinity, alignment: .topLeading)
        .card(padding: 20)
        .accessibilityElement(children: .combine)
    }
}

// MARK: - 3 Goal

struct GoalView: View {
    @Binding var profile: Profile
    let onBack: () -> Void
    let onNext: () -> Void

    var body: some View {
        StepScaffold(title: "Choose your goal", subtitle: "Step 2 of 7", onBack: onBack) {
            VStack(spacing: 22) {
                BigHeading(title: "What are you working toward?",
                           detail: "Pick one. Your messages will be about this.")
                VStack(spacing: 12) {
                    ForEach(Array(GoalType.allCases.enumerated()), id: \.element.id) { index, goal in
                        OptionRow(icon: goal.icon, tint: goal.tint, title: goal.title,
                                  subtitle: goal.subtitle, selected: profile.goal == goal) {
                            profile.goal = goal
                        }
                        .arrive(3 + Double(index), .slide)
                    }
                }
            }
        } footer: {
            PillButton(title: "Continue", icon: "arrow.right", action: onNext)
                .disabled(profile.goal == nil)
        }
    }
}

// MARK: - 4 Your why

struct WhyView: View {
    @Binding var profile: Profile
    let onBack: () -> Void
    let onNext: () -> Void

    @State private var showSupport = false
    @FocusState private var focus: Int?

    var body: some View {
        StepScaffold(title: "Your why", subtitle: "Step 3 of 7", onBack: onBack) {
            VStack(spacing: 20) {
                BigHeading(title: "Why this, and why now?",
                           detail: "Type your answers, or tap the microphone on your keyboard and say them.")
                question(1, "Why does this matter to you?", prompt: "I want to...", text: $profile.why)
                question(2, "What made you stop last time?", prompt: "Last time I...", text: $profile.stoppedBefore)
            }
        } footer: {
            PillButton(title: "Continue", icon: "arrow.right") {
                if SafetyFilter.needsSupport(profile.why + " " + profile.stoppedBefore) {
                    showSupport = true
                } else {
                    onNext()
                }
            }
            .disabled(profile.why.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
        }
        .fullScreenCover(isPresented: $showSupport) { SupportView() }
    }

    private func question(_ id: Int, _ label: String, prompt: String, text: Binding<String>) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(label).font(.fy(15, .semibold))
            TextField(prompt, text: text, axis: .vertical)
                .font(.fy(16))
                .lineLimit(3...6)
                .focused($focus, equals: id)
                .accessibilityLabel(label)
        }
        .card(padding: 20)
        // The card being typed in gets an outline.
        .overlay(RoundedRectangle(cornerRadius: 26, style: .continuous)
            .strokeBorder(Theme.ink, lineWidth: 1.5)
            .opacity(focus == id ? 1 : 0))
        .animation(Motion.select, value: focus)
        .contentShape(Rectangle())
        .onTapGesture { focus = id }
        .arrive(Double(id) + 2)
    }
}

// MARK: - 5 Schedule

struct ScheduleView: View {
    @Binding var profile: Profile
    let onBack: () -> Void
    let onNext: () -> Void

    var body: some View {
        StepScaffold(title: "Your schedule", subtitle: "Step 4 of 7", onBack: onBack) {
            VStack(spacing: 22) {
                BigHeading(title: "When do you train?",
                           detail: "Your message is different on training days and rest days. Each one takes under a minute.")

                HStack(spacing: 6) {
                    ForEach(1...7, id: \.self) { day in
                        DayPill(top: Day.shortNames[day - 1], selected: profile.trainingDays.contains(day)) {
                            if profile.trainingDays.contains(day) {
                                profile.trainingDays.remove(day)
                            } else {
                                profile.trainingDays.insert(day)
                            }
                        }
                        .arrive(3 + Double(day) * 0.35, .pop)
                    }
                }

                VStack(alignment: .leading, spacing: 14) {
                    HStack {
                        Text("First message").font(.fy(15, .semibold))
                        Spacer()
                        DatePicker("Message time", selection: $profile.messageTime, displayedComponents: .hourAndMinute)
                            .labelsHidden()
                    }
                    HStack(alignment: .firstTextBaseline) {
                        Text(profile.messageTimeText)
                            .font(.fy(54, .medium))
                            .tracking(-2)
                            .contentTransition(.numericText())
                            .animation(Motion.select, value: profile.messageTimeText)
                        Spacer()
                        Text("\(profile.trainingDays.count) training days")
                            .font(.fy(14))
                            .foregroundStyle(Theme.inkSoft)
                            .contentTransition(.numericText())
                            .animation(Motion.select, value: profile.trainingDays.count)
                    }
                    TickBars(values: TickBars.wave(48), lit: dayFraction, height: 30)
                }
                .card(padding: 20)
                .arrive(6)

                VStack(alignment: .leading, spacing: 12) {
                    HStack {
                        Text("Messages a day").font(.fy(15, .semibold))
                        Spacer()
                        Text(times).font(.fy(13)).foregroundStyle(Theme.inkSoft)
                            .contentTransition(.opacity)
                    }
                    HStack(spacing: 8) {
                        ForEach(1...3, id: \.self) { count in
                            let selected = profile.messagesPerDay == count
                            Button {
                                withAnimation(.snappy) { profile.messagesPerDay = count }
                            } label: {
                                Text(count == 1 ? "Once" : count == 2 ? "Twice" : "3 times")
                                    .font(.fy(14, .semibold))
                                    .frame(maxWidth: .infinity, minHeight: 46)
                                    .background(selected ? Theme.ink : Theme.surface, in: Capsule())
                                    .foregroundStyle(selected ? Color.white : Theme.ink)
                            }
                            .buttonStyle(PressStyle())
                            .accessibilityAddTraits(selected ? .isSelected : [])
                        }
                    }
                }
                .card(padding: 20)
                .arrive(7)
            }
        } footer: {
            PillButton(title: "Continue", icon: "arrow.right", action: onNext)
                .disabled(profile.trainingDays.isEmpty)
        }
    }

    /// The times the day's messages arrive, for example "6:30 AM · 2:30 PM".
    private var times: String {
        let start = Day.start(of: Date())
        return profile.messageMinutes
            .compactMap { Day.calendar.date(byAdding: .minute, value: $0, to: start) }
            .map { $0.formatted(date: .omitted, time: .shortened) }
            .joined(separator: " · ")
    }

    /// How far through the day the message time is, as lit bars out of 48.
    private var dayFraction: Int {
        max(1, (profile.messageHour * 60 + profile.messageMinute) * 48 / 1440)
    }
}

// MARK: - 6 Account

struct AccountView: View {
    @Environment(AppState.self) private var app
    @Binding var profile: Profile
    let onBack: () -> Void
    let onNext: () -> Void

    @State private var signingIn = false
    /// Shown when signing in didn't work.
    @State private var problem: String?

    private var ready: Bool {
        !profile.firstName.trimmingCharacters(in: .whitespaces).isEmpty && profile.isAdult
    }

    var body: some View {
        StepScaffold(title: "Your account", subtitle: "Step 5 of 7", onBack: onBack) {
            VStack(spacing: 20) {
                BigHeading(title: "What should future you call you?",
                           detail: "Your first name is spoken at the start of each message.")

                VStack(alignment: .leading, spacing: 10) {
                    Text("First name").font(.fy(15, .semibold))
                    TextField("First name", text: $profile.firstName)
                        .font(.fy(22, .medium))
                        .textContentType(.givenName)
                        .submitLabel(.done)
                }
                .card(padding: 20)
                .arrive(3)

                CheckRow(text: "I am 18 or older.", isOn: $profile.isAdult)
                    .card(padding: 16)
                    .arrive(4)
            }
        } footer: {
            VStack(spacing: 10) {
                PillButton(title: signingIn ? "Signing in" : "Continue with Apple", icon: "apple.logo", expand: true) {
                    signingIn = true
                    problem = nil
                    Task {
                        do {
                            try await app.api.signInWithApple()
                            signingIn = false
                            onNext()
                        } catch {
                            // Closing the Apple sheet is not an error worth a message.
                            let reason = (error as? ServerError)?.plain ?? "Signing in didn't work. Try again."
                            withAnimation(Motion.select) { problem = reason.isEmpty ? nil : reason }
                            signingIn = false
                        }
                    }
                }
                .disabled(!ready || signingIn)

                if let problem {
                    Label(problem, systemImage: "exclamationmark.circle.fill")
                        .font(.fy(13, .medium))
                        .foregroundStyle(Theme.accentDeep)
                        .fixedSize(horizontal: false, vertical: true)
                        .transition(.opacity.combined(with: .offset(y: 8)))
                } else {
                    Text("One tap. No password to remember.")
                        .font(.fy(12))
                        .foregroundStyle(Theme.inkSoft)
                        .multilineTextAlignment(.center)
                }
            }
        }
    }
}
