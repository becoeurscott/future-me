import SwiftUI

// MARK: - 11 Notifications

struct NotificationsView: View {
    let profile: Profile
    let onNext: () -> Void

    @State private var asking = false

    var body: some View {
        StepScaffold(title: "Morning message", subtitle: "One alert a day") {
            VStack(spacing: 22) {
                BigHeading(title: "Let future you reach you",
                           detail: "An alert when each message arrives, and a reminder later in the day if you haven't heard it yet.")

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
                            Text("Future You").font(.fy(14, .semibold))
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

struct PaywallView: View {
    let headline: String
    let onSubscribe: (Plan) -> Void

    @State private var plan: Plan = .yearly
    @State private var notice: String?

    private let benefits = [
        ("sunrise.fill", "A new message each morning"),
        ("heart.fill", "Extra support on hard days"),
        ("flame.fill", "Streaks and a weekly recap")
    ]

    var body: some View {
        StepScaffold(title: "Choose a plan", subtitle: "Future You Plus") {
            VStack(spacing: 20) {
                BigHeading(title: headline)

                VStack(alignment: .leading, spacing: 12) {
                    ForEach(benefits.indices, id: \.self) { index in
                        let benefit = benefits[index]
                        HStack(spacing: 12) {
                            Image(systemName: benefit.0)
                                .font(.system(size: 13, weight: .bold))
                                .foregroundStyle(Theme.accentDeep)
                                .frame(width: 32, height: 32)
                                .background(Theme.accentWash, in: Circle())
                            Text(benefit.1).font(.fy(15, .medium))
                        }
                        .arrive(2 + Double(index) * 0.9, .slide)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)

                VStack(spacing: 12) {
                    planRow(.yearly, tag: "7 days free").arrive(5)
                    planRow(.weekly, tag: nil).arrive(6)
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
                        .transition(.opacity.combined(with: .offset(y: 8)))
                }
            }
            .animation(Motion.select, value: plan)
            .animation(Motion.select, value: notice)
        } footer: {
            VStack(spacing: 0) {
                PillButton(title: plan == .yearly ? "Start my 7 free days" : "Subscribe for $4.99 a week",
                           icon: "arrow.right") {
                    onSubscribe(plan)
                }
                HStack(spacing: 4) {
                    TextLink(title: "Restore") { notice = "No earlier purchase was found for this Apple account." }
                    TextLink(title: "Terms") { notice = "Terms of use open here once the website is live." }
                    TextLink(title: "Privacy") { notice = "The privacy policy opens here once the website is live." }
                }
            }
        }
    }

    private var terms: String {
        plan == .yearly
            ? "Free for 7 days, then $29.99 a year. Renews each year until you cancel. Cancel anytime in your Apple account."
            : "$4.99 a week, charged today. Renews each week until you cancel. Cancel anytime in your Apple account."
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
                    Text(option.detail).font(.fy(13)).foregroundStyle(Theme.inkSoft)
                }
                Spacer()
                Text(option.price).font(.fy(22, .medium)).tracking(-0.5)
            }
            .padding(.horizontal, 20)
            .frame(height: 84)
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
