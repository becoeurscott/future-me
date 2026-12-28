import Foundation
import Observation
import RevenueCat
import StoreKit

extension Plan {
    /// The subscription's identifier in App Store Connect.
    var productID: String { "com.ebenezer.futureme.\(rawValue)" }

    init?(productID: String) {
        guard let plan = Plan.allCases.first(where: { $0.productID == productID }) else { return nil }
        self = plan
    }
}

/// The three subscriptions, bought and checked through Apple (StoreKit 2). Nothing here is stored
/// by the app: Apple's signed records say whether a subscription is active.
///
/// RevenueCat is told about each purchase so the server can know who pays, what it cost and what was
/// refunded. It only keeps the record: buying, restoring and deciding who has access all stay here.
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
    /// The signed-in account's ID on the server, so a purchase is recorded under the right person. Set by the app.
    @ObservationIgnored var accountID: () -> String? = { nil }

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

    // MARK: RevenueCat

    /// Starts RevenueCat at launch. Off when no key is set, as in everyday test builds: purchases made
    /// with Xcode's stand-in store are not real, and RevenueCat would refuse them.
    static func startRevenueCat() {
        #if DEBUG
        if sample { return }
        Purchases.logLevel = .debug
        #else
        Purchases.logLevel = .warn
        #endif
        let key = (Bundle.main.infoDictionary?["RevenueCatAPIKey"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        guard !key.isEmpty, !Purchases.isConfigured else { return }
        // The app completes its own purchases. RevenueCat watches and records them.
        Purchases.configure(with: Configuration.Builder(withAPIKey: key)
            .with(purchasesAreCompletedBy: .myApp, storeKitVersion: .storeKit2)
            .build())
    }

    /// Puts purchases under the signed-in account, so the server knows whose they are.
    /// With nobody signed in, RevenueCat goes back to a nameless ID.
    func identify() async {
        guard Purchases.isConfigured else { return }
        let purchases = Purchases.shared
        guard let id = accountID() else {
            if !purchases.isAnonymous { _ = try? await purchases.logOut() }
            return
        }
        guard purchases.appUserID != id, (try? await purchases.logIn(id)) != nil else { return }
        // A subscription bought before RevenueCat was added is not in its records yet.
        if subscribed { _ = try? await purchases.syncPurchases() }
    }

    /// Sends Apple's record of a subscription to RevenueCat again, for when the server doesn't know about it yet.
    func resendSubscription() async {
        await refresh()
        guard subscribed, Purchases.isConfigured else { return }
        await identify()
        _ = try? await Purchases.shared.syncPurchases()
    }

    /// Tells RevenueCat about a purchase the app just made. A failure here never undoes the purchase.
    private func record(_ result: Product.PurchaseResult) async {
        guard Purchases.isConfigured else { return }
        await identify()
        _ = try? await Purchases.shared.recordPurchase(result)
    }

    // MARK: What to show

    func price(_ plan: Plan) -> String {
        products[plan]?.displayPrice ?? plan.price
    }

    /// The plans to offer. One that Apple doesn't sell here is left out, so nobody picks a plan they can't buy.
    var onSale: [Plan] {
        products.isEmpty ? Plan.allCases : Plan.allCases.filter { products[$0] != nil }
    }

    /// What the yearly plan saves over twelve months of the monthly one, in whole percent. Worked out from
    /// the local prices, because they differ from country to country. Nil when there is nothing to compare.
    var yearlySaving: Int? {
        let year: Decimal, month: Decimal
        if products.isEmpty {
            (year, month) = (79.99, 9.99)
        } else if let yearly = products[.yearly], let monthly = products[.monthly] {
            (year, month) = (yearly.price, monthly.price)
        } else {
            return nil
        }
        guard month > 0 else { return nil }
        // Rounded down: never more than what is really saved.
        let saving = Int((1 - NSDecimalNumber(decimal: year / (month * 12)).doubleValue) * 100)
        return saving > 0 ? saving : nil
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
        // Sample data is shown as subscribed: `-demo YES`. Add `-paywall YES` to see the paywall instead,
        // or `-plan yearly` (or `monthly`) to see the app as that plan has it.
        if Self.sample {
            let sample: Plan = UserDefaults.standard.string(forKey: "plan").flatMap(Plan.init(rawValue:)) ?? .weekly
            activePlan = UserDefaults.standard.bool(forKey: "paywall") ? nil : sample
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
            // If several plans are somehow active, the weekly one counts: it includes more.
            if plan == nil || found == .weekly {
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
        let outcome = try await product.purchase()
        switch outcome {
        case .success(let result):
            guard case .verified(let transaction) = result else { throw Failure.unverified }
            // RevenueCat is told before the purchase is marked as handled, as its SDK asks.
            await record(outcome)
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
        if subscribed, Purchases.isConfigured {
            await identify()
            _ = try? await Purchases.shared.syncPurchases()
        }
        return subscribed
    }
}
