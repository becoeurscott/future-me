import AVFoundation
import Observation

/// Where finished audio comes from when the Future You server makes it.
protocol RemoteAudio: AnyObject {
    /// The audio for a saved message. Nil when the server has none.
    func messageAudio(_ id: UUID, voiceKey: String) async throws -> URL?
    /// One voice saying hello, for the voice picker.
    func sampleAudio(voiceID: String) async throws -> URL?
    /// The weekly recap. The server writes the words itself from these numbers.
    func recapAudio(_ week: RecapFacts, voiceKey: String) async throws -> URL?
}

/// What the weekly recap is about.
struct RecapFacts: Equatable {
    var trained: Int
    var planned: Int
    var cameBack: Bool
}

/// Speaks a message. Real audio comes from the Future You server (or, in a preview build with a key,
/// straight from ElevenLabs), and the player reports how loud the voice is so the aura can follow it.
/// Only the chosen voice ever speaks. When its audio can't be fetched the player says why, and the
/// message can be read instead.
@Observable
final class MessagePlayer: NSObject, AVAudioPlayerDelegate {
    private(set) var currentID: UUID?
    private(set) var isSpeaking = false
    /// True while the audio is being fetched from ElevenLabs.
    private(set) var isLoading = false
    private(set) var isPaused = false
    private(set) var progress: Double = 0
    /// Why the current message can't be played, in plain words. Nil when it can.
    private(set) var voiceNote: String?

    @ObservationIgnored var onFinish: ((UUID) -> Void)?
    /// The voice messages are spoken in, set from the profile. Nil uses the default.
    @ObservationIgnored var voiceID: String?
    /// The server that makes the audio. Nil when the app runs without one.
    @ObservationIgnored var remote: RemoteAudio?
    /// This week's numbers, for the recap.
    @ObservationIgnored var recapFacts: (() -> RecapFacts?)?
    @ObservationIgnored private let voice = ElevenLabsVoice.configured
    @ObservationIgnored private var audio: AVAudioPlayer?
    @ObservationIgnored private var request: Task<Void, Never>?
    @ObservationIgnored private var smoothed = 0.0

    func isCurrent(_ id: UUID) -> Bool { currentID == id }

    /// Starts, pauses or resumes a message. `speaker` overrides the profile's voice, for voice samples.
    /// `recording` is audio that ships with the app.
    func toggle(id: UUID, text: String, situation: Situation, speaker: String? = nil, recording: URL? = nil) {
        guard currentID == id else {
            start(id: id, text: text, situation: situation, speaker: speaker, recording: recording)
            return
        }
        if isLoading { return }
        if let audio {
            if audio.isPlaying {
                audio.pause()
                isSpeaking = false
                isPaused = true
            } else {
                audio.play()
                isSpeaking = true
                isPaused = false
            }
            return
        }
        start(id: id, text: text, situation: situation, speaker: speaker, recording: recording)
    }

    /// Nothing is playing now, and the last message was really spoken, not only read.
    var playedWell: Bool { !isSpeaking && !isLoading && voiceNote == nil }

    /// The message couldn't be played and was read instead. It counts as heard.
    func markRead() {
        guard voiceNote != nil else { return }
        finish()
    }

    func stop() {
        request?.cancel()
        request = nil
        audio?.stop()
        audio = nil
        isSpeaking = false
        isLoading = false
        isPaused = false
        currentID = nil
        progress = 0
        smoothed = 0
    }

    /// How far into the message the voice is, from 0 to 1.
    func position() -> Double {
        guard let audio, audio.duration > 0 else { return progress }
        return audio.currentTime / audio.duration
    }

    /// How loud the voice is right now, from 0 to 1, while audio plays.
    func loudness() -> Double? {
        guard let audio, audio.isPlaying else {
            smoothed = 0
            return nil
        }
        audio.updateMeters()
        let decibels = Double(audio.averagePower(forChannel: 0))
        let raw = max(0, min(1, (decibels + 46) / 38))
        smoothed += (raw - smoothed) * (raw > smoothed ? 0.55 : 0.16)
        return smoothed
    }

    private func start(id: UUID, text: String, situation: Situation, speaker: String?, recording: URL?) {
        stop()
        voiceNote = nil
        currentID = id

        if let recording {
            do { try play(recording) } catch { fail(VoiceError.unplayable.plain) }
            return
        }
        guard remote != nil || voice != nil else {
            fail("Voices play once the app is connected.")
            return
        }
        isLoading = true
        request = Task { @MainActor [weak self] in
            do {
                let file = try await self?.fetch(id: id, text: text, situation: situation, speaker: speaker)
                guard let self, !Task.isCancelled, self.currentID == id, self.isLoading else { return }
                if let file { try self.play(file) } else { self.fail("This can't be played right now.") }
            } catch {
                guard let self, !Task.isCancelled, self.currentID == id, self.isLoading else { return }
                let reason = (error as? ServerError)?.plain ?? (error as? VoiceError)?.plain ?? ""
                self.fail(reason.isEmpty ? "The audio couldn't be played." : reason)
            }
        }
    }

    /// The server makes the audio when there is one. A preview build with a key asks ElevenLabs itself.
    private func fetch(id: UUID, text: String, situation: Situation, speaker: String?) async throws -> URL? {
        guard let remote else {
            return try await voice?.audio(text: text, situation: situation, voiceID: speaker ?? voiceID)
        }
        if let speaker { return try await remote.sampleAudio(voiceID: speaker) }
        if situation == .recap {
            guard let week = recapFacts?() else { return nil }
            return try await remote.recapAudio(week, voiceKey: voiceID ?? "")
        }
        return try await remote.messageAudio(id, voiceKey: voiceID ?? "")
    }

    private func fail(_ note: String) {
        voiceNote = note
        isLoading = false
    }

    private func activateSession() {
        let session = AVAudioSession.sharedInstance()
        try? session.setCategory(.playback, mode: .spokenAudio)
        try? session.setActive(true)
    }

    private func play(_ file: URL) throws {
        let player: AVAudioPlayer
        do {
            player = try AVAudioPlayer(contentsOf: file)
        } catch {
            throw VoiceError.unplayable
        }
        player.delegate = self
        player.isMeteringEnabled = true
        activateSession()
        guard player.play() else { throw VoiceError.unplayable }
        audio = player
        isLoading = false
        isSpeaking = true
    }

    private func finish() {
        isSpeaking = false
        isPaused = false
        progress = 1
        if let id = currentID { onFinish?(id) }
    }

    func audioPlayerDidFinishPlaying(_ player: AVAudioPlayer, successfully flag: Bool) {
        DispatchQueue.main.async {
            guard player === self.audio else { return }
            self.audio = nil
            self.finish()
        }
    }
}

/// Records the user's voice live in the app and reports the sound level.
/// There is no file import on purpose: only a live recording can become a voice.
@MainActor
@Observable
final class VoiceRecorder {
    static let barCount = 44

    private(set) var isRecording = false
    private(set) var elapsed: TimeInterval = 0
    private(set) var levels = Array(repeating: 0.0, count: VoiceRecorder.barCount)
    private(set) var peak = 0.0
    private(set) var noiseFloor = 0.0
    private(set) var permissionDenied = false

    @ObservationIgnored private var recorder: AVAudioRecorder?
    @ObservationIgnored private var timer: Timer?

    /// The voice copy is only as good as this recording, so little of it is squeezed away.
    static let settings: [String: Any] = [
        AVFormatIDKey: Int(kAudioFormatMPEG4AAC),
        AVSampleRateKey: 44_100,
        AVNumberOfChannelsKey: 1,
        AVEncoderAudioQualityKey: AVAudioQuality.high.rawValue,
        AVEncoderBitRateKey: 160_000
    ]

    func start(to url: URL) async {
        guard await AVAudioApplication.requestRecordPermission() else {
            permissionDenied = true
            return
        }
        permissionDenied = false

        let session = AVAudioSession.sharedInstance()
        try? session.setCategory(.playAndRecord, mode: .default, options: [.defaultToSpeaker])
        try? session.setActive(true)

        guard let recorder = try? AVAudioRecorder(url: url, settings: Self.settings) else { return }
        recorder.isMeteringEnabled = true
        recorder.record()
        self.recorder = recorder

        elapsed = 0
        peak = 0
        noiseFloor = 0
        levels = Array(repeating: 0.0, count: Self.barCount)
        isRecording = true

        timer?.invalidate()
        timer = Timer.scheduledTimer(withTimeInterval: 0.06, repeats: true) { [weak self] _ in
            MainActor.assumeIsolated { self?.tick() }
        }
    }

    func stop() {
        timer?.invalidate()
        timer = nil
        recorder?.stop()
        recorder = nil
        isRecording = false
    }

    func reset() {
        stop()
        elapsed = 0
        peak = 0
        noiseFloor = 0
        levels = Array(repeating: 0.0, count: Self.barCount)
    }

    private func tick() {
        guard let recorder, recorder.isRecording else { return }
        recorder.updateMeters()
        let level = max(0, min(1, (Double(recorder.averagePower(forChannel: 0)) + 50) / 50))
        elapsed = recorder.currentTime
        peak = max(peak, level)
        levels.removeFirst()
        levels.append(level)
        noiseFloor = levels.suffix(24).min() ?? 0
    }
}
