import StoreKit
import SwiftUI

/// When to ask for a rating. Everyone gets Apple's own box with the five stars, and the stars go
/// straight to the App Store. Apple allows no star screen of our own, and no sending only happy
/// people to the store (App Review Guidelines 3 and 5.6.1), so nothing here looks at how someone feels.
enum Rating {
    private static let key = "futureyou.rating.asked"
    /// Apple shows its box at most three times a year.
    static let mostPerYear = 3

    /// The days the box was asked for. Kept when an account is deleted, so nobody is asked all over again.
    static var asked: [Date] {
        get { UserDefaults.standard.array(forKey: key) as? [Date] ?? [] }
        set { UserDefaults.standard.set(newValue, forKey: key) }
    }

    /// First after the first message, then after 3 more days of hearing one, then after 14 more.
    static func isDue(asked: [Date], heard: [Date], now: Date = Date()) -> Bool {
        guard let last = asked.max() else { return !heard.isEmpty }
        let yearAgo = Day.calendar.date(byAdding: .day, value: -365, to: now) ?? now
        let recent = asked.filter { $0 > yearAgo }.count
        guard recent < mostPerYear else { return false }
        let daysSince = Set(heard.map { Day.start(of: $0) }).filter { $0 > Day.start(of: last) }.count
        return daysSince >= (recent < 2 ? 3 : 14)
    }
}

private struct AsksForRating: ViewModifier {
    @Environment(\.requestReview) private var requestReview
    let moment: UUID?
    let heard: () -> [Date]
    let free: () -> Bool

    func body(content: Content) -> some View {
        content.task(id: moment) {
            guard moment != nil else { return }
            // Time for the aura to close and the words to arrive. Moving on in the meantime cancels it.
            try? await Task.sleep(nanoseconds: 3_500_000_000)
            guard !Task.isCancelled, free(), Rating.isDue(asked: Rating.asked, heard: heard()) else { return }
            Rating.asked.append(Date())
            requestReview()
        }
    }
}

extension View {
    /// Asks for a rating a moment after a message was heard to the end, when one is due.
    /// `free` is false while something else is open or playing.
    func asksForRating(after moment: UUID?, heard: @escaping () -> [Date], free: @escaping () -> Bool) -> some View {
        modifier(AsksForRating(moment: moment, heard: heard, free: free))
    }
}
