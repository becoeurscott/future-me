import StoreKitTest
import XCTest
@testable import FutureYou

/// Buys the plans against Xcode's stand-in for the App Store (Tests/Products.storekit).
@MainActor
final class StoreTests: XCTestCase {
    private var session: SKTestSession!

    override func setUp() async throws {
        session = try SKTestSession(configurationFileNamed: "Products")
        session.resetToDefaultState()
        session.clearTransactions()
        session.disableDialogs = true
    }

    func testNothingBoughtMeansNotSubscribed() async {
        let store = Store()
        await store.refresh()
        XCTAssertTrue(store.checked)
        XCTAssertFalse(store.subscribed)
        XCTAssertEqual(store.summary, "Not subscribed")
    }

    func testPlansLoadWithPricesAndTheFreeWeek() async {
        let store = Store()
        await store.loadProducts()
        XCTAssertEqual(store.products.count, 3)
        XCTAssertEqual(store.price(.yearly), "$79.99")
        XCTAssertEqual(store.price(.monthly), "$9.99")
        XCTAssertEqual(store.price(.weekly), "$4.99")
        XCTAssertEqual(store.onSale, [.yearly, .monthly, .weekly])
        XCTAssertEqual(store.yearlySaving, 33)
        XCTAssertTrue(store.offersTrial)
    }

    func testBuyingYearlyStartsTheFreeWeekAndUnlocks() async throws {
        let store = Store()
        let bought = try await store.purchase(.yearly)
        XCTAssertTrue(bought)
        XCTAssertEqual(store.activePlan, .yearly)
        XCTAssertTrue(store.inTrial)
        XCTAssertTrue(store.summary.hasPrefix("Yearly · free until"))

        // The free week can only be used once.
        let later = Store()
        await later.loadProducts()
        XCTAssertFalse(later.offersTrial)
    }

    func testBuyingWeeklyUnlocksWithoutATrial() async throws {
        let store = Store()
        let bought = try await store.purchase(.weekly)
        XCTAssertTrue(bought)
        XCTAssertEqual(store.activePlan, .weekly)
        XCTAssertFalse(store.inTrial)
        XCTAssertEqual(store.summary, "Weekly · $4.99")
    }

    func testAnEarlierPurchaseIsFoundOnTheNextLaunch() async throws {
        _ = try await Store().purchase(.weekly)
        // A new Store stands for the app being opened again. (Restore itself asks Apple to sign in,
        // which can't be answered in a test; it reads the same records afterwards.)
        let fresh = Store()
        XCTAssertFalse(fresh.subscribed)
        await fresh.refresh()
        XCTAssertEqual(fresh.activePlan, .weekly)
    }

    func testAnExpiredSubscriptionLocksAgain() async throws {
        let store = Store()
        _ = try await store.purchase(.weekly)
        XCTAssertTrue(store.subscribed)
        try session.expireSubscription(productIdentifier: Plan.weekly.productID)
        await store.refresh()
        XCTAssertFalse(store.subscribed)
    }

    func testAFailedPurchaseChargesNothingAndStaysLocked() async {
        session.failTransactionsEnabled = true
        session.failureError = .unknown
        let store = Store()
        do {
            _ = try await store.purchase(.yearly)
            XCTFail("The purchase should have failed.")
        } catch {
            XCTAssertFalse(store.subscribed)
        }
    }
}
