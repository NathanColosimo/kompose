import Foundation

/// A made-up day for the widget gallery and the placeholder shown before the
/// first fetch. It is read at 10:18, whatever the real time is.
extension KomposeEntry {
  static let sample: KomposeEntry = {
    let snapshot = Snapshot.sample
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = .current
    let now = calendar.startOfDay(for: .now) + 10.3 * 3600
    guard let agenda = Agenda(snapshot: snapshot, now: now) else {
      return KomposeEntry(date: .now, content: .unavailable)
    }
    return KomposeEntry(date: .now, content: .agenda(agenda))
  }()
}

extension Snapshot {
  static let sample: Snapshot = {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = .current
    let midnight = calendar.startOfDay(for: .now)
    func day(_ offset: Int) -> Date {
      calendar.date(byAdding: .day, value: offset, to: midnight) ?? midnight
    }
    func event(
      _ offset: Int, _ id: String, _ title: String, _ start: Double, _ end: Double, _ color: String,
      location: String? = nil, meeting: Block.Meeting? = nil
    ) -> Block {
      Block(
        kind: .event, id: "\(offset)-\(id)", title: title, start: day(offset) + start * 3600,
        end: day(offset) + end * 3600, color: color, location: location, meeting: meeting, done: nil
      )
    }
    func task(_ offset: Int, _ id: String, _ title: String, _ start: Double, _ end: Double, _ color: String) -> Block {
      Block(
        kind: .task, id: id, title: title, start: day(offset) + start * 3600,
        end: day(offset) + end * 3600, color: color, done: false
      )
    }
    let zoom = Block.Meeting(label: "Zoom", url: URL(string: "https://zoom.us/j/1")!)

    let rose = "#eca9b2", coral = "#ebad97", apricot = "#e9bf8e", butter = "#e6d997"
    let sage = "#abd1a3", mint = "#99d7c0", sky = "#92cae6", periwinkle = "#a9b8ec"
    let lavender = "#c9b2e5", mauve = "#e0acc8"

    let blocks: [[Block]] = [
      [
        event(0, "standup", "Standup", 9, 9.5, sky),
        event(0, "review", "Design review", 10.5, 11.5, periwinkle, meeting: zoom),
        event(0, "lunch", "Lunch with Sam", 12, 13, apricot, location: "Tartine"),
        task(0, "deep-work", "Deep work: widget prototype", 13, 15, sage),
        event(0, "one-on-one", "1:1 Priya", 15.5, 16, lavender),
        task(0, "gym", "Gym: push day", 18, 19, coral),
      ],
      [
        event(1, "planning", "Planning", 9, 10, sky),
        task(1, "docs", "Write docs", 11, 12.5, sage),
        event(1, "dentist", "Dentist", 14, 15, mint),
      ],
      [
        event(2, "standup", "Standup", 9, 9.5, sky),
        event(2, "offsite", "Offsite", 12, 14, butter),
        event(2, "mom", "Call Mom", 15, 16, mauve),
        task(2, "gym", "Gym: pull day", 18, 19, coral),
      ],
      [event(3, "review", "Roadmap review", 10, 11, periwinkle), task(3, "build", "Build week view", 13, 17, sage)],
      [task(4, "run", "Long run", 10, 12, coral)],
      [],
      [event(6, "standup", "Standup", 9, 9.5, sky), task(6, "inbox", "Clear inbox", 11, 12, sage)],
    ]
    let openTasks = [5, 1, 2, 1, 1, 0, 2]
    let formatter = DateFormatter()
    formatter.calendar = calendar
    formatter.timeZone = calendar.timeZone
    formatter.dateFormat = "yyyy-MM-dd"

    return Snapshot(
      timeZone: calendar.timeZone.identifier,
      days: blocks.indices.map { index in
        Day(
          date: formatter.string(from: day(index)),
          allDay: index == 0 ? [Day.AllDay(kind: .event, id: "birthday", title: "Mom's birthday", color: rose)] : [],
          blocks: blocks[index],
          openTaskCount: openTasks[index]
        )
      },
      tasks: [
        TaskItem(id: "email", title: "Reply to WHOOP API email", section: .overdue, start: nil, durationMinutes: 15, color: sky),
        TaskItem(id: "pr", title: "Review PR #226", section: .unplanned, start: nil, durationMinutes: 30, color: sage),
        TaskItem(id: "dentist", title: "Book dentist", section: .unplanned, start: nil, durationMinutes: 15, color: butter),
        TaskItem(id: "deep-work", title: "Deep work: widget prototype", section: .planned, start: day(0) + 13 * 3600, durationMinutes: 120, color: sage),
        TaskItem(id: "gym", title: "Gym: push day", section: .planned, start: day(0) + 18 * 3600, durationMinutes: 60, color: coral),
        TaskItem(id: "health", title: "Ship Apple Health sync fix", section: .done, start: nil, durationMinutes: 45, color: sage),
        TaskItem(id: "groceries", title: "Groceries", section: .done, start: nil, durationMinutes: 30, color: butter),
        TaskItem(id: "meditate", title: "Meditate", section: .done, start: nil, durationMinutes: 10, color: nil),
        TaskItem(id: "invoice", title: "Send invoice", section: .done, start: nil, durationMinutes: 10, color: nil),
      ],
      tags: [
        Tag(id: "kompose", name: "Kompose", color: sage),
        Tag(id: "health", name: "Health", color: coral),
        Tag(id: "errands", name: "Errands", color: butter),
        Tag(id: "reading", name: "Reading", color: lavender),
      ]
    )
  }()
}
