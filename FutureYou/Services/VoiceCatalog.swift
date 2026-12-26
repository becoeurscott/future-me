import Foundation

/// The ready-made voices people choose from. Each is one of ElevenLabs' Infinity voices, which stay
/// available for good. Their old "Default" voices are switched off on December 31, 2026.
///
/// server/src/voices.ts holds the same list for the released app. Change both together.
extension VoiceOption {
    static let ready: [VoiceOption] = [
        VoiceOption(id: "AaOhDHYJ1XLZk74lXhdE", name: "Caleb", detail: "Man · Down-to-earth, with a slight smile"),
        VoiceOption(id: "OZ0L6eISlOejga3XjDFt", name: "Talia", detail: "Woman · Warm, soft and caring"),
        VoiceOption(id: "gOupLcAkjEnguROwi4oS", name: "Darian", detail: "Man · Warm, deep and grounded"),
        VoiceOption(id: "QtY3JBOUKEB5xzrRfOKc", name: "Maisie", detail: "Woman · Friendly and easygoing"),
        VoiceOption(id: "FrS6cKLB1wg4WYgPa9GW", name: "Wyatt", detail: "Man · A calm, experienced mentor"),
        VoiceOption(id: "dvbL7qkNGZY1IqPGZAjM", name: "Elowen", detail: "Woman · Young, bright and lively"),
        VoiceOption(id: "7QN34D2r3hCNwbOYIeK0", name: "Warren", detail: "Man · A relaxed, laid-back friend"),
        VoiceOption(id: "22N9cF8z0o7y23njdyaY", name: "Florence", detail: "Woman · British, graceful and close"),
        VoiceOption(id: "10NkTYmU7tSz3Kkl3Lex", name: "Kaelen", detail: "Man · A gravelly, intense coach"),
        VoiceOption(id: "6WwXjDDEMyNmFG95zycZ", name: "Eldrin", detail: "Man · British, clear and steady"),
    ]

    /// Speaks when nobody has been chosen: Caleb.
    static let standardID = ready[0].id

    /// The voice for people who chose none: the settings file's when it is one of the ten, else Caleb.
    static func standardID(setting: String) -> String {
        let id = currentID(setting)
        return ready.contains { $0.id == id } ? id : standardID
    }

    /// The voice to use for a saved choice: the same one, or its replacement if it was retired.
    static func currentID(_ id: String) -> String { replacements[id] ?? id }

    /// ElevenLabs' retired Default voices, each with the closest voice in the list above.
    private static let replacements: [String: String] = [
        "CwhRBWXzGAHq8TQ4Fs17": "gOupLcAkjEnguROwi4oS", // Roger → Darian
        "EXAVITQu4vr4xnSDxMaL": "OZ0L6eISlOejga3XjDFt", // Sarah → Talia
        "FGY2WhTYpPnrIDTdsKH5": "dvbL7qkNGZY1IqPGZAjM", // Laura → Elowen
        "IKne3meq5aSn9XLyUdCD": "7QN34D2r3hCNwbOYIeK0", // Charlie → Warren
        "JBFqnCBsd6RMkjVDRZzb": "6WwXjDDEMyNmFG95zycZ", // George → Eldrin
        "N2lVS1w4EtoT3dr4eOWO": "10NkTYmU7tSz3Kkl3Lex", // Callum → Kaelen
        "SAz9YHcvj6GT2YYXdXww": "dvbL7qkNGZY1IqPGZAjM", // River → Elowen
        "SOYHLrjzK2X1ezoPC6cr": "10NkTYmU7tSz3Kkl3Lex", // Harry → Kaelen
        "TX3LPaxmHKxFdv7VOQHJ": "AaOhDHYJ1XLZk74lXhdE", // Liam → Caleb
        "Xb7hH8MSUJpSbSDYk0k2": "22N9cF8z0o7y23njdyaY", // Alice → Florence
        "XrExE9yKIg1WjnnlVkGX": "QtY3JBOUKEB5xzrRfOKc", // Matilda → Maisie
        "bIHbv24MWmeRgasZH58o": "7QN34D2r3hCNwbOYIeK0", // Will → Warren
        "cgSgspJ2msm6clMCkdW9": "QtY3JBOUKEB5xzrRfOKc", // Jessica → Maisie
        "cjVigY5qzO86Huf0OWal": "AaOhDHYJ1XLZk74lXhdE", // Eric → Caleb
        "iP95p4xoKVk53GoZ742B": "AaOhDHYJ1XLZk74lXhdE", // Chris → Caleb
        "nPczCjzI2devNBz1zQrb": "gOupLcAkjEnguROwi4oS", // Brian → Darian
        "onwK4e9ZLuTAKqWW03F9": "6WwXjDDEMyNmFG95zycZ", // Daniel → Eldrin
        "pFZP5JQG7iQjIQuC4Bku": "22N9cF8z0o7y23njdyaY", // Lily → Florence
        "pqHfZKP75CvOlQylNhV4": "FrS6cKLB1wg4WYgPa9GW", // Bill → Wyatt
    ]
}

extension Speaker {
    /// Swaps a retired voice for its replacement, name included. The phone's built-in voices are
    /// no longer offered, so one chosen in an early build is cleared and Caleb speaks.
    mutating func useCurrentVoice() {
        if voiceID?.hasPrefix("com.apple.") == true {
            voiceID = nil
            voiceName = nil
        }
        guard let saved = voiceID, VoiceOption.currentID(saved) != saved,
              let voice = VoiceOption.ready.first(where: { $0.id == VoiceOption.currentID(saved) }) else { return }
        voiceID = voice.id
        voiceName = voice.name
    }
}
