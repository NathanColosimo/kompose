import Foundation

/// What `widgets.snapshot` returns: a week of calendar days and today's task
/// list, already filtered, ordered and colored the way the app shows them.
/// The contract is `packages/api/src/routers/widgets/contract.ts`.
struct Snapshot: Codable {
  struct Day: Codable {
    /// An all-day event, or a task with this date and no time.
    struct AllDay: Codable, Identifiable {
      let kind: Block.Kind
      /// A task's id is the task's id.
      let id: String
      let title: String
      let color: String?
      /// Tasks only.
      var done: Bool?
    }

    /// "YYYY-MM-DD" in the snapshot's time zone.
    let date: String
    let allDay: [AllDay]
    let blocks: [Block]
    let openTaskCount: Int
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
  /// Today's list in the app's order: overdue, unplanned, planned, done.
  let tasks: [TaskItem]
  let tags: [Tag]
}

extension Snapshot {
  /// The route sends instants in UTC to the second ("2026-12-02T18:04:11Z").
  static let decoder: JSONDecoder = {
    let decoder = JSONDecoder()
    decoder.dateDecodingStrategy = .iso8601
    return decoder
  }()

  static let encoder: JSONEncoder = {
    let encoder = JSONEncoder()
    encoder.dateEncodingStrategy = .iso8601
    return encoder
  }()
}
