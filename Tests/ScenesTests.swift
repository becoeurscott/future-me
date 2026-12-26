import AVFoundation
import XCTest
@testable import FutureYou

/// Which faint picture is behind the aura, and when.
final class ScenesTests: XCTestCase {
    private let filler = String(repeating: "This is the part where nothing special is said at all. ", count: 3)

    func testThePictureFollowsTheWords() {
        let script = "Hey Sam. Open your laptop and look at the project. \(filler)Your kids are watching you try. \(filler)"
        let cues = Backdrop.cues(for: script, situation: .gymDay)
        XCTAssertEqual(cues.map(\.scene), [.work, .together])
        XCTAssertEqual(cues.first?.start, 0)
        XCTAssertGreaterThan(cues[1].start, 0.3)
        XCTAssertLessThan(cues[1].start, 0.7)
    }

    func testAMessageWithNoClearSubjectSettlesOnItsMoment() {
        XCTAssertEqual(Backdrop.cues(for: filler, situation: .onStreak).map(\.scene), [.climb])
        XCTAssertEqual(Backdrop.cues(for: "", situation: .restDay).map(\.scene), [.calm])
    }

    func testAHardMomentStaysCalm() {
        let script = "Work was hard today. \(filler)Your gym shoes can wait. \(filler)"
        XCTAssertEqual(Backdrop.cues(for: script, situation: .struggling), [Backdrop.Cue(start: 0, scene: .calm)])
    }

    func testPicturesNeverFlickerPast() {
        let script = "Work. Kids. Gym. Money. Book. Pray. Work. Kids. Gym. Money. Book. Pray."
        XCTAssertEqual(Backdrop.cues(for: script, situation: .gymDay).count, 1)
        for situation in [Situation.dayOne, .gymDay, .afterMiss, .onStreak, .restDay] {
            for variant in 0..<4 {
                let cues = Backdrop.cues(for: ScriptLibrary.daily(situation, variant: variant, for: Profile(firstName: "Ana", goal: "business")), situation: situation)
                XCTAssertLessThanOrEqual(cues.count, 6)
                XCTAssertFalse(cues.contains { $0.scene == .faith }, "faith is never shown to someone who didn't ask for it")
            }
        }
    }

    func testEveryPictureHasItsClip() {
        for scene in Backdrop.allCases { XCTAssertNotNil(scene.clip, scene.rawValue) }
    }

    /// iPhones play ordinary 8-bit HEVC everywhere; HDR would outshine the close button, and sound would fight the voice.
    func testEveryClipIsSilentAndPlaysOnAnyPhone() async throws {
        for scene in Backdrop.allCases {
            let asset = AVURLAsset(url: try XCTUnwrap(scene.clip))
            let sounds = try await asset.loadTracks(withMediaType: .audio)
            XCTAssertTrue(sounds.isEmpty, scene.rawValue)
            let tracks = try await asset.loadTracks(withMediaType: .video)
            let track = try XCTUnwrap(tracks.first)
            let (looks, formats) = try await track.load(.mediaCharacteristics, .formatDescriptions)
            XCTAssertFalse(looks.contains(.containsHDRVideo), scene.rawValue)
            let atoms = try XCTUnwrap(formats.first?.extensions[.sampleDescriptionExtensionAtoms]?.propertyListRepresentation as? [String: Any])
            let setup = try XCTUnwrap(atoms["hvcC"] as? Data)
            XCTAssertEqual(setup[setup.startIndex + 1] & 0x1F, 1, "\(scene.rawValue) must use the Main profile")
        }
    }
}
