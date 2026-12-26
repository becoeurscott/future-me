import AppIntents
import SwiftUI
import WidgetKit

/// "I did it" on the widget: marks today as done without opening the app.
/// The app picks the tap up the next time it opens.
struct DidItIntent: AppIntent {
    static var title: LocalizedStringResource = "I did it"
    static var description = IntentDescription("Marks today as done for your goal.")

    func perform() async throws -> some IntentResult {
        WidgetState.recordDidIt()
        return .result()
    }
}

struct DayEntry: TimelineEntry {
    let date: Date
    let state: WidgetState
}

struct DayProvider: TimelineProvider {
    private static var sample: WidgetState {
        var state = WidgetState()
        state.ready = true
        state.streak = 12
        state.deadline = Calendar.current.startOfDay(for: Date()).addingTimeInterval(86_400)
        return state
    }

    func placeholder(in context: Context) -> DayEntry {
        DayEntry(date: Date(), state: Self.sample)
    }

    func getSnapshot(in context: Context, completion: @escaping (DayEntry) -> Void) {
        completion(DayEntry(date: Date(), state: context.isPreview ? Self.sample : Self.current(at: Date())))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<DayEntry>) -> Void) {
        let now = Date()
        let today = Self.current(at: now)
        // At midnight the day turns over even if the app has not been opened.
        let tomorrow = Self.current(at: today.deadline.addingTimeInterval(1), from: today)
        completion(Timeline(entries: [DayEntry(date: now, state: today), DayEntry(date: today.deadline, state: tomorrow)],
                            policy: .after(today.deadline.addingTimeInterval(60))))
    }

    /// The saved state, moved on to a new day when the saved one is over:
    /// nothing heard yet, and the streak back to zero if yesterday was missed.
    private static func current(at date: Date, from saved: WidgetState = WidgetState.load()) -> WidgetState {
        guard saved.ready, saved.deadline <= date else { return saved }
        var next = saved
        next.streak = saved.heardToday ? saved.streak : 0
        next.heardToday = false
        next.trainedToday = false
        next.nextMessage = nil
        next.deadline = Calendar.current.startOfDay(for: date).addingTimeInterval(86_400)
        return next
    }
}

private enum Look {
    static let ground = Color(red: 0.91, green: 0.91, blue: 0.894)
    static let ink = Color(red: 0.078, green: 0.078, blue: 0.075)
    static let soft = Color(red: 0.35, green: 0.35, blue: 0.333)
    static let accent = Color(red: 1, green: 0.353, blue: 0.086)
    static let green = Color(red: 0.09, green: 0.541, blue: 0.361)
}

struct DayWidgetView: View {
    @Environment(\.widgetFamily) private var family
    let entry: DayEntry

    var body: some View {
        Group {
            if !entry.state.ready {
                Text("Open Morrow me to set up your daily message.")
                    .font(.system(size: 14, weight: .medium))
                    .foregroundStyle(Look.ink)
            } else if family == .systemMedium {
                HStack(spacing: 14) {
                    summary
                    Divider()
                    checkIn
                }
            } else {
                summary
            }
        }
        .containerBackground(for: .widget) { Look.ground }
        .widgetURL(URL(string: "futureyou://listen"))
    }

    private var summary: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(alignment: .firstTextBaseline, spacing: 5) {
                Image(systemName: "flame.fill").font(.system(size: 15, weight: .semibold)).foregroundStyle(Look.accent)
                Text("\(entry.state.streak)")
                    .font(.system(size: 34, weight: .medium))
                    .foregroundStyle(Look.ink)
                Text(entry.state.streak == 1 ? "day" : "days")
                    .font(.system(size: 13))
                    .foregroundStyle(Look.soft)
            }
            Spacer(minLength: 0)
            if entry.state.heardToday {
                Label("Done for today", systemImage: "checkmark.circle.fill")
                    .font(.system(size: 13, weight: .semibold))
                    .foregroundStyle(Look.green)
                if let next = entry.state.nextMessage {
                    Text("Next \(next, style: .time)")
                        .font(.system(size: 12))
                        .foregroundStyle(Look.soft)
                }
            } else {
                Text("Time left today")
                    .font(.system(size: 12))
                    .foregroundStyle(Look.soft)
                Text(entry.state.deadline, style: .timer)
                    .font(.system(size: 22, weight: .semibold))
                    .monospacedDigit()
                    .foregroundStyle(Look.ink)
                Text("Hear \(entry.state.speaker)")
                    .font(.system(size: 12, weight: .medium))
                    .foregroundStyle(Look.accent)
                    .lineLimit(1)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private var checkIn: some View {
        VStack(spacing: 8) {
            Text("Done today?")
                .font(.system(size: 12))
                .foregroundStyle(Look.soft)
            if entry.state.trainedToday {
                Label("Logged", systemImage: "checkmark")
                    .font(.system(size: 14, weight: .semibold))
                    .foregroundStyle(Look.green)
            } else {
                Button(intent: DidItIntent()) {
                    Text("I did it")
                        .font(.system(size: 14, weight: .semibold))
                        .padding(.horizontal, 14)
                        .frame(minHeight: 36)
                }
                .buttonStyle(.borderedProminent)
                .buttonBorderShape(.capsule)
                .tint(Look.ink)
            }
        }
        .frame(maxWidth: .infinity)
    }
}

struct DayWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "FutureYouDay", provider: DayProvider()) { entry in
            DayWidgetView(entry: entry)
        }
        .configurationDisplayName("Today")
        .description("Your streak, the time left today, and a quick check-in.")
        .supportedFamilies([.systemSmall, .systemMedium])
    }
}

@main
struct FutureYouWidgets: WidgetBundle {
    var body: some Widget {
        DayWidget()
    }
}
