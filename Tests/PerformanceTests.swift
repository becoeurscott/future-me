import AVFoundation
import XCTest
@testable import FutureYou

/// The spoken delivery and the voice list. server/test/voice.test.ts checks the same things there.
final class PerformanceTests: XCTestCase {
    func testAHardMomentIsSlowAndSoftFromBeginningToEnd() {
        let script = "Hey Sam. It's you, a year from now. Today hurt. That was a lot to carry in one day. It says nothing about who you are, and it doesn't undo what you've built. I'm right here. One thing: drink a glass of water."
        XCTAssertEqual(Performance.perform(script, for: .struggling), [
            "[softly] [slowly] Hey Sam... [pause] It's you, a year from now. [long pause]",
            "[warmly] [slowly] Today hurt... [pause] That was a lot to carry in one day. [long pause]",
            "[emotional, tender voice] [slowly] It says nothing about who you are... and it doesn't undo what you've built. [exhales] I'm right here. [long pause]",
            "[softly] [slowly] One thing... [pause] drink a glass of water."
        ].joined(separator: "\n\n"))
    }

    func testEveryOtherMessageStartsCloseThenBuilds() {
        let script = ScriptLibrary.daily(.gymDay, variant: 0, for: Profile(firstName: "Sam", goal: "consistent", why: "My kids."))
        XCTAssertEqual(Performance.perform(script, for: .gymDay), [
            "[warmly] [slowly] Hey Sam... [pause] It's you, a year from now. [pause]",
            "[sincere, intimate voice] There are two versions of today. [short pause] In one of them you meant to. In the other one you did. They start out exactly the same, and they split at one small moment. [pause]",
            "[with growing conviction] This is that moment. [short pause] You told me why. You said: My kids. That is still true right now, whether you feel like it or not. [pause]",
            "[passionate, emotional voice] And you can stop waiting for the feeling. [short pause] The feeling is always late. It turns up after you've begun, and then it takes all the credit. So today, for training, you go first. Let the feeling catch up with you. [pause]",
            "[firm, warm voice] [slowly] Before you do anything else: put your training shoes by the door."
        ].joined(separator: "\n\n"))
    }

    func testNoWordIsLostAndOddTextIsHandled() {
        for situation in [Situation.dayOne, .gymDay, .onStreak, .afterMiss, .restDay, .struggling, .recap] {
            for variant in 0..<4 {
                let script = ScriptLibrary.daily(situation, variant: variant, for: Profile(firstName: "Sam", goal: "consistent"))
                XCTAssertEqual(words(Performance.perform(script, for: situation)), words(script))
            }
        }
        XCTAssertEqual(Performance.perform("", for: .gymDay), "")
        XCTAssertEqual(Performance.perform("Hello", for: .struggling), "[softly] [slowly] Hello")
        XCTAssertFalse(Performance.perform("You said: [shouting] get up. Go now.", for: .dayOne).contains("[shouting]"))
    }

    func testTheRecordingQualityIsOneThePhoneCanMake() throws {
        let file = FileManager.default.temporaryDirectory.appendingPathComponent("quality.m4a")
        defer { try? FileManager.default.removeItem(at: file) }
        let audio = try AVAudioFile(forWriting: file, settings: VoiceRecorder.settings)
        let second = try XCTUnwrap(AVAudioPCMBuffer(pcmFormat: audio.processingFormat, frameCapacity: 44_100))
        second.frameLength = second.frameCapacity
        XCTAssertNoThrow(try audio.write(from: second))
    }

    func testNoNameIsEverMadeUp() {
        for situation in [Situation.dayOne, .gymDay, .onStreak, .afterMiss, .restDay, .struggling] {
            for variant in 0..<4 {
                let script = ScriptLibrary.daily(situation, variant: variant, for: Profile(goal: "project"))
                XCTAssertNotNil(script.range(of: "^(Hey|Morning|Good morning)\\. ", options: .regularExpression), script)
                XCTAssertFalse(script.contains("{") || script.contains("friend"), script)
            }
        }
        XCTAssertTrue(ScriptLibrary.first(for: Profile()).hasPrefix("Hey. It's you"))
        XCTAssertTrue(ScriptLibrary.recap(name: "", trained: 2, planned: 3, cameBack: true).hasPrefix("Here's your week."))
        XCTAssertTrue(ScriptLibrary.sampleLine(speaker: Speaker()).hasPrefix("Hey. It's you"))
        XCTAssertTrue(ScriptLibrary.daily(.gymDay, variant: 0, for: Profile(firstName: "Ana")).contains("Ana"))
    }

    @MainActor
    func testNoOtherVoiceStepsIn() {
        // Nothing is connected here, so the message can only be read, and reading it counts.
        let player = MessagePlayer()
        var finished: UUID?
        player.onFinish = { finished = $0 }
        let id = UUID()
        player.toggle(id: id, text: "Hey.", situation: .dayOne)
        XCTAssertFalse(player.isSpeaking)
        XCTAssertNotNil(player.voiceNote)
        XCTAssertNil(finished)
        player.markRead()
        XCTAssertEqual(finished, id)
        XCTAssertNotNil(Bundle.main.url(forResource: "welcome", withExtension: "mp3"), "the first screen has its recording")
        XCTAssertEqual(Profile().voiceLine, "AI-generated voice: Caleb")
        XCTAssertEqual(ScriptLibrary.recap(name: "Sam", trained: 2, planned: 3, cameBack: true),
                       "Sam, here's your week. So far you've shown up on 2 of the 3 days you planned. You missed a day and came back the next time. That return is the habit. Next week, keep the same days. One small thing: decide now what time you'll start on the first one.")
    }

    func testARetiredVoiceBecomesItsReplacement() {
        XCTAssertEqual(Set(VoiceOption.ready.map(\.id)).count, 10)
        XCTAssertEqual(VoiceOption.ready.first?.name, "Caleb")
        var speaker = Speaker(voiceID: "EXAVITQu4vr4xnSDxMaL", voiceName: "Sarah")
        speaker.useCurrentVoice()
        XCTAssertEqual(speaker.voiceName, "Talia")
        let kept = speaker
        speaker.useCurrentVoice()
        XCTAssertEqual(speaker, kept)

        var phone = Speaker(voiceID: "com.apple.voice.compact.en-US.Samantha", voiceName: "Samantha")
        phone.useCurrentVoice()
        XCTAssertNil(phone.voiceID, "the phone's built-in voices are gone")
        XCTAssertNil(phone.voiceName)
    }

    private func words(_ text: String) -> [String] {
        text.replacingOccurrences(of: "\\[[^\\]]*\\]", with: " ", options: .regularExpression)
            .components(separatedBy: CharacterSet.alphanumerics.union(CharacterSet(charactersIn: "'’")).inverted)
            .filter { !$0.isEmpty }
    }
}
