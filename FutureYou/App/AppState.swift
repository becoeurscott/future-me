import SwiftUI
import Observation
import WidgetKit

@MainActor
@Observable
final class AppState {
    enum Stage { case splash, onboarding, main }

    var stage: Stage = .splash
    private(set) var profile = Profile()
    private(set) var messages: [DailyMessage] = []
    private(set) var checkIns: [CheckIn] = []
    private(set) var subscription = Subscription()
    private(set) var onDemandDates: [Date] = []
    private(set) var onboarded = false
    /// Missed days the user restored, so they no longer break the streak.
    private(set) var forgiven: [Date] = []
    /// How many times a broken streak was restored. The first one is free.
    private(set) var restoresUsed = 0

    @ObservationIgnored let player = MessagePlayer()
    /// The Future You server when an address is set, otherwise a stand-in that lives on the phone.
    @ObservationIgnored let api: FutureYouAPI

    /// Placeholder price for restoring a streak after the free one. Purchases are not connected yet.
    static let restorePrice = "$0.99"
    private static let storageKey = "futureyou.state.v2"

    init() {
        var server = ServerAPI.configured
        #if DEBUG
        // Sample data never touches the server: `-demo YES` runs on the stand-in.
        if UserDefaults.standard.bool(forKey: "demo") { server = nil }
        #endif
        api = server ?? MockAPI()
        player.remote = server
        load()
        player.voiceID = profile.speechVoiceID
        player.onFinish = { [weak self] id in
            self?.markListened(id)
        }
    }

    // MARK: Launch

    func start() async {
        #if DEBUG
        if UserDefaults.standard.bool(forKey: "reset") { wipe() }
        if UserDefaults.standard.bool(forKey: "demo") { seedDemo() }
        #endif
        (api as? MockAPI)?.seed(profile: profile, checkIns: checkIns, sentCount: messages.count)
        player.voiceID = profile.speechVoiceID
        absorbWidgetActions()
        refreshOutside()
        try? await Task.sleep(nanoseconds: 1_400_000_000)
        stage = onboarded ? .main : .onboarding
    }

    func completeOnboarding(profile: Profile, firstMessage: DailyMessage?, plan: Plan) {
        self.profile = profile
        if let firstMessage { messages = [firstMessage] }
        subscription = Subscription(plan: plan, startedAt: Date())
        onboarded = true
        player.voiceID = profile.speechVoiceID
        save()
        refreshOutside()
        stage = .main
        // The first message was heard during setup, before it was saved here: tell the server now.
        if let firstMessage, firstMessage.listened {
            Task { [api] in try? await api.markHeard(firstMessage.id) }
        }
    }

    // MARK: Messages

    private func isRegular(_ message: DailyMessage) -> Bool {
        message.situation != .struggling && message.situation != .recap
    }

    /// Today's scheduled messages, oldest first. There are one to three a day.
    var todayMessages: [DailyMessage] {
        messages.filter { Day.same($0.date, Date()) && isRegular($0) }.sorted { $0.date < $1.date }
    }

    /// The message to hear now: the latest one that has arrived today.
    var todayMessage: DailyMessage? { todayMessages.last }

    var heardToday: Bool {
        todayMessages.contains { $0.heardOn != nil }
    }

    var history: [DailyMessage] {
        messages.sorted { $0.date > $1.date }
    }

    /// How many of today's messages have arrived by now. The first is there from the start of the day.
    private var messagesDue: Int {
        let parts = Day.calendar.dateComponents([.hour, .minute], from: Date())
        let now = (parts.hour ?? 0) * 60 + (parts.minute ?? 0)
        return max(1, profile.messageMinutes.filter { $0 <= now }.count)
    }

    /// When the next message arrives: later today, or tomorrow's first.
    var nextMessageTime: Date {
        let today = Day.start(of: Date())
        for minutes in profile.messageMinutes.dropFirst(todayMessages.count) {
            if let time = Day.calendar.date(byAdding: .minute, value: minutes, to: today), time > Date() { return time }
        }
        let tomorrow = Day.calendar.date(byAdding: .day, value: 1, to: today) ?? today
        return Day.calendar.date(byAdding: .minute, value: profile.messageMinutes.first ?? 390, to: tomorrow) ?? tomorrow
    }

    /// The end of today: the last moment to hear a message and keep the streak.
    var deadline: Date {
        Day.calendar.date(byAdding: .day, value: 1, to: Day.start(of: Date())) ?? Date()
    }

    func loadTodayMessage() async {
        while todayMessages.count < messagesDue {
            let slot = todayMessages.count
            guard let message = try? await api.todayMessage(slot: slot) else { break }
            guard todayMessages.count == slot else { break }
            messages.append(message)
            save()
        }
        refreshOutside()
    }

    func markListened(_ id: UUID) {
        guard let index = messages.firstIndex(where: { $0.id == id }) else { return }
        guard !messages[index].listened || messages[index].heardOn == nil else { return }
        messages[index].listened = true
        // Only a message heard on its own day counts toward the streak.
        if Day.same(messages[index].date, Date()) { messages[index].heardOn = Date() }
        save()
        refreshOutside()
        Task { [api] in try? await api.markHeard(id) }
    }

    func toggleFavourite(_ id: UUID) {
        guard let index = messages.firstIndex(where: { $0.id == id }) else { return }
        messages[index].favourite.toggle()
        save()
        let on = messages[index].favourite
        Task { [api] in try? await api.setFavourite(id, on) }
    }

    var onDemandLeft: Int {
        max(0, 2 - onDemandDates.filter { Day.same($0, Date()) }.count)
    }

    func requestStrugglingMessage() async throws -> DailyMessage {
        guard onDemandLeft > 0 else { throw APIError.dailyLimitReached }
        let message = try await api.onDemandMessage()
        onDemandDates = onDemandDates.filter { Day.same($0, Date()) } + [Date()]
        messages.append(message)
        save()
        return message
    }

    func weeklyRecap() -> DailyMessage {
        let week = Day.currentWeek().filter { $0 <= Date() }
        let planned = week.filter { profile.trainingDays.contains(Day.index(of: $0)) }
        let trained = week.filter { state(of: $0) == .trained }
        var cameBack = false
        for (index, day) in planned.enumerated().dropLast() where state(of: day) == .missed {
            if state(of: planned[index + 1]) == .trained { cameBack = true }
        }
        let script = ScriptLibrary.recap(name: displayName, trained: trained.count,
                                         planned: max(planned.count, trained.count), cameBack: cameBack)
        return DailyMessage(situation: .recap, script: script)
    }

    // MARK: Streak

    /// Days on which a scheduled message was heard, on that same day.
    private var heardDays: Set<Date> {
        Set(messages.filter { isRegular($0) && $0.heardOn != nil }.map { Day.start(of: $0.date) })
    }

    /// Days in a row with a message heard. A missed day sets it back to zero, unless it was restored.
    /// Today does not break it until the day is over.
    var streak: Int {
        let heard = heardDays
        let restored = Set(forgiven.map { Day.start(of: $0) })
        var total = 0
        for offset in 0..<400 {
            let day = Day.daysAgo(offset)
            if heard.contains(day) {
                total += 1
            } else if offset == 0 || restored.contains(day) {
                continue
            } else {
                break
            }
        }
        return total
    }

    /// The streak a recent missed day broke, while it can still be restored: the missed days and
    /// how long the streak was. Only one or two missed days in a row can be restored.
    var lostStreak: (days: [Date], length: Int)? {
        let heard = heardDays
        let restored = Set(forgiven.map { Day.start(of: $0) })
        var missed: [Date] = []
        var offset = 1
        while offset <= 3, !heard.contains(Day.daysAgo(offset)) {
            let day = Day.daysAgo(offset)
            if !restored.contains(day) { missed.append(day) }
            offset += 1
        }
        guard !missed.isEmpty, missed.count <= 2, heard.contains(Day.daysAgo(offset)) else { return nil }
        var length = 0
        while offset < 400 {
            let day = Day.daysAgo(offset)
            if heard.contains(day) {
                length += 1
            } else if !restored.contains(day) {
                break
            }
            offset += 1
        }
        return (missed, length)
    }

    var restoreIsFree: Bool { restoresUsed == 0 }

    /// Brings a broken streak back by forgiving the missed days. The first restore is free.
    /// Later ones are paid; until purchases are connected nothing is charged.
    func restoreStreak() {
        guard let lost = lostStreak else { return }
        forgiven.append(contentsOf: lost.days)
        restoresUsed += 1
        save()
        refreshOutside()
        Task { [api] in try? await api.restoreStreak() }
    }

    // MARK: Check-ins and progress

    enum DayState { case trained, missed, rest, upcoming }

    var todayCheckIn: CheckIn? {
        checkIns.first { Day.same($0.date, Date()) }
    }

    /// The first day with a message or a check-in.
    var startDate: Date {
        Day.start(of: (messages.map(\.date) + checkIns.map(\.date)).min() ?? Date())
    }

    func state(of day: Date) -> DayState {
        if checkIns.contains(where: { Day.same($0.date, day) && $0.trained }) { return .trained }
        let planned = profile.trainingDays.contains(Day.index(of: day))
        if Day.start(of: day) >= Day.start(of: Date()) { return planned ? .upcoming : .rest }
        if Day.start(of: day) < startDate { return .rest }
        return planned ? .missed : .rest
    }

    func save(_ checkIn: CheckIn) {
        checkIns.removeAll { Day.same($0.date, checkIn.date) }
        checkIns.append(checkIn)
        save()
        publishWidget()
        Task { try? await api.saveCheckIn(checkIn) }
    }

    func logDidIt() {
        var checkIn = todayCheckIn ?? CheckIn(trained: true)
        checkIn.trained = true
        save(checkIn)
    }

    var totalWorkouts: Int {
        checkIns.filter(\.trained).count
    }

    var weekTrained: Int {
        Day.currentWeek().filter { state(of: $0) == .trained }.count
    }

    var weekPlanned: Int {
        max(profile.trainingDays.count, weekTrained)
    }

    var weekNumber: Int {
        let days = Day.calendar.dateComponents([.day], from: startDate, to: Date()).day ?? 0
        return days / 7 + 1
    }

    var displayName: String {
        profile.firstName.isEmpty ? "friend" : profile.firstName
    }

    // MARK: Settings

    func update(_ change: (inout Profile) -> Void) {
        change(&profile)
        player.voiceID = profile.speechVoiceID
        save()
        refreshOutside()
        let snapshot = profile
        Task { try? await api.saveProfile(snapshot) }
    }

    /// Switches to the user's own voice after a new recording from Settings.
    func use(_ made: OwnVoice) {
        guard !made.cloneFailed else { return }
        // Audio saved in the old voice is dropped, so messages are fetched again in the new one.
        ElevenLabsVoice.clearSavedAudio()
        let old = profile.clonedVoiceID
        update {
            $0.voiceMode = .own
            $0.consentedAt = Date()
            $0.clonedVoiceID = made.voiceID
            if !made.aboutMe.isEmpty { $0.aboutMe = made.aboutMe }
        }
        if let old, old != made.voiceID {
            Task { try? await ElevenLabsVoice.configured?.remove(voiceID: old) }
        }
    }

    /// False when the server couldn't remove the voice copy: nothing is changed, so it can be tried again.
    @discardableResult
    func deleteVoice() async -> Bool {
        do { try await api.deleteVoice() } catch { return false }
        if let id = profile.clonedVoiceID { try? await ElevenLabsVoice.configured?.remove(voiceID: id) }
        ElevenLabsVoice.clearSavedAudio()
        profile.voiceMode = .standard
        profile.consentedAt = nil
        profile.clonedVoiceID = nil
        player.voiceID = profile.speechVoiceID
        save()
        return true
    }

    /// False when the server couldn't delete the account: nothing is removed from the phone either.
    @discardableResult
    func deleteAccount() async -> Bool {
        player.stop()
        do { try await api.deleteAccount() } catch { return false }
        if let id = profile.clonedVoiceID { try? await ElevenLabsVoice.configured?.remove(voiceID: id) }
        DailyAlert.cancel()
        wipe()
        publishWidget()
        stage = .onboarding
        return true
    }

    // MARK: Reminders and widget

    /// Keeps the reminders and the Home Screen widget in step with what just changed.
    private func refreshOutside() {
        guard onboarded else { return }
        publishWidget()
        let snapshot = profile
        let heard = heardToday
        let count = streak
        Task { await DailyAlert.refresh(profile: snapshot, heardToday: heard, streak: count) }
    }

    private func publishWidget() {
        var state = WidgetState()
        state.ready = onboarded
        state.speaker = profile.speaker.title
        state.streak = streak
        state.heardToday = heardToday
        state.trainedToday = todayCheckIn?.trained == true
        state.deadline = deadline
        state.nextMessage = nextMessageTime
        state.save()
        WidgetCenter.shared.reloadAllTimelines()
    }

    /// Picks up "I did it" tapped on the widget while the app was closed.
    func absorbWidgetActions() {
        guard onboarded, let tapped = WidgetState.takeDidIt(), Day.same(tapped, Date()) else { return }
        if todayCheckIn?.trained != true { logDidIt() }
    }

    // MARK: Storage

    private struct Snapshot: Codable {
        var profile: Profile
        var messages: [DailyMessage]
        var checkIns: [CheckIn]
        var subscription: Subscription
        var onDemandDates: [Date]
        var onboarded: Bool
        var forgiven: [Date]
        var restoresUsed: Int
    }

    private func save() {
        let snapshot = Snapshot(profile: profile, messages: messages, checkIns: checkIns,
                                subscription: subscription, onDemandDates: onDemandDates, onboarded: onboarded,
                                forgiven: forgiven, restoresUsed: restoresUsed)
        if let data = try? JSONEncoder().encode(snapshot) {
            UserDefaults.standard.set(data, forKey: Self.storageKey)
        }
    }

    private func load() {
        guard let data = UserDefaults.standard.data(forKey: Self.storageKey),
              let snapshot = try? JSONDecoder().decode(Snapshot.self, from: data) else { return }
        profile = snapshot.profile
        messages = snapshot.messages
        checkIns = snapshot.checkIns
        subscription = snapshot.subscription
        onDemandDates = snapshot.onDemandDates
        onboarded = snapshot.onboarded
        forgiven = snapshot.forgiven
        restoresUsed = snapshot.restoresUsed
    }

    private func wipe() {
        profile = Profile()
        messages = []
        checkIns = []
        subscription = Subscription()
        onDemandDates = []
        onboarded = false
        forgiven = []
        restoresUsed = 0
        player.voiceID = nil
        ElevenLabsVoice.clearSavedAudio()
        UserDefaults.standard.removeObject(forKey: Self.storageKey)
    }

    #if DEBUG
    /// Sample data for looking at the daily screens: launch with `-demo YES`.
    /// Add `-someone YES` for messages from "Dad", `-faith YES` for faith-based messages,
    /// `-missed YES` for a streak broken yesterday, `-perDay 3` for three messages a day.
    private func seedDemo() {
        let flags = UserDefaults.standard
        var sample = Profile()
        sample.firstName = "Sam"
        sample.goal = .consistent
        sample.why = "I want to feel strong again and keep up with my kids"
        sample.stoppedBefore = "Work got busy and I never restarted"
        sample.trainingDays = [1, 2, 4, 6]
        sample.isAdult = true
        sample.faith = flags.bool(forKey: "faith")
        sample.messagesPerDay = min(3, max(1, flags.integer(forKey: "perDay")))
        if flags.bool(forKey: "someone") {
            sample.speaker = Speaker(kind: .someone, name: "Dad",
                                     personality: "Calm and direct. Calls me champ. Never lets me make excuses, but always has my back.")
        }
        profile = sample

        let planned = (1...20).filter { sample.trainingDays.contains(Day.index(of: Day.daysAgo($0))) }
        checkIns = planned.enumerated().map { index, offset in
            let missed = index == 3 || index == 8
            return CheckIn(date: Day.daysAgo(offset), trained: !missed,
                           feeling: missed ? .tired : (index % 3 == 0 ? .strong : .good),
                           obstacle: missed ? .life : .nothing)
        }

        let composed = sample.speaker.isSomeone || sample.faith
        let missedYesterday = flags.bool(forKey: "missed")
        messages = (0...11).map { offset in
            let day = Day.daysAgo(offset)
            let planned = sample.trainingDays.contains(Day.index(of: day))
            let situation: Situation = offset == 11 ? .dayOne : !planned ? .restDay : (offset % 4 == 1 ? .onStreak : .gymDay)
            let script: String
            if situation == .dayOne {
                script = composed
                    ? ScriptLibrary.composedFirst(speaker: sample.speaker, name: "Sam", goal: .consistent, why: sample.why, faith: sample.faith)
                    : ScriptLibrary.first(name: "Sam", goal: .consistent, why: sample.why)
            } else {
                script = composed
                    ? ScriptLibrary.composed(situation, variant: offset, speaker: sample.speaker, name: "Sam", faith: sample.faith)
                    : ScriptLibrary.daily(situation, variant: offset, name: "Sam", streak: 5)
            }
            let date = Day.calendar.date(byAdding: .minute, value: 6 * 60 + 30, to: day) ?? day
            let heard = offset > 0 && !(missedYesterday && offset == 1)
            return DailyMessage(date: date, situation: situation, script: script,
                                listened: heard, heardOn: heard ? date : nil, favourite: offset == 3 || offset == 9)
        }

        subscription = Subscription(plan: .yearly, startedAt: Day.daysAgo(2))
        onDemandDates = []
        forgiven = []
        restoresUsed = flags.integer(forKey: "restoresUsed")
        onboarded = true
        save()
    }
    #endif
}
