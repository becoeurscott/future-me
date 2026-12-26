import SwiftUI

// MARK: - How far setup has come

private struct SetupProgressKey: EnvironmentKey {
    static let defaultValue: Double? = nil
}

extension EnvironmentValues {
    /// 0 to 1 during setup. Nil everywhere else, so no bar is drawn.
    var setupProgress: Double? {
        get { self[SetupProgressKey.self] }
        set { self[SetupProgressKey.self] = newValue }
    }
}

struct SetupProgressBar: View {
    let value: Double

    var body: some View {
        Capsule().fill(Theme.track).frame(height: 4)
            .overlay(alignment: .leading) {
                GeometryReader { space in
                    Capsule().fill(Theme.accent).frame(width: max(8, space.size.width * value))
                }
            }
            .animation(Motion.arrive, value: value)
            .accessibilityElement()
            .accessibilityLabel("Setup progress")
            .accessibilityValue("\(Int(value * 100)) percent")
    }
}

// MARK: - Answer cards

/// One answer to pick. When several can be picked, a number shows the order.
struct AnswerRow: View {
    var icon: String?
    let title: String
    var detail: String?
    let selected: Bool
    /// 1 for the first pick, 2 for the second. Nil when only one can be picked.
    var order: Int?
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: 12) {
                if let icon {
                    Image(systemName: icon)
                        .font(.system(size: 15, weight: .semibold))
                        .foregroundStyle(selected ? Color.white : Theme.ink)
                        .frame(width: 40, height: 40)
                        .background(selected ? Theme.accentDeep : Theme.surface, in: Circle())
                }
                VStack(alignment: .leading, spacing: 2) {
                    Text(title).font(.fy(16, .semibold)).multilineTextAlignment(.leading)
                    if let detail {
                        Text(detail).font(.fy(13)).foregroundStyle(Theme.inkSoft).multilineTextAlignment(.leading)
                    }
                }
                .fixedSize(horizontal: false, vertical: true)
                Spacer(minLength: 8)
                ZStack {
                    Circle().strokeBorder(Theme.track, lineWidth: 1.5).opacity(selected ? 0 : 1)
                    if selected {
                        Circle().fill(Theme.ink).transition(.scale(scale: 0.4).combined(with: .opacity))
                        Group {
                            if let order { Text("\(order)").font(.fy(13, .bold)) } else { Image(systemName: "checkmark").font(.system(size: 11, weight: .bold)) }
                        }
                        .foregroundStyle(.white)
                    }
                }
                .frame(width: 26, height: 26)
            }
            .padding(.vertical, icon == nil ? 14 : 10)
            .padding(.leading, icon == nil ? 20 : 10)
            .padding(.trailing, 16)
            .frame(maxWidth: .infinity, minHeight: 56)
            .background(Theme.card, in: RoundedRectangle(cornerRadius: 28, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 28, style: .continuous).strokeBorder(selected ? Theme.ink : .clear, lineWidth: 1.5))
            .compositingGroup()
            .shadow(color: .black.opacity(0.05), radius: 12, y: 5)
            .animation(Motion.select, value: selected)
        }
        .buttonStyle(PressStyle())
        .sensoryFeedback(.selection, trigger: selected)
        .accessibilityAddTraits(selected ? .isSelected : [])
        .accessibilityValue(order.map { "Choice \($0)" } ?? "")
    }
}

/// A white card to type in. It gets an outline while it is being used.
struct WritingCard: View {
    var label: String?
    let placeholder: String
    @Binding var text: String
    var lines: ClosedRange<Int> = 1...4
    var limit = 600
    var focusNow = false

    @FocusState private var focused: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            if let label { Text(label).font(.fy(15, .semibold)) }
            TextField(placeholder, text: $text, axis: .vertical)
                .font(.fy(16))
                .lineLimit(lines)
                .focused($focused)
                .accessibilityLabel(label ?? placeholder)
                .onChange(of: text) { _, now in
                    if now.count > limit { text = String(now.prefix(limit)) }
                }
        }
        .card(padding: 20)
        .overlay(RoundedRectangle(cornerRadius: 26, style: .continuous)
            .strokeBorder(Theme.ink, lineWidth: 1.5)
            .opacity(focused || !text.isEmpty ? 1 : 0))
        .animation(Motion.select, value: focused)
        .contentShape(Rectangle())
        .onTapGesture { focused = true }
        .onAppear { if focusNow { focused = true } }
    }
}

/// Answers in order of importance: a few numbered lines, and more when wanted.
struct RankedFields: View {
    private struct Line: Identifiable, Equatable {
        let id = UUID()
        var text = ""
        var isEmpty: Bool { text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }
    }

    let list: Question.Ranked
    @Binding var text: String

    @State private var lines: [Line]
    @FocusState private var focused: UUID?

    init(list: Question.Ranked, text: Binding<String>) {
        self.list = list
        _text = text
        var lines = Answer(text: text.wrappedValue).lines.map { Line(text: $0) }
        while lines.count < list.show { lines.append(Line()) }
        _lines = State(initialValue: lines)
    }

    var body: some View {
        VStack(spacing: 10) {
            ForEach(Array(lines.enumerated()), id: \.element.id) { index, line in
                row(index, line)
                    .arrive(3 + Double(min(index, 3)) * 0.5, .slide)
            }
            if lines.count < list.max {
                PillButton(title: "Add another", icon: "plus", kind: .light) {
                    let line = Line()
                    withAnimation(Motion.arrive) { lines.append(line) }
                    focused = line.id
                }
                .padding(.top, 6)
                .arrive(5, .fade)
            }
        }
        .onChange(of: lines) { _, now in
            text = now.filter { !$0.isEmpty }.map { $0.text.trimmingCharacters(in: .whitespacesAndNewlines) }.joined(separator: "\n")
        }
    }

    private func row(_ index: Int, _ line: Line) -> some View {
        let hint = list.hints.isEmpty ? "" : list.hints[min(index, list.hints.count - 1)]
        return HStack(spacing: 12) {
            Text("\(index + 1)")
                .font(.fy(14, .bold))
                .foregroundStyle(line.isEmpty ? Theme.inkSoft : .white)
                .frame(width: 30, height: 30)
                .background(line.isEmpty ? Theme.surface : Theme.ink, in: Circle())
                .accessibilityHidden(true)
            TextField(hint, text: words(of: line.id), axis: .vertical)
                .font(.fy(16))
                .lineLimit(1...4)
                .submitLabel(index + 1 < lines.count ? .next : .done)
                .focused($focused, equals: line.id)
                .accessibilityLabel("Number \(index + 1). \(hint)")
            if index > 0, !line.isEmpty {
                Button {
                    withAnimation(Motion.arrive) { lines.swapAt(index, index - 1) }
                } label: {
                    Image(systemName: "arrow.up").font(.system(size: 13, weight: .semibold)).foregroundStyle(Theme.inkSoft)
                        .frame(width: 44, height: 44)
                }
                .buttonStyle(PressStyle())
                .accessibilityLabel("Move up: \(line.text)")
            }
        }
        .padding(.leading, 14).padding(.trailing, index > 0 && !line.isEmpty ? 4 : 18).padding(.vertical, 10)
        .frame(maxWidth: .infinity, minHeight: 64)
        .background(Theme.card, in: RoundedRectangle(cornerRadius: 28, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 28, style: .continuous)
            .strokeBorder(Theme.ink, lineWidth: 1.5)
            .opacity(focused == line.id ? 1 : 0))
        .compositingGroup()
        .shadow(color: .black.opacity(0.05), radius: 12, y: 5)
        .animation(Motion.select, value: focused)
        .contentShape(Rectangle())
        .onTapGesture { focused = line.id }
    }

    /// Return moves to the next line instead of breaking this one.
    private func words(of id: UUID) -> Binding<String> {
        Binding {
            lines.first { $0.id == id }?.text ?? ""
        } set: { typed in
            guard let index = lines.firstIndex(where: { $0.id == id }) else { return }
            let before = lines[index].text
            let now = typed.replacingOccurrences(of: "\n", with: before.isEmpty ? "" : " ")
            // Return adds only the line break.
            if typed.contains("\n"), typed.replacingOccurrences(of: "\n", with: "") == before {
                focused = index + 1 < lines.count ? lines[index + 1].id : nil
                // Set again so the field drops the line break.
                lines[index].text = before
                return
            }
            // An older, longer answer can still be shortened. It just can't grow.
            let limit = max(Question.Ranked.lineLimit, before.count)
            lines[index].text = now.count > limit ? String(now.prefix(limit)) : now
        }
    }
}

// MARK: - One question

/// The answers to one question: cards, a place to type, or both. Used in setup and in Settings.
struct QuestionFields: View {
    let question: Question
    @Binding var answer: Answer

    private var several: Bool { question.max > 1 }
    private var full: Bool { several && answer.choices.count >= question.max }

    var body: some View {
        VStack(spacing: 10) {
            BigHeading(title: question.title, detail: question.detail ?? (several ? "Pick up to \(question.max)." : nil))
                .padding(.bottom, 10)

            ForEach(Array(question.options.enumerated()), id: \.element.id) { index, option in
                let place = answer.choices.firstIndex(of: option.id)
                AnswerRow(icon: option.icon, title: option.title, detail: option.detail,
                          selected: place != nil, order: several ? place.map { $0 + 1 } : nil) { pick(option.id) }
                    .opacity(full && place == nil ? 0.45 : 1)
                    .arrive(2 + Double(index) * 0.5, .slide)
            }

            if let list = question.list {
                RankedFields(list: list, text: $answer.text).id(question.id)
            } else if question.kind == .text {
                WritingCard(placeholder: question.placeholder ?? "", text: $answer.text, lines: 5...10)
                    .arrive(3)
            } else if question.other {
                WritingCard(placeholder: question.otherPlaceholder ?? "Something else", text: $answer.text, limit: 200)
                    .arrive(3 + Double(question.options.count) * 0.5, .slide)
                    // With only one answer to give, typing one takes the place of the picked card.
                    .onChange(of: answer.text) { _, now in
                        if !several, !now.isEmpty { answer.choices = [] }
                    }
            }

            if let note = question.note {
                Label(note, systemImage: "info.circle")
                    .font(.fy(12, .medium))
                    .foregroundStyle(Theme.inkSoft)
                    .fixedSize(horizontal: false, vertical: true)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.top, 6)
                    .arrive(5, .fade)
            }
        }
    }

    private func pick(_ id: String) {
        if let place = answer.choices.firstIndex(of: id) {
            answer.choices.remove(at: place)
        } else if several {
            if !full { answer.choices.append(id) }
        } else {
            answer = Answer(choices: [id])
        }
    }
}

/// One question on its own screen.
struct QuestionView: View {
    let question: Question
    @Binding var answer: Answer
    let onBack: () -> Void
    let onNext: () -> Void

    @State private var showSupport = false

    var body: some View {
        StepScaffold(title: "About you", onBack: onBack) {
            QuestionFields(question: question, answer: $answer)
        } footer: {
            if question.optional && answer.isEmpty {
                PillButton(title: "Skip", icon: "arrow.right", kind: .light, action: onNext)
            } else {
                PillButton(title: "Continue", icon: "arrow.right") {
                    if SafetyFilter.needsSupport(answer.text) { showSupport = true } else { onNext() }
                }
                .disabled(!question.isAnswered(by: answer))
            }
        }
        .fullScreenCover(isPresented: $showSupport) { SupportView() }
    }
}

// MARK: - A question back

/// Shown while the AI reads what was written and decides what to ask.
struct ListeningView: View {
    var body: some View {
        VStack(spacing: 22) {
            ZStack {
                OrbitRings(progress: 1, spinning: true).frame(width: 220, height: 220).arrive(0, .fade)
                Orb().frame(width: 108, height: 108).arrive(1, .pop)
            }
            Text("Thinking about what you said").font(.fy(18, .medium)).arrive(2)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}

struct FollowUpView: View {
    @Binding var item: FollowUp
    let onBack: () -> Void
    let onNext: () -> Void

    @State private var showSupport = false

    /// What was typed, when it isn't one of the offered answers.
    private var own: Binding<String> {
        Binding(get: { item.options.contains(item.answer) ? "" : item.answer }, set: { item.answer = $0 })
    }

    var body: some View {
        StepScaffold(title: "Tell me more", onBack: onBack) {
            VStack(spacing: 10) {
                BigHeading(title: item.question).padding(.bottom, 10)
                ForEach(Array(item.options.enumerated()), id: \.offset) { index, option in
                    AnswerRow(title: option, selected: item.answer == option) {
                        item.answer = item.answer == option ? "" : option
                    }
                    .arrive(2 + Double(index) * 0.5, .slide)
                }
                WritingCard(placeholder: "Or say it your own way", text: own, limit: 400)
                    .arrive(5, .slide)
                Label("Asked by AI, from what you just wrote.", systemImage: "sparkles")
                    .font(.fy(12, .medium)).foregroundStyle(Theme.inkSoft)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.top, 6)
                    .arrive(6, .fade)
            }
        } footer: {
            if item.typed.isEmpty {
                PillButton(title: "Skip", icon: "arrow.right", kind: .light, action: onNext)
            } else {
                PillButton(title: "Continue", icon: "arrow.right") {
                    if SafetyFilter.needsSupport(item.answer) { showSupport = true } else { onNext() }
                }
            }
        }
        .fullScreenCover(isPresented: $showSupport) { SupportView() }
    }
}

// MARK: - Goal

/// A place to type a goal, then ideas that fit what the person said matters. Used in setup and in Settings.
struct GoalFields: View {
    @Binding var profile: Profile
    @State private var showAll = false

    private var own: Binding<String> {
        Binding(get: { profile.goalText }, set: { text in
            profile.goalText = text
            if !text.isEmpty { profile.goal = Profile.customGoal } else if profile.goal == Profile.customGoal { profile.goal = nil }
        })
    }

    var body: some View {
        let ideas = Catalogue.current.goals(for: profile)
        let first = ideas.fitting.isEmpty ? ideas.others : ideas.fitting
        VStack(spacing: 10) {
            BigHeading(title: "What are you working toward?", detail: "Say it in your own words, or start from an idea below.")
                .padding(.bottom, 10)
            WritingCard(label: "In your own words", placeholder: "Finish my book, learn to cook...", text: own, limit: 120)
                .arrive(2)
            Text(ideas.fitting.isEmpty ? "Ideas" : "Ideas for you")
                .font(.fy(13, .semibold)).foregroundStyle(Theme.inkSoft)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.leading, 6).padding(.top, 10)
                .arrive(3, .fade)
            ForEach(Array(first.enumerated()), id: \.element.id) { index, goal in
                row(goal).arrive(3 + Double(min(index, 8)) * 0.5, .slide)
            }
            if !ideas.fitting.isEmpty {
                if showAll {
                    ForEach(ideas.others) { row($0) }
                } else {
                    PillButton(title: "Show more ideas", icon: "chevron.down", kind: .light) {
                        withAnimation(Motion.arrive) { showAll = true }
                    }
                    .padding(.top, 6)
                    .arrive(7, .fade)
                }
            }
        }
        .onAppear {
            // A goal picked earlier is never hidden behind the button.
            if ideas.others.contains(where: { $0.id == profile.goal }) { showAll = true }
        }
    }

    private func row(_ goal: Goal) -> some View {
        AnswerRow(icon: goal.icon, title: goal.title, selected: profile.goal == goal.id) {
            profile.goal = goal.id
            profile.goalText = ""
        }
    }
}

struct GoalView: View {
    @Binding var profile: Profile
    let onBack: () -> Void
    let onNext: () -> Void

    @State private var showSupport = false

    var body: some View {
        StepScaffold(title: "Your goal", onBack: onBack) {
            GoalFields(profile: $profile)
        } footer: {
            PillButton(title: "Continue", icon: "arrow.right") {
                if SafetyFilter.needsSupport(profile.goalText) { showSupport = true } else { onNext() }
            }
            .disabled(!profile.hasGoal)
        }
        .fullScreenCover(isPresented: $showSupport) { SupportView() }
    }
}

// MARK: - What I understood

/// Everything the app knows about the person, each line editable. Used in setup and in Settings.
struct ProfileRows: View {
    @Binding var profile: Profile
    /// Also lists questions that are still unanswered.
    var showsEmpty = false

    enum Editing: Identifiable {
        case goal, schedule, question(Question)
        var id: String {
            switch self {
            case .goal: "goal"
            case .schedule: "schedule"
            case .question(let question): question.id
            }
        }
    }

    @State private var editing: Editing?

    private var questions: [Question] {
        Catalogue.current.path(for: profile, includingLater: showsEmpty).filter {
            $0.kind != .screen && (showsEmpty || !profile[answer: $0.id].isEmpty)
        }
    }

    var body: some View {
        VStack(spacing: 10) {
            row("Your goal", profile.goalTitle) { editing = .goal }
            row("Your days", profile.scheduleText) { editing = .schedule }
            ForEach(questions) { question in
                let answer = profile[answer: question.id]
                row(question.title, answer.isEmpty ? nil : question.text(of: answer),
                    // The reason is what every message comes back to, so it can be changed but not removed.
                    onRemove: answer.isEmpty || !question.optional ? nil : { profile[answer: question.id] = Answer() }) {
                    editing = .question(question)
                }
            }
            ForEach(Array(profile.followUps.enumerated()), id: \.offset) { index, item in
                if !item.typed.isEmpty {
                    row(item.question, item.typed, onRemove: { profile.followUps[index].answer = "" }, action: nil)
                }
            }
        }
        .animation(Motion.arrive, value: profile)
        .sheet(item: $editing) { EditSheet(editing: $0, profile: $profile) }
    }

    private func row(_ label: String, _ value: String?, onRemove: (() -> Void)? = nil, action: (() -> Void)?) -> some View {
        HStack(spacing: 6) {
            Button { action?() } label: {
                HStack(spacing: 10) {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(label).font(.fy(13)).foregroundStyle(Theme.inkSoft)
                        Text(value ?? "Add an answer")
                            .font(.fy(16, value == nil ? .medium : .semibold))
                            .foregroundStyle(value == nil ? Theme.accentDeep : Theme.ink)
                    }
                    .multilineTextAlignment(.leading)
                    .fixedSize(horizontal: false, vertical: true)
                    Spacer(minLength: 0)
                    if action != nil {
                        Image(systemName: value == nil ? "plus" : "pencil").font(.system(size: 14, weight: .semibold)).foregroundStyle(Theme.inkSoft)
                            .frame(width: 28, height: 44)
                    }
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(PressStyle())
            .disabled(action == nil)
            if let onRemove {
                Button(action: onRemove) {
                    Image(systemName: "xmark").font(.system(size: 13, weight: .semibold)).foregroundStyle(Theme.inkSoft)
                        .frame(width: 44, height: 44)
                }
                .buttonStyle(PressStyle())
                .accessibilityLabel("Remove: \(label)")
            }
        }
        .padding(.leading, 18).padding(.trailing, onRemove == nil ? 14 : 4).padding(.vertical, 10)
        .background(Theme.card, in: RoundedRectangle(cornerRadius: 24, style: .continuous))
        .transition(.opacity.combined(with: .scale(scale: 0.96)))
    }
}

/// Changes one answer. Nothing is kept until Save.
struct EditSheet: View {
    let editing: ProfileRows.Editing
    @Binding var profile: Profile

    @Environment(\.dismiss) private var dismiss
    @State private var draft: Profile
    @State private var showSupport = false

    init(editing: ProfileRows.Editing, profile: Binding<Profile>) {
        self.editing = editing
        _profile = profile
        _draft = State(initialValue: profile.wrappedValue)
    }

    private var ready: Bool {
        switch editing {
        case .goal: draft.hasGoal
        case .schedule: !draft.trainingDays.isEmpty
        case .question(let question): (question.optional && draft[answer: question.id].isEmpty) || question.isAnswered(by: draft[answer: question.id])
        }
    }

    var body: some View {
        VStack(spacing: 0) {
            ScreenHeader(title: "Change this") {
                HeaderSpacer()
            } trailing: {
                CircleButton(icon: "xmark", label: "Close without saving") { dismiss() }
            }
            .padding(.top, 10)
            ScrollView {
                Group {
                    switch editing {
                    case .goal: GoalFields(profile: $draft)
                    case .schedule: ScheduleFields(profile: $draft)
                    case .question(let question): QuestionFields(question: question, answer: $draft[answer: question.id])
                    }
                }
                .padding(20)
            }
            .scrollDismissesKeyboard(.interactively)
            PillButton(title: "Save", icon: "checkmark") {
                if SafetyFilter.needsSupport(draft.typedText) {
                    showSupport = true
                } else {
                    profile = draft
                    dismiss()
                }
            }
            .disabled(!ready)
            .padding(.vertical, 10)
        }
        .background(Theme.bg.ignoresSafeArea())
        .foregroundStyle(Theme.ink)
        .environment(\.setupProgress, nil)
        .fullScreenCover(isPresented: $showSupport) { SupportView() }
    }
}

/// The last step before anything is used: the person checks what was understood and approves it.
struct SummaryView: View {
    @Binding var profile: Profile
    let onBack: () -> Void
    let onNext: () -> Void

    private var hasMore: Bool { !profile.answers.isEmpty || profile.followUps.contains { !$0.typed.isEmpty } }

    var body: some View {
        StepScaffold(title: "What I understood", onBack: onBack) {
            VStack(spacing: 20) {
                BigHeading(title: profile.firstName.isEmpty ? "Did I get you right?" : "Did I get you right, \(profile.firstName)?",
                           detail: "Tap a line to change it. Remove anything you don't want used.")
                Label("When you approve, this is kept on our server and sent to the AI service that writes your messages, private answers included. You can change or delete it in Settings.",
                      systemImage: "lock.fill")
                    .font(.fy(12, .medium)).foregroundStyle(Theme.inkSoft)
                    .fixedSize(horizontal: false, vertical: true)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .arrive(2, .fade)
                ProfileRows(profile: $profile).arrive(3)
            }
        } footer: {
            VStack(spacing: 2) {
                PillButton(title: "Yes, use this", icon: "checkmark", action: onNext)
                if hasMore {
                    TextLink(title: "Use only my goal and my why") {
                        profile.answers = [:]
                        profile.followUps = []
                        profile.stoppedBefore = ""
                        onNext()
                    }
                }
            }
        }
    }
}
