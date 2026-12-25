# Future You

An iPhone app that speaks a short daily message to keep you training: from your future self in your own voice, or from someone who believes in you.

- `FutureYou/` the app (SwiftUI), `Widget/` its Home Screen widget
- `server/` the server the app will talk to (see `server/README.md`)
- `reels/` turns saved videos into text for the message writer
- `docs/` research notes

## Run the app

1. Copy `Config/Secrets.example.xcconfig` to `Config/Secrets.xcconfig`. It can stay empty: the app then speaks with the phone's voice. Never commit the copy.
2. Open `FutureYou.xcodeproj` in Xcode and press Run.

If you change `project.yml`, regenerate the project with `xcodegen generate`.
