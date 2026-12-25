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
        reduceMotion ? .opacity : .asymmetric(insertion: .opacity.combined(with: .offset(y: 14)), removal: .opacity)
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
    @State private var confirmRestore = false

    var body: some View {
        VStack(spacing: 0) {
            ScreenHeader(title: "\(greeting), \(app.displayName)",
                         subtitle: Date().formatted(.dateTime.weekday(.wide).month(.wide).day())) {
                Avatar(name: app.displayName)
            } trailing: {
                streakBadge
            }

            ScrollView {
                VStack(spacing: 18) {
                    if let message = app.todayMessage {
                        player(message)
                        if let lost = app.lostStreak { restoreCard(length: lost.length, days: lost.days.count) }
                        actions
                        AILabel(line: app.profile.voiceLine, isPreview: app.player.usesSystemVoice)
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
        .sheet(isPresented: $showCheckIn) { CheckInView() }
        .sheet(isPresented: $showStruggle) { StruggleView() }
        .confirmationDialog("Restore your streak for \(AppState.restorePrice)?", isPresented: $confirmRestore,
                            titleVisibility: .visible) {
            Button("Restore for \(AppState.restorePrice)") {
                withAnimation(.snappy) { app.restoreStreak() }
            }
            Button("Not now", role: .cancel) {}
        } message: {
            Text("Preview build: purchases aren't connected yet, so nothing is charged.")
        }
    }

    /// Shown after a missed day. The first restore is free, later ones are paid.
    private func restoreCard(length: Int, days: Int) -> some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack(spacing: 12) {
                IconDot(icon: "flame.fill", tint: Theme.amber, size: 40)
                VStack(alignment: .leading, spacing: 2) {
                    Text("Your \(length)-day streak can come back").font(.fy(15, .semibold))
                    Text(days == 1 ? "Yesterday slipped by. It happens." : "A couple of days slipped by. It happens.")
                        .font(.fy(13))
                        .foregroundStyle(Theme.inkSoft)
                }
                Spacer(minLength: 0)
            }
            PillButton(title: app.restoreIsFree ? "Restore it, free this once" : "Restore for \(AppState.restorePrice)",
                       icon: "arrow.uturn.backward", kind: .accent, expand: true) {
                if app.restoreIsFree {
                    withAnimation(.snappy) { app.restoreStreak() }
                } else {
                    confirmRestore = true
                }
            }
        }
        .card(padding: 18)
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
            Text("\(app.streak)").font(.fy(15, .semibold)).monospacedDigit()
        }
        .padding(.horizontal, 12)
        .frame(height: 44)
        .background(Theme.card, in: Capsule())
        .softShadow()
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Streak: \(app.streak) days")
    }

    private func player(_ message: DailyMessage) -> some View {
        VStack(spacing: 14) {
            ZStack {
                MessageAura(id: message.id, text: message.script, size: 284,
                            hint: message.listened ? "Done for now" : "Tap to hear",
                            situation: message.situation, locked: message.listened)
                Chip(icon: "flame.fill", title: "Streak", value: "\(app.streak) days")
                    .offset(x: -8, y: -132)
                Chip(icon: "checkmark", title: "This week", value: "\(app.weekTrained) of \(app.weekPlanned)")
                    .offset(x: 118, y: -36)
                Chip(icon: message.situation.icon, title: "Today", value: shortSituation(message.situation))
                    .offset(x: -118, y: 44)
                Chip(icon: "sparkles", title: app.profile.speaker.title, value: message.listened ? "Heard" : "Ready")
                    .offset(x: 26, y: 132)
            }
            .frame(height: 300)

            timing(message)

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
                }
                .card(padding: 20)
            }
        }
    }

    private func shortSituation(_ situation: Situation) -> String {
        switch situation {
        case .afterMiss: "Back at it"
        case .onStreak: "On a streak"
        default: situation.rawValue
        }
    }

    private var actions: some View {
        VStack(spacing: 12) {
            HStack(spacing: 10) {
                if app.todayCheckIn?.trained == true {
                    PillButton(title: "Done today", icon: "checkmark", kind: .accent, expand: true) { showCheckIn = true }
                } else {
                    PillButton(title: "I did it", icon: "checkmark", expand: true) {
                        withAnimation(.snappy) { app.logDidIt() }
                    }
                }
                PillButton(title: "I'm struggling", kind: .light, expand: true) { showStruggle = true }
            }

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
        }
    }

    private var waiting: some View {
        VStack(spacing: 16) {
            ZStack {
                OrbitRings(progress: 1, spinning: true).frame(width: 220, height: 220)
                Orb().frame(width: 108, height: 108)
            }
            Text("Getting today's message ready").font(.fy(15, .medium))
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 20)
    }

    private var week: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack {
                Text("This week").font(.fy(15, .semibold))
                Spacer()
                Text("\(app.weekTrained) of \(app.weekPlanned) workouts").font(.fy(13)).foregroundStyle(Theme.inkSoft)
            }
            HStack(spacing: 0) {
                ForEach(Day.currentWeek(), id: \.self) { day in
                    VStack(spacing: 8) {
                        Text(String(Day.shortNames[Day.index(of: day) - 1].prefix(1)))
                            .font(.fy(12, Day.same(day, Date()) ? .bold : .regular))
                            .foregroundStyle(Day.same(day, Date()) ? Theme.ink : Theme.inkSoft)
                        DayMark(state: app.state(of: day), size: 26)
                    }
                    .frame(maxWidth: .infinity)
                }
            }
        }
        .card(padding: 20)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("This week: \(app.weekTrained) of \(app.weekPlanned) workouts")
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
                Image(systemName: "checkmark").font(.system(size: size * 0.4, weight: .bold)).foregroundStyle(Theme.ink)
            case .missed:
                Circle().strokeBorder(Theme.inkSoft, style: StrokeStyle(lineWidth: 1.5, dash: [3, 3]))
            case .upcoming:
                Circle().strokeBorder(Theme.ink, lineWidth: 1.5)
            case .rest:
                Circle().fill(Theme.track).frame(width: size * 0.3, height: size * 0.3)
            }
        }
        .frame(width: size, height: size)
    }
}

// MARK: - "I'm struggling"

struct StruggleView: View {
    @Environment(AppState.self) private var app
    @Environment(\.dismiss) private var dismiss
    @State private var message: DailyMessage?
    @State private var limitReached = false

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
                        CaptionText(text: message.script,
                                    spoken: app.player.isCurrent(message.id) ? app.player.spokenRange : nil)
                            .card(padding: 22)
                        AILabel(line: app.profile.voiceLine, isPreview: app.player.usesSystemVoice)
                    } else if limitReached {
                        VStack(alignment: .leading, spacing: 10) {
                            Text("You've had both extra messages today").font(.fy(20, .medium))
                            Text("They're saved in History, so you can hear them again. A new message arrives tomorrow morning.")
                                .font(.fy(15)).foregroundStyle(Theme.inkSoft)
                        }
                        .card(padding: 22)
                    } else {
                        ZStack {
                            OrbitRings(progress: 1, spinning: true).frame(width: 220, height: 220)
                            Orb().frame(width: 108, height: 108)
                        }
                        Text("Writing a message for this moment").font(.fy(15, .medium))
                        Text("This takes less than a minute.").font(.fy(13)).foregroundStyle(Theme.inkSoft)
                    }

                    Text("\(app.onDemandLeft) of 2 extra messages left today")
                        .font(.fy(12)).foregroundStyle(Theme.inkSoft)
                }
                .padding(.horizontal, 20)
                .padding(.vertical, 16)
            }
        }
        .background(Theme.bg.ignoresSafeArea())
        .foregroundStyle(Theme.ink)
        .task {
            app.player.stop()
            do {
                let new = try await app.requestStrugglingMessage()
                message = new
                app.player.toggle(id: new.id, text: new.script, situation: new.situation)
            } catch {
                limitReached = true
            }
        }
        .onDisappear { app.player.stop() }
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
                        question(1, "Did you train today?") {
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
                    withAnimation(.snappy) { saved = true }
                }
                .disabled(trained == nil || feeling == nil || obstacle == nil)
                .padding(.bottom, 12)
            }
        }
        .background(Theme.bg.ignoresSafeArea())
        .foregroundStyle(Theme.ink)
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
            Text("Saved").font(.fy(26, .medium)).tracking(-0.5)
            Text(trained == true
                 ? "Tomorrow's message will know you showed up today."
                 : "Tomorrow's message will meet you where you are. No catching up needed.")
                .font(.fy(15)).foregroundStyle(Theme.inkSoft)
                .fixedSize(horizontal: false, vertical: true)
            PillButton(title: "Done", action: { dismiss() }).padding(.top, 6)
        }
        .card(padding: 22)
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
        }
        .buttonStyle(PressStyle())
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
