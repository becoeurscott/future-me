import StoreKit
import SwiftUI

// MARK: - 17 Settings

struct SettingsView: View {
    @Environment(AppState.self) private var app
    @Environment(Store.self) private var store
    @Environment(\.openURL) private var openURL

    @State private var editing: ProfileRows.Editing?
    @State private var showMemory = false
    @State private var showVoiceSetup = false
    @State private var showSpeaker = false
    /// Said once after someone else was chosen.
    @State private var speakerNews: String?
    @State private var showPrivacy = false
    @State private var showSubscription = false
    @State private var confirmDeleteVoice = false
    @State private var confirmDeleteAccount = false
    @State private var working = false
    /// Shown when deleting the voice or the account didn't go through.
    @State private var failure: String?

    private var messageTime: Binding<Date> {
        Binding(
            get: { app.profile.messageTime },
            set: { newValue in app.update { $0.messageTime = newValue } }
        )
    }

    private var speakerLine: String {
        let speaker = app.profile.speaker
        return speaker.isSomeone ? "\(speaker.title), in \(speaker.voiceName ?? VoiceOption.ready[0].name)'s voice" : "Future you"
    }

    private var perDay: Binding<Int> {
        Binding(
            get: { app.profile.messagesPerDay },
            set: { newValue in app.update { $0.messagesPerDay = newValue } }
        )
    }

    /// The most messages a day the plan includes.
    private var perDayLimit: Int { store.activePlan?.messagesPerDay ?? 3 }

    var body: some View {
        VStack(spacing: 0) {
            ScreenHeader(title: "Settings", subtitle: app.displayName.isEmpty ? nil : app.displayName) {
                Avatar(name: app.displayName)
            } trailing: {
                HeaderSpacer()
            }

            ScrollView {
                VStack(spacing: 14) {
                    group("Daily message", 1) {
                        HStack(spacing: 14) {
                            IconDot(icon: "alarm.fill", tint: Theme.amber, size: 40)
                            Text("Message time").font(.fy(15, .semibold))
                            Spacer()
                            DatePicker("Message time", selection: messageTime, displayedComponents: .hourAndMinute)
                                .labelsHidden()
                        }
                        .frame(minHeight: 48)
                        divider
                        HStack(spacing: 14) {
                            IconDot(icon: "bell.badge.fill", tint: Theme.rose, size: 40)
                            VStack(alignment: .leading, spacing: 2) {
                                Text("Messages a day").font(.fy(15, .semibold))
                                if perDayLimit < 3 {
                                    Text("The weekly plan brings up to 3").font(.fy(12)).foregroundStyle(Theme.inkSoft)
                                }
                            }
                            Spacer()
                            if perDayLimit > 1 {
                                Picker("Messages a day", selection: perDay) {
                                    ForEach(1...perDayLimit, id: \.self) { Text("\($0)").tag($0) }
                                }
                                .pickerStyle(.segmented)
                                .frame(width: 132)
                            } else {
                                Text("1").font(.fy(15, .semibold)).foregroundStyle(Theme.inkSoft)
                                    .accessibilityLabel("One message a day")
                            }
                        }
                        .frame(minHeight: 48)
                    }

                    group("About you", 1.8) {
                        row("target", Theme.blue, "Goal", app.profile.goalTitle) { editing = .goal }
                        divider
                        row("calendar", Theme.green, "Days and time", app.profile.scheduleText) { editing = .schedule }
                        divider
                        row("person.text.rectangle.fill", Theme.accent, "What I know about you", "Read it, change it or remove it") {
                            showMemory = true
                        }
                    }

                    group("Voice", 2.5) {
                        row("heart.fill", Theme.rose, "Who speaks to you", speakerLine) { showSpeaker = true }
                        if !app.profile.speaker.isSomeone {
                            divider
                            row("mic.fill", Theme.green,
                                app.profile.voiceMode == .own ? "Re-record voice" : "Record my voice",
                                app.profile.voiceMode == .own ? "Using your voice"
                                    : (app.profile.speaker.voiceName.map { "Using \($0)" } ?? "Using \(VoiceOption.ready[0].name)")) {
                                showVoiceSetup = true
                            }
                        }
                        if app.profile.hasOwnVoice {
                            divider
                            row("trash.fill", Theme.rose, "Delete voice", "Removes your voice copy") {
                                confirmDeleteVoice = true
                            }
                        }
                    }

                    group("Account", 4) {
                        row("creditcard.fill", Theme.ink, "Subscription", store.summary) {
                            showSubscription = true
                        }
                        divider
                        row("hand.raised.fill", Theme.blue, "Privacy", "What we store and who sees it") {
                            showPrivacy = true
                        }
                        divider
                        row("doc.text.fill", Theme.inkSoft, "Terms of use", "The rules for using Morrow me") {
                            openURL(Links.terms)
                        }
                        divider
                        row("questionmark.circle.fill", Theme.amber, "Help", "Questions and contact") {
                            openURL(Links.support)
                        }
                        divider
                        row("person.crop.circle.badge.xmark", Theme.rose, "Delete account", "Removes your voice and all data") {
                            confirmDeleteAccount = true
                        }
                    }
                }
                .padding(.horizontal, 20)
                .padding(.top, 18)
                .padding(.bottom, 24)
                .disabled(working)
            }
        }
        .sheet(item: $editing) { item in
            EditSheet(editing: item, profile: Binding(get: { app.profile }, set: { now in app.update { $0 = now } }))
        }
        .sheet(isPresented: $showMemory) { MemorySheet() }
        .sheet(isPresented: $showPrivacy) { PrivacySheet() }
        .fullScreenCover(isPresented: $showVoiceSetup) { VoiceSetupCover() }
        .fullScreenCover(isPresented: $showSpeaker) {
            ChangeSpeakerView(profile: app.profile) { speaker in
                Task {
                    working = true
                    let today = await app.changeSpeaker(to: speaker)
                    working = false
                    let who = speaker.isSomeone ? speaker.title : "Future you"
                    speakerNews = today ? "\(who) has written today's message again. It's waiting on Home." : "\(who) speaks from your next message."
                }
            }
        }
        .alert("Saved", isPresented: Binding(get: { speakerNews != nil }, set: { if !$0 { speakerNews = nil } })) {
            Button("OK") {}
        } message: {
            Text(speakerNews ?? "")
        }
        // Apple's own sheet for changing or cancelling the plan.
        .manageSubscriptionsSheet(isPresented: $showSubscription)
        .confirmationDialog("Delete your voice?", isPresented: $confirmDeleteVoice, titleVisibility: .visible) {
            Button("Delete voice", role: .destructive) {
                working = true
                Task {
                    if await !app.deleteVoice() {
                        failure = "Your voice couldn't be deleted just now. Nothing was changed. Try again in a moment."
                    }
                    working = false
                }
            }
        } message: {
            Text("Your voice copy is removed from our voice partner and our records. Messages will use \(app.profile.speaker.voiceName ?? VoiceOption.ready[0].name)'s voice until you record again.")
        }
        .confirmationDialog("Delete your account?", isPresented: $confirmDeleteAccount, titleVisibility: .visible) {
            Button("Delete account and all data", role: .destructive) {
                working = true
                Task {
                    if await !app.deleteAccount() {
                        failure = "Your account couldn't be deleted just now. Nothing was removed. Try again in a moment."
                        working = false
                    }
                }
            }
        } message: {
            Text("This removes your voice, your messages and your progress. It can't be undone. Your subscription is cancelled separately in your Apple account.")
        }
        .alert("That didn't work", isPresented: Binding(get: { failure != nil }, set: { if !$0 { failure = nil } })) {
            Button("OK", role: .cancel) {}
        } message: {
            Text(failure ?? "")
        }
    }

    private var divider: some View {
        Rectangle().fill(Theme.hairline).frame(height: 1).padding(.leading, 54)
    }

    /// A titled card of rows. `order` is when it arrives on screen.
    private func group<Content: View>(_ title: String, _ order: Double,
                                      @ViewBuilder content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(title).font(.fy(13, .semibold)).foregroundStyle(Theme.inkSoft).padding(.leading, 6)
                .arrive(order, .fade)
            VStack(spacing: 8) { content() }
                .card(padding: 14, radius: 28)
                .arrive(order + 0.5)
        }
    }

    private func row(_ icon: String, _ tint: Color, _ title: String, _ detail: String,
                     action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: 14) {
                IconDot(icon: icon, tint: tint, size: 40)
                VStack(alignment: .leading, spacing: 2) {
                    Text(title).font(.fy(15, .semibold))
                    Text(detail).font(.fy(13)).foregroundStyle(Theme.inkSoft).lineLimit(1)
                }
                Spacer(minLength: 4)
                Image(systemName: "chevron.right").font(.system(size: 13, weight: .semibold))
                    .foregroundStyle(Theme.inkSoft)
            }
            .frame(minHeight: 48)
            .contentShape(Rectangle())
        }
        .buttonStyle(PressStyle())
    }
}

private struct PrivacySheet: View {
    @Environment(\.dismiss) private var dismiss

    private let items = [
        ("Your voice", "If you record it, your voice is sent to ElevenLabs to create a voice copy. The recording is deleted once the copy works. The copy only ever speaks messages we write."),
        ("Your answers", "What you tell us in setup, how you say you're doing each day, your check-ins, when you listen and what you think of your messages are kept on our server. They are sent to an AI writing service so each message can be written for you and checked before you hear it."),
        ("What your days show", "From your check-ins, moods, listening and feedback we work out what helps you, so the way we talk can change with you. You can read it in Settings and have it forgotten."),
        ("People you love", "If you choose someone to hear from, what you write about them is only used for your messages. Their real voice is never copied."),
        ("Your faith and other private things", "We only know them if you tell us, and every such question can be skipped. We never guess them, and nothing about faith is used unless you say yes to it."),
        ("Your purchases", "Apple handles payment. We never see your card, and the app asks Apple whether your subscription is active."),
        ("No tracking", "The app has no ads and no analytics, and nothing is shared for advertising."),
        ("Your control", "Read, change or remove anything we know about you in Settings, under What I know about you. Delete your voice or your whole account at any time. Deleting your account deletes your voice too.")
    ]

    var body: some View {
        VStack(spacing: 0) {
            ScreenHeader(title: "Privacy", subtitle: "What we store and who sees it") {
                HeaderSpacer()
            } trailing: {
                CircleButton(icon: "xmark", label: "Close") { dismiss() }
            }
            .padding(.top, 10)

            ScrollView {
                VStack(spacing: 12) {
                    ForEach(items.indices, id: \.self) { index in
                        let item = items[index]
                        VStack(alignment: .leading, spacing: 6) {
                            Text(item.0).font(.fy(15, .semibold))
                            Text(item.1).font(.fy(14)).foregroundStyle(Theme.inkSoft)
                                .fixedSize(horizontal: false, vertical: true)
                        }
                        .card(padding: 18)
                        .arrive(1 + Double(index))
                    }
                }
                .padding(20)
            }
        }
        .background(Theme.bg.ignoresSafeArea())
        .foregroundStyle(Theme.ink)
    }
}

/// Consent, recording and cloning again, opened from Settings.
private struct VoiceSetupCover: View {
    enum Step { case consent, record, cloning }

    @Environment(AppState.self) private var app
    @Environment(\.dismiss) private var dismiss
    @State private var step: Step = .consent
    @State private var problem: String?

    var body: some View {
        ZStack {
            Theme.bg.ignoresSafeArea()
            switch step {
            case .consent:
                ConsentView(subtitle: "Step 1 of 2", onBack: { dismiss() },
                            onAgree: { step = .record }, onStandard: { dismiss() })
            case .record:
                TalkView(subtitle: "Step 2 of 2", onBack: { step = .consent }) { file in
                    step = .cloning
                    Task {
                        let made = await OwnVoice.make(from: file, api: app.api)
                        app.use(made)
                        if let trouble = made.problem {
                            problem = trouble
                        } else {
                            dismiss()
                        }
                    }
                }
            case .cloning:
                VStack(spacing: 18) {
                    ZStack {
                        OrbitRings(progress: 1, spinning: true).frame(width: 220, height: 220)
                            .arrive(0, .fade)
                        Orb().frame(width: 108, height: 108)
                            .arrive(1, .pop)
                    }
                    if let problem {
                        Text(problem)
                            .font(.fy(15, .medium))
                            .multilineTextAlignment(.center)
                            .padding(.horizontal, 28)
                            .arrive(0)
                        PillButton(title: "Close") { dismiss() }
                            .arrive(1, .lift)
                    } else {
                        Text("Creating your voice").font(.fy(18, .medium))
                            .arrive(2)
                        Text("This takes a few seconds.").font(.fy(14)).foregroundStyle(Theme.inkSoft)
                            .arrive(3, .fade)
                    }
                }
                .transition(.opacity)
            }
        }
        .foregroundStyle(Theme.ink)
        .animation(.easeOut(duration: 0.3), value: step)
        .animation(Motion.arrive, value: problem)
    }
}

// MARK: - Support

/// Shown instead of a motivation message when someone writes about self-harm or not eating.
struct SupportView: View {
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL

    var body: some View {
        VStack(spacing: 0) {
            ScreenHeader(title: "You matter more than any goal") {
                HeaderSpacer()
            } trailing: {
                CircleButton(icon: "xmark", label: "Close") { dismiss() }
            }

            ScrollView {
                VStack(spacing: 14) {
                    BigHeading(title: "Let's pause here",
                               detail: "What you wrote sounds heavy. A motivation message isn't the right thing for this. Talking to a person is.")

                    resource("phone.fill", Theme.green, "Call or text 988",
                             "Suicide and Crisis Lifeline in the US. Free, any time.", "tel:988")
                        .arrive(3, .slide)
                    resource("cross.case.fill", Theme.rose, "Call 112",
                             "Emergency services across Europe.", "tel:112")
                        .arrive(4, .slide)
                    resource("globe", Theme.blue, "Find a helpline near you",
                             "findahelpline.com lists free support lines by country, including for eating concerns.",
                             "https://findahelpline.com")
                        .arrive(5, .slide)

                    Text("If you are in immediate danger, call your local emergency number now.")
                        .font(.fy(13)).foregroundStyle(Theme.inkSoft)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(.top, 4)
                        .arrive(6, .fade)
                }
                .padding(.horizontal, 20)
                .padding(.top, 22)
                .padding(.bottom, 24)
            }

            PillButton(title: "Back to the app", kind: .light) { dismiss() }
                .padding(.bottom, 12)
                .arrive(7, .lift)
        }
        .background(Theme.bg.ignoresSafeArea())
        .foregroundStyle(Theme.ink)
    }

    private func resource(_ icon: String, _ tint: Color, _ title: String, _ detail: String, _ link: String) -> some View {
        Button {
            if let url = URL(string: link) { openURL(url) }
        } label: {
            HStack(spacing: 14) {
                IconDot(icon: icon, tint: tint)
                VStack(alignment: .leading, spacing: 3) {
                    Text(title).font(.fy(16, .semibold))
                    Text(detail).font(.fy(13)).foregroundStyle(Theme.inkSoft)
                        .multilineTextAlignment(.leading)
                        .fixedSize(horizontal: false, vertical: true)
                }
                Spacer(minLength: 4)
            }
            .padding(12)
            .frame(maxWidth: .infinity)
            .background(Theme.card, in: RoundedRectangle(cornerRadius: 28, style: .continuous))
            .compositingGroup()
            .shadow(color: .black.opacity(0.05), radius: 12, y: 5)
        }
        .buttonStyle(PressStyle())
    }
}
