import SwiftUI

@main
struct FutureYouApp: App {
    @State private var app = AppState()
    @State private var store = Store()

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
        }
        .foregroundStyle(Theme.ink)
        .animation(.easeInOut(duration: 0.35), value: app.stage)
        .animation(.easeInOut(duration: 0.35), value: store.subscribed)
        .onChange(of: scenePhase) { _, phase in
            // A subscription can start or end while the app is in the background.
            if phase == .active, app.stage != .splash { Task { await store.refresh() } }
        }
    }
}
