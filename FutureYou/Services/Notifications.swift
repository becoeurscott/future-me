import UserNotifications

/// Alerts for the day: one when each message arrives, one at the time set aside for the goal, then reminders that say how much of the day
/// is left. A notification cannot show a ticking clock, so each reminder states the time left when
/// it is sent; the live countdown is on the widget and on Home.
///
/// The real app is woken by Apple Push Notification service when the server has a message ready.
/// Until the server exists, alerts are scheduled on the phone for the week ahead and renewed each
/// time the app opens.
enum DailyAlert {
    private static let daysAhead = 7
    private static let hoursLeft = [6, 3, 1]

    static func messageLine(for profile: Profile) -> String {
        profile.speaker.isSomeone ? "\(profile.speaker.title) left you a message." : "Your future self left you a message."
    }

    static func requestAndRefresh(profile: Profile, heardToday: Bool, doneToday: Bool = false, streak: Int) async -> Bool {
        let center = UNUserNotificationCenter.current()
        let granted = (try? await center.requestAuthorization(options: [.alert, .sound, .badge])) ?? false
        if granted { await refresh(profile: profile, heardToday: heardToday, doneToday: doneToday, streak: streak) }
        return granted
    }

    static func refresh(profile: Profile, heardToday: Bool, doneToday: Bool, streak: Int) async {
        let center = UNUserNotificationCenter.current()
        let settings = await center.notificationSettings()
        guard settings.authorizationStatus == .authorized else { return }
        center.removeAllPendingNotificationRequests()

        let now = Date()
        let today = Day.start(of: now)
        for offset in 0..<daysAhead {
            guard let day = Day.calendar.date(byAdding: .day, value: offset, to: today) else { continue }

            for (index, minutes) in profile.messageMinutes.enumerated() {
                guard let time = Day.calendar.date(byAdding: .minute, value: minutes, to: day), time > now else { continue }
                await add("message.\(offset).\(index)", title: "Morrow me", body: messageLine(for: profile), at: time)
            }

            // The time set aside for the goal. The goal itself stays off the lock screen.
            if let hour = profile.activityHour, profile.trainingDays.contains(Day.index(of: day)), !(offset == 0 && doneToday),
               let time = Day.calendar.date(byAdding: .minute, value: hour * 60 + (profile.activityMinute ?? 0), to: day), time > now {
                await add("activity.\(offset)", title: "It's your time", body: "You set this time aside for your goal. A small start counts.", at: time)
            }

            // Today's reminders stop once a message has been heard.
            if offset == 0, heardToday { continue }
            for hours in hoursLeft {
                guard let time = Day.calendar.date(byAdding: .minute, value: (24 - hours) * 60, to: day), time > now,
                      (24 - hours) * 60 > (profile.messageMinutes.first ?? 0) else { continue }
                let left = hours == 1 ? "1 hour left today" : "\(hours) hours left today"
                let body = offset == 0 && streak > 0
                    ? "Hear your message before midnight to keep your \(streak)-day streak."
                    : "Hear your message before midnight to keep your streak."
                await add("left.\(offset).\(hours)", title: left, body: body, at: time)
            }
        }
    }

    static func cancel() {
        UNUserNotificationCenter.current().removeAllPendingNotificationRequests()
    }

    private static func add(_ id: String, title: String, body: String, at time: Date) async {
        let content = UNMutableNotificationContent()
        content.title = title
        content.body = body
        content.sound = .default
        let parts = Day.calendar.dateComponents([.year, .month, .day, .hour, .minute], from: time)
        let trigger = UNCalendarNotificationTrigger(dateMatching: parts, repeats: false)
        try? await UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: id, content: content, trigger: trigger))
    }
}
