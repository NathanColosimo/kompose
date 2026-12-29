import Foundation

/// A snapshot read at one moment: what is on now, what is next, how today's
/// tasks stand. Every widget draws from this, so a timeline entry is a pure
/// function of the snapshot and its date.
struct Agenda {
  let snapshot: Snapshot
  let now: Date
  let calendar: Calendar

  /// nil when `now` is no longer the snapshot's first day: today's task list
  /// was built for that day only.
  init?(snapshot: Snapshot, now: Date) {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = TimeZone(identifier: snapshot.timeZone) ?? .current
    guard let first = snapshot.days.first, first.date == Self.dayKey(now, calendar) else {
      return nil
    }
    self.snapshot = snapshot
    self.now = now
    self.calendar = calendar
  }

  static func dayKey(_ date: Date, _ calendar: Calendar) -> String {
    let parts = calendar.dateComponents([.year, .month, .day], from: date)
    return String(format: "%04d-%02d-%02d", parts.year ?? 0, parts.month ?? 0, parts.day ?? 0)
  }

  var today: Snapshot.Day { snapshot.days[0] }

  /// Midnight that starts the snapshot's `index`th day.
  func startOfDay(_ index: Int) -> Date {
    calendar.date(byAdding: .day, value: index, to: calendar.startOfDay(for: now)) ?? now
  }

  // MARK: Blocks

  /// The blocks that touch the `index`th day, so one that crosses midnight
  /// is on both.
  func blocks(onDay index: Int) -> [Snapshot.Block] {
    blocks(from: startOfDay(index), to: startOfDay(index + 1))
  }

  func blocks(from start: Date, to end: Date) -> [Snapshot.Block] {
    snapshot.blocks.filter { $0.end > start && $0.start < end }
  }

  /// What is on right now. A task already ticked off no longer counts. When
  /// blocks overlap, the one that started last.
  var current: Snapshot.Block? {
    snapshot.blocks.last { $0.start <= now && now < $0.end && $0.done != true }
  }

  /// Everything still to start, today and on the days after, soonest first.
  var upcoming: some Collection<Snapshot.Block> {
    snapshot.blocks.lazy.filter { $0.start > now && $0.done != true }
  }

  var next: Snapshot.Block? { upcoming.first }

  /// Today's blocks that haven't ended, soonest first.
  var remainingToday: [Snapshot.Block] {
    blocks(onDay: 0).filter { $0.end > now && $0.done != true }
  }

  func isToday(_ date: Date) -> Bool {
    calendar.isDate(date, inSameDayAs: now)
  }

  // MARK: Tasks

  var tasks: [Snapshot.TaskItem] { snapshot.tasks }
  var openTasks: [Snapshot.TaskItem] { tasks.filter { !$0.isDone } }
  var doneCount: Int { tasks.count - openTasks.count }

  func count(_ section: Snapshot.TaskItem.Section) -> Int {
    tasks.count { $0.section == section }
  }
}
