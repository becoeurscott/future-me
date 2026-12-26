import Foundation

/// What the Home Screen widget shows. The app writes it, the widget reads it, through a shared folder.
struct WidgetState: Codable {
    /// False until setup is finished.
    var ready = false
    var speaker = "Future you"
    var streak = 0
    var heardToday = false
    var trainedToday = false
    /// The end of today: the last moment to hear a message and keep the streak.
    var deadline = Date()
    var nextMessage: Date?

    static let group = "group.com.ebenezer.futureme"
    private static let key = "widget.state"
    private static let didItKey = "widget.didIt"

    private static var store: UserDefaults? { UserDefaults(suiteName: group) }

    static func load() -> WidgetState {
        guard let data = store?.data(forKey: key),
              let state = try? JSONDecoder().decode(WidgetState.self, from: data) else { return WidgetState() }
        return state
    }

    func save() {
        guard let data = try? JSONEncoder().encode(self) else { return }
        Self.store?.set(data, forKey: Self.key)
    }

    /// Called by the widget's "I did it" button. The app picks it up the next time it opens.
    static func recordDidIt() {
        store?.set(Date(), forKey: didItKey)
        var state = load()
        state.trainedToday = true
        state.save()
    }

    /// The time "I did it" was tapped on the widget, handed over once.
    static func takeDidIt() -> Date? {
        guard let date = store?.object(forKey: didItKey) as? Date else { return nil }
        store?.removeObject(forKey: didItKey)
        return date
    }
}
