import AVFoundation
import Observation

/// Speaks a message. With an ElevenLabs key and voice set, it plays real audio and reports how loud
/// the voice is, so the aura can follow it. Without them, or if ElevenLabs fails, it falls back to
/// the system voice and reports each word as it starts.
@Observable
final class MessagePlayer: NSObject, AVSpeechSynthesizerDelegate, AVAudioPlayerDelegate {
    private(set) var currentID: UUID?
    private(set) var isSpeaking = false
    /// True while the audio is being fetched from ElevenLabs.
    private(set) var isLoading = false
    private(set) var isPaused = false
    private(set) var spokenRange: NSRange?
    private(set) var progress: Double = 0
    /// When the word being spoken began (system voice only). The aura pulses from this.
    private(set) var wordAt: Date?
    /// Why the last message was not spoken by ElevenLabs, in plain words. Nil when it was.
    private(set) var voiceNote: String?

    @ObservationIgnored var onFinish: ((UUID) -> Void)?
    /// The voice messages are spoken in, set from the profile. Nil uses the default.
    @ObservationIgnored var voiceID: String?
    @ObservationIgnored private let voice = ElevenLabsVoice.configured
    @ObservationIgnored private let synthesizer = AVSpeechSynthesizer()
    @ObservationIgnored private var active: AVSpeechUtterance?
    @ObservationIgnored private var audio: AVAudioPlayer?
    @ObservationIgnored private var request: Task<Void, Never>?
    @ObservationIgnored private var length = 1
    @ObservationIgnored private var smoothed = 0.0

    override init() {
        super.init()
        synthesizer.delegate = self
    }

    /// True when messages are spoken by the system voice instead of ElevenLabs.
    var usesSystemVoice: Bool { voice == nil || voiceNote != nil }

    func isCurrent(_ id: UUID) -> Bool { currentID == id }

    /// Starts, pauses or resumes a message. `speaker` overrides the profile's voice, for voice samples.
    func toggle(id: UUID, text: String, situation: Situation, speaker: String? = nil) {
        guard currentID == id else {
            start(id: id, text: text, situation: situation, speaker: speaker)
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
        if active != nil, synthesizer.isPaused {
            synthesizer.continueSpeaking()
            isSpeaking = true
            isPaused = false
        } else if active != nil, synthesizer.isSpeaking {
            synthesizer.pauseSpeaking(at: .word)
            isSpeaking = false
            isPaused = true
        } else {
            start(id: id, text: text, situation: situation, speaker: speaker)
        }
    }

    func stop() {
        request?.cancel()
        request = nil
        audio?.stop()
        audio = nil
        active = nil
        synthesizer.stopSpeaking(at: .immediate)
        isSpeaking = false
        isLoading = false
        isPaused = false
        currentID = nil
        spokenRange = nil
        wordAt = nil
        progress = 0
        smoothed = 0
    }

    /// How loud the voice is right now, from 0 to 1, while real audio plays. Nil for the system voice.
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

    private func start(id: UUID, text: String, situation: Situation, speaker: String?) {
        stop()
        voiceNote = nil
        currentID = id
        length = max(1, (text as NSString).length)

        // A built-in phone voice is spoken on the device. Anything else is an ElevenLabs voice.
        let chosen = speaker ?? voiceID
        let builtIn = chosen.flatMap { $0.hasPrefix("com.apple.") ? $0 : nil }
        guard let voice, builtIn == nil else {
            speak(text, builtIn: builtIn)
            return
        }
        isLoading = true
        request = Task { @MainActor [weak self] in
            do {
                let file = try await voice.audio(text: text, situation: situation, voiceID: chosen)
                guard let self, !Task.isCancelled, self.currentID == id, self.isLoading else { return }
                try self.play(file)
            } catch {
                guard let self, !Task.isCancelled, self.currentID == id, self.isLoading else { return }
                self.voiceNote = (error as? VoiceError)?.plain ?? VoiceError.unplayable.plain
                self.isLoading = false
                self.speak(text, builtIn: nil)
            }
        }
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

    private func speak(_ text: String, builtIn: String?) {
        activateSession()
        let utterance = AVSpeechUtterance(string: text)
        utterance.voice = builtIn.flatMap { AVSpeechSynthesisVoice(identifier: $0) } ?? AVSpeechSynthesisVoice(language: "en-US")
        utterance.rate = 0.47
        utterance.pitchMultiplier = 0.96

        active = utterance
        isSpeaking = true
        synthesizer.speak(utterance)
    }

    private func finish() {
        isSpeaking = false
        isPaused = false
        spokenRange = nil
        wordAt = nil
        progress = 1
        if let id = currentID { onFinish?(id) }
    }

    func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer,
                           willSpeakRangeOfSpeechString characterRange: NSRange,
                           utterance: AVSpeechUtterance) {
        DispatchQueue.main.async {
            guard utterance === self.active else { return }
            self.spokenRange = characterRange
            self.wordAt = Date()
            self.progress = min(1, Double(characterRange.location + characterRange.length) / Double(self.length))
        }
    }

    func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
        DispatchQueue.main.async {
            guard utterance === self.active else { return }
            self.active = nil
            self.finish()
        }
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

    func start(to url: URL) async {
        guard await AVAudioApplication.requestRecordPermission() else {
            permissionDenied = true
            return
        }
        permissionDenied = false

        let session = AVAudioSession.sharedInstance()
        try? session.setCategory(.playAndRecord, mode: .default, options: [.defaultToSpeaker])
        try? session.setActive(true)

        let settings: [String: Any] = [
            AVFormatIDKey: Int(kAudioFormatMPEG4AAC),
            AVSampleRateKey: 44_100,
            AVNumberOfChannelsKey: 1,
            AVEncoderAudioQualityKey: AVAudioQuality.high.rawValue
        ]
        guard let recorder = try? AVAudioRecorder(url: url, settings: settings) else { return }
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
