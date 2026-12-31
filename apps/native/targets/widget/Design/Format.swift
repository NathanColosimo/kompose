import SwiftUI

/// Times and durations as the widgets write them, in the snapshot's zone and
/// the phone's 12- or 24-hour setting.
extension Agenda {
  /// "10:30"
  func time(_ date: Date) -> String {
    var style = Date.FormatStyle.dateTime.hour(.defaultDigits(amPM: .omitted)).minute()
    style.timeZone = calendar.timeZone
    return date.formatted(style)
  }

  /// "10:30 – 11:30"
  func timeRange(_ block: Snapshot.Block) -> String {
    "\(time(block.start)) – \(time(block.end))"
  }

  func otherDayTimeRange(_ block: Snapshot.Block) -> String? {
    guard !isToday(block.start) else { return nil }
    return "\(weekday(block.start)) \(timeRange(block))"
  }

  /// "Tue"
  func weekday(_ date: Date, wide: Bool = false) -> String {
    var style = Date.FormatStyle.dateTime.weekday(wide ? .wide : .abbreviated)
    style.timeZone = calendar.timeZone
    return date.formatted(style)
  }

  /// "Dec 2"
  func monthDay(_ date: Date) -> String {
    var style = Date.FormatStyle.dateTime.month(.abbreviated).day()
    style.timeZone = calendar.timeZone
    return date.formatted(style)
  }

  /// "in 12 minutes" or "in 2 hours", counted from the real clock. The system
  /// redraws it as time passes, so it is right between timeline entries.
  static func relative(to date: Date) -> Text {
    Text(.currentDate, format: .reference(to: date, allowedFields: [.hour, .minute], maxFieldCount: 1))
  }

  /// "45 minutes left", counted from the real clock the same way.
  static func timeLeft(until end: Date) -> Text {
    Text("\(Text(.currentDate, format: .offset(to: end, allowedFields: [.hour, .minute], maxFieldCount: 2, sign: .never))) left")
  }

  /// "45 min", "2h", "1h 45m".
  static func span(_ durationMinutes: Int) -> String {
    let minutes = max(1, durationMinutes)
    if minutes < 60 {
      return "\(minutes) min"
    }
    let rest = minutes % 60
    return rest == 0 ? "\(minutes / 60)h" : "\(minutes / 60)h \(rest)m"
  }

  /// Show the start time for tasks starting today and the duration otherwise.
  func meta(_ task: Snapshot.TaskItem) -> String {
    if let start = task.start, isToday(start) {
      return time(start)
    }
    return Self.span(task.durationMinutes)
  }
}
