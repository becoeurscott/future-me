import Foundation

/// How a message is spoken: sincerely, with room to feel it. Hard moments, rest days and recaps are slow and
/// soft all the way. Every other message starts close and slow, then builds: the middle gathers strength and
/// runs without a stop after each sentence, and the last thought before the action is the strongest. Eleven v4
/// has no speed setting, so the pace comes from square-bracket cues, "..." and breaks between thoughts. All of
/// it is added only to the text sent for speech. The user reads the script exactly as it was written.
///
/// server/src/performance.ts does the same for the released app. Change both together.
enum Performance {
    private struct Mood {
        let open, gentle, warm, heart, close: String
        /// What fills the beat after the first heartfelt sentence.
        let breath: String
        /// True when the message gathers strength: longer thoughts, and no stop after every sentence.
        let builds: Bool
    }

    private static let tender = Mood(
        open: "[softly] [slowly]", gentle: "[softly] [slowly]", warm: "[warmly] [slowly]",
        heart: "[emotional, tender voice] [slowly]", close: "[softly] [slowly]", breath: "[exhales]", builds: false
    )

    /// First messages, their days, streaks and comebacks: it starts close and rises.
    private static let rising = Mood(
        open: "[warmly] [slowly]", gentle: "[sincere, intimate voice]", warm: "[with growing conviction]",
        heart: "[passionate, emotional voice]", close: "[firm, warm voice] [slowly]", breath: "[short pause]", builds: true
    )

    private static let oneThing = "(?i)\\bone (?:small )?thing\\b"

    /// The script with its spoken delivery added, for the models that act on cues.
    static func perform(_ script: String, for situation: Situation) -> String {
        let mood = [.struggling, .restDay, .recap].contains(situation) ? tender : rising
        // Brackets in the user's own words must not turn into cues.
        let plain = script.swapping("[\\[\\]]", with: "").swapping("\\s+", with: " ")
            .trimmingCharacters(in: .whitespaces)
        guard !plain.isEmpty else { return "" }
        let sentences = plain.swapping("(?<=[.!?…]|[.!?…][\"”’']) ", with: "\n").components(separatedBy: "\n")

        // The hello, with "It's you, a year from now" when that comes second.
        let opening = sentences.count > 2 && wordCount(sentences[0]) <= 4 ? 2 : 1
        // The one small action, and anything said after it.
        let lastFew = max(opening, sentences.count - 3)..<max(opening, sentences.count)
        let closing = lastFew.first { sentences[$0].range(of: oneThing, options: .regularExpression) != nil }
            ?? max(opening, sentences.count - 1)

        var thoughts = [thought(mood.open, sentences[..<opening])]
        let middle = groups(sentences[opening..<closing], least: mood.builds ? 4 : 2)
        for (index, group) in middle.enumerated() {
            if index == middle.count - 1, middle.count > 1 {
                thoughts.append(thought(mood.heart, group, firstBeat: mood.breath, builds: mood.builds))
            } else {
                thoughts.append(thought(index == 0 && middle.count > 2 ? mood.gentle : mood.warm, group, firstBeat: mood.builds ? mood.breath : "[pause]", builds: mood.builds))
            }
        }
        if closing < sentences.count {
            thoughts.append(thought(mood.close, sentences[closing...])
                .swapping("(?i)(\\bone (?:small )?thing[^:.!?]{0,20}): ", with: "$1... [pause] "))
        }
        return thoughts.joined(separator: mood.builds ? " [pause]\n\n" : " [long pause]\n\n")
    }

    private static func wordCount(_ text: String) -> Int { text.split(separator: " ").count }

    /// One "..." in a longer sentence, where a person would take a moment before going on.
    private static func linger(_ sentence: String) -> String {
        guard wordCount(sentence) >= 8 else { return sentence }
        let joined = sentence.swapping("^(\\S+(?:\\s+\\S+){2,}?), (and|but|so|because) ", with: "$1... $2 ")
        return joined == sentence ? sentence.swapping("^([^\\s,]+(?:\\s+[^\\s,]+){2,}), ", with: "$1... ") : joined
    }

    /// A short sentence trails off when a pause follows it.
    private static func trail(_ sentence: String) -> String {
        wordCount(sentence) <= 6 ? sentence.swapping("([^.])\\.$", with: "$1...") : sentence
    }

    /// Joins the sentences of one thought. A building one runs on after its first beat, so short sentences can hit one after another.
    private static func thought(_ cue: String, _ sentences: ArraySlice<String>, firstBeat: String = "[pause]", builds: Bool = false) -> String {
        if builds {
            return "\(cue) " + sentences.enumerated().map { $0.offset == 0 && sentences.count > 2 ? "\($0.element) \(firstBeat)" : $0.element }.joined(separator: " ")
        }
        let spoken = sentences.enumerated().map { index, sentence in
            let line = linger(sentence)
            if index == sentences.count - 1 { return line }
            return "\(trail(line)) \(index == 0 ? firstBeat : "[pause]")"
        }
        return "\(cue) \(spoken.joined(separator: " "))"
    }

    /// Groups of at least this many sentences. The longer groups come last.
    private static func groups(_ sentences: ArraySlice<String>, least: Int) -> [ArraySlice<String>] {
        guard !sentences.isEmpty else { return [] }
        let count = max(1, sentences.count / least)
        let (size, longer) = sentences.count.quotientAndRemainder(dividingBy: count)
        var at = sentences.startIndex
        return (0..<count).map { index in
            let end = at + size + (index >= count - longer ? 1 : 0)
            defer { at = end }
            return sentences[at..<end]
        }
    }
}

private extension String {
    func swapping(_ pattern: String, with template: String) -> String {
        replacingOccurrences(of: pattern, with: template, options: .regularExpression)
    }
}
