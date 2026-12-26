import Foundation
import Observation
import StoreKit

extension Plan {
    /// The subscription's identifier in App Store Connect.
    var productID: String {
        self == .yearly ? "com.ebenezer.futureme.yearly" : "com.ebenezer.futureme.weekly"
    }

    init?(productID: String) {
        guard let plan = Plan.allCases.first(where: { $0.productID == productID }) else { return nil }
        self = plan
    }
}

/// The two subscriptions, bought and checked through Apple (StoreKit 2). Nothing here is stored
/// by the app: Apple's signed records say whether a subscription is active.
@MainActor
@Observable
final class Store {
    enum Failure: Error { case unavailable, unverified }

    /// The plans as Apple sells them here, with the local price. Empty until `loadProducts` works.
    private(set) var products: [Plan: Product] = [:]
    /// The plan being paid for (or in its free week) right now.
    private(set) var activePlan: Plan?
    /// When the current paid period or free week ends.
    private(set) var renews: Date?
    private(set) var inTrial = false
    /// False once this Apple account has used the free week.
    private(set) var trialAvailable = true
    /// True once Apple's records have been read at least once.
    private(set) var checked = false

    @ObservationIgnored private var updates: Task<Void, Never>?

    var subscribed: Bool { activePlan != nil }

    #if DEBUG
    /// Sample data and screen previews never contact the App Store: `-demo YES` or `-noStore YES`.
    private static var sample: Bool {
        UserDefaults.standard.bool(forKey: "demo") || UserDefaults.standard.bool(forKey: "noStore")
    }
    #endif

    init() {
        #if DEBUG
        if Self.sample { return }
        #endif
        // Renewals, refunds and purchases made outside the app arrive here.
        updates = Task { [weak self] in
            for await update in Transaction.updates {
                if case .verified(let transaction) = update { await transaction.finish() }
                await self?.refresh()
            }
        }
    }

    // MARK: What to show

    func price(_ plan: Plan) -> String {
        products[plan]?.displayPrice ?? plan.price
    }

    /// True when the yearly plan starts with a free week for this person.
    var offersTrial: Bool {
        guard trialAvailable else { return false }
        guard let yearly = products[.yearly] else { return true }
        return yearly.subscription?.introductoryOffer?.paymentMode == .freeTrial
    }

    /// One line for Settings.
    var summary: String {
        guard let plan = activePlan else { return "Not subscribed" }
        if inTrial, let renews {
            return "\(plan.title) · free until \(renews.formatted(.dateTime.month(.abbreviated).day()))"
        }
        return "\(plan.title) · \(price(plan))"
    }

    // MARK: Apple

    func loadProducts() async {
        #if DEBUG
        // The US prices and the free week are shown.
        if Self.sample { return }
        #endif
        guard products.count < Plan.allCases.count else { return }
        guard let found = try? await Product.products(for: Plan.allCases.map(\.productID)) else { return }
        for product in found {
            if let plan = Plan(productID: product.id) { products[plan] = product }
        }
        if let subscription = products[.yearly]?.subscription {
            trialAvailable = await subscription.isEligibleForIntroOffer
        }
    }

    /// Reads Apple's records of what this Apple account has bought.
    func refresh() async {
        #if DEBUG
        // Sample data is shown as subscribed: `-demo YES`. Add `-paywall YES` to see the paywall instead.
        if Self.sample {
            activePlan = UserDefaults.standard.bool(forKey: "paywall") ? nil : .yearly
            checked = true
            return
        }
        #endif
        var plan: Plan?
        var ends: Date?
        var trial = false
        for await entitlement in Transaction.currentEntitlements {
            guard case .verified(let transaction) = entitlement, transaction.revocationDate == nil,
                  let found = Plan(productID: transaction.productID) else { continue }
            // If both plans are somehow active, the yearly one is shown.
            if plan == nil || found == .yearly {
                plan = found
                ends = transaction.expirationDate
                // The only introductory offer is the yearly plan's free week.
                if #available(iOS 17.2, *) {
                    trial = transaction.offer?.type == .introductory
                } else {
                    trial = transaction.offerType == .introductory
                }
            }
        }
        activePlan = plan
        renews = ends
        inTrial = trial
        checked = true
    }

    /// Buys a plan. True when the subscription is now active, false when the person backed out
    /// or the purchase is waiting for approval (Ask to Buy).
    func purchase(_ plan: Plan) async throws -> Bool {
        if products[plan] == nil { await loadProducts() }
        guard let product = products[plan] else { throw Failure.unavailable }
        switch try await product.purchase() {
        case .success(let result):
            guard case .verified(let transaction) = result else { throw Failure.unverified }
            await transaction.finish()
            await refresh()
            return subscribed
        case .userCancelled, .pending:
            return false
        @unknown default:
            return false
        }
    }

    /// Asks Apple again for earlier purchases. True when a subscription was found.
    func restore() async -> Bool {
        try? await AppStore.sync()
        await refresh()
        return subscribed
    }
}
