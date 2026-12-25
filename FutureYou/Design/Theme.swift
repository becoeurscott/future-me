import SwiftUI

enum Theme {
    static let bg = Color(hex: 0xE8E8E4)
    static let surface = Color(hex: 0xF4F4F1)
    static let card = Color.white
    static let ink = Color(hex: 0x141413)
    static let inkSoft = Color(hex: 0x595955)
    static let hairline = Color(hex: 0x141413).opacity(0.08)
    static let track = Color(hex: 0x141413).opacity(0.12)

    /// Orange for fills, marks and charts.
    static let accent = Color(hex: 0xFF5A16)
    /// Darker orange for text, where the bright one would be hard to read.
    static let accentDeep = Color(hex: 0xB93C06)
    static let accentWash = Color(hex: 0xFFE8DB)

    static let blue = Color(hex: 0x2B7FD0)
    static let green = Color(hex: 0x178A5C)
    static let rose = Color(hex: 0xD63B45)
    static let amber = Color(hex: 0xB96F00)
}

extension Color {
    init(hex: UInt32) {
        self.init(
            red: Double((hex >> 16) & 0xFF) / 255,
            green: Double((hex >> 8) & 0xFF) / 255,
            blue: Double(hex & 0xFF) / 255
        )
    }
}

extension Font {
    static func fy(_ size: CGFloat, _ weight: Font.Weight = .regular) -> Font {
        .system(size: size, weight: weight)
    }
}

extension View {
    func card(padding: CGFloat = 18, radius: CGFloat = 26) -> some View {
        self
            .padding(padding)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Theme.card, in: RoundedRectangle(cornerRadius: radius, style: .continuous))
            .compositingGroup()
            .shadow(color: .black.opacity(0.05), radius: 14, y: 6)
    }

    func softShadow() -> some View {
        compositingGroup().shadow(color: .black.opacity(0.07), radius: 10, y: 4)
    }
}

extension GoalType {
    var tint: Color {
        switch self {
        case .consistent: Theme.blue
        case .loseWeight: Theme.green
        case .buildMuscle: Theme.rose
        case .event: Theme.amber
        }
    }
}

extension Situation {
    var tint: Color {
        switch self {
        case .dayOne: Theme.accentDeep
        case .gymDay: Theme.blue
        case .afterMiss: Theme.amber
        case .onStreak: Theme.rose
        case .restDay: Theme.green
        case .struggling: Theme.ink
        case .recap: Theme.blue
        }
    }
}
