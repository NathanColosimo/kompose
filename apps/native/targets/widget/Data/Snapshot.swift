import Foundation

/// What `widgets.snapshot` returns: a week of calendar blocks and today's task
/// list, already filtered, ordered and colored the way the app shows them.
/// The contract is `packages/api/src/routers/widgets/contract.ts`.
struct Snapshot: Codable {
  struct Day: Codable {
    /// "YYYY-MM-DD" in the snapshot's time zone.
    let date: String
    /// Unfinished tasks that start this day, with or without a time.
    let openTaskCount: Int
  }

  /// Today's all-day event, or a task for today with no time.
  struct AllDay: Codable {
    let kind: Block.Kind
    let title: String
    let color: String?
  }

  /// A timed thing on the calendar: a Google event or a scheduled task.
  struct Block: Codable, Identifiable {
    enum Kind: String, Codable {
      case event
      case task
    }

    struct Meeting: Codable {
      let label: String
      let url: URL
    }

    let kind: Kind
    /// A task block's id is the task's id.
    let id: String
    let title: String
    let start: Date
    let end: Date
    let color: String?
    /// Events only.
    var location: String?
    var meeting: Meeting?
    /// Tasks only.
    var done: Bool?
    var canExtend: Bool?

    var place: String? { meeting?.label ?? location }
  }

  struct TaskItem: Codable, Identifiable {
    enum Section: String, Codable {
      case overdue
      case unplanned
      case planned
      case done
    }

    let id: String
    let title: String
    let section: Section
    /// Set when the task has a date and a time.
    let start: Date?
    let durationMinutes: Int
    let color: String?

    var isDone: Bool { section == .done }
  }

  struct Tag: Codable, Identifiable {
    let id: String
    let name: String
    let color: String?
  }

  let timeZone: String
  /// Seven days, today first.
  let days: [Day]
  let allDay: [AllDay]
  /// The timed things that touch the seven days, by start then end.
  let blocks: [Block]
  /// Today's list in the app's order: overdue, unplanned, planned, done.
  let tasks: [TaskItem]
  let tags: [Tag]
}
