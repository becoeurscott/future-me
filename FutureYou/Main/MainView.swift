import SwiftUI

struct MainView: View {
    enum Tab: CaseIterable {
        case home, history, progress, settings

        var icon: String {
            switch self {
            case .home: "house.fill"
            case .history: "clock.arrow.circlepath"
            case .progress: "chart.bar.fill"
            case .settings: "person"
            }
        }

        var label: String {
            switch self {
            case .home: "Home"
            case .history: "History"
            case .progress: "Progress"
            case .settings: "Settings"
            }
        }
    }

    @Environment(AppState.self) private var app
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Namespace private var tabSpace
    @State private var tab: Tab = .home
    /// Counts how often each tab was picked, so its icon bounces once each time.
    @State private var picks: [Tab: Int] = [:]

    private var motion: Animation {
        reduceMotion ? .easeInOut(duration: 0.15) : .spring(response: 0.42, dampingFraction: 0.78)
    }

    private var screenChange: AnyTransition {
        // Screens cross-fade; each screen's components then arrive one by one (see Motion.swift).
        reduceMotion ? .opacity : .asymmetric(insertion: .opacity, removal: .opacity.combined(with: .scale(scale: 0.98)))
    }

    var body: some View {
        ZStack {
            switch tab {
            case .home: HomeView().transition(screenChange)
            case .history: HistoryView().transition(screenChange)
            case .progress: ProgressScreen().transition(screenChange)
            case .settings: SettingsView().transition(screenChange)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .safeAreaInset(edge: .bottom, spacing: 0) { tabBar }
        .sensoryFeedback(.selection, trigger: tab)
        // The widget opens the app on Home.
        .onOpenURL { _ in withAnimation(motion) { tab = .home } }
        .onAppear(perform: applyDebugTab)
    }

    private var tabBar: some View {
        HStack(spacing: 12) {
            HStack(spacing: 6) {
                ForEach([Tab.home, .history, .progress], id: \.self) { item in
                    tabButton(item, size: 50)
                }
            }
            .padding(6)
            .background(Theme.card, in: Capsule())
            .softShadow()

            tabButton(.settings, size: 62)
                .background(Theme.card, in: Circle())
                .softShadow()
        }
        // One lens slides to the picked tab and inverts what is under it: white turns black, the icon turns white.
        .overlay {
            Circle()
                .fill(.white)
                .matchedGeometryEffect(id: tab, in: tabSpace, isSource: false)
                .blendMode(.difference)
                .allowsHitTesting(false)
                .accessibilityHidden(true)
        }
        .padding(.top, 22)
        .padding(.bottom, 6)
        .frame(maxWidth: .infinity)
        .background(
            LinearGradient(colors: [Theme.bg.opacity(0), Theme.bg, Theme.bg], startPoint: .top, endPoint: .bottom)
                .ignoresSafeArea()
        )
    }

    private func tabButton(_ item: Tab, size: CGFloat) -> some View {
        let selected = tab == item
        return Button {
            guard tab != item else { return }
            app.player.stop()
            picks[item, default: 0] += 1
            withAnimation(motion) { tab = item }
        } label: {
            Image(systemName: item.icon)
                .font(.system(size: 18, weight: .medium))
                .foregroundStyle(Theme.ink)
                .symbolEffect(.bounce, options: .nonRepeating, value: picks[item, default: 0])
                .scaleEffect(selected && !reduceMotion ? 1.1 : 1)
                .frame(width: size, height: size)
                .overlay(Circle().strokeBorder(Theme.hairline, lineWidth: 1).opacity(selected ? 0 : 1))
                .matchedGeometryEffect(id: item, in: tabSpace)
                .contentShape(Circle())
        }
        .buttonStyle(PressStyle())
        .accessibilityLabel(item.label)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }

    private func applyDebugTab() {
        #if DEBUG
        // Open on one tab: launch with `-tab progress`.
        switch UserDefaults.standard.string(forKey: "tab") {
        case "history": tab = .history
        case "progress": tab = .progress
        case "settings": tab = .settings
        default: break
        }
        #endif
    }
}

// MARK: - 13 Home

struct HomeView: View {
    @Environment(AppState.self) private var app
    @Environment(\.scenePhase) private var scenePhase
    @State private var showCheckIn = false
    @State private var showStruggle = false
    @State private var showTell = false

    var body: some View {
        VStack(spacing: 0) {
            ScreenHeader(title: app.displayName.isEmpty ? greeting : "\(greeting), \(app.displayName)",
                         subtitle: Date().formatted(.dateTime.weekday(.wide).month(.wide).day())) {
                Avatar(name: app.displayName)
            } trailing: {
                streakBadge
            }

            ScrollView {
                VStack(spacing: 18) {
                    if let message = app.todayMessage {
                        player(message)
                        TellCard(note: app.todayNote) { showTell = true }.arrive(8, .slide)
                        if app.canRestore, let lost = app.lostStreak { restoreCard(length: lost.length, days: lost.days.count) }
                        actions
                        AILabel(line: app.profile.voiceLine)
                            .arrive(11, .fade)
                    } else {
                        waiting
                    }
                    week
                }
                .padding(.horizontal, 20)
                .padding(.top, 8)
                .padding(.bottom, 24)
            }
        }
        .task { await app.loadTodayMessage() }
        .onChange(of: scenePhase) { _, phase in
            guard phase == .active else { return }
            app.absorbWidgetActions()
            Task { await app.loadTodayMessage() }
        }
        .asksForRating(after: app.justHeard, heard: { app.heardDates }) {
            !showCheckIn && !showStruggle && !showTell && app.player.playedWell
        }
        .sheet(isPresented: $showCheckIn) { CheckInView() }
        .sheet(isPresented: $showStruggle) { StruggleView() }
        .sheet(isPresented: $showTell) { TellView() }
    }

    /// Shown after a missed day, while the one free restore is still unused.
    private func restoreCard(length: Int, days: Int) -> some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack(spacing: 12) {
                IconDot(icon: "flame.fill", tint: Theme.amber, size: 40)
                    .symbolEffect(.pulse)
                VStack(alignment: .leading, spacing: 2) {
                    Text("Your \(length)-day streak can come back").font(.fy(15, .semibold))
                    Text(days == 1 ? "Yesterday slipped by. It happens." : "A couple of days slipped by. It happens.")
                        .font(.fy(13))
                        .foregroundStyle(Theme.inkSoft)
                }
                Spacer(minLength: 0)
            }
            PillButton(title: "Restore it, free this once", icon: "arrow.uturn.backward", kind: .accent, expand: true) {
                withAnimation(.snappy) { app.restoreStreak() }
            }
        }
        .card(padding: 18)
        .arrive(8)
        .transition(.scale(scale: 0.92).combined(with: .opacity))
    }

    /// Under the aura: the time left today before the message is heard, then when the next one comes.
    private func timing(_ message: DailyMessage) -> some View {
        HStack(spacing: 6) {
            if message.listened {
                let next = app.nextMessageTime
                Image(systemName: "checkmark.circle.fill").foregroundStyle(Theme.green)
                Text("Next message \(Day.same(next, Date()) ? "at" : "tomorrow at") \(next.formatted(date: .omitted, time: .shortened))")
            } else {
                Image(systemName: "hourglass")
                Text("Time left today")
                Text(app.deadline, style: .timer).monospacedDigit().fontWeight(.semibold).foregroundStyle(Theme.ink)
            }
        }
        .font(.fy(13, .medium))
        .foregroundStyle(Theme.inkSoft)
        .frame(maxWidth: .infinity)
        .accessibilityElement(children: .combine)
    }

    private var greeting: String {
        switch Day.calendar.component(.hour, from: Date()) {
        case 5..<12: "Good morning"
        case 12..<18: "Good afternoon"
        default: "Good evening"
        }
    }

    private var streakBadge: some View {
        HStack(spacing: 4) {
            Image(systemName: "flame.fill").font(.system(size: 13, weight: .semibold)).foregroundStyle(Theme.accent)
                .symbolEffect(.bounce, options: .nonRepeating, value: app.streak)
            Text("\(app.streak)").font(.fy(15, .semibold)).monospacedDigit()
                .contentTransition(.numericText(value: Double(app.streak)))
        }
        .animation(Motion.pop, value: app.streak)
        .padding(.horizontal, 12)
        .frame(height: 44)
        .background(Theme.card, in: Capsule())
        .softShadow()
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Streak: \(app.streak) \(app.streak == 1 ? "day" : "days")")
    }

    private func player(_ message: DailyMessage) -> some View {
        VStack(spacing: 14) {
            ZStack {
                MessageAura(id: message.id, text: message.script, size: 284,
                            hint: message.listened ? "Done for now" : "Tap to hear",
                            situation: message.situation, locked: message.listened)
                Chip(icon: "flame.fill", title: "Streak", value: "\(app.streak) \(app.streak == 1 ? "day" : "days")")
                    .arrive(4, .pop).floating(0)
                    .offset(x: -8, y: -132)
                Chip(icon: "checkmark", title: "This week", value: "\(app.weekTrained) of \(app.weekPlanned)")
                    .arrive(5, .pop).floating(1)
                    .offset(x: 118, y: -36)
                Chip(icon: message.situation.icon, title: "Today", value: message.situation.title)
                    .arrive(6, .pop).floating(2)
                    .offset(x: -118, y: 44)
                Chip(icon: "sparkles", title: app.profile.speaker.title, value: message.listened ? "Heard" : "Ready")
                    .arrive(7, .pop).floating(3)
                    .offset(x: 26, y: 132)
            }
            .frame(height: 300)

            timing(message)
                .arrive(7, .fade)

            // The words stay hidden until the message has been heard to the end.
            if message.listened {
                VStack(alignment: .leading, spacing: 10) {
                    HStack {
                        Text("Today's message").font(.fy(15, .semibold))
                        Spacer()
                        TagPill(text: "Heard", tint: Theme.green, wash: Theme.green.opacity(0.12))
                    }
                    Text(message.preview)
                        .font(.fy(17, .medium))
                        .lineSpacing(5)
                        .fixedSize(horizontal: false, vertical: true)
                    Rectangle().fill(Theme.hairline).frame(height: 1).padding(.vertical, 4)
                    FeedbackRow(message: message)
                }
                .card(padding: 20)
                .transition(.opacity.combined(with: .offset(y: 18)))
            }
        }
        .animation(Motion.arrive, value: message.listened)
    }

    private var actions: some View {
        VStack(spacing: 12) {
            HStack(spacing: 10) {
                if app.todayCheckIn?.trained == true {
                    PillButton(title: "Done today", icon: "checkmark", kind: .accent, expand: true) { showCheckIn = true }
                        .transition(.scale(scale: 0.85).combined(with: .opacity))
                } else {
                    PillButton(title: "I did it", icon: "checkmark", expand: true) {
                        withAnimation(Motion.pop) { app.logDidIt() }
                    }
                    .transition(.scale(scale: 0.85).combined(with: .opacity))
                }
                PillButton(title: "I'm struggling", kind: .light, expand: true) { showStruggle = true }
            }
            .sensoryFeedback(.success, trigger: app.todayCheckIn?.trained == true)
            .arrive(9, .lift)

            Button {
                showCheckIn = true
            } label: {
                HStack(spacing: 12) {
                    IconDot(icon: "checklist", tint: Theme.blue, size: 40)
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Daily check-in").font(.fy(15, .semibold))
                        Text(app.todayCheckIn?.feeling == nil ? "Three taps. It shapes tomorrow's message." : "Saved for today. Tap to change.")
                            .font(.fy(13)).foregroundStyle(Theme.inkSoft)
                    }
                    Spacer()
                    Image(systemName: "chevron.right").font(.system(size: 13, weight: .semibold))
                        .foregroundStyle(Theme.inkSoft)
                }
                .padding(10)
                .padding(.trailing, 10)
                .background(Theme.card, in: Capsule())
                .compositingGroup()
            .shadow(color: .black.opacity(0.05), radius: 12, y: 5)
            }
            .buttonStyle(PressStyle())
            .arrive(10, .slide)
        }
    }

    private var waiting: some View {
        VStack(spacing: 16) {
            ZStack {
                OrbitRings(progress: 1, spinning: true).frame(width: 220, height: 220)
                    .arrive(1, .fade)
                Orb().frame(width: 108, height: 108)
                    .arrive(2, .pop)
            }
            Text("Getting today's message ready").font(.fy(15, .medium))
                .arrive(3)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 20)
    }

    private var week: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack {
                Text("This week").font(.fy(15, .semibold))
                Spacer()
                Text("\(app.weekTrained) of \(app.weekPlanned) \(app.profile.doneNoun)").font(.fy(13)).foregroundStyle(Theme.inkSoft)
            }
            HStack(spacing: 0) {
                ForEach(Array(Day.currentWeek().enumerated()), id: \.element) { index, day in
                    VStack(spacing: 8) {
                        Text(String(Day.shortNames[Day.index(of: day) - 1].prefix(1)))
                            .font(.fy(12, Day.same(day, Date()) ? .bold : .regular))
                            .foregroundStyle(Day.same(day, Date()) ? Theme.ink : Theme.inkSoft)
                        DayMark(state: app.state(of: day), size: 26)
                            // The week's marks pop in one after another.
                            .arrive(12 + Double(index) * 0.5, .pop)
                    }
                    .frame(maxWidth: .infinity)
                }
            }
        }
        .card(padding: 20)
        .arrive(11)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("This week: \(app.weekTrained) of \(app.weekPlanned) \(app.profile.doneNoun)")
    }
}

/// One day in a week strip or calendar.
struct DayMark: View {
    let state: AppState.DayState
    var size: CGFloat = 26

    var body: some View {
        ZStack {
            switch state {
            case .trained:
                Circle().fill(Theme.accent)
                    .transition(.scale(scale: 0.3).combined(with: .opacity))
                Image(systemName: "checkmark").font(.system(size: size * 0.4, weight: .bold)).foregroundStyle(Theme.ink)
                    .transition(.scale(scale: 0.1).combined(with: .opacity))
            case .missed:
                Circle().strokeBorder(Theme.inkSoft, style: StrokeStyle(lineWidth: 1.5, dash: [3, 3]))
            case .upcoming:
                Circle().strokeBorder(Theme.ink, lineWidth: 1.5)
            case .rest:
                Circle().fill(Theme.track).frame(width: size * 0.3, height: size * 0.3)
            }
        }
        .frame(width: size, height: size)
        // A day fills in with a pop the moment it is marked done.
        .animation(Motion.pop, value: state)
    }
}

// MARK: - "I'm struggling"

struct StruggleView: View {
    @Environment(AppState.self) private var app
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var message: DailyMessage?
    @State private var problem: Problem?
    /// The screen was closed while a message was being written: it is kept in History, not spoken.
    @State private var closed = false
    @State private var heard = false

    /// Why there is no message. Each has its own words, so nobody is told something untrue in a hard moment.
    private enum Problem { case limitReached, notInPlan, notConfirmed, failed }

    /// Words for a hard moment that are already in the app, for plans without extra messages.
    private var steadyWords: String {
        ScriptLibrary.daily(.struggling, variant: 0, for: app.profile)
    }

    var body: some View {
        VStack(spacing: 0) {
            ScreenHeader(title: "I'm here", subtitle: "A message for right now") {
                HeaderSpacer()
            } trailing: {
                CircleButton(icon: "xmark", label: "Close") { dismiss() }
            }
            .padding(.top, 10)

            ScrollView {
                VStack(spacing: 18) {
                    if let message {
                        MessageAura(id: message.id, text: message.script, size: 236, situation: message.situation)
                        if let note = app.player.voiceNote {
                            Label(note, systemImage: "exclamationmark.circle.fill")
                                .font(.fy(13, .medium))
                                .foregroundStyle(Theme.accentDeep)
                                .fixedSize(horizontal: false, vertical: true)
                                .frame(maxWidth: .infinity, alignment: .leading)
                        }
                        // The words appear once the message has been heard to the end, or at once when it can't be spoken.
                        if heard || app.player.voiceNote != nil {
                            CaptionText(text: message.script)
                                .card(padding: 22)
                                .transition(.opacity.combined(with: .offset(y: 18)))
                        }
                        AILabel(line: app.profile.voiceLine)
                            .arrive(2, .fade)
                    } else if let problem {
                        if problem == .notInPlan {
                            CaptionText(text: steadyWords)
                                .card(padding: 22)
                                .arrive(0)
                        }
                        problemCard(problem)
                            .arrive(problem == .notInPlan ? 1 : 0)
                    } else {
                        ZStack {
                            OrbitRings(progress: 1, spinning: true).frame(width: 220, height: 220)
                                .arrive(0, .fade)
                            Orb().frame(width: 108, height: 108)
                                .arrive(1, .pop)
                        }
                        Text("Writing a message for this moment").font(.fy(15, .medium))
                            .arrive(2)
                        Text("This takes less than a minute.").font(.fy(13)).foregroundStyle(Theme.inkSoft)
                            .arrive(3, .fade)
                    }

                    if problem == nil {
                        Text("\(app.onDemandLeft) of 2 extra messages left today")
                            .font(.fy(12)).foregroundStyle(Theme.inkSoft)
                    }
                }
                .padding(.horizontal, 20)
                .padding(.vertical, 16)
            }
        }
        .background(Theme.bg.ignoresSafeArea())
        .foregroundStyle(Theme.ink)
        .task {
            app.player.stop()
            await ask()
        }
        .onChange(of: app.player.progress) { _, progress in
            if progress >= 1, let message, app.player.isCurrent(message.id), !heard {
                withAnimation(Motion.arrive) { heard = true }
            }
        }
        .onDisappear {
            closed = true
            app.player.stop()
        }
    }

    private func ask() async {
        // The yearly and monthly plans have no extra messages, so none is asked for.
        if let plan = store.activePlan, plan.extrasPerDay == 0 {
            withAnimation(Motion.arrive) { problem = .notInPlan }
            return
        }
        do {
            let new = try await app.requestStrugglingMessage()
            withAnimation(Motion.arrive) { message = new }
            if !closed { app.player.toggle(id: new.id, text: new.script, situation: new.situation) }
        } catch APIError.dailyLimitReached {
            withAnimation(Motion.arrive) { problem = .limitReached }
        } catch APIError.notInPlan {
            withAnimation(Motion.arrive) { problem = .notInPlan }
        } catch APIError.subscriptionNotFound {
            withAnimation(Motion.arrive) { problem = .notConfirmed }
        } catch {
            withAnimation(Motion.arrive) { problem = .failed }
        }
    }

    private func problemCard(_ problem: Problem) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            switch problem {
            case .limitReached:
                Text("You've had both extra messages today").font(.fy(20, .medium))
                Text("They're saved in History, so you can hear them again. A new message arrives tomorrow morning.")
                    .font(.fy(15)).foregroundStyle(Theme.inkSoft)
            case .notInPlan:
                Text("Extra messages come with the weekly plan").font(.fy(20, .medium))
                Text("Your plan brings one new message each day. Today's and your earlier ones are in History, ready to hear now.")
                    .font(.fy(15)).foregroundStyle(Theme.inkSoft)
            case .notConfirmed:
                Text("Your subscription isn't confirmed yet").font(.fy(20, .medium))
                Text("This can take a minute after you subscribe. Your earlier messages are in History, ready to hear now.")
                    .font(.fy(15)).foregroundStyle(Theme.inkSoft)
            case .failed:
                Text("That message didn't come through").font(.fy(20, .medium))
                Text("Check your connection and try again. Your earlier messages are in History, ready to hear now.")
                    .font(.fy(15)).foregroundStyle(Theme.inkSoft)
            }
            if problem != .limitReached && problem != .notInPlan {
                PillButton(title: "Try again", icon: "arrow.clockwise") {
                    withAnimation(Motion.arrive) { self.problem = nil }
                    Task {
                        if problem == .notConfirmed { await store.resendSubscription() }
                        await ask()
                    }
                }
                .padding(.top, 6)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .card(padding: 22)
    }
}

// MARK: - 14 Check-in

struct CheckInView: View {
    @Environment(AppState.self) private var app
    @Environment(\.dismiss) private var dismiss

    @State private var trained: Bool?
    @State private var feeling: Feeling?
    @State private var obstacle: Obstacle?
    @State private var saved = false

    var body: some View {
        VStack(spacing: 0) {
            ScreenHeader(title: "Check-in", subtitle: "Three taps") {
                HeaderSpacer()
            } trailing: {
                CircleButton(icon: "xmark", label: "Close") { dismiss() }
            }
            .padding(.top, 10)

            ScrollView {
                VStack(spacing: 16) {
                    if saved {
                        savedCard
                    } else {
                        question(1, app.profile.doneQuestion) {
                            HStack(spacing: 8) {
                                choice("Yes", selected: trained == true) { trained = true }
                                choice("Not today", selected: trained == false) { trained = false }
                            }
                        }
                        question(2, "How did today feel?") {
                            FlowRow(items: Feeling.allCases) { item in
                                choice(item.title, icon: item.icon, selected: feeling == item) { feeling = item }
                            }
                        }
                        question(3, "What got in the way?") {
                            FlowRow(items: Obstacle.allCases) { item in
                                choice(item.title, selected: obstacle == item) { obstacle = item }
                            }
                        }
                    }
                }
                .padding(.horizontal, 20)
                .padding(.vertical, 16)
            }

            if !saved {
                PillButton(title: "Save check-in", icon: "checkmark") {
                    app.save(CheckIn(trained: trained ?? false, feeling: feeling, obstacle: obstacle))
                    withAnimation(Motion.arrive) { saved = true }
                }
                .disabled(trained == nil || feeling == nil || obstacle == nil)
                .padding(.bottom, 12)
                .arrive(4, .lift)
                .transition(.opacity.combined(with: .offset(y: 20)))
            }
        }
        .background(Theme.bg.ignoresSafeArea())
        .foregroundStyle(Theme.ink)
        .sensoryFeedback(.success, trigger: saved)
        .onAppear {
            if let today = app.todayCheckIn {
                trained = today.trained
                feeling = today.feeling
                obstacle = today.obstacle
            }
        }
    }

    private var savedCard: some View {
        VStack(alignment: .leading, spacing: 12) {
            IconDot(icon: "checkmark", tint: Theme.green, size: 44)
                .arrive(2, .pop)
            Text("Saved").font(.fy(26, .medium)).tracking(-0.5)
            Text(trained == true
                 ? "Tomorrow's message will know you showed up today."
                 : "Tomorrow's message will meet you where you are. No catching up needed.")
                .font(.fy(15)).foregroundStyle(Theme.inkSoft)
                .fixedSize(horizontal: false, vertical: true)
            PillButton(title: "Done", action: { dismiss() }).padding(.top, 6)
        }
        .card(padding: 22)
        .transition(.scale(scale: 0.92).combined(with: .opacity))
    }

    private func question<Content: View>(_ number: Int, _ title: String,
                                         @ViewBuilder content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack(spacing: 10) {
                Text("\(number)")
                    .font(.fy(12, .bold))
                    .foregroundStyle(Theme.accentDeep)
                    .frame(width: 24, height: 24)
                    .background(Theme.accentWash, in: Circle())
                Text(title).font(.fy(17, .semibold))
            }
            content()
        }
        .card(padding: 20)
        .arrive(Double(number - 1))
    }

    private func choice(_ title: String, icon: String? = nil, selected: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: 6) {
                if let icon { Image(systemName: icon).font(.system(size: 12, weight: .semibold)) }
                Text(title).font(.fy(14, .semibold))
            }
            .foregroundStyle(selected ? Color.white : Theme.ink)
            .padding(.horizontal, 16)
            .frame(height: 44)
            .background(selected ? Theme.ink : Theme.surface, in: Capsule())
            .scaleEffect(selected ? 1.04 : 1)
            .animation(Motion.select, value: selected)
        }
        .buttonStyle(PressStyle())
        .sensoryFeedback(.selection, trigger: selected)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }
}

/// Wraps chips onto as many lines as they need.
struct FlowRow<Item: Identifiable, Cell: View>: View {
    let items: [Item]
    @ViewBuilder let cell: (Item) -> Cell

    var body: some View {
        FlowLayout(spacing: 8) {
            ForEach(items) { cell($0) }
        }
    }
}

struct FlowLayout: Layout {
    var spacing: CGFloat = 8

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let rows = arrange(subviews, width: proposal.width ?? .infinity)
        return CGSize(width: proposal.width ?? rows.width, height: rows.height)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        let rows = arrange(subviews, width: bounds.width)
        for (index, point) in rows.points.enumerated() {
            subviews[index].place(at: CGPoint(x: bounds.minX + point.x, y: bounds.minY + point.y), proposal: .unspecified)
        }
    }

    private func arrange(_ subviews: Subviews, width: CGFloat) -> (points: [CGPoint], width: CGFloat, height: CGFloat) {
        var points: [CGPoint] = []
        var x: CGFloat = 0
        var y: CGFloat = 0
        var rowHeight: CGFloat = 0
        var widest: CGFloat = 0
        for subview in subviews {
            let size = subview.sizeThatFits(.unspecified)
            if x > 0, x + size.width > width {
                x = 0
                y += rowHeight + spacing
                rowHeight = 0
            }
            points.append(CGPoint(x: x, y: y))
            x += size.width + spacing
            rowHeight = max(rowHeight, size.height)
            widest = max(widest, x - spacing)
        }
        return (points, widest, y + rowHeight)
    }
}
