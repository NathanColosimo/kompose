import AppIntents
import SwiftUI
import WidgetKit

/// The next event or task, with a button to join its call.
struct UpNextWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "UpNext", provider: KomposeProvider()) { entry in
      UpNextView(entry: entry)
    }
    .configurationDisplayName("Up Next")
    .description("Your next event or task, and how soon it starts.")
    .supportedFamilies([.systemSmall, .systemMedium])
    .contentMarginsDisabled()
  }
}

struct UpNextView: View {
  @Environment(\.widgetFamily) private var family
  let entry: KomposeEntry

  var body: some View {
    WidgetShell(entry: entry) { agenda in
      if family == .systemMedium {
        HStack(spacing: 12) {
          NextBlock(agenda: agenda)
          Hairline(vertical: true)
          TodayTasks(agenda: agenda)
        }
      } else {
        NextBlock(agenda: agenda)
      }
    }
    .widgetURL(AppLink.day(nextDay))
  }

  /// The day of what starts next, so tomorrow's first meeting opens tomorrow.
  private var nextDay: String {
    guard case .agenda(let agenda) = entry.content, let next = agenda.next else {
      return entry.todayKey
    }
    return Agenda.dayKey(next.start, agenda.calendar)
  }
}

/// What starts next, or that nothing does.
struct NextBlock: View {
  @Environment(\.theme) private var theme
  let agenda: Agenda

  var body: some View {
    if let block = agenda.next {
      // A long title takes the room that the line about what follows would.
      ViewThatFits(in: .vertical) {
        content(block, after: agenda.upcoming.dropFirst().first { agenda.isToday($0.start) })
        content(block, after: nil)
      }
    } else {
      VStack(alignment: .leading, spacing: 0) {
        Eyebrow(text: "Up next")
        Text("All clear").font(.kompose(19, medium: true)).padding(.top, 8)
        Text("Nothing on your calendar this week.").font(.kompose(12)).foregroundStyle(theme.muted).padding(.top, 4)
        Spacer(minLength: 0)
      }
      .frame(maxWidth: .infinity, alignment: .leading)
    }
  }

  private func content(_ block: Snapshot.Block, after: Snapshot.Block?) -> some View {
    VStack(alignment: .leading, spacing: 0) {
      Eyebrow(text: "Up next", dot: theme.dot(block.color))
      Text(block.title).font(.kompose(19, medium: true)).lineLimit(2).lineSpacing(-2).padding(.top, 8)
        .fixedSize(horizontal: false, vertical: true)
      if agenda.isToday(block.start) {
        Agenda.relative(to: block.start).font(.label(11.5, semibold: true)).lineLimit(1).padding(.top, 4)
      }
      Text(detail(block)).font(.label(11.5)).foregroundStyle(theme.muted).lineLimit(1).padding(.top, 2)
      Spacer(minLength: 6)
      if let after {
        Text("Then \(after.title) at \(agenda.time(after.start))")
          .font(.kompose(11.5)).foregroundStyle(theme.muted).lineLimit(1)
      }
      if let meeting = block.meeting {
        Button(intent: OpenLinkIntent(url: meeting.url)) {
          Pill(title: "Join", symbol: "video.fill", style: .accent)
        }
        .buttonStyle(.plain)
        .padding(.top, 8)
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
  }

  private func detail(_ block: Snapshot.Block) -> String {
    let when = agenda.isToday(block.start) ? agenda.timeRange(block) : "\(agenda.weekday(block.start)) \(agenda.timeRange(block))"
    guard let place = block.meeting?.label ?? block.location else {
      return when
    }
    return "\(when) · \(place)"
  }
}

/// Today's list with checkboxes: open tasks first, then what is already done.
struct TodayTasks: View {
  let agenda: Agenda

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      HStack {
        Eyebrow(text: "Today")
        Spacer()
        Eyebrow(text: agenda.openTasks.isEmpty ? "All done" : "\(agenda.openTasks.count) left")
      }
      TaskList(agenda: agenda, rows: 4).padding(.top, 8)
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
  }
}

struct TaskList: View {
  @Environment(\.theme) private var theme
  let agenda: Agenda
  let rows: Int
  var showsMeta = false
  var spacing: CGFloat = 8

  var body: some View {
    let tasks = agenda.tasks.prefix(rows)
    VStack(alignment: .leading, spacing: spacing) {
      if tasks.isEmpty {
        Text("Nothing planned for today.").font(.kompose(13)).foregroundStyle(theme.muted)
      }
      ForEach(tasks) { task in
        TaskRow(task: task, meta: showsMeta ? meta(task) : nil)
      }
    }
  }

  private func meta(_ task: Snapshot.TaskItem) -> String? {
    switch task.section {
    case .overdue: "overdue"
    case .done: nil
    case .planned, .unplanned: agenda.meta(task)
    }
  }
}

extension KomposeEntry {
  /// Today's "YYYY-MM-DD", for links to the calendar.
  var todayKey: String {
    if case .agenda(let agenda) = content {
      return agenda.today.date
    }
    return Agenda.dayKey(date, .current)
  }
}

/// Opens a meeting link in its own app, without passing through Kompose.
struct OpenLinkIntent: AppIntent {
  static let title: LocalizedStringResource = "Open link"
  static let isDiscoverable = false

  @Parameter(title: "Link") var url: URL

  init() {}

  init(url: URL) {
    self.url = url
  }

  func perform() async throws -> some IntentResult & OpensIntent {
    .result(opensIntent: OpenURLIntent(url))
  }
}
