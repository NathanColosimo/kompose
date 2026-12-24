import SwiftUI
import WidgetKit

/// The calendar: the rest of today on a time grid, three days as lists, or
/// the day on a tall grid.
struct DayWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "Day", provider: KomposeProvider(showsNowLine: true)) { entry in
      DayView(entry: entry)
    }
    .configurationDisplayName("Calendar")
    .description("Your events and scheduled tasks on a time grid.")
    .supportedFamilies([.systemSmall, .systemMedium, .systemLarge])
    .contentMarginsDisabled()
  }
}

struct DayView: View {
  @Environment(\.widgetFamily) private var family
  let entry: KomposeEntry

  var body: some View {
    WidgetShell(entry: entry, padding: family == .systemSmall ? 11 : 14) { agenda in
      switch family {
      case .systemMedium: ThreeDays(agenda: agenda)
      case .systemLarge: DayAgenda(agenda: agenda)
      default: DayGrid(agenda: agenda, span: 6, gutter: 13, fontSize: 10.5)
      }
    }
    .widgetURL(AppLink.day(entry.todayKey))
  }
}

/// Three days side by side, each a short list. A time grid this small can
/// only show eight hours, and no eight hours suit both the rest of today and
/// the whole of tomorrow.
struct ThreeDays: View {
  @Environment(\.theme) private var theme
  let agenda: Agenda

  var body: some View {
    HStack(alignment: .top, spacing: 8) {
      ForEach(0..<3, id: \.self) { day in
        Link(destination: AppLink.day(agenda.snapshot.days[day].date)) {
          // As many rows as the widget is tall: four on most phones, three
          // on the smallest.
          ViewThatFits(in: .vertical) {
            column(day, rows: 4)
            column(day, rows: 3)
          }
          .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        }
      }
    }
  }

  private func column(_ day: Int, rows: Int) -> some View {
    let blocks = day == 0 ? agenda.remainingToday : agenda.blocks(onDay: day).filter { $0.done != true }
    return VStack(alignment: .leading, spacing: 4) {
      HStack {
        Eyebrow(text: day == 0 ? "Today" : agenda.weekday(agenda.startOfDay(day)), color: day == 0 ? theme.ink : nil)
        Spacer()
        if blocks.count > rows {
          Eyebrow(text: "+\(blocks.count - rows)")
        }
      }
      .padding(.bottom, 1)
      if blocks.isEmpty {
        Text("Nothing on.").font(.kompose(11.5)).foregroundStyle(theme.muted)
      }
      ForEach(blocks.prefix(rows)) { block in
        BlockChip(agenda: agenda, block: block, fontSize: 10.5)
      }
    }
  }
}

/// A block as a row in a list: its title over its start time.
struct BlockChip: View {
  @Environment(\.theme) private var theme
  let agenda: Agenda
  let block: Snapshot.Block
  var fontSize: CGFloat = 11.5

  var body: some View {
    BlockSurface(color: block.color, barWidth: 2.5) {
      VStack(alignment: .leading, spacing: 0) {
        Text(block.title).font(.kompose(fontSize, medium: true)).lineLimit(1)
        Text(block.start <= agenda.now ? "now" : agenda.time(block.start))
          .font(.label(fontSize - 2)).foregroundStyle(theme.muted)
      }
      .padding(.horizontal, 5)
      // Four of the smaller chips fit a medium widget's height.
      .padding(.vertical, fontSize < 11 ? 1.5 : 2.5)
    }
    .fixedSize(horizontal: false, vertical: true)
  }
}

struct DayAgenda: View {
  @Environment(\.theme) private var theme
  let agenda: Agenda

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      HStack(alignment: .firstTextBaseline, spacing: 6) {
        Text(agenda.weekday(agenda.now, wide: true)).font(.kompose(17, medium: true))
        Text(agenda.monthDay(agenda.now)).font(.kompose(13)).foregroundStyle(theme.muted)
        Spacer()
        Text(tasksLeft).font(.label(11.5)).foregroundStyle(theme.muted)
      }
      // One row: what is still to come, with a count of the rest.
      let allDay = agenda.snapshot.allDay
      if let first = allDay.first {
        HStack(spacing: 6) {
          BlockSurface(color: first.color, barWidth: 2.5) {
            HStack(spacing: 4) {
              if first.kind == .task {
                Image(systemName: "square").font(.system(size: 10.5)).foregroundStyle(theme.muted)
              }
              Text(first.title).font(.kompose(11)).lineLimit(1)
            }
            .padding(.horizontal, 5)
            .frame(maxHeight: .infinity, alignment: .leading)
          }
          if allDay.count > 1 {
            Text("+\(allDay.count - 1)").font(.label(10.5)).foregroundStyle(theme.muted)
          }
        }
        .frame(height: 19)
        .padding(.top, 7)
      }
      DayGrid(agenda: agenda, span: 10, gutter: 17, fontSize: 11.5)
        .padding(.top, 9)
    }
  }

  private var tasksLeft: String {
    let left = agenda.openTasks.count
    return left == 0 ? "No tasks left" : "\(left) \(left == 1 ? "task" : "tasks") left"
  }
}

/// The date and what is left of today, as a short list.
struct AgendaWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "Agenda", provider: KomposeProvider()) { entry in
      WidgetShell(entry: entry, padding: 13) { agenda in
        AgendaList(agenda: agenda)
      }
      .widgetURL(AppLink.day(entry.todayKey))
    }
    .configurationDisplayName("Agenda")
    .description("Today's date and what's left on your calendar.")
    .supportedFamilies([.systemSmall])
    .contentMarginsDisabled()
  }
}

struct AgendaList: View {
  @Environment(\.theme) private var theme
  let agenda: Agenda

  var body: some View {
    let blocks = agenda.remainingToday
    let shown = blocks.prefix(3)
    VStack(alignment: .leading, spacing: 4) {
      HStack(alignment: .firstTextBaseline, spacing: 5) {
        Text("\(agenda.calendar.component(.day, from: agenda.now))").font(.label(21, semibold: true))
        Eyebrow(text: agenda.weekday(agenda.now), color: theme.danger).widgetAccentable()
        Spacer()
        if blocks.count > shown.count {
          Eyebrow(text: "+\(blocks.count - shown.count) more")
        }
      }
      .frame(height: 22)
      if blocks.isEmpty {
        Text(agenda.blocks(onDay: 0).isEmpty ? "Nothing on today." : "Nothing else today.")
          .font(.kompose(13)).foregroundStyle(theme.muted)
      }
      ForEach(shown) { block in
        BlockChip(agenda: agenda, block: block)
      }
      Spacer(minLength: 0)
    }
  }
}

/// Seven days as strips: where each day is booked and how many tasks it holds.
struct WeekWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "Week", provider: KomposeProvider(showsNowLine: true)) { entry in
      WidgetShell(entry: entry) { agenda in
        WeekView(agenda: agenda)
      }
      .widgetURL(AppLink.day(entry.todayKey))
    }
    .configurationDisplayName("Week")
    .description("The next seven days at a glance.")
    .supportedFamilies([.systemLarge])
    .contentMarginsDisabled()
  }
}

struct WeekView: View {
  @Environment(\.theme) private var theme
  let agenda: Agenda

  private let firstHour = 8
  private let lastHour = 21
  private let dayColumn: CGFloat = 34
  private let countColumn: CGFloat = 52

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      HStack(alignment: .firstTextBaseline) {
        Text("Next 7 days").font(.kompose(17, medium: true))
        Spacer()
        Text(summary).font(.label(11.5)).foregroundStyle(theme.muted)
      }
      GeometryReader { proxy in
        let strip = proxy.size.width - dayColumn - countColumn
        let hour = strip / CGFloat(lastHour - firstHour)
        VStack(spacing: 0) {
          ZStack(alignment: .topLeading) {
            ForEach([9, 12, 15, 18], id: \.self) { mark in
              Text(hourLabel(mark)).font(.label(9)).foregroundStyle(theme.muted)
                .offset(x: dayColumn + CGFloat(mark - firstHour) * hour - 4)
            }
          }
          .frame(maxWidth: .infinity, alignment: .leading)
          .frame(height: 14)
          ForEach(agenda.snapshot.days.indices, id: \.self) { index in
            if index > 0 {
              Hairline()
            }
            row(index, hour: hour, strip: strip)
          }
        }
      }
      .padding(.top, 8)
    }
  }

  private func row(_ index: Int, hour: CGFloat, strip: CGFloat) -> some View {
    let day = agenda.snapshot.days[index]
    return Link(destination: AppLink.day(day.date)) {
      HStack(spacing: 0) {
        Text(agenda.weekday(agenda.startOfDay(index)))
          .font(.kompose(11.5, medium: index == 0))
          .foregroundStyle(index == 0 ? theme.ink : theme.muted)
          .frame(width: dayColumn, alignment: .leading)
        ZStack(alignment: .leading) {
          RoundedRectangle(cornerRadius: 4).fill(theme.soft.opacity(0.5))
          ForEach(agenda.blocks(onDay: index)) { block in
            let start = max(Double(firstHour), hours(block.start, onDay: index))
            let end = min(Double(lastHour), hours(block.end, onDay: index))
            if end > start {
              RoundedRectangle(cornerRadius: 3)
                .fill(theme.surface(block.color).bar.opacity(theme.isAccented ? 0.7 : 0.55))
                .frame(width: max(2, CGFloat(end - start) * hour - 1.5))
                .offset(x: CGFloat(start - Double(firstHour)) * hour)
                .widgetAccentable()
            }
          }
          if index == 0 {
            let now = hours(agenda.now, onDay: 0)
            if now > Double(firstHour), now < Double(lastHour) {
              Rectangle().fill(theme.now)
                .frame(width: 1.5)
                .padding(.vertical, -3)
                .offset(x: CGFloat(now - Double(firstHour)) * hour)
            }
          }
        }
        .frame(width: strip, height: 18)
        Text(day.openTaskCount == 0 ? "–" : "\(day.openTaskCount) \(day.openTaskCount == 1 ? "task" : "tasks")")
          .font(.label(11.5)).foregroundStyle(theme.muted)
          .lineLimit(1).minimumScaleFactor(0.7)
          .frame(width: countColumn, alignment: .trailing)
      }
      .frame(maxHeight: .infinity)
    }
  }

  /// The clock time on the `index`th day, in hours, held to that day. Not the
  /// hours since its midnight: one set of labels serves all seven rows, and
  /// on a day the clocks change those are an hour off the clock.
  private func hours(_ date: Date, onDay index: Int) -> Double {
    if date <= agenda.startOfDay(index) {
      return 0
    }
    if date >= agenda.startOfDay(index + 1) {
      return 24
    }
    let clock = agenda.calendar.dateComponents([.hour, .minute], from: date)
    return Double(clock.hour ?? 0) + Double(clock.minute ?? 0) / 60
  }

  private func hourLabel(_ hour: Int) -> String {
    var style = Date.FormatStyle.dateTime.hour(.defaultDigits(amPM: .narrow))
    style.timeZone = agenda.calendar.timeZone
    let midnight = agenda.startOfDay(0)
    let date = agenda.calendar.date(bySettingHour: hour, minute: 0, second: 0, of: midnight) ?? midnight
    return date.formatted(style).lowercased().filter { !$0.isWhitespace }
  }

  private var summary: String {
    // Time covered this week: overlapping blocks count once, and a block
    // crossing either end counts only its part inside.
    let weekEnd = agenda.startOfDay(agenda.snapshot.days.count)
    var booked: TimeInterval = 0
    var coveredUntil = agenda.startOfDay(0)
    for block in agenda.snapshot.blocks {
      let start = max(block.start, coveredUntil)
      let end = min(block.end, weekEnd)
      if end > start {
        booked += end.timeIntervalSince(start)
        coveredUntil = end
      }
    }
    let tasks = agenda.snapshot.days.reduce(0) { $0 + $1.openTaskCount }
    return "\(Int((booked / 3600).rounded()))h booked · \(tasks) \(tasks == 1 ? "task" : "tasks")"
  }
}
