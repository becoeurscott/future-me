import SwiftUI

// MARK: - Buttons

struct PressStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .scaleEffect(configuration.isPressed ? 0.96 : 1)
            .opacity(configuration.isPressed ? 0.88 : 1)
            .animation(Motion.press, value: configuration.isPressed)
    }
}

struct PillButton: View {
    enum Kind { case dark, light, accent }

    let title: String
    var icon: String?
    var kind: Kind = .dark
    var expand = false
    let action: () -> Void

    @Environment(\.isEnabled) private var isEnabled

    var body: some View {
        Button(action: action) {
            HStack(spacing: 8) {
                if let icon {
                    Image(systemName: icon).font(.system(size: 14, weight: .semibold))
                        // The icon bounces once when the button becomes usable.
                        .symbolEffect(.bounce, options: .nonRepeating, value: isEnabled)
                        .contentTransition(.symbolEffect(.replace))
                }
                Text(title).font(.fy(15, .semibold)).lineLimit(1).minimumScaleFactor(0.8)
                    .contentTransition(.opacity)
            }
            .foregroundStyle(kind == .dark ? Color.white : Theme.ink)
            .padding(.horizontal, 24)
            .frame(height: 54)
            .frame(maxWidth: expand ? .infinity : nil)
            .background(background, in: Capsule())
            .compositingGroup()
            .shadow(color: .black.opacity(kind == .light ? 0.06 : 0.16), radius: 10, y: 5)
            .opacity(isEnabled ? 1 : 0.38)
            .animation(.easeOut(duration: 0.2), value: isEnabled)
            .animation(Motion.select, value: title)
            .animation(Motion.select, value: kind)
        }
        .buttonStyle(PressStyle())
    }

    private var background: Color {
        switch kind {
        case .dark: Theme.ink
        case .light: Theme.card
        case .accent: Theme.accent
        }
    }
}

struct CircleButton: View {
    let icon: String
    let label: String
    var filled = false
    var size: CGFloat = 44
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Image(systemName: icon)
                .font(.system(size: size * 0.38, weight: .medium))
                .contentTransition(.symbolEffect(.replace))
                .foregroundStyle(filled ? Color.white : Theme.ink)
                .frame(width: size, height: size)
                .background(filled ? Theme.ink : Theme.card, in: Circle())
                .softShadow()
                .animation(Motion.select, value: icon)
                .animation(Motion.select, value: filled)
        }
        .buttonStyle(PressStyle())
        .accessibilityLabel(label)
    }
}

struct TextLink: View {
    let title: String
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Text(title)
                .font(.fy(14, .medium))
                .foregroundStyle(Theme.inkSoft)
                .frame(minHeight: 44)
                .padding(.horizontal, 12)
        }
        .buttonStyle(PressStyle())
    }
}

// MARK: - Header

struct HeaderSpacer: View {
    var body: some View { Color.clear.frame(width: 44, height: 44) }
}

struct ScreenHeader<Leading: View, Trailing: View>: View {
    let title: String
    var subtitle: String?
    @ViewBuilder var leading: () -> Leading
    @ViewBuilder var trailing: () -> Trailing

    var body: some View {
        ZStack {
            VStack(spacing: 2) {
                Text(title).font(.fy(16, .semibold))
                if let subtitle {
                    Text(subtitle).font(.fy(12)).foregroundStyle(Theme.inkSoft)
                }
            }
            .padding(.horizontal, 56)
            .lineLimit(1)
            .accessibilityElement(children: .combine)
            .accessibilityAddTraits(.isHeader)
            .arrive(0, .drop)

            HStack {
                leading().arrive(0.5, .pop)
                Spacer()
                trailing().arrive(1, .pop)
            }
        }
        .frame(height: 48)
        .padding(.horizontal, 20)
        .padding(.top, 6)
    }
}

struct Avatar: View {
    let name: String
    var size: CGFloat = 44

    var body: some View {
        Text(String(name.prefix(1)).uppercased())
            .font(.fy(size * 0.4, .semibold))
            .foregroundStyle(.white)
            .frame(width: size, height: size)
            .background(Theme.ink, in: Circle())
            .softShadow()
            .accessibilityHidden(true)
    }
}

// MARK: - Rows and chips

struct IconDot: View {
    let icon: String
    let tint: Color
    var size: CGFloat = 46
    /// Each change makes the icon bounce once.
    var bounce = 0

    var body: some View {
        Image(systemName: icon)
            .font(.system(size: size * 0.4, weight: .semibold))
            .symbolEffect(.bounce, options: .nonRepeating, value: bounce)
            .foregroundStyle(.white)
            .frame(width: size, height: size)
            .background(tint, in: Circle())
            .accessibilityHidden(true)
    }
}

struct TagPill: View {
    let text: String
    var tint: Color = Theme.accentDeep
    var wash: Color = Theme.accentWash

    var body: some View {
        Text(text)
            .font(.fy(12, .semibold))
            .foregroundStyle(tint)
            .padding(.horizontal, 12)
            .frame(height: 30)
            .background(wash, in: Capsule())
    }
}

/// A selectable row: round coloured icon, title, detail, and a tag on the right.
struct OptionRow: View {
    let icon: String
    let tint: Color
    let title: String
    let subtitle: String
    let selected: Bool
    let action: () -> Void

    /// Counts each time this row is picked, so its icon bounces once.
    @State private var picks = 0

    var body: some View {
        Button(action: action) {
            HStack(spacing: 14) {
                IconDot(icon: icon, tint: tint, bounce: picks)
                    .scaleEffect(selected ? 1.06 : 1)
                VStack(alignment: .leading, spacing: 3) {
                    Text(title).font(.fy(16, .semibold))
                    Text(subtitle).font(.fy(13)).foregroundStyle(Theme.inkSoft)
                }
                Spacer(minLength: 8)
                if selected {
                    TagPill(text: "Selected")
                        .transition(.scale(scale: 0.5, anchor: .trailing).combined(with: .opacity))
                } else {
                    Circle().strokeBorder(Theme.track, lineWidth: 1.5).frame(width: 26, height: 26)
                        .padding(.trailing, 6)
                        .transition(.opacity)
                }
            }
            .padding(10)
            .padding(.trailing, 6)
            .frame(maxWidth: .infinity)
            .background(Theme.card, in: Capsule())
            .overlay(Capsule().strokeBorder(selected ? Theme.ink : .clear, lineWidth: 1.5))
            .compositingGroup()
            .shadow(color: .black.opacity(0.05), radius: 12, y: 5)
            .animation(Motion.select, value: selected)
        }
        .buttonStyle(PressStyle())
        .accessibilityAddTraits(selected ? .isSelected : [])
        .onChange(of: selected) { _, now in
            if now { picks += 1 }
        }
        .sensoryFeedback(.selection, trigger: picks)
    }
}

/// Small floating label with a round icon, as used around the orb.
struct Chip: View {
    let icon: String
    let title: String
    let value: String

    var body: some View {
        HStack(spacing: 8) {
            Image(systemName: icon)
                .font(.system(size: 11, weight: .bold))
                .foregroundStyle(Theme.accentDeep)
                .frame(width: 26, height: 26)
                .background(Theme.accentWash, in: Circle())
            VStack(alignment: .leading, spacing: 0) {
                Text(title).font(.fy(10)).foregroundStyle(Theme.inkSoft)
                Text(value).font(.fy(12, .semibold))
                    .contentTransition(.numericText())
                    .animation(Motion.select, value: value)
            }
        }
        .padding(.leading, 6)
        .padding(.trailing, 12)
        .frame(height: 38)
        .background(Theme.card, in: Capsule())
        .softShadow()
        .accessibilityElement(children: .combine)
    }
}

struct CheckRow: View {
    let text: String
    @Binding var isOn: Bool

    var body: some View {
        Button {
            withAnimation(Motion.pop) { isOn.toggle() }
        } label: {
            HStack(alignment: .top, spacing: 12) {
                ZStack {
                    RoundedRectangle(cornerRadius: 8, style: .continuous)
                        .fill(isOn ? Theme.ink : Theme.card)
                    RoundedRectangle(cornerRadius: 8, style: .continuous)
                        .strokeBorder(isOn ? Theme.ink : Theme.inkSoft, lineWidth: 1.5)
                    if isOn {
                        Image(systemName: "checkmark").font(.system(size: 12, weight: .bold)).foregroundStyle(.white)
                            .transition(.scale(scale: 0.2).combined(with: .opacity))
                    }
                }
                .frame(width: 26, height: 26)
                .scaleEffect(isOn ? 1.08 : 1)

                Text(text)
                    .font(.fy(14, .medium))
                    .multilineTextAlignment(.leading)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.top, 3)
            }
            .frame(minHeight: 44)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .sensoryFeedback(.selection, trigger: isOn)
        .accessibilityAddTraits(isOn ? .isSelected : [])
    }
}

struct DayPill: View {
    let top: String
    let selected: Bool
    var mark: String?
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            VStack(spacing: 10) {
                Text(top).font(.fy(12, .medium))
                ZStack {
                    if selected {
                        Image(systemName: "checkmark").font(.system(size: 12, weight: .bold))
                            .transition(.scale(scale: 0.2).combined(with: .opacity))
                    } else if let mark {
                        Text(mark).font(.fy(14, .semibold))
                    } else {
                        Circle().fill(Theme.track).frame(width: 6, height: 6)
                            .transition(.scale(scale: 0.2).combined(with: .opacity))
                    }
                }
                .frame(height: 18)
            }
            .foregroundStyle(selected ? Color.white : Theme.ink)
            .frame(maxWidth: .infinity)
            .frame(height: 72)
            .background(selected ? Theme.ink : Theme.card, in: Capsule())
            .softShadow()
            .scaleEffect(selected ? 1 : 0.96)
            .animation(Motion.select, value: selected)
        }
        .buttonStyle(PressStyle())
        .sensoryFeedback(.selection, trigger: selected)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }
}

/// Line shown wherever a message is played.
struct AILabel: View {
    /// Who or what the voice is, from `Profile.voiceLine`.
    let line: String
    let isPreview: Bool

    var body: some View {
        VStack(spacing: 4) {
            Label(line, systemImage: "waveform")
                .font(.fy(12, .medium))
                .foregroundStyle(Theme.inkSoft)
            if isPreview {
                Text("Preview build: audio plays in the system voice")
                    .font(.fy(11))
                    .foregroundStyle(Theme.inkSoft)
            }
        }
        .frame(maxWidth: .infinity)
    }
}

struct BigHeading: View {
    let title: String
    var detail: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(title)
                .font(.fy(31, .medium))
                .tracking(-0.7)
                .fixedSize(horizontal: false, vertical: true)
                .arrive(1)
            if let detail {
                Text(detail)
                    .font(.fy(15))
                    .foregroundStyle(Theme.inkSoft)
                    .fixedSize(horizontal: false, vertical: true)
                    .arrive(2)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// Captions that follow the voice word by word.
struct CaptionText: View {
    let text: String
    var spoken: NSRange?

    var body: some View {
        Text(attributed)
            .font(.fy(19, .medium))
            .lineSpacing(6)
            .frame(maxWidth: .infinity, alignment: .leading)
            .fixedSize(horizontal: false, vertical: true)
    }

    private var attributed: AttributedString {
        let full = text as NSString
        guard let spoken, spoken.location + spoken.length <= full.length else {
            var plain = AttributedString(text)
            plain.foregroundColor = Theme.ink
            return plain
        }
        var before = AttributedString(full.substring(to: spoken.location))
        before.foregroundColor = Theme.ink
        var current = AttributedString(full.substring(with: spoken))
        current.foregroundColor = Theme.ink
        current.backgroundColor = Theme.accent.opacity(0.3)
        var after = AttributedString(full.substring(from: spoken.location + spoken.length))
        after.foregroundColor = Theme.inkSoft
        return before + current + after
    }
}
