import XCTest
@testable import FutureYou

/// When someone is asked for a rating.
final class RatingTests: XCTestCase {
    private func heard(_ days: ClosedRange<Int>) -> [Date] { days.map { Day.daysAgo($0) } }

    func testAskedAfterTheFirstMessage() {
        XCTAssertFalse(Rating.isDue(asked: [], heard: []))
        XCTAssertTrue(Rating.isDue(asked: [], heard: [Date()]))
        XCTAssertFalse(Rating.isDue(asked: [Date()], heard: [Date(), Date()]), "not twice on one day")
    }

    func testAskedAgainAfterDaysOfUse() {
        XCTAssertFalse(Rating.isDue(asked: [Day.daysAgo(30)], heard: []), "time alone is not use")
        XCTAssertFalse(Rating.isDue(asked: [Day.daysAgo(2)], heard: heard(0...2)))
        XCTAssertTrue(Rating.isDue(asked: [Day.daysAgo(3)], heard: heard(0...3)))
        // The third time waits longer.
        let twice = [Day.daysAgo(17), Day.daysAgo(14)]
        XCTAssertFalse(Rating.isDue(asked: twice, heard: heard(1...17)))
        XCTAssertTrue(Rating.isDue(asked: twice, heard: heard(0...17)))
    }

    func testNeverMoreThanThreeTimesAYear() {
        XCTAssertFalse(Rating.isDue(asked: [Day.daysAgo(100), Day.daysAgo(90), Day.daysAgo(60)], heard: heard(0...100)))
        XCTAssertTrue(Rating.isDue(asked: [Day.daysAgo(500), Day.daysAgo(450), Day.daysAgo(400)], heard: heard(0...10)))
    }
}
