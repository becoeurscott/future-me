import XCTest
@testable import FutureYou

/// Which questions a person gets, and what is done with the answers.
final class SetupTests: XCTestCase {
    private func ids(_ profile: Profile) -> [String] { Catalogue.current.path(for: profile).map(\.id) }

    private func person(_ areas: String..., change: (inout Profile) -> Void = { _ in }) -> Profile {
        var profile = Profile()
        profile[answer: "priorities"] = Answer(choices: areas)
        change(&profile)
        return profile
    }

    func testEachPriorityOpensItsOwnQuestions() {
        XCTAssertFalse(ids(person("work")).contains { $0.hasPrefix("faith") }, "faith is only asked of people who chose it")
        XCTAssertTrue(ids(person("work")).contains("workHard"))
        XCTAssertTrue(ids(person("love")).contains("loveNow"))
        XCTAssertFalse(ids(person("love")).contains("workHard"))
        // The longer branch follows what was picked first.
        XCTAssertTrue(ids(person("work", "money")).contains("workWant"))
        XCTAssertFalse(ids(person("money", "work")).contains("workWant"))
        XCTAssertTrue(ids(person("money", "work")).contains("workHard"))
        let mixed = ids(person("money", "work"))
        XCTAssertLessThan(mixed.firstIndex(of: "moneyBlock")!, mixed.firstIndex(of: "workHard")!, "the first pick is asked about first")
    }

    func testAnswersOpenAndCloseLaterQuestions() {
        var profile = person("faith")
        XCTAssertFalse(ids(profile).contains("faithUse"))
        profile[answer: "faithTradition"] = Answer(text: "Sikh")
        XCTAssertTrue(ids(profile).contains("faithUse"), "a typed faith counts")
        profile[answer: "faithTradition"] = Answer(choices: ["christian"])
        profile[answer: "faithUse"] = Answer(choices: ["yes"])
        XCTAssertTrue(ids(profile).contains("faithStory"))
        XCTAssertTrue(profile.usesBible)

        // Backing out of faith leaves nothing of it behind.
        profile[answer: "priorities"] = Answer(choices: ["work"])
        XCTAssertFalse(ids(profile).contains { $0.hasPrefix("faith") })
        XCTAssertNil(profile.currentAnswers["faithTradition"])
        XCTAssertFalse(profile.usesBible)
    }

    func testOnlySportIsCalledTraining() {
        for goal in Catalogue.current.goals {
            let profile = Profile(firstName: "Ana", goal: goal.id)
            guard goal.sport != true else {
                XCTAssertEqual(profile.scheduleTitle, "When do you train?")
                continue
            }
            var spoken = [profile.scheduleTitle, profile.doneQuestion, ScriptLibrary.first(for: profile)]
            for situation in [Situation.gymDay, .afterMiss, .onStreak, .restDay, .struggling] {
                spoken.append(ScriptLibrary.daily(situation, variant: 0, for: profile))
            }
            for text in spoken {
                XCTAssertNil(text.range(of: "\\b(train|training|gym|workout|session)\\b", options: [.regularExpression, .caseInsensitive]), text)
                XCTAssertFalse(text.contains("{"), text)
            }
        }
        XCTAssertEqual(Profile(goal: "readBible").scheduleTitle, "When will you make time for reading the Bible?")
    }

    func testATypedGoalIsKeptAsWritten() {
        let profile = Profile(goal: Profile.customGoal, goalText: "Finish my novel.")
        XCTAssertTrue(profile.hasGoal)
        XCTAssertEqual(profile.goalTitle, "Finish my novel.")
        XCTAssertTrue(ScriptLibrary.first(for: profile).contains("You told me what you're working toward: Finish my novel."))
        XCTAssertFalse(Profile(goal: Profile.customGoal, goalText: "  ").hasGoal)
    }

    func testGoalIdeasFollowThePriorities() {
        let ideas = Catalogue.current.goals(for: person("faith", "money"))
        XCTAssertEqual(ideas.fitting.first?.id, "readBible")
        XCTAssertTrue(ideas.fitting.contains { $0.id == "business" })
        XCTAssertFalse(ideas.fitting.contains { $0.sport == true })
        XCTAssertEqual(ideas.fitting.count + ideas.others.count, Catalogue.current.goals.count)
    }

    @MainActor
    func testTheSetupPathFollowsTheAnswers() {
        var profile = person("work")
        var path = OnboardingFlow.path(for: profile)
        XCTAssertEqual(Array(path.prefix(4)), [.welcome, .question("priorities"), .goal, .account])
        XCTAssertEqual(path.last, .summary)
        XCTAssertFalse(path.contains(.describe))
        XCTAssertTrue(path.contains(.question("companion")))
        profile.speaker.kind = .someone
        profile.followUps = [FollowUp(question: "What part?", options: [])]
        path = OnboardingFlow.path(for: profile)
        XCTAssertTrue(path.contains(.describe))
        XCTAssertFalse(path.contains(.question("companion")), "someone real already has a manner")
        XCTAssertEqual(path.firstIndex(of: .followUp(0)), path.firstIndex(of: .question("lately")).map { $0 + 1 })
    }

    func testAProfileFromAnOlderVersionStillOpens() throws {
        let old = #"{"firstName":"Ana","goal":"loseWeight","why":"My kids","stoppedBefore":"","trainingDays":[2,4],"messageHour":7,"messageMinute":0,"isAdult":true,"voiceMode":"standard","speaker":{"kind":"futureMe","name":"","personality":""},"faith":true,"aboutMe":"","messagesPerDay":2}"#
        let profile = try JSONDecoder().decode(Profile.self, from: Data(old.utf8))
        XCTAssertEqual(profile.goalTitle, "Get moving again")
        XCTAssertTrue(profile.isSport)
        XCTAssertTrue(profile.usesBible, "they had asked for it")
        XCTAssertEqual(profile.trainingDays, [2, 4])
        XCTAssertNil(profile.activityHour)
        XCTAssertEqual(try JSONDecoder().decode(Profile.self, from: JSONEncoder().encode(profile)), profile)
    }

    func testABrokenQuestionFileIsRefused() {
        XCTAssertNil(Catalogue.decode(Data("{}".utf8)))
        XCTAssertNil(Catalogue.decode(Data(#"{"questions":[{"id":"why","kind":"text"}],"goals":[]}"#.utf8)))
    }
}
