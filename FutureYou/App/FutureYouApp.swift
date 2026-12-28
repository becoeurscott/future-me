import SwiftUI

@main
struct FutureYouApp: App {
    @State private var app = AppState()
    @State private var store = Store()

    init() {
        Store.startRevenueCat()
    }

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(app)
                .environment(store)
                .preferredColorScheme(.light)
                .tint(Theme.accentDeep)
        }
    }
}

struct RootView: View {
    @Environment(AppState.self) private var app
    @Environment(Store.self) private var store
    @Environment(\.scenePhase) private var scenePhase
    /// Set from the admin dashboard: the app is paused, or this build is too old.
    @State private var lock: AppLock?

    var body: some View {
        ZStack {
            Theme.bg.ignoresSafeArea()

            switch app.stage {
            case .splash:
                SplashView().transition(.opacity)
            case .onboarding:
                OnboardingFlow().transition(.opacity)
            case .main:
                // The daily screens need an active subscription. Setup and the first message are free.
                if store.subscribed {
                    MainView().transition(.opacity)
                } else {
                    PaywallView().transition(.opacity)
                }
            }

            if let lock { LockedView(lock: lock).transition(.opacity).zIndex(1) }
        }
        .foregroundStyle(Theme.ink)
        .animation(.easeInOut(duration: 0.35), value: app.stage)
        .animation(.easeInOut(duration: 0.35), value: store.subscribed)
        .animation(.easeInOut(duration: 0.35), value: lock)
        .task { await checkLock() }
        .task {
            store.accountID = { [api = app.api] in api.accountID }
            await store.identify()
        }
        // The yearly and monthly plans bring one message a day. What was picked before choosing it is brought down to that,
        // so the reminders and the server agree with the plan.
        .onChange(of: store.activePlan, initial: true) { holdToPlan() }
        .onChange(of: app.profile.messagesPerDay) { holdToPlan() }
        // Signing in happens during setup, and deleting the account signs out: both change whose purchases these are.
        .onChange(of: app.stage) { Task { await store.identify() } }
        .onChange(of: scenePhase) { _, phase in
            guard phase == .active else { return }
            Task { await checkLock() }
            // A subscription can start or end while the app is in the background.
            if app.stage != .splash { Task { await store.refresh() } }
        }
    }

    private func holdToPlan() {
        guard let most = store.activePlan?.messagesPerDay, app.profile.messagesPerDay > most else { return }
        app.update { $0.messagesPerDay = most }
    }

    /// Asks the server whether this build may run. With no answer, the app opens as usual.
    private func checkLock() async {
        lock = await app.api.appLock()
        if lock != nil { app.player.stop() }
    }
}

/// Shown over everything while the app is paused or this build must be updated.
struct LockedView: View {
    let lock: AppLock
    @Environment(\.openURL) private var openURL

    var body: some View {
        ZStack {
            Theme.bg.ignoresSafeArea()
            VStack(spacing: 0) {
                Spacer()
                Orb().frame(width: 96, height: 96)
                Text(lock.needsUpdate ? "Time to update" : "Back soon")
                    .font(.fy(32, .medium))
                    .tracking(-0.8)
                    .padding(.top, 30)
                Text(lock.message)
                    .font(.fy(16))
                    .foregroundStyle(Theme.inkSoft)
                    .multilineTextAlignment(.center)
                    .padding(.top, 10)
                    .padding(.horizontal, 36)
                Spacer()
                if lock.needsUpdate, let url = lock.updateURL {
                    PillButton(title: "Update Morrow me", icon: "arrow.down.circle.fill", expand: true) { openURL(url) }
                        .padding(.horizontal, 24)
                        .padding(.bottom, 28)
                }
            }
        }
    }
}
