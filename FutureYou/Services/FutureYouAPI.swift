import Foundation

/// The app only ever talks to the Future You server. The server holds the secret keys,
/// calls the voice service and the AI writer, and decides what the cloned voice may say.
/// Each method maps to one endpoint in the app structure.
protocol FutureYouAPI: AnyObject {
    /// True while the app runs against the local stand-in instead of the real server.
    var isPreview: Bool { get }

    func signInWithApple() async throws                    // POST /auth/apple
    func saveProfile(_ profile: Profile) async throws      // PUT /profile
    func recordVoiceConsent(version: String) async throws  // POST /voice/consent
    func uploadVoiceSamples(_ files: [URL]) async throws   // POST /voice/samples
    func createVoiceClone() async throws                   // POST /voice/clone
    func deleteVoice() async throws                        // DELETE /voice
    /// The day-one message. Safe to ask for again during setup, after a new voice is chosen.
    func firstMessage() async throws -> DailyMessage           // POST /messages/first
    /// `slot` is 0 for the first message of the day, 1 for the second, 2 for the third.
    func todayMessage(slot: Int) async throws -> DailyMessage  // GET /messages/today
    func onDemandMessage() async throws -> DailyMessage    // POST /messages/on-demand
    func saveCheckIn(_ checkIn: CheckIn) async throws      // POST /checkins
    func deleteAccount() async throws                      // DELETE /account
}

enum APIError: LocalizedError {
    case dailyLimitReached

    var errorDescription: String? {
        switch self {
        case .dailyLimitReached: "You've used both extra messages for today."
        }
    }
}

/// Local stand-in for the server so the whole app can be used before the backend exists.
/// It keeps its own copy of the profile and check-ins, the way the server would.
/// Signing in and deleting the account already use the real server.
final class MockAPI: FutureYouAPI {
    static let consentVersion = "2026-12-v1"

    let isPreview = true

    private var profile = Profile()
    private var checkIns: [CheckIn] = []
    private var sentCount = 0
    private var onDemandToday: [Date] = []

    func seed(profile: Profile, checkIns: [CheckIn], sentCount: Int) {
        self.profile = profile
        self.checkIns = checkIns
        self.sentCount = sentCount
    }

    func signInWithApple() async throws {
        try await ServerAccount.signIn()
    }

    func saveProfile(_ profile: Profile) async throws {
        self.profile = profile
        try await pause(0.2)
    }

    func recordVoiceConsent(version: String) async throws {
        try await pause(0.2)
    }

    func uploadVoiceSamples(_ files: [URL]) async throws {
        try await pause(1.0)
    }

    func createVoiceClone() async throws {
        try await pause(1.4)
    }

    func deleteVoice() async throws {
        try await pause(0.5)
    }

    func firstMessage() async throws -> DailyMessage {
        try await pause(1.2)
        sentCount = max(sentCount, 1)
        let name = profile.firstName.isEmpty ? "friend" : profile.firstName
        let goal = profile.goal ?? .consistent
        let script = profile.speaker.isSomeone || profile.faith
            ? ScriptLibrary.composedFirst(speaker: profile.speaker, name: name, goal: goal, why: profile.why, faith: profile.faith)
            : ScriptLibrary.first(name: name, goal: goal, why: profile.why)
        return DailyMessage(situation: .dayOne, script: script)
    }

    func todayMessage(slot: Int) async throws -> DailyMessage {
        try await pause(1.2)
        let name = profile.firstName.isEmpty ? "friend" : profile.firstName
        defer { sentCount += 1 }

        // The future self speaking plainly uses the first-person library. Anyone else, or a
        // faith-based message, is built from parts.
        let composed = profile.speaker.isSomeone || profile.faith

        if sentCount == 0 {
            let goal = profile.goal ?? .consistent
            let script = composed
                ? ScriptLibrary.composedFirst(speaker: profile.speaker, name: name, goal: goal, why: profile.why, faith: profile.faith)
                : ScriptLibrary.first(name: name, goal: goal, why: profile.why)
            return DailyMessage(situation: .dayOne, script: script)
        }

        let streak = Streak.count(checkIns: checkIns, trainingDays: profile.trainingDays)
        let yesterday = Day.daysAgo(1)
        let missedYesterday = profile.trainingDays.contains(Day.index(of: yesterday))
            && !checkIns.contains { Day.same($0.date, yesterday) && $0.trained }

        let situation: Situation
        if !profile.trainingDays.contains(Day.index(of: Date())) {
            situation = .restDay
        } else if missedYesterday {
            situation = .afterMiss
        } else if streak >= 3 {
            situation = .onStreak
        } else {
            situation = .gymDay
        }

        let variant = (Day.calendar.ordinality(of: .day, in: .year, for: Date()) ?? 0) + slot
        let script = composed
            ? ScriptLibrary.composed(situation, variant: variant, speaker: profile.speaker, name: name, faith: profile.faith)
            : ScriptLibrary.daily(situation, variant: variant, name: name, streak: streak)
        return DailyMessage(situation: situation, script: script)
    }

    func onDemandMessage() async throws -> DailyMessage {
        onDemandToday.removeAll { !Day.same($0, Date()) }
        guard onDemandToday.count < 2 else { throw APIError.dailyLimitReached }
        try await pause(2.2)
        onDemandToday.append(Date())
        let name = profile.firstName.isEmpty ? "friend" : profile.firstName
        let script = profile.speaker.isSomeone || profile.faith
            ? ScriptLibrary.composed(.struggling, variant: onDemandToday.count, speaker: profile.speaker, name: name, faith: profile.faith)
            : ScriptLibrary.daily(.struggling, variant: onDemandToday.count, name: name, streak: 0)
        return DailyMessage(situation: .struggling, script: script)
    }

    func saveCheckIn(_ checkIn: CheckIn) async throws {
        checkIns.removeAll { Day.same($0.date, checkIn.date) }
        checkIns.append(checkIn)
    }

    func deleteAccount() async throws {
        try await ServerAccount.delete()
        profile = Profile()
        checkIns = []
        sentCount = 0
        onDemandToday = []
    }

    private func pause(_ seconds: Double) async throws {
        try await Task.sleep(nanoseconds: UInt64(seconds * 1_000_000_000))
    }
}

/// The result of turning the user's live recording into their own voice.
struct OwnVoice {
    /// What they said, written down. Empty when it could not be transcribed.
    var aboutMe = ""
    /// The ElevenLabs voice made from the recording. Nil in preview builds without a key.
    var voiceID: String?
    /// What went wrong, in plain words, if anything did.
    var problem: String?
    var cloneFailed = false

    /// Sends the recording to be written down and copied, then deletes it from the phone.
    /// Preview shortcut: with a key the app calls ElevenLabs itself; in the released app the server does.
    @MainActor
    static func make(from recording: URL, api: FutureYouAPI, afterTranscript: () -> Void = {}) async -> OwnVoice {
        var result = OwnVoice()
        defer { try? FileManager.default.removeItem(at: recording) }

        guard let voice = ElevenLabsVoice.configured else {
            try? await api.uploadVoiceSamples([recording])
            afterTranscript()
            try? await api.createVoiceClone()
            return result
        }
        do {
            result.aboutMe = try await voice.transcribe(recording)
        } catch {
            result.problem = "What you said couldn't be written down. " + ((error as? VoiceError)?.plain ?? "")
        }
        afterTranscript()
        do {
            // The voice is named with a random tag, not the person's name.
            result.voiceID = try await voice.clone(name: "Future You voice \(UUID().uuidString.prefix(6))", recording: recording)
        } catch {
            result.cloneFailed = true
            result.problem = "Your voice couldn't be created, so a standard voice is used for now. " + ((error as? VoiceError)?.plain ?? "")
        }
        return result
    }
}
