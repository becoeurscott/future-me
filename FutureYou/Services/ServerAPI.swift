import AuthenticationServices
import CryptoKit
import Foundation
import Security
import UIKit

/// Where the Future You server lives. Read from Config/Secrets.xcconfig by way of Info.plist.
struct ServerConfig {
    let base: URL
    /// True for a server on this computer, used for testing.
    let isLocal: Bool
    let host: String

    /// Nil until a server address is filled in: the app then runs on its local stand-in.
    static var saved: ServerConfig? {
        var host = (Bundle.main.infoDictionary?["FutureYouServerHost"] as? String ?? "")
            .trimmingCharacters(in: .whitespacesAndNewlines)
        #if DEBUG
        // Point at another server for a test run: launch with `-server localhost:8787`, or `-server off`.
        if let other = UserDefaults.standard.string(forKey: "server") { host = other == "off" ? "" : other }
        #endif
        guard !host.isEmpty else { return nil }
        let name = host.split(separator: ":").first.map(String.init) ?? host
        let local = name == "localhost" || name == "127.0.0.1"
        guard let url = URL(string: (local ? "http://" : "https://") + host) else { return nil }
        return ServerConfig(base: url, isLocal: local, host: host)
    }
}

enum ServerError: Error {
    case signedOut
    case offline
    case refused(status: Int, code: String?, problem: String?)
    /// The person closed the Sign in with Apple sheet.
    case cancelled
    case appleFailed

    /// One line for the person using the app. Empty when nothing needs saying.
    var plain: String {
        switch self {
        case .signedOut: "You're signed out. Sign in again to hear your messages in your chosen voice."
        case .offline: "Couldn't reach the server. Check the connection."
        case .refused(let status, _, let problem): problem ?? "The server returned an error (\(status))."
        case .cancelled: ""
        case .appleFailed: "Sign in with Apple didn't finish. Try again."
        }
    }
}

/// The sign-in session is kept in the Keychain, never in plain app storage.
private enum Keychain {
    private static let service = "com.ebenezer.futureme.session"

    private static func query(_ account: String) -> [String: Any] {
        [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service, kSecAttrAccount as String: account]
    }

    static func read(_ account: String) -> String? {
        var query = query(account)
        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        var item: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &item) == errSecSuccess, let data = item as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }

    static func save(_ value: String, for account: String) {
        SecItemDelete(query(account) as CFDictionary)
        var item = query(account)
        item[kSecValueData as String] = Data(value.utf8)
        item[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        SecItemAdd(item as CFDictionary, nil)
    }

    static func remove(_ account: String) {
        SecItemDelete(query(account) as CFDictionary)
    }
}

/// What Apple hands back. The code lets the server cancel the app's access if the account is deleted.
private struct AppleCredential {
    let identityToken: String
    let authorizationCode: String?
}

/// Shows the Sign in with Apple sheet and hands back the token the server checks.
/// No name or email is asked for: the server only needs to know it is the same person each time.
@MainActor
private final class AppleSignIn: NSObject, ASAuthorizationControllerDelegate, ASAuthorizationControllerPresentationContextProviding {
    private var continuation: CheckedContinuation<AppleCredential, Error>?

    static func credential() async throws -> AppleCredential {
        let helper = AppleSignIn()
        return try await helper.run()
    }

    private func run() async throws -> AppleCredential {
        try await withCheckedThrowingContinuation { continuation in
            self.continuation = continuation
            let request = ASAuthorizationAppleIDProvider().createRequest()
            let controller = ASAuthorizationController(authorizationRequests: [request])
            controller.delegate = self
            controller.presentationContextProvider = self
            controller.performRequests()
        }
    }

    private func finish(_ result: Result<AppleCredential, Error>) {
        continuation?.resume(with: result)
        continuation = nil
    }

    func authorizationController(controller: ASAuthorizationController, didCompleteWithAuthorization authorization: ASAuthorization) {
        guard let credential = authorization.credential as? ASAuthorizationAppleIDCredential,
              let data = credential.identityToken, let token = String(data: data, encoding: .utf8) else {
            finish(.failure(ServerError.appleFailed))
            return
        }
        let code = credential.authorizationCode.flatMap { String(data: $0, encoding: .utf8) }
        finish(.success(AppleCredential(identityToken: token, authorizationCode: code)))
    }

    func authorizationController(controller: ASAuthorizationController, didCompleteWithError error: Error) {
        let cancelled = (error as? ASAuthorizationError)?.code == .canceled
        finish(.failure(cancelled ? ServerError.cancelled : ServerError.appleFailed))
    }

    func presentationAnchor(for controller: ASAuthorizationController) -> ASPresentationAnchor {
        let windows = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.flatMap(\.windows)
        return windows.first { $0.isKeyWindow } ?? windows.first ?? ASPresentationAnchor()
    }
}

/// The real server. It writes the messages, holds the ElevenLabs key and makes the audio,
/// so no key is ever inside the app.
final class ServerAPI: FutureYouAPI, RemoteAudio {
    let isPreview = false

    private let config: ServerConfig
    /// The consent the person gave, sent with their recording.
    private var consent = MockAPI.consentVersion

    /// Nil when no server address is set.
    static var configured: ServerAPI? {
        ServerConfig.saved.map(ServerAPI.init)
    }

    private init(config: ServerConfig) {
        self.config = config
    }

    private var account: String { "session@\(config.host)" }

    private var token: String? {
        get { Keychain.read(account) }
        set {
            if let newValue { Keychain.save(newValue, for: account) } else { Keychain.remove(account) }
        }
    }

    var isSignedIn: Bool { token != nil }

    /// The account's ID, read from the session the server gave out. It is the middle part of the token.
    var accountID: String? {
        guard let parts = token?.split(separator: "."), parts.count == 3 else { return nil }
        var text = parts[1].replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
        text += String(repeating: "=", count: (4 - text.count % 4) % 4)
        guard let data = Data(base64Encoded: text) else { return nil }
        return (try? JSONSerialization.jsonObject(with: data) as? [String: Any])?["sub"] as? String
    }

    // MARK: Signing in

    func signInWithApple() async throws {
        // Already signed in on this phone: check the session still works before asking again.
        if token != nil, (try? await send("GET", "/profile")) != nil { return }

        #if DEBUG
        // A server on this computer can sign in without Apple, for testing: launch with `-devLogin YES`.
        if config.isLocal, UserDefaults.standard.bool(forKey: "devLogin") {
            let device = UserDefaults.standard.string(forKey: "futureyou.devDevice") ?? UUID().uuidString
            UserDefaults.standard.set(device, forKey: "futureyou.devDevice")
            try store(session: await send("POST", "/auth/dev", json: ["deviceId": device], signedIn: false))
            return
        }
        #endif

        let apple = try await AppleSignIn.credential()
        var body: [String: Any] = ["identityToken": apple.identityToken]
        if let code = apple.authorizationCode { body["authorizationCode"] = code }
        try store(session: await send("POST", "/auth/apple", json: body, signedIn: false))
    }

    private func store(session data: Data) throws {
        guard let value = Self.object(data)["token"] as? String else {
            throw ServerError.refused(status: 200, code: nil, problem: nil)
        }
        token = value
    }

    // MARK: Profile

    func saveProfile(_ profile: Profile) async throws {
        _ = try await send("PUT", "/profile", json: Self.json(profile))
    }

    private static func json(_ profile: Profile) -> [String: Any] {
        var speaker: [String: Any] = [
            "kind": profile.speaker.kind.rawValue,
            "name": String(profile.speaker.name.prefix(40)),
            "personality": String(profile.speaker.personality.prefix(1200)),
            "relation": String(profile.speaker.relation.prefix(40)),
            "callsYou": String(profile.speaker.callsYou.prefix(40)),
            "sayings": String(profile.speaker.sayings.prefix(400)),
            "memory": String(profile.speaker.memory.prefix(400))
        ]
        if let id = profile.speaker.voiceID {
            speaker["voiceId"] = id
            if let name = profile.speaker.voiceName { speaker["voiceName"] = String(name.prefix(80)) }
        }
        var body: [String: Any] = [
            "firstName": String(profile.firstName.prefix(40)),
            "goal": profile.goal ?? "consistent",
            "goalText": String(profile.goalText.prefix(120)),
            "why": String(profile.why.prefix(600)),
            "stoppedBefore": String(profile.stoppedBefore.prefix(600)),
            "trainingDays": profile.trainingDays.sorted(),
            "messageHour": profile.messageHour,
            "messageMinute": profile.messageMinute,
            "messagesPerDay": profile.messagesPerDay,
            "isAdult": profile.isAdult,
            "timeZone": TimeZone.current.identifier,
            "faith": profile.faith,
            "voiceMode": profile.voiceMode.rawValue,
            "speaker": speaker,
            "answers": json(profile.currentAnswers),
            "followUps": profile.followUps.filter { !$0.typed.isEmpty }.prefix(4).map {
                ["question": String($0.question.prefix(240)), "answer": String($0.typed.prefix(400))]
            }
        ]
        if let hour = profile.activityHour {
            body["activityHour"] = hour
            body["activityMinute"] = profile.activityMinute ?? 0
        }
        return body
    }

    private static func json(_ answers: [String: Answer]) -> [String: Any] {
        answers.mapValues { ["choices": $0.choices, "text": String($0.typed.prefix(600))] as [String: Any] }
    }

    // MARK: Setup questions

    func setupQuestions() async throws -> Data? {
        try await send("GET", "/onboarding", signedIn: false, timeout: 5)
    }

    func followUps(to question: Question, text: String, profile: Profile) async throws -> [FollowUp] {
        var known = profile.currentAnswers
        known[question.id] = nil
        let body = Self.object(try await send("POST", "/onboarding/follow-up",
                                              json: ["question": question.id, "text": String(text.prefix(600)), "answered": Self.json(known)], timeout: 25))
        return (body["questions"] as? [[String: Any]] ?? []).compactMap { item in
            guard let question = item["question"] as? String else { return nil }
            return FollowUp(question: question, options: item["options"] as? [String] ?? [])
        }
    }

    // MARK: How are you really doing?

    private static func note(_ raw: Any?) -> DailyNote? {
        guard let raw = raw as? [String: Any], let text = raw["id"] as? String, let id = UUID(uuidString: text) else { return nil }
        return DailyNote(id: id, day: raw["day"] as? String ?? "", mood: (raw["mood"] as? String).flatMap(Mood.init), text: raw["text"] as? String ?? "")
    }

    func addNote(mood: Mood?, text: String) async throws -> (note: DailyNote, replaced: UUID?) {
        var json: [String: Any] = ["text": String(text.prefix(600))]
        if let mood { json["mood"] = mood.rawValue }
        let body = Self.object(try await send("POST", "/notes", json: json))
        guard let note = Self.note(body["note"]) else { throw ServerError.refused(status: 200, code: nil, problem: nil) }
        return (note, (body["replaced"] as? String).flatMap(UUID.init))
    }

    func remembered() async throws -> Remembered {
        let body = Self.object(try await send("GET", "/notes"))
        return Remembered(notes: (body["notes"] as? [Any] ?? []).compactMap(Self.note),
                          recording: body["recording"] as? String ?? "", noticed: body["noticed"] as? [String] ?? [])
    }

    func forgetNoticed() async throws {
        _ = try await send("DELETE", "/noticed")
    }

    func writeWaitingMessageAgain() async throws -> UUID? {
        let body = Self.object(try await send("POST", "/messages/today/again"))
        return (body["replaced"] as? String).flatMap(UUID.init)
    }

    func forgetRecording() async throws {
        _ = try await send("DELETE", "/voice/transcript")
    }

    func changeNote(_ id: UUID, text: String) async throws {
        _ = try await send("PUT", "/notes/\(id.uuidString.lowercased())", json: ["text": String(text.prefix(600))])
    }

    func deleteNote(_ id: UUID) async throws {
        _ = try await send("DELETE", "/notes/\(id.uuidString.lowercased())")
    }

    // MARK: Voice

    func recordVoiceConsent(version: String) async throws {
        // The server stores consent once it has a profile. It is sent again with the recording.
        consent = version
    }

    func uploadVoiceSamples(_ files: [URL]) async throws {
        guard let file = files.first else { return }
        _ = try await send("POST", "/voice/consent", json: ["version": consent])
        _ = try await send("POST", "/voice/samples", raw: try Data(contentsOf: file), type: "audio/mp4", timeout: 180)
    }

    func createVoiceClone() async throws {
        let body = Self.object(try await send("POST", "/voice/clone", timeout: 180))
        guard body["hasOwnVoice"] as? Bool == true else {
            throw ServerError.refused(status: 200, code: "no_voice", problem: nil)
        }
    }

    func deleteVoice() async throws {
        _ = try await send("DELETE", "/voice")
    }

    func readyVoices() async throws -> [VoiceOption]? {
        let body = Self.object(try await send("GET", "/voices"))
        guard body["configured"] as? Bool == true, let list = body["voices"] as? [[String: Any]] else { return nil }
        let voices = list.compactMap { voice -> VoiceOption? in
            guard let id = voice["id"] as? String, let name = voice["name"] as? String else { return nil }
            return VoiceOption(id: id, name: name, detail: voice["detail"] as? String ?? "ElevenLabs voice")
        }
        return voices.isEmpty ? nil : voices
    }

    // MARK: Setup screens and the app lock

    func reportSetup(steps: [String]) async {
        // Before sign-in there is nobody to count. The screens are sent again with the next one after sign-in.
        guard isSignedIn, !steps.isEmpty else { return }
        _ = try? await send("POST", "/setup/progress", json: ["steps": steps], timeout: 10)
    }

    func appLock() async -> AppLock? {
        guard let data = try? await send("GET", "/app/status", signedIn: false, timeout: 6) else { return nil }
        let body = Self.object(data)
        guard body["locked"] as? Bool == true else { return nil }
        return AppLock(needsUpdate: body["reason"] as? String == "update",
                       message: body["message"] as? String ?? "",
                       updateURL: (body["updateUrl"] as? String).flatMap(URL.init(string:)))
    }

    // MARK: Messages

    func firstMessage() async throws -> DailyMessage {
        try Self.message(in: try await send("POST", "/messages/first"))
    }

    func todayMessage(slot: Int) async throws -> DailyMessage {
        let body = Self.object(try await send("GET", "/messages/today"))
        let list = (body["messages"] as? [[String: Any]] ?? []).compactMap(Self.message)
        guard slot < list.count else { throw ServerError.refused(status: 200, code: "not_due", problem: nil) }
        return list[slot]
    }

    func onDemandMessage() async throws -> DailyMessage {
        do {
            return try Self.message(in: try await send("POST", "/messages/on-demand"))
        } catch ServerError.refused(let status, _, _) where status == 429 {
            throw APIError.dailyLimitReached
        } catch ServerError.refused(_, "subscription_required", _) {
            throw APIError.subscriptionNotFound
        } catch ServerError.refused(_, "not_in_plan", _) {
            throw APIError.notInPlan
        }
    }

    func markHeard(_ id: UUID) async throws {
        _ = try await send("POST", "/messages/\(id.uuidString.lowercased())/heard")
    }

    func setFavourite(_ id: UUID, _ on: Bool) async throws {
        _ = try await send("POST", "/messages/\(id.uuidString.lowercased())/favourite", json: ["favourite": on])
    }

    func setFeedback(_ id: UUID, _ feedback: MessageFeedback?) async throws {
        _ = try await send("POST", "/messages/\(id.uuidString.lowercased())/feedback", json: ["feedback": feedback.map { $0.rawValue as Any } ?? NSNull()])
    }

    private static let situations: [String: Situation] = [
        "dayOne": .dayOne, "gymDay": .gymDay, "afterMiss": .afterMiss,
        "onStreak": .onStreak, "restDay": .restDay, "struggling": .struggling
    ]

    private static func message(in data: Data) throws -> DailyMessage {
        guard let raw = object(data)["message"] as? [String: Any], let message = message(raw) else {
            throw ServerError.refused(status: 200, code: nil, problem: nil)
        }
        return message
    }

    private static func message(_ raw: [String: Any]) -> DailyMessage? {
        guard let text = raw["id"] as? String, let id = UUID(uuidString: text),
              let script = raw["script"] as? String, !script.isEmpty else { return nil }
        let heardAt = date(raw["heardAt"])
        return DailyMessage(
            id: id,
            date: date(raw["createdAt"]) ?? Date(),
            situation: situations[raw["situation"] as? String ?? ""] ?? .gymDay,
            script: script,
            listened: heardAt != nil,
            heardOn: raw["countsForStreak"] as? Bool == true ? heardAt : nil,
            favourite: raw["favourite"] as? Bool ?? false,
            feedback: (raw["feedback"] as? String).flatMap(MessageFeedback.init)
        )
    }

    private static func date(_ value: Any?) -> Date? {
        guard let text = value as? String else { return nil }
        let precise = ISO8601DateFormatter()
        precise.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return precise.date(from: text) ?? ISO8601DateFormatter().date(from: text)
    }

    // MARK: Check-ins, streak and account

    func saveCheckIn(_ checkIn: CheckIn) async throws {
        var body: [String: Any] = ["trained": checkIn.trained]
        if let feeling = checkIn.feeling { body["feeling"] = feeling.rawValue }
        if let obstacle = checkIn.obstacle { body["obstacle"] = obstacle.rawValue }
        _ = try await send("POST", "/checkins", json: body)
    }

    func restoreStreak() async throws {
        _ = try await send("POST", "/streak/restore")
    }

    func deleteAccount() async throws {
        // Never signed in on this phone: there is no account here to remove.
        guard token != nil else { return }
        _ = try await send("DELETE", "/account")
        token = nil
    }

    // MARK: Audio

    func messageAudio(_ id: UUID, voiceKey: String) async throws -> URL? {
        try await audio("/messages/\(id.uuidString.lowercased())/audio", name: "\(id.uuidString)|\(voiceKey)", keep: true)
    }

    func sampleAudio(voiceID: String) async throws -> URL? {
        guard let path = voiceID.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) else { return nil }
        return try await audio("/voices/\(path)/sample", name: "sample|\(voiceID)", keep: false)
    }

    func recapAudio(_ week: RecapFacts, voiceKey: String) async throws -> URL? {
        try await audio("/recap/audio", name: "recap|\(week.trained)|\(week.planned)|\(week.cameBack)|\(voiceKey)", keep: false,
                        json: ["trained": week.trained, "planned": week.planned, "cameBack": week.cameBack])
    }

    /// Downloads audio into the saved-audio folder. Nil means the server has no audio for it.
    private func audio(_ path: String, name: String, keep: Bool, json: [String: Any]? = nil) async throws -> URL? {
        let digest = SHA256.hash(data: Data(name.utf8)).map { String(format: "%02x", $0) }.joined().prefix(32)
        let file = ElevenLabsVoice.folder.appendingPathComponent("\(digest).mp3")
        if keep, FileManager.default.fileExists(atPath: file.path) { return file }
        do {
            let data = try await send(json == nil ? "GET" : "POST", path, json: json, timeout: 120)
            guard !data.isEmpty else { return nil }
            try FileManager.default.createDirectory(at: ElevenLabsVoice.folder, withIntermediateDirectories: true)
            try data.write(to: file, options: .atomic)
            return file
        } catch ServerError.refused(let status, _, _) where status == 404 {
            return nil
        }
    }

    // MARK: Plumbing

    private static func object(_ data: Data) -> [String: Any] {
        ((try? JSONSerialization.jsonObject(with: data)) as? [String: Any]) ?? [:]
    }

    private func send(_ method: String, _ path: String, json: [String: Any]? = nil, raw: Data? = nil, type: String? = nil,
                      signedIn: Bool = true, timeout: TimeInterval = 60) async throws -> Data {
        var request = URLRequest(url: config.base.appendingPathComponent(path))
        request.httpMethod = method
        request.timeoutInterval = timeout
        // The build number, so the server can ask a build that is too old to update.
        if let build = Bundle.main.infoDictionary?["CFBundleVersion"] as? String { request.setValue(build, forHTTPHeaderField: "X-App-Build") }
        if signedIn {
            guard let token else { throw ServerError.signedOut }
            request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        }
        if let json {
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = try JSONSerialization.data(withJSONObject: json)
        } else if let raw {
            request.setValue(type ?? "application/octet-stream", forHTTPHeaderField: "Content-Type")
            request.httpBody = raw
        }

        let data: Data
        let response: URLResponse
        do {
            (data, response) = try await URLSession.shared.data(for: request)
        } catch is CancellationError {
            throw CancellationError()
        } catch {
            if (error as? URLError)?.code == .cancelled { throw CancellationError() }
            throw ServerError.offline
        }

        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        if (200..<300).contains(status) { return data }
        if status == 401, signedIn {
            // The session ended. It is dropped so the app knows to ask for sign-in again.
            token = nil
            throw ServerError.signedOut
        }
        let body = Self.object(data)
        throw ServerError.refused(status: status, code: body["error"] as? String, problem: body["problem"] as? String)
    }
}
