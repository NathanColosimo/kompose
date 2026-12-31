import AppIntents
import SwiftUI
import WidgetKit

struct NowWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "Now", provider: KomposeProvider()) { entry in
      WidgetShell(entry: entry) { agenda in
        if let block = agenda.current {
          CurrentBlock(agenda: agenda, block: block).widgetURL(AppLink.day(agenda.today.date))
        } else {
          FreeNow(agenda: agenda).widgetURL(AppLink.newTask(start: agenda.now))
        }
      }
    }
    .configurationDisplayName("Now")
    .description("What you're on right now, with the time left.")
    .supportedFamilies([.systemSmall])
    .contentMarginsDisabled()
  }
}

struct CurrentBlock: View {
  @Environment(\.theme) private var theme
  let agenda: Agenda
  let block: Snapshot.Block

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      HStack {
        Eyebrow(text: "Now", dot: theme.dot(block.color))
        Spacer()
        Eyebrow(text: "Until \(agenda.time(block.end))")
      }
      Text(block.title).font(.kompose(16, medium: true)).lineLimit(2).lineSpacing(-1.5).padding(.top, 8)
      Spacer(minLength: 6)
      // Both count from the real clock, so they move between timeline entries.
      Agenda.timeLeft(until: block.end)
        .font(.label(11.5, semibold: true)).lineLimit(1).minimumScaleFactor(0.8)
      ProgressView(timerInterval: block.start...block.end, countsDown: false, label: { EmptyView() }, currentValueLabel: { EmptyView() })
        .tint(theme.surface(block.color).bar)
        .widgetAccentable()
        .padding(.top, 5)
      actions.padding(.top, 9)
    }
  }

  private var actions: some View {
    HStack(spacing: 6) {
      if block.kind == .task {
        Button(intent: SetTaskDoneIntent(taskID: block.id, done: true)) {
          Pill(title: "Done", height: 28)
        }
        if block.canExtend != false {
          Button(intent: ExtendTaskIntent(taskID: block.id)) {
            Pill(title: "+15m", height: 28)
          }
        }
      } else if let meeting = block.meeting {
        JoinButton(meeting: meeting, height: 28)
      }
    }
    .buttonStyle(.plain)
  }
}

struct FreeNow: View {
  @Environment(\.theme) private var theme
  let agenda: Agenda

  var body: some View {
    let next = agenda.next.flatMap { agenda.isToday($0.start) ? $0 : nil }
    let value = next.map { Text(agenda.time($0.start)) } ?? Text("All day")
    VStack(alignment: .leading, spacing: 0) {
      Eyebrow(text: next == nil ? "Free now" : "Free until", symbol: "clock")
      value.font(.label(30, semibold: true)).kerning(-0.6).padding(.top, 2)
      if let next {
        Text("\(next.title) \(Agenda.relative(to: next.start))")
          .font(.kompose(13)).foregroundStyle(theme.muted).lineLimit(2)
      } else {
        Text("Nothing else on today.").font(.kompose(13)).foregroundStyle(theme.muted)
      }
      Spacer(minLength: 6)
      Pill(title: "Plan a task", symbol: "plus")
    }
  }
}
