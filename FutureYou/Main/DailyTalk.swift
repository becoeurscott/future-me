import SwiftUI

// MARK: - How are you really doing today?

/// The question on Home. Once answered it shows the answer back, and stays open for more.
struct TellCard: View {
    let note: DailyNote?
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: 12) {
                IconDot(icon: note?.mood?.icon ?? "bubble.left.fill", tint: Theme.accent, size: 40)
                VStack(alignment: .leading, spacing: 2) {
                    Text(note == nil ? "How are you really doing today?" : "What you told me today").font(.fy(15, .semibold))
                    Text(detail).font(.fy(13)).foregroundStyle(Theme.inkSoft).lineLimit(2)
                }
                .multilineTextAlignment(.leading)
                Spacer(minLength: 4)
                Image(systemName: note == nil ? "chevron.right" : "plus").font(.system(size: 13, weight: .semibold))
                    .foregroundStyle(Theme.inkSoft)
            }
            .padding(10)
            .padding(.trailing, 10)
            .background(Theme.card, in: RoundedRectangle(cornerRadius: 30, style: .continuous))
            .compositingGroup()
            .shadow(color: .black.opacity(0.05), radius: 12, y: 5)
        }
        .buttonStyle(PressStyle())
    }

    private var detail: String {
        guard let note else { return "Say it or type it. Your next message will take it in." }
        return [note.mood?.title, note.text.isEmpty ? nil : note.text].compactMap { $0 }.joined(separator: ". ")
    }
}

struct TellView: View {
    private enum Outcome { case rewriting, next }

    @Environment(AppState.self) private var app
    @Environment(\.dismiss) private var dismiss

    @State private var mood: Mood?
    @State private var text = ""
    @State private var sending = false
    @State private var outcome: Outcome?
    @State private var problem: String?
    @State private var showSupport = false

    private var isEmpty: Bool { mood == nil && text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }

    var body: some View {
        VStack(spacing: 0) {
            ScreenHeader(title: "Today") {
                HeaderSpacer()
            } trailing: {
                CircleButton(icon: "xmark", label: "Close") { dismiss() }
            }
            .padding(.top, 10)

            ScrollView {
                VStack(spacing: 16) {
                    if let outcome {
                        thanks(outcome)
                    } else {
                        BigHeading(title: "How are you really doing today?",
                                   detail: "Good or bad, a word or a whole story.")
                        FlowRow(items: Mood.allCases) { item in
                            Button { mood = mood == item ? nil : item } label: {
                                Label(item.title, systemImage: item.icon)
                                    .font(.fy(14, .semibold))
                                    .foregroundStyle(mood == item ? Color.white : Theme.ink)
                                    .padding(.horizontal, 16)
                                    .frame(height: 44)
                                    .background(mood == item ? Theme.ink : Theme.card, in: Capsule())
                                    .animation(Motion.select, value: mood)
                            }
                            .buttonStyle(PressStyle())
                            .accessibilityAddTraits(mood == item ? .isSelected : [])
                        }
                        .sensoryFeedback(.selection, trigger: mood)
                        .arrive(2)
                        WritingCard(placeholder: "I'm tired today because...", text: $text, lines: 5...10)
                            .arrive(3)
                        Label("Tap the microphone on your keyboard to say it instead. You can change or delete this in Settings.", systemImage: "mic.fill")
                            .font(.fy(12, .medium)).foregroundStyle(Theme.inkSoft)
                            .fixedSize(horizontal: false, vertical: true)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .arrive(4, .fade)
                        if let problem {
                            Text(problem).font(.fy(13, .medium)).foregroundStyle(Theme.accentDeep)
                                .frame(maxWidth: .infinity, alignment: .leading)
                        }
                    }
                }
                .padding(20)
            }
            .scrollDismissesKeyboard(.interactively)

            if outcome == nil {
                PillButton(title: sending ? "Saving" : "Tell me", icon: "arrow.up", action: send)
                    .disabled(isEmpty || sending)
                    .padding(.vertical, 10)
            }
        }
        .background(Theme.bg.ignoresSafeArea())
        .foregroundStyle(Theme.ink)
        .fullScreenCover(isPresented: $showSupport) { SupportView() }
    }

    private func thanks(_ outcome: Outcome) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            IconDot(icon: "checkmark", tint: Theme.green, size: 44).arrive(1, .pop)
            Text("Thank you for telling me").font(.fy(26, .medium)).tracking(-0.5)
            Text(outcome == .rewriting
                 ? "Today's message is being written again with this in mind."
                 : "Your next message will take this in.")
                .font(.fy(15)).foregroundStyle(Theme.inkSoft)
                .fixedSize(horizontal: false, vertical: true)
            PillButton(title: "Done", action: { dismiss() }).padding(.top, 6)
        }
        .card(padding: 22)
        .transition(.scale(scale: 0.92).combined(with: .opacity))
    }

    private func send() {
        guard !SafetyFilter.needsSupport(text) else { return showSupport = true }
        problem = nil
        sending = true
        Task {
            do {
                let rewriting = try await app.tell(mood: mood, text: text.trimmingCharacters(in: .whitespacesAndNewlines))
                withAnimation(Motion.arrive) { outcome = rewriting ? .rewriting : .next }
            } catch ServerError.refused(_, "support", _) {
                showSupport = true
            } catch ServerError.refused(_, "daily_limit_reached", _) {
                problem = "That's as much as I can take in for one day. Tell me more tomorrow."
            } catch {
                problem = (error as? ServerError)?.plain ?? "That didn't save. Try again."
            }
            sending = false
        }
    }
}

// MARK: - Was this message right for you?

/// Shown under a message that has been heard. Tapping the same answer again takes it back.
struct FeedbackRow: View {
    @Environment(AppState.self) private var app
    let message: DailyMessage

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(message.feedback == nil ? "Was this right for you?" : "Thanks. The next ones will follow this.")
                .font(.fy(13, .medium)).foregroundStyle(Theme.inkSoft)
            FlowRow(items: MessageFeedback.allCases) { item in
                let selected = message.feedback == item
                Button { app.setFeedback(message.id, selected ? nil : item) } label: {
                    Text(item.title)
                        .font(.fy(13, .semibold))
                        .foregroundStyle(selected ? Color.white : Theme.ink)
                        .padding(.horizontal, 14)
                        .frame(height: 44)
                        .background(selected ? Theme.ink : Theme.surface, in: Capsule())
                        .animation(Motion.select, value: selected)
                }
                .buttonStyle(PressStyle())
                .accessibilityAddTraits(selected ? .isSelected : [])
            }
        }
        .sensoryFeedback(.selection, trigger: message.feedback)
    }
}

// MARK: - What I know about you

/// Everything the messages are written from. Each line can be read, changed or removed.
struct MemorySheet: View {
    @Environment(AppState.self) private var app
    @Environment(\.dismiss) private var dismiss

    @State private var notes: [DailyNote]?
    @State private var recording = ""
    @State private var noticed: [String] = []
    @State private var editing: DailyNote?
    @State private var problem: String?

    private var profile: Binding<Profile> {
        Binding(get: { app.profile }, set: { now in app.update { $0 = now } })
    }

    var body: some View {
        VStack(spacing: 0) {
            ScreenHeader(title: "What I know about you", subtitle: "Your messages are written from this") {
                HeaderSpacer()
            } trailing: {
                CircleButton(icon: "xmark", label: "Close") { dismiss() }
            }
            .padding(.top, 10)

            ScrollView {
                VStack(alignment: .leading, spacing: 10) {
                    if let problem {
                        Text(problem).font(.fy(13, .medium)).foregroundStyle(Theme.accentDeep)
                    }
                    title("What you told me")
                    ProfileRows(profile: profile, showsEmpty: true)

                    if !recording.isEmpty {
                        title("What you said in your recording")
                        HStack(alignment: .top, spacing: 6) {
                            Text(recording).font(.fy(15)).fixedSize(horizontal: false, vertical: true)
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .padding(.vertical, 8)
                            remove("Remove what you said in your recording") {
                                try await app.api.forgetRecording()
                                recording = ""
                            }
                        }
                        .padding(.leading, 18).padding(.trailing, 4).padding(.vertical, 6)
                        .background(Theme.card, in: RoundedRectangle(cornerRadius: 24, style: .continuous))
                    }

                    if !noticed.isEmpty {
                        title("What I've noticed")
                        HStack(alignment: .top, spacing: 6) {
                            VStack(alignment: .leading, spacing: 10) {
                                ForEach(noticed, id: \.self) { Text($0).font(.fy(15)).fixedSize(horizontal: false, vertical: true) }
                                Text("Worked out from your check-ins, moods and feedback. It changes as you do, and so does the way I talk to you.")
                                    .font(.fy(13)).foregroundStyle(Theme.inkSoft).fixedSize(horizontal: false, vertical: true)
                            }
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .padding(.vertical, 8)
                            remove("Forget what you've noticed about me") {
                                try await app.api.forgetNoticed()
                                withAnimation(Motion.arrive) { noticed = [] }
                            }
                        }
                        .padding(.leading, 18).padding(.trailing, 4).padding(.vertical, 6)
                        .background(Theme.card, in: RoundedRectangle(cornerRadius: 24, style: .continuous))
                    }

                    title("How you've been")
                    if let notes, notes.isEmpty {
                        Text("Nothing yet. When you answer \"How are you really doing today?\" on Home, it's kept here.")
                            .font(.fy(14)).foregroundStyle(Theme.inkSoft).padding(.horizontal, 6)
                    }
                    ForEach(notes ?? []) { row($0) }
                }
                .padding(20)
            }
        }
        .background(Theme.bg.ignoresSafeArea())
        .foregroundStyle(Theme.ink)
        .task {
            do {
                let kept = try await app.api.remembered()
                notes = kept.notes
                recording = kept.recording
                noticed = kept.noticed
            } catch {
                problem = "Your daily notes couldn't be loaded. \((error as? ServerError)?.plain ?? "Try again in a moment.")"
            }
        }
        .sheet(item: $editing) { note in
            NoteSheet(note: note) { text in
                try await app.api.changeNote(note.id, text: text)
                if let index = notes?.firstIndex(where: { $0.id == note.id }) { notes?[index].text = text }
                app.noteChanged(note.id, text: text)
            }
        }
    }

    private func title(_ text: String) -> some View {
        Text(text).font(.fy(13, .semibold)).foregroundStyle(Theme.inkSoft).padding(.leading, 6).padding(.top, 10)
    }

    private func row(_ note: DailyNote) -> some View {
        HStack(spacing: 6) {
            Button { editing = note } label: {
                HStack(spacing: 10) {
                    VStack(alignment: .leading, spacing: 4) {
                        Text([Day.date(from: note.day)?.formatted(.dateTime.weekday(.wide).month(.wide).day()), note.mood?.title]
                            .compactMap { $0 }.joined(separator: " · "))
                            .font(.fy(13)).foregroundStyle(Theme.inkSoft)
                        if !note.text.isEmpty { Text(note.text).font(.fy(15, .medium)) }
                    }
                    .multilineTextAlignment(.leading)
                    .fixedSize(horizontal: false, vertical: true)
                    Spacer(minLength: 0)
                    Image(systemName: "pencil").font(.system(size: 14, weight: .semibold)).foregroundStyle(Theme.inkSoft)
                        .frame(width: 28, height: 44)
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(PressStyle())
            remove("Remove this note") {
                try await app.api.deleteNote(note.id)
                withAnimation(Motion.arrive) { notes?.removeAll { $0.id == note.id } }
                app.noteChanged(note.id, text: nil)
            }
        }
        .padding(.leading, 18).padding(.trailing, 4).padding(.vertical, 6)
        .background(Theme.card, in: RoundedRectangle(cornerRadius: 24, style: .continuous))
    }

    private func remove(_ label: String, _ work: @escaping () async throws -> Void) -> some View {
        Button {
            problem = nil
            Task {
                do { try await work() } catch {
                    problem = "That couldn't be removed. \((error as? ServerError)?.plain ?? "Try again in a moment.")"
                }
            }
        } label: {
            Image(systemName: "xmark").font(.system(size: 13, weight: .semibold)).foregroundStyle(Theme.inkSoft)
                .frame(width: 44, height: 44)
        }
        .buttonStyle(PressStyle())
        .accessibilityLabel(label)
    }
}

private struct NoteSheet: View {
    let note: DailyNote
    let onSave: (String) async throws -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var text: String
    @State private var problem: String?
    @State private var showSupport = false

    init(note: DailyNote, onSave: @escaping (String) async throws -> Void) {
        self.note = note
        self.onSave = onSave
        _text = State(initialValue: note.text)
    }

    var body: some View {
        VStack(spacing: 16) {
            ScreenHeader(title: "Change this") {
                HeaderSpacer()
            } trailing: {
                CircleButton(icon: "xmark", label: "Close without saving") { dismiss() }
            }
            .padding(.top, 10)
            WritingCard(placeholder: "How you were doing", text: $text, lines: 5...10).padding(.horizontal, 20)
            if let problem { Text(problem).font(.fy(13, .medium)).foregroundStyle(Theme.accentDeep) }
            Spacer()
            PillButton(title: "Save", icon: "checkmark") {
                guard !SafetyFilter.needsSupport(text) else { return showSupport = true }
                Task {
                    do {
                        try await onSave(text.trimmingCharacters(in: .whitespacesAndNewlines))
                        dismiss()
                    } catch ServerError.refused(_, "support", _) {
                        showSupport = true
                    } catch {
                        problem = (error as? ServerError)?.plain ?? "That didn't save. Try again."
                    }
                }
            }
            .padding(.vertical, 10)
        }
        .background(Theme.bg.ignoresSafeArea())
        .foregroundStyle(Theme.ink)
        .fullScreenCover(isPresented: $showSupport) { SupportView() }
    }
}
