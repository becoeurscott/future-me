import SwiftUI

@main
struct FutureYouApp: App {
    @State private var app = AppState()

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(app)
                .preferredColorScheme(.light)
                .tint(Theme.accentDeep)
        }
    }
}

struct RootView: View {
    @Environment(AppState.self) private var app

    var body: some View {
        ZStack {
            Theme.bg.ignoresSafeArea()

            switch app.stage {
            case .splash:
                SplashView().transition(.opacity)
            case .onboarding:
                OnboardingFlow().transition(.opacity)
            case .main:
                MainView().transition(.opacity)
            }
        }
        .foregroundStyle(Theme.ink)
        .animation(.easeInOut(duration: 0.35), value: app.stage)
    }
}
