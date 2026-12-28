import SwiftUI

/// First-time setup. The questions depend on the answers before them (see Questions.swift), so two
/// people rarely take the same path. It ends with the user hearing their first message. The plans
/// come next, shown by RootView until a subscription is active.
struct OnboardingFlow: View {
    enum Step: Hashable {
        case welcome, goal, account, speaker, describe, schedule, summary
        case question(String)
        case followUp(Int)
        /// The AI is reading the answer to this question.
        case listening(String)
        case consent, talk, voice, building, firstMessage, notifications

        /// How the step is saved, so setup can go on where it stopped.
        var key: String {
            switch self {
            case .question(let id), .listening(let id): "question:\(id)"
            case .followUp(let index): "followUp:\(index)"
            default: "\(self)"
            }
        }
    }

    @Environment(AppState.self) private var app
    @State private var step: Step = .welcome
    @State private var draft = Profile()
    /// The words each follow-up was asked about, so the same words are never sent twice.
    @State private var askedAbout: [String: String] = [:]
    @State private var asking: Task<Void, Never>?
    @State private var recording: URL?
    @State private var firstMessage: DailyMessage?
    @State private var buildNote: String?
    @State private var buildID = UUID()
    @State private var showSupport = false
    @State private var started = false

    var body: some View {
        screen
            .id(step)
            .environment(\.setupProgress, progress)
            // The old screen fades back; the new one's components arrive one by one (see Motion.swift).
            .transition(.asymmetric(insertion: .opacity, removal: .opacity.combined(with: .scale(scale: 0.97))))
            .onAppear(perform: begin)
            // Every answer is saved as it is given: closing the app loses nothing.
            .onChange(of: draft) { save() }
            .onChange(of: step) {
                save()
                report()
            }
            .fullScreenCover(isPresented: $showSupport) { SupportView() }
    }

    @ViewBuilder
    private var screen: some View {
        switch step {
        case .welcome:
            WelcomeView { next() }
        case .question(let id):
            if let question = Catalogue.current.question(id) {
                QuestionView(question: question, answer: $draft[answer: id], onBack: back) {
                    if question.followUp { ask(question) } else { next() }
                }
            }
        case .listening:
            ListeningView()
        case .followUp(let index):
            if draft.followUps.indices.contains(index) {
                FollowUpView(item: $draft.followUps[index], onBack: back, onNext: next)
            }
        case .goal:
            GoalView(profile: $draft, onBack: back, onNext: next)
        case .account:
            AccountView(profile: $draft, onBack: back, onNext: next)
        case .speaker:
            SpeakerView(profile: $draft, onBack: back, onNext: next)
        case .describe:
            // Someone else: described by the user, spoken in a voice they pick.
            DescribeView(profile: $draft, onBack: back, onNext: next)
        case .schedule:
            ScheduleView(profile: $draft, onBack: back, onNext: next)
        case .summary:
            SummaryView(profile: $draft, onBack: back) { go(draft.speaker.isSomeone ? .voice : .consent) }
        case .consent:
            // Future me: the user's own voice, from a live recording.
            ConsentView(
                subtitle: "Nearly there",
                onBack: { go(.summary) },
                onAgree: {
                    draft.consentedAt = Date()
                    draft.voiceMode = .own
                    go(.talk)
                },
                onStandard: { go(.voice) }
            )
        case .talk:
            TalkView(subtitle: "Nearly there", onBack: { go(.consent) }) { file in
                dropClone()
                recording = file
                rebuild()
            }
        case .voice:
            VoicePickView(profile: $draft, onBack: { go(draft.speaker.isSomeone ? .summary : .consent) }) {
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
                SavedSetup.clear()
                app.completeOnboarding(profile: draft, firstMessage: firstMessage)
            }
        }
    }

    // MARK: The path

    /// Every step up to the summary, for the answers given so far.
    static func path(for draft: Profile) -> [Step] {
        var path: [Step] = [.welcome]
        for question in Catalogue.current.path(for: draft) {
            guard question.kind == .screen else {
                path.append(.question(question.id))
                if question.followUp { path += draft.followUps.indices.map(Step.followUp) }
                continue
            }
            switch question.id {
            case "goal": path.append(.goal)
            case "account": path.append(.account)
            case "speaker": path += draft.speaker.isSomeone ? [.speaker, .describe] : [.speaker]
            case "schedule": path.append(.schedule)
            case "summary": path.append(.summary)
            default: break
            }
        }
        return path
    }

    private var place: Int? {
        var now = step
        if case .listening(let id) = step { now = .question(id) }
        return Self.path(for: draft).firstIndex(of: now)
    }

    /// Nil before the first question and after the summary.
    private var progress: Double? {
        guard let place, place > 0 else { return nil }
        return Double(place) / Double(Self.path(for: draft).count - 1)
    }

    private func next() {
        let path = Self.path(for: draft)
        guard let place, place + 1 < path.count else { return }
        go(path[place + 1])
    }

    private func back() {
        guard let place, place > 0 else { return }
        go(Self.path(for: draft)[place - 1])
    }

    private func go(_ next: Step) {
        app.player.stop()
        withAnimation(.easeOut(duration: 0.3)) { step = next }
    }

    /// Lets the AI ask a question or two back. Setup goes on without it if there is nothing to ask or it can't be reached.
    private func ask(_ question: Question) {
        let words = draft[answer: question.id].typed
        guard words != askedAbout[question.id] else { return next() }
        draft.followUps = []
        guard words.count >= 12 else { return next() }
        go(.listening(question.id))
        asking?.cancel()
        asking = Task {
            var needsSupport = false
            do {
                draft.followUps = try await app.api.followUps(to: question, text: words, profile: draft)
                askedAbout[question.id] = words
            } catch ServerError.refused(_, let code, _) {
                needsSupport = code == "support"
            } catch {}
            guard !Task.isCancelled, step == .listening(question.id) else { return }
            if needsSupport {
                go(.question(question.id))
                showSupport = true
            } else {
                next()
            }
        }
    }

    // MARK: Going on where it stopped

    private struct SavedSetup: Codable {
        var draft: Profile
        var step: String
        var askedAbout: [String: String]

        static func load() -> SavedSetup? {
            UserDefaults.standard.data(forKey: AppState.setupKey).flatMap { try? JSONDecoder().decode(SavedSetup.self, from: $0) }
        }

        static func clear() { UserDefaults.standard.removeObject(forKey: AppState.setupKey) }
    }

    private func save() {
        guard started, step != .welcome else { return }
        let saved = SavedSetup(draft: draft, step: step.key, askedAbout: askedAbout)
        if let data = try? JSONEncoder().encode(saved) { UserDefaults.standard.set(data, forKey: AppState.setupKey) }
    }

    /// Tells the server which setup screens have been opened, so we can see where setup is hard to finish.
    /// Only the screens are sent, never an answer.
    private func report() {
        guard started else { return }
        let path = Self.path(for: draft)
        // The screens after the summary are not on the path: everything before them has been seen.
        var seen = Array(path.prefix((place ?? path.count - 1) + 1))
        if place == nil { seen.append(step) }
        let keys = seen.compactMap { step -> String? in
            if case .followUp = step { return nil }
            return step.key
        }
        Task { [api = app.api] in await api.reportSetup(steps: keys) }
    }

    private func begin() {
        guard !started else { return }
        if let saved = SavedSetup.load() {
            draft = saved.draft
            askedAbout = saved.askedAbout
            // A recording is not kept between launches, so anything after the summary starts again from there.
            step = Self.path(for: draft).first { $0.key == saved.step } ?? .summary
        }
        started = true
        applyDebugStep()
    }

    /// Removes a voice copy made earlier in setup, when the user records again or picks another voice.
    private func dropClone() {
        guard let id = draft.clonedVoiceID else { return }
        draft.clonedVoiceID = nil
        Task { try? await ElevenLabsVoice.configured?.remove(voiceID: id) }
    }

    private func rebuild() {
        buildID = UUID()
        go(.building)
    }

    private func applyDebugStep() {
        #if DEBUG
        // Jump straight to one setup screen: launch with `-step schedule`, or `-step question:need` for one question.
        // `-areas faith,money` picks what matters, `-goal readBible` picks the goal.
        let flags = UserDefaults.standard
        guard let name = flags.string(forKey: "step") else { return }
        draft = Profile()
        draft[answer: "priorities"] = Answer(choices: (flags.string(forKey: "areas") ?? "work").split(separator: ",").map(String.init))
        draft.goal = flags.string(forKey: "goal") ?? "project"
        draft.firstName = "Sam"
        draft.why = "I want my evenings back\nI want to show my kids it can be done\nI want to stop asking for permission"
        draft.isAdult = true
        if name == "describe" || name == "voice" { draft.speaker = Speaker(kind: .someone, name: "Dad") }
        let late: [Step] = [.consent, .talk, .voice, .building, .firstMessage, .notifications]
        if name.hasPrefix("question:"), Catalogue.current.question(String(name.dropFirst(9))) != nil {
            step = .question(String(name.dropFirst(9)))
        } else if let target = (Self.path(for: draft) + late).first(where: { $0.key == name }) {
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

    @Environment(\.setupProgress) private var progress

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

            if let progress {
                SetupProgressBar(value: progress).padding(.horizontal, 24).padding(.top, 8)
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
        ("01", "A message that knows you",
         "Tell me what you're going through. Each message is written for your life, not for everyone."),
        ("02", "Spoken in your own voice",
         "Read a few lines aloud once. After that, your messages sound like you."),
        ("03", "Shaped by your week",
         "Tell me how you're really doing. Your next message follows what actually happened.")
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

// MARK: - 5 Schedule

struct ScheduleView: View {
    @Binding var profile: Profile
    let onBack: () -> Void
    let onNext: () -> Void

    var body: some View {
        StepScaffold(title: "Your time", onBack: onBack) {
            ScheduleFields(profile: $profile)
        } footer: {
            PillButton(title: "Continue", icon: "arrow.right", action: onNext)
                .disabled(profile.trainingDays.isEmpty)
        }
    }
}

/// The days and time for the goal, then when messages arrive. Used in setup and in Settings.
struct ScheduleFields: View {
    @Binding var profile: Profile
    @Environment(Store.self) private var store: Store?

    var body: some View {
            VStack(spacing: 22) {
                BigHeading(title: profile.scheduleTitle,
                           detail: "Pick your days and the time you'll give to it. On the other days, your message asks nothing of you.")

                VStack(alignment: .leading, spacing: 18) {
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
                    HStack {
                        VStack(alignment: .leading, spacing: 2) {
                            Text("What time?").font(.fy(15, .semibold))
                            Text(profile.trainingDays.count == 1 ? "1 day a week" : "\(profile.trainingDays.count) days a week")
                                .font(.fy(13)).foregroundStyle(Theme.inkSoft)
                                .contentTransition(.numericText())
                                .animation(Motion.select, value: profile.trainingDays.count)
                        }
                        Spacer()
                        DatePicker("Time for your goal", selection: $profile.activityTime, displayedComponents: .hourAndMinute)
                            .labelsHidden()
                    }
                    .card(padding: 20)
                    .arrive(5)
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
                        Text("Every day").font(.fy(14)).foregroundStyle(Theme.inkSoft)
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
                            // Someone on the yearly or monthly plan has one a day.
                            .disabled(count > (store?.activePlan?.messagesPerDay ?? 3))
                            .opacity(count > (store?.activePlan?.messagesPerDay ?? 3) ? 0.4 : 1)
                        }
                    }
                    Text("Twice and 3 times a day come with the weekly plan. The yearly and monthly plans bring one message a day.")
                        .font(.fy(12)).foregroundStyle(Theme.inkSoft)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .card(padding: 20)
                .arrive(7)
            }
            // The time on screen counts as chosen, even when it is left as it is.
            .onAppear { if profile.activityHour == nil { profile.activityTime = profile.activityTime } }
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
        StepScaffold(title: "Your name", onBack: onBack) {
            VStack(spacing: 20) {
                BigHeading(title: "What should I call you?",
                           detail: "Your first name is spoken at the start of each message. Signing in keeps your answers safe.")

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
