import AVFoundation
import CryptoKit
import Foundation

/// The ElevenLabs account used for speech, voice copies and transcripts.
struct VoiceConfig {
    let apiKey: String
    /// The fallback voice from the settings file. Empty when none was set.
    let voiceID: String
    let model: String

    /// Read from Config/Secrets.xcconfig by way of Info.plist. Nil until a key is filled in.
    static var saved: VoiceConfig? {
        let info = Bundle.main.infoDictionary ?? [:]
        func value(_ key: String) -> String {
            (info[key] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        }
        let key = value("ElevenLabsAPIKey")
        guard !key.isEmpty else { return nil }
        let model = value("ElevenLabsModel")
        return VoiceConfig(apiKey: key, voiceID: value("ElevenLabsVoiceID"), model: model.isEmpty ? "eleven_v4" : model)
    }

    /// The v3 and v4 models act on square-bracket tags. Older models would read the tag aloud.
    var takesTags: Bool { model.hasPrefix("eleven_v3") || model.hasPrefix("eleven_v4") }
}

extension Situation {
    /// How a message for this moment should sound: an ElevenLabs delivery tag and a speaking speed.
    var delivery: (tag: String, speed: Double) {
        switch self {
        case .dayOne: ("[happy]", 1.0)
        case .gymDay: ("[excited]", 1.03)
        case .onStreak: ("[happy]", 1.02)
        case .afterMiss: ("[reassuring]", 0.97)
        case .restDay: ("[thoughtful]", 0.96)
        case .struggling: ("[sympathetic]", 0.94)
        case .recap: ("[thoughtful]", 1.0)
        }
    }
}

/// One voice the user can pick for their messages.
struct VoiceOption: Identifiable, Equatable {
    let id: String
    let name: String
    let detail: String
    /// Identifies this voice's sample line to the player.
    let token = UUID()

    /// True for the iPhone's built-in voices, used until an ElevenLabs key is set.
    var isSystem: Bool { id.hasPrefix("com.apple.") }

    static func == (a: VoiceOption, b: VoiceOption) -> Bool { a.id == b.id }

    /// English voices that ship with the phone. They stand in for the ElevenLabs list in preview builds.
    static var systemVoices: [VoiceOption] {
        var seen = Set<String>()
        return AVSpeechSynthesisVoice.speechVoices()
            .filter { $0.language.hasPrefix("en") && !$0.voiceTraits.contains(.isNoveltyVoice) && seen.insert($0.name).inserted }
            .prefix(8)
            .map { voice in
                let gender = voice.gender == .male ? "Male" : voice.gender == .female ? "Female" : "Voice"
                let region = Locale.current.localizedString(forRegionCode: String(voice.language.suffix(2))) ?? voice.language
                return VoiceOption(id: voice.identifier, name: voice.name, detail: "\(gender) · \(region) · built-in preview voice")
            }
    }
}

enum VoiceError: Error {
    case rejectedKey
    case server(status: Int, message: String?)
    case offline
    case unplayable
    case noVoice

    /// One line for the person using the app.
    var plain: String {
        switch self {
        case .rejectedKey: "ElevenLabs didn't accept the API key."
        case .server(let status, let message): "ElevenLabs returned an error (\(status))" + (message.map { ": \($0)" } ?? ".")
        case .offline: "Couldn't reach ElevenLabs. Check the connection."
        case .unplayable: "The audio from ElevenLabs couldn't be played."
        case .noVoice: "No ElevenLabs voice is chosen yet."
        }
    }
}

/// Everything the app asks of ElevenLabs: speech, the list of voices, a copy of the user's voice,
/// and a written transcript of what they recorded.
///
/// Preview shortcut: the app calls ElevenLabs itself with a key from a Debug-only settings file.
/// In the released app the server makes these calls, so the key never leaves it.
struct ElevenLabsVoice {
    private enum Source {
        case live(VoiceConfig)
        case sample(URL)
    }

    private let source: Source

    /// Nil when no key is set: the app then speaks with the system voice.
    static var configured: ElevenLabsVoice? {
        #if DEBUG
        // Test real-audio playback without an account: launch with `-voiceSample /path/to/audio`.
        if let path = UserDefaults.standard.string(forKey: "voiceSample") {
            return ElevenLabsVoice(source: .sample(URL(fileURLWithPath: path)))
        }
        #endif
        return VoiceConfig.saved.map { ElevenLabsVoice(source: .live($0)) }
    }

    private var config: VoiceConfig? {
        if case .live(let config) = source { return config }
        return nil
    }

    private static let host = "https://api.elevenlabs.io"

    /// Where finished audio is kept on the phone, whoever made it.
    static var folder: URL {
        FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0].appendingPathComponent("voice")
    }

    /// Removes every saved audio file, for when the voice or the account is deleted.
    static func clearSavedAudio() {
        try? FileManager.default.removeItem(at: folder)
    }

    // MARK: Speech

    /// The audio file for this text, from disk if it was made before.
    func audio(text: String, situation: Situation, voiceID: String?) async throws -> URL {
        switch source {
        case .sample(let file):
            guard FileManager.default.fileExists(atPath: file.path) else { throw VoiceError.unplayable }
            return file
        case .live(let config):
            let voice = voiceID.flatMap { $0.isEmpty ? nil : $0 } ?? config.voiceID
            guard !voice.isEmpty else { throw VoiceError.noVoice }
            return try await speech(text: text, situation: situation, voice: voice, config: config)
        }
    }

    private func speech(text: String, situation: Situation, voice: String, config: VoiceConfig) async throws -> URL {
        let delivery = situation.delivery
        let spoken = config.takesTags ? "\(delivery.tag) \(text)" : text

        let digest = SHA256.hash(data: Data("\(voice)|\(config.model)|\(delivery.speed)|\(spoken)".utf8))
        let name = digest.map { String(format: "%02x", $0) }.joined().prefix(32)
        let file = Self.folder.appendingPathComponent("\(name).mp3")
        if FileManager.default.fileExists(atPath: file.path) { return file }

        var settings: [String: Any] = ["similarity_boost": 0.75, "speed": delivery.speed]
        if config.takesTags {
            settings["stability"] = 0.5
        } else {
            // No tags on these models: a lower stability and some style give the voice more feeling.
            settings["stability"] = 0.4
            settings["style"] = 0.35
            settings["use_speaker_boost"] = true
        }

        var request = request("/v1/text-to-speech/\(voice)", query: ["output_format": "mp3_44100_128"], config: config)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try JSONSerialization.data(withJSONObject: [
            "text": spoken, "model_id": config.model, "voice_settings": settings
        ])

        let data = try await send(request)
        try FileManager.default.createDirectory(at: Self.folder, withIntermediateDirectories: true)
        try data.write(to: file, options: .atomic)
        return file
    }

    // MARK: Voices

    /// The ready-made voices on the account, for the picker. Built-in phone voices when there is no key.
    func voices() async throws -> [VoiceOption] {
        guard let config else { return VoiceOption.systemVoices }
        var request = request("/v2/voices", query: ["voice_type": "default", "page_size": "100"], config: config)
        request.httpMethod = "GET"
        let data = try await send(request)
        let body = try JSONSerialization.jsonObject(with: data) as? [String: Any]
        let list = body?["voices"] as? [[String: Any]] ?? []
        return list.compactMap { voice in
            guard let id = voice["voice_id"] as? String, let name = voice["name"] as? String else { return nil }
            let labels = voice["labels"] as? [String: String] ?? [:]
            let parts = [labels["gender"], labels["age"], labels["accent"], labels["description"] ?? labels["descriptive"]]
            let detail = parts.compactMap { $0 }.map { $0.replacingOccurrences(of: "_", with: " ").capitalized }
            return VoiceOption(id: id, name: name, detail: detail.isEmpty ? "ElevenLabs voice" : detail.joined(separator: " · "))
        }
    }

    /// Makes a copy of the user's voice from their own live recording and returns its ID.
    func clone(name: String, recording: URL) async throws -> String? {
        guard let config else { return nil }
        var request = request("/v1/voices/add", config: config)
        request.httpMethod = "POST"
        let form = try Self.form(fields: ["name": name], fileField: "files", file: recording)
        request.setValue(form.contentType, forHTTPHeaderField: "Content-Type")
        request.httpBody = form.body
        let data = try await send(request)
        let body = try JSONSerialization.jsonObject(with: data) as? [String: Any]
        guard let id = body?["voice_id"] as? String else { throw VoiceError.server(status: 200, message: "No voice was returned.") }
        return id
    }

    /// Writes down what was said in a recording. Empty when there is no key.
    func transcribe(_ recording: URL) async throws -> String {
        guard let config else { return "" }
        var request = request("/v1/speech-to-text", config: config)
        request.httpMethod = "POST"
        let form = try Self.form(fields: ["model_id": "scribe_v2"], fileField: "file", file: recording)
        request.setValue(form.contentType, forHTTPHeaderField: "Content-Type")
        request.httpBody = form.body
        let data = try await send(request)
        let body = try JSONSerialization.jsonObject(with: data) as? [String: Any]
        return (body?["text"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
    }

    /// Deletes a voice copy from the ElevenLabs account.
    func remove(voiceID: String) async throws {
        guard let config else { return }
        var request = request("/v1/voices/\(voiceID)", config: config)
        request.httpMethod = "DELETE"
        _ = try await send(request)
    }

    // MARK: Plumbing

    private func request(_ path: String, query: [String: String] = [:], config: VoiceConfig) -> URLRequest {
        var url = URLComponents(string: Self.host + path)!
        if !query.isEmpty { url.queryItems = query.map { URLQueryItem(name: $0.key, value: $0.value) } }
        var request = URLRequest(url: url.url!)
        request.timeoutInterval = 120
        request.setValue(config.apiKey, forHTTPHeaderField: "xi-api-key")
        return request
    }

    private func send(_ request: URLRequest) async throws -> Data {
        let data: Data
        let response: URLResponse
        do {
            (data, response) = try await URLSession.shared.data(for: request)
        } catch is CancellationError {
            throw CancellationError()
        } catch {
            throw VoiceError.offline
        }
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard status == 200, !data.isEmpty else {
            if status == 401 { throw VoiceError.rejectedKey }
            throw VoiceError.server(status: status, message: Self.reason(in: data))
        }
        return data
    }

    /// A multipart form with a few text fields and one audio file.
    private static func form(fields: [String: String], fileField: String, file: URL) throws -> (body: Data, contentType: String) {
        let boundary = "FutureYou-\(UUID().uuidString)"
        var body = Data()
        for (name, value) in fields {
            body.append(Data("--\(boundary)\r\nContent-Disposition: form-data; name=\"\(name)\"\r\n\r\n\(value)\r\n".utf8))
        }
        body.append(Data("--\(boundary)\r\nContent-Disposition: form-data; name=\"\(fileField)\"; filename=\"\(file.lastPathComponent)\"\r\nContent-Type: audio/mp4\r\n\r\n".utf8))
        body.append(try Data(contentsOf: file))
        body.append(Data("\r\n--\(boundary)--\r\n".utf8))
        return (body, "multipart/form-data; boundary=\(boundary)")
    }

    /// Pulls the human-readable reason out of an ElevenLabs error body, whichever shape it has.
    private static func reason(in data: Data) -> String? {
        guard let body = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return nil }
        if let detail = body["detail"] as? [String: Any] { return detail["message"] as? String }
        if let detail = body["detail"] as? String { return detail }
        if let list = body["detail"] as? [[String: Any]] { return list.first?["msg"] as? String }
        return nil
    }
}
