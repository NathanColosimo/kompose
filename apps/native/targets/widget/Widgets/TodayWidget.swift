import SwiftUI
import WidgetKit

/// Today's tasks: a progress ring, a list you can tick, or the whole board.
struct TodayWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "Today", provider: KomposeProvider()) { entry in
      TodayView(entry: entry)
    }
    .configurationDisplayName("Today")
    .description("Today's tasks. Tick them off without opening Kompose.")
    .supportedFamilies([.systemSmall, .systemMedium, .systemLarge])
    .contentMarginsDisabled()
  }
}

struct TodayView: View {
  @Environment(\.widgetFamily) private var family
  let entry: KomposeEntry

  var body: some View {
    WidgetShell(entry: entry) { agenda in
      switch family {
      case .systemMedium: TodayList(agenda: agenda)
      case .systemLarge: TodayBoard(agenda: agenda)
      default: TodayRing(agenda: agenda)
      }
    }
    .widgetURL(AppLink.today)
  }
}

struct TodayRing: View {
  @Environment(\.theme) private var theme
  let agenda: Agenda

  var body: some View {
    let total = agenda.tasks.count
    let open = agenda.openTasks
    VStack(alignment: .leading, spacing: 0) {
      Eyebrow(text: "Today")
      HStack(spacing: 10) {
        ProgressRing(value: total == 0 ? 0 : Double(agenda.doneCount) / Double(total))
          .frame(width: 62, height: 62)
          .overlay {
            (Text("\(agenda.doneCount)").font(.label(17, semibold: true))
              + Text("/\(total)").font(.label(11)).foregroundStyle(theme.muted))
          }
        VStack(alignment: .leading, spacing: 0) {
          Text("\(open.count)").font(.label(24, semibold: true))
          Text(open.count == 1 ? "task left" : "tasks left").font(.kompose(11.5)).foregroundStyle(theme.muted)
        }
      }
      .padding(.top, 8)
      Spacer(minLength: 4)
      if let next = open.first {
        Text("Next").font(.kompose(11.5)).foregroundStyle(theme.muted)
        TaskRow(task: next).padding(.top, 3)
      } else {
        Text(total == 0 ? "Nothing planned." : "All done for today.").font(.kompose(13)).foregroundStyle(theme.muted)
      }
    }
  }
}

struct TodayList: View {
  let agenda: Agenda

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      TodayHeader(agenda: agenda)
      TaskList(agenda: agenda, rows: 5, showsMeta: true, spacing: 5.5).padding(.top, 6)
      Spacer(minLength: 0)
    }
  }
}

struct TodayHeader: View {
  @Environment(\.theme) private var theme
  let agenda: Agenda

  var body: some View {
    HStack(alignment: .center, spacing: 6) {
      Text("Today").font(.kompose(15, medium: true))
      Text(agenda.openTasks.isEmpty ? "· all done" : "· \(agenda.openTasks.count) left")
        .font(.label(12)).foregroundStyle(theme.muted)
      Spacer()
      Link(destination: AppLink.newTask()) { AddButton(size: 22) }
    }
  }
}

struct TodayBoard: View {
  let agenda: Agenda

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      if let block = agenda.current ?? agenda.next {
        NextCard(agenda: agenda, block: block)
      }
      HStack {
        Eyebrow(text: "Today")
        Spacer()
        if !agenda.tasks.isEmpty {
          Eyebrow(text: "\(agenda.doneCount) of \(agenda.tasks.count) done")
        }
      }
      .padding(.top, 12)
      TaskList(agenda: agenda, rows: 7, showsMeta: true, spacing: 9).padding(.top, 10)
      Spacer(minLength: 8)
      HStack(spacing: 8) {
        // Opens Today, as the rest of the widget does.
        Pill(title: planTitle, symbol: "tray")
        Link(destination: AppLink.newTask()) {
          Pill(title: "Add", symbol: "plus")
        }
      }
    }
  }

  private var planTitle: String {
    let unplanned = agenda.count(.unplanned)
    return unplanned == 0 ? "All planned" : "\(unplanned) to plan"
  }
}

/// The block that is on, or the one that starts next, as a wide card.
struct NextCard: View {
  @Environment(\.theme) private var theme
  let agenda: Agenda
  let block: Snapshot.Block

  var body: some View {
    let isNow = block.start <= agenda.now
    BlockSurface(color: block.color, barWidth: 4, radius: 12) {
      HStack(spacing: 10) {
        VStack(alignment: .leading, spacing: 0) {
          Eyebrow(text: isNow ? "Now" : "Up next", color: theme.ink.opacity(0.75))
          Text(block.title).font(.kompose(15, medium: true)).lineLimit(1).padding(.top, 4)
          detail(isNow: isNow).font(.label(11.5)).foregroundStyle(theme.muted).lineLimit(1).padding(.top, 1)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        if let meeting = block.meeting {
          Button(intent: OpenLinkIntent(url: meeting.url)) {
            Pill(title: "Join", symbol: "video.fill", style: .accent, height: 34).frame(width: 76)
          }
          .buttonStyle(.plain)
        }
      }
      .padding(.horizontal, 10)
      .padding(.vertical, 9)
    }
    .fixedSize(horizontal: false, vertical: true)
  }

  private func detail(isNow: Bool) -> Text {
    if isNow {
      return Text("until \(agenda.time(block.end))")
    }
    guard agenda.isToday(block.start) else {
      return Text("\(agenda.weekday(block.start)) \(agenda.timeRange(block))")
    }
    return Text("\(agenda.timeRange(block)) · \(Agenda.relative(to: block.start))")
  }
}

/// How today's list stands: how much still has no time, and what is late.
struct PlanWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "Plan", provider: KomposeProvider()) { entry in
      WidgetShell(entry: entry) { agenda in
        PlanView(agenda: agenda)
      }
      .widgetURL(AppLink.today)
    }
    .configurationDisplayName("To Plan")
    .description("Today's tasks that still need a time, and what's overdue.")
    .supportedFamilies([.systemSmall])
    .contentMarginsDisabled()
  }
}

struct PlanView: View {
  @Environment(\.theme) private var theme
  let agenda: Agenda

  var body: some View {
    let unplanned = agenda.count(.unplanned)
    let overdue = agenda.count(.overdue)
    VStack(alignment: .leading, spacing: 0) {
      Eyebrow(text: "To plan", symbol: "tray")
      Text("\(unplanned)").font(.label(40, semibold: true)).kerning(-1).padding(.top, 1)
      Text(unplanned == 1 ? "task without a time" : "tasks without a time")
        .font(.kompose(13)).foregroundStyle(theme.muted)
      Spacer(minLength: 4)
      HStack {
        if overdue > 0 {
          Text("\(overdue) overdue").foregroundStyle(theme.danger).widgetAccentable()
        }
        Spacer()
        Text("\(agenda.count(.planned)) scheduled").foregroundStyle(theme.muted)
      }
      .font(.kompose(11.5))
    }
  }
}
