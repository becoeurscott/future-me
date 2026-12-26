import SwiftUI

// MARK: - 15 History

struct HistoryView: View {
    @Environment(AppState.self) private var app
    @State private var favouritesOnly = false
    @State private var open: DailyMessage?
    /// True once the first rows have arrived, so rows scrolled into view later don't wait their turn.
    @State private var settled = false

    private var items: [DailyMessage] {
        app.history.filter { !favouritesOnly || $0.favourite }
    }

    var body: some View {
        VStack(spacing: 0) {
            ScreenHeader(title: "History", subtitle: "Every message so far") {
                Avatar(name: app.displayName)
            } trailing: {
                HeaderSpacer()
            }

            HStack(spacing: 8) {
                filter("All", selected: !favouritesOnly) { favouritesOnly = false }
                filter("Favourites", selected: favouritesOnly) { favouritesOnly = true }
                Spacer()
                Text("\(items.count)").font(.fy(13)).foregroundStyle(Theme.inkSoft).monospacedDigit()
                    .contentTransition(.numericText(value: Double(items.count)))
            }
            .padding(.horizontal, 20)
            .padding(.top, 14)
            .arrive(1.5, .fade)

            ScrollView {
                LazyVStack(spacing: 12) {
                    if items.isEmpty {
                        VStack(alignment: .leading, spacing: 8) {
                            Text(favouritesOnly ? "No favourites yet" : "No messages yet").font(.fy(18, .medium))
                            Text(favouritesOnly
                                 ? "Tap the heart on a message you want to keep close."
                                 : "Your first message will appear here once you've heard it.")
                                .font(.fy(14)).foregroundStyle(Theme.inkSoft)
                        }
                        .card(padding: 22)
                        .arrive(2)
                        .transition(.opacity)
                    }
                    ForEach(Array(items.enumerated()), id: \.element.id) { index, message in
                        row(message)
                            .arrive(settled ? 0 : 2 + Double(min(index, 8)), .slide)
                            .transition(.opacity.combined(with: .scale(scale: 0.94)))
                    }
                }
                .padding(.horizontal, 20)
                .padding(.top, 14)
                .padding(.bottom, 24)
                // Rows slide closed and open when the filter changes or a favourite is removed.
                .animation(Motion.select, value: items.map(\.id))
            }
        }
        .task {
            try? await Task.sleep(nanoseconds: 800_000_000)
            settled = true
        }
        .sheet(item: $open) { MessageSheet(messageID: $0.id) }
    }

    private func filter(_ title: String, selected: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(title)
                .font(.fy(14, .semibold))
                .foregroundStyle(selected ? Color.white : Theme.ink)
                .padding(.horizontal, 18)
                .frame(height: 44)
                .background(selected ? Theme.ink : Theme.card, in: Capsule())
                .softShadow()
                .animation(Motion.select, value: selected)
        }
        .buttonStyle(PressStyle())
        .sensoryFeedback(.selection, trigger: selected)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }

    private func row(_ message: DailyMessage) -> some View {
        HStack(spacing: 4) {
            Button {
                open = message
            } label: {
                HStack(spacing: 14) {
                    IconDot(icon: message.situation.icon, tint: message.situation.tint)
                    VStack(alignment: .leading, spacing: 3) {
                        Text(message.situation.title).font(.fy(15, .semibold)).lineLimit(1)
                        Text("\(dateText(message.date)) · \(clock(message.seconds))")
                            .font(.fy(13)).foregroundStyle(Theme.inkSoft)
                    }
                    Spacer(minLength: 4)
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(PressStyle())

            Button {
                app.toggleFavourite(message.id)
            } label: {
                Image(systemName: message.favourite ? "heart.fill" : "heart")
                    .font(.system(size: 17, weight: .medium))
                    // The heart fills and bounces when a message is kept.
                    .contentTransition(.symbolEffect(.replace))
                    .symbolEffect(.bounce, options: .nonRepeating, value: message.favourite)
                    .foregroundStyle(message.favourite ? Theme.rose : Theme.inkSoft)
                    .frame(width: 44, height: 44)
                    .background(message.favourite ? Theme.rose.opacity(0.1) : Theme.surface, in: Circle())
                    .animation(Motion.pop, value: message.favourite)
            }
            .buttonStyle(PressStyle())
            .sensoryFeedback(.selection, trigger: message.favourite)
            .accessibilityLabel(message.favourite ? "Remove from favourites" : "Add to favourites")
        }
        .padding(10)
        .background(Theme.card, in: Capsule())
        .compositingGroup()
            .shadow(color: .black.opacity(0.05), radius: 12, y: 5)
    }

    private func dateText(_ date: Date) -> String {
        if Day.same(date, Date()) { return "Today" }
        if Day.same(date, Day.daysAgo(1)) { return "Yesterday" }
        return date.formatted(.dateTime.weekday(.abbreviated).month(.abbreviated).day())
    }
}

/// Plays one saved message with captions.
struct MessageSheet: View {
    @Environment(AppState.self) private var app
    @Environment(\.dismiss) private var dismiss
    let messageID: UUID
    var recap: DailyMessage?

    private var message: DailyMessage? {
        recap ?? app.history.first { $0.id == messageID }
    }

    var body: some View {
        VStack(spacing: 0) {
            ScreenHeader(title: message?.situation.title ?? "Message",
                         subtitle: message?.date.formatted(.dateTime.weekday(.wide).month(.wide).day())) {
                if let message, recap == nil {
                    CircleButton(icon: message.favourite ? "heart.fill" : "heart",
                                 label: message.favourite ? "Remove from favourites" : "Add to favourites") {
                        app.toggleFavourite(message.id)
                    }
                } else {
                    HeaderSpacer()
                }
            } trailing: {
                CircleButton(icon: "xmark", label: "Close") { dismiss() }
            }
            .padding(.top, 10)

            if let message {
                ScrollView {
                    VStack(spacing: 18) {
                        MessageAura(id: message.id, text: message.script, size: 236, situation: message.situation)
                        CaptionText(text: message.script)
                            .card(padding: 22)
                            .arrive(2)
                        if recap == nil, message.listened {
                            FeedbackRow(message: message).card(padding: 20).arrive(3)
                        }
                        AILabel(line: app.profile.voiceLine)
                            .arrive(3, .fade)
                    }
                    .padding(.horizontal, 20)
                    .padding(.vertical, 16)
                }
            }
        }
        .background(Theme.bg.ignoresSafeArea())
        .foregroundStyle(Theme.ink)
        .onDisappear { app.player.stop() }
    }
}

// MARK: - 16 Progress

struct ProgressScreen: View {
    @Environment(AppState.self) private var app
    @State private var recap: DailyMessage?

    private var lastFourWeeks: [Date] {
        let end = Day.currentWeek().last ?? Date()
        return (0..<28).map { Day.daysAgo(27 - $0, from: end) }
    }

    var body: some View {
        VStack(spacing: 0) {
            ScreenHeader(title: "Progress", subtitle: "Week \(app.weekNumber)") {
                Avatar(name: app.displayName)
            } trailing: {
                HeaderSpacer()
            }

            ScrollView {
                VStack(spacing: 18) {
                    streak.arrive(1)
                    HStack(spacing: 12) {
                        stat(app.profile.isSport ? "Workouts" : "Days done", "\(app.totalWorkouts)", "since you started", count: app.totalWorkouts)
                            .arrive(3)
                        stat("This week", "\(app.weekTrained)/\(app.weekPlanned)", "planned days")
                            .arrive(4)
                    }
                    calendar.arrive(5)
                    recapCard.arrive(6)
                }
                .padding(.horizontal, 20)
                .padding(.top, 18)
                .padding(.bottom, 24)
            }
        }
        .sheet(item: $recap) { MessageSheet(messageID: $0.id, recap: $0) }
    }

    private var streak: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 8) {
                Text("Current streak").font(.fy(18, .medium))
                Circle().fill(app.streak > 0 ? Theme.green : Theme.track).frame(width: 9, height: 9)
            }
            Text(app.streak > 0 ? "One message a day keeps it going" : "Starts with your next message")
                .font(.fy(12)).foregroundStyle(Theme.inkSoft).padding(.top, 4)

            HStack(alignment: .firstTextBaseline) {
                // The streak counts up from zero each time the screen opens.
                CountUp(value: app.streak, delay: 0.2)
                    .font(.fy(104, .medium))
                    .tracking(-5)
                    .monospacedDigit()
                Spacer()
                Text(app.streak == 1 ? "day in a row" : "days in a row")
                    .font(.fy(16)).foregroundStyle(Theme.inkSoft)
            }
            .padding(.top, 4)

            TickBars(values: lastFourWeeks.map { app.state(of: $0) == .trained ? 1 : 0.3 },
                     lit: nil, height: 44, spacing: 4)
                .overlay(alignment: .bottom) {
                    // The other days sit on top in grey so the done ones read as the chart.
                    HStack(alignment: .bottom, spacing: 4) {
                        ForEach(lastFourWeeks, id: \.self) { day in
                            Capsule()
                                .fill(app.state(of: day) == .trained ? Color.clear : Color(hex: 0xCFCFCB))
                                .frame(maxWidth: .infinity)
                                .frame(height: 44 * 0.3)
                        }
                    }
                }
            HStack {
                Text("4 weeks ago")
                Spacer()
                Text("This week")
            }
            .font(.fy(11)).foregroundStyle(Theme.inkSoft).padding(.top, 8)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Current streak: \(app.streak) \(app.streak == 1 ? "day" : "days") in a row")
    }

    private func stat(_ title: String, _ value: String, _ detail: String, count: Int? = nil) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(title).font(.fy(13, .semibold))
            Group {
                if let count {
                    CountUp(value: count, delay: 0.3)
                } else {
                    Text(value).contentTransition(.numericText())
                }
            }
            .font(.fy(36, .medium)).tracking(-1.2).monospacedDigit()
            Text(detail).font(.fy(12)).foregroundStyle(Theme.inkSoft)
        }
        .card(padding: 18)
        .accessibilityElement(children: .combine)
    }

    private var calendar: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack {
                Text("Last 4 weeks").font(.fy(15, .semibold))
                Spacer()
                HStack(spacing: 6) {
                    DayMark(state: .trained, size: 14)
                    Text("Done").font(.fy(12)).foregroundStyle(Theme.inkSoft)
                }
            }
            HStack(spacing: 0) {
                ForEach(Day.shortNames, id: \.self) { name in
                    Text(String(name.prefix(1)))
                        .font(.fy(12)).foregroundStyle(Theme.inkSoft)
                        .frame(maxWidth: .infinity)
                }
            }
            ForEach(0..<4, id: \.self) { week in
                HStack(spacing: 0) {
                    ForEach(0..<7, id: \.self) { day in
                        let date = lastFourWeeks[week * 7 + day]
                        DayMark(state: app.state(of: date), size: 28)
                            .overlay(alignment: .bottom) {
                                if Day.same(date, Date()) {
                                    Capsule().fill(Theme.ink).frame(width: 10, height: 3).offset(y: 7)
                                }
                            }
                            // The marks pop in as a wave across the four weeks.
                            .arrive(6 + Double(week * 7 + day) * 0.18, .pop)
                            .frame(maxWidth: .infinity)
                    }
                }
            }
        }
        .card(padding: 20)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Calendar of the last 4 weeks. \(app.totalWorkouts) \(app.profile.doneNoun) done in total.")
    }

    private var recapCard: some View {
        let message = app.weeklyRecap()
        return VStack(alignment: .leading, spacing: 12) {
            Text("Weekly recap").font(.fy(15, .semibold))
            Text(message.script)
                .font(.fy(16, .medium))
                .lineSpacing(4)
                .fixedSize(horizontal: false, vertical: true)
            PillButton(title: "Hear your recap", icon: "play.fill") { recap = message }
                .padding(.top, 4)
        }
        .card(padding: 20)
    }
}
