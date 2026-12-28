import SwiftUI

// MARK: - 11 Notifications

struct NotificationsView: View {
    let profile: Profile
    let onNext: () -> Void

    @State private var asking = false

    var body: some View {
        StepScaffold(title: "Your alerts") {
            VStack(spacing: 22) {
                BigHeading(title: "Let future you reach you",
                           detail: "An alert when each message arrives, one at the time you set aside for your goal, and a reminder later in the day if you haven't heard your message.")

                VStack(alignment: .leading, spacing: 14) {
                    HStack(alignment: .firstTextBaseline) {
                        Text(profile.messageTimeText)
                            .font(.fy(60, .medium))
                            .tracking(-2.4)
                        Spacer()
                        Text("Every day").font(.fy(15)).foregroundStyle(Theme.inkSoft)
                    }
                    TickBars(values: TickBars.wave(48),
                             lit: max(1, (profile.messageHour * 60 + profile.messageMinute) * 48 / 1440), height: 30)
                }
                .accessibilityElement(children: .combine)
                .arrive(3)

                HStack(alignment: .top, spacing: 12) {
                    ZStack {
                        RoundedRectangle(cornerRadius: 10, style: .continuous).fill(Theme.ink)
                        Circle().strokeBorder(Theme.accent, lineWidth: 2.5).frame(width: 18, height: 18)
                    }
                    .frame(width: 40, height: 40)

                    VStack(alignment: .leading, spacing: 3) {
                        HStack {
                            Text("Morrow me").font(.fy(14, .semibold))
                            Spacer()
                            Text("now").font(.fy(12)).foregroundStyle(Theme.inkSoft)
                        }
                        Text(DailyAlert.messageLine(for: profile)).font(.fy(14))
                    }
                }
                .card(padding: 14, radius: 22)
                .accessibilityElement(children: .combine)
                .accessibilityLabel("Example alert: Your future self left you a message.")
                // The sample alert drops in last, the way a real one would.
                .arrive(9, .drop)
            }
        } footer: {
            VStack(spacing: 2) {
                PillButton(title: "Turn on my daily message", icon: "bell.fill") {
                    asking = true
                    Task {
                        _ = await DailyAlert.requestAndRefresh(profile: profile, heardToday: true, streak: 0)
                        asking = false
                        onNext()
                    }
                }
                .disabled(asking)
                TextLink(title: "Not now", action: onNext)
            }
        }
    }
}

// MARK: - 12 Paywall

/// The three plans. Shown after setup, and again whenever there is no active subscription.
struct PaywallView: View {
    @Environment(AppState.self) private var app
    @Environment(Store.self) private var store
    @Environment(\.openURL) private var openURL

    @State private var plan: Plan = .yearly
    @State private var notice: String?
    @State private var busy = false
    @State private var confirmDelete = false

    /// What the chosen plan brings. A line the plan leaves out stays on screen, marked, so the plans can be compared.
    private var benefits: [(icon: String, text: String, included: Bool)] {
        [
            ("sunrise.fill", plan.messagesPerDay == 1 ? "A new message each day, written for you" : "Up to 3 messages a day, written for you", true),
            ("heart.fill", plan.extrasPerDay > 0 ? "Extra messages on hard days" : "Extra messages on hard days: weekly plan only", plan.extrasPerDay > 0),
            ("flame.fill", "Streaks and a weekly recap", true)
        ]
    }

    private var headline: String {
        let profile = app.profile
        if profile.speaker.isSomeone { return "Hear from \(profile.speaker.title), every day" }
        return profile.voiceMode == .own ? "Wake up to your own voice, every day" : "Wake up to future you, every day"
    }

    var body: some View {
        StepScaffold(title: "Choose a plan", subtitle: "Morrow me Plus") {
            VStack(spacing: 20) {
                BigHeading(title: headline)

                VStack(alignment: .leading, spacing: 12) {
                    ForEach(benefits.indices, id: \.self) { index in
                        let benefit = benefits[index]
                        HStack(spacing: 12) {
                            Image(systemName: benefit.included ? benefit.icon : "minus")
                                .font(.system(size: 13, weight: .bold))
                                .foregroundStyle(benefit.included ? Theme.accentDeep : Theme.inkSoft)
                                .frame(width: 32, height: 32)
                                .background(benefit.included ? Theme.accentWash : Theme.surface, in: Circle())
                            Text(benefit.text).font(.fy(15, .medium))
                                .foregroundStyle(benefit.included ? Theme.ink : Theme.inkSoft)
                                .contentTransition(.opacity)
                        }
                        .arrive(2 + Double(index) * 0.9, .slide)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)

                VStack(spacing: 12) {
                    ForEach(Array(store.onSale.enumerated()), id: \.element) { index, option in
                        planRow(option, tag: option == .yearly && store.offersTrial ? "7 days free" : nil)
                            .arrive(5 + Double(index) * 0.7)
                    }
                }

                Text(terms)
                    .font(.fy(12))
                    .foregroundStyle(Theme.inkSoft)
                    .multilineTextAlignment(.center)
                    .fixedSize(horizontal: false, vertical: true)
                    .contentTransition(.opacity)
                    .arrive(7, .fade)

                if let notice {
                    Text(notice).font(.fy(13, .medium)).foregroundStyle(Theme.accentDeep)
                        .multilineTextAlignment(.center)
                        .fixedSize(horizontal: false, vertical: true)
                        .transition(.opacity.combined(with: .offset(y: 8)))
                }
            }
            .animation(Motion.select, value: plan)
            .animation(Motion.select, value: notice)
        } footer: {
            VStack(spacing: 0) {
                PillButton(title: buttonTitle, icon: "arrow.right") { buy() }
                    .disabled(busy)
                HStack(spacing: 0) {
                    TextLink(title: "Restore") { restore() }
                    TextLink(title: "Terms") { openURL(Links.terms) }
                    TextLink(title: "Privacy") { openURL(Links.privacy) }
                    TextLink(title: "Delete account") { confirmDelete = true }
                }
                .disabled(busy)
            }
        }
        .task { await store.loadProducts() }
        .confirmationDialog("Delete your account?", isPresented: $confirmDelete, titleVisibility: .visible) {
            Button("Delete account and all data", role: .destructive) {
                busy = true
                Task {
                    if await !app.deleteAccount() {
                        notice = "Your account couldn't be deleted just now. Nothing was removed. Try again in a moment."
                    }
                    busy = false
                }
            }
        } message: {
            Text("This removes your voice, your messages and your progress. It can't be undone.")
        }
    }

    private var buttonTitle: String {
        if busy { return "One moment" }
        if plan == .yearly {
            return store.offersTrial ? "Start my 7 free days" : "Subscribe for \(store.price(.yearly)) a year"
        }
        return "Subscribe for \(store.price(plan)) a \(plan.period)"
    }

    private var terms: String {
        if plan == .yearly {
            return store.offersTrial
                ? "Free for 7 days, then \(store.price(.yearly)) a year. Renews each year until you cancel. Cancel anytime in your Apple account."
                : "\(store.price(.yearly)) a year, charged today. Renews each year until you cancel. Cancel anytime in your Apple account."
        }
        return "\(store.price(plan)) a \(plan.period), charged today. Renews each \(plan.period) until you cancel. Cancel anytime in your Apple account."
    }

    private func buy() {
        busy = true
        notice = nil
        Task {
            do {
                // Backing out of Apple's sheet needs no message. RootView moves on once the plan is active.
                _ = try await store.purchase(plan)
            } catch Store.Failure.unavailable {
                notice = "The plans couldn't be loaded. Check your connection and try again."
            } catch {
                notice = "The purchase didn't go through. You were not charged. Try again."
            }
            busy = false
        }
    }

    private func restore() {
        busy = true
        notice = nil
        Task {
            if await !store.restore() {
                notice = "No active subscription was found for this Apple account."
            }
            busy = false
        }
    }

    private func detail(_ option: Plan) -> String {
        guard option == .yearly, let saving = store.yearlySaving else { return option.detail }
        return "\(option.detail) · Save \(saving)%"
    }

    private func planRow(_ option: Plan, tag: String?) -> some View {
        let selected = plan == option
        return Button {
            plan = option
            notice = nil
        } label: {
            HStack(spacing: 14) {
                ZStack {
                    Circle().strokeBorder(selected ? Theme.ink : Theme.inkSoft, lineWidth: 1.5)
                    if selected {
                        Circle().fill(Theme.ink).padding(5)
                            .transition(.scale(scale: 0.2).combined(with: .opacity))
                    }
                }
                .frame(width: 24, height: 24)

                VStack(alignment: .leading, spacing: 3) {
                    HStack(spacing: 8) {
                        Text(option.title).font(.fy(17, .semibold))
                        if let tag { TagPill(text: tag) }
                    }
                    Text(option.includes).font(.fy(13, .medium))
                    Text(detail(option)).font(.fy(12)).foregroundStyle(Theme.inkSoft)
                }
                Spacer()
                Text(store.price(option)).font(.fy(22, .medium)).tracking(-0.5)
                    .contentTransition(.opacity)
            }
            .padding(.horizontal, 20)
            .frame(height: 92)
            .background(Theme.card, in: RoundedRectangle(cornerRadius: 28, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 28, style: .continuous)
                .strokeBorder(selected ? Theme.ink : .clear, lineWidth: 1.5))
            .compositingGroup()
            .shadow(color: .black.opacity(0.05), radius: 12, y: 5)
            .scaleEffect(selected ? 1 : 0.98)
        }
        .buttonStyle(PressStyle())
        .sensoryFeedback(.selection, trigger: selected)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }
}
