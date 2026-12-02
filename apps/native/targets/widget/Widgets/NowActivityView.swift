import ActivityKit
import SwiftUI
import WidgetKit

/// "Kompose · Now" on the Lock Screen: the block pinned from the Now widget,
/// its time left, and for a task the same Done and +15 buttons.
struct NowActivity: Widget {
  var body: some WidgetConfiguration {
    ActivityConfiguration(for: NowActivityAttributes.self) { context in
      NowActivityView(block: context.attributes, end: context.state.end, isOver: context.isStale)
    } dynamicIsland: { context in
      // The Dynamic Island isn't designed for, but ActivityKit requires
      // something to draw there: the block's dot and its countdown.
      let color = Theme(scheme: .dark, renderingMode: .fullColor).dot(context.attributes.color)
      let countdown = Text(timerInterval: Date.now...max(.now, context.state.end), countsDown: true)
        .monospacedDigit().multilineTextAlignment(.trailing)
      return DynamicIsland {
        DynamicIslandExpandedRegion(.leading) {
          Circle().fill(color).frame(width: 9, height: 9).padding(.leading, 6)
        }
        DynamicIslandExpandedRegion(.center) {
          Text(context.attributes.title).font(.serif(15, medium: true)).lineLimit(1)
        }
        DynamicIslandExpandedRegion(.trailing) {
          countdown.frame(width: 64)
        }
      } compactLeading: {
        Circle().fill(color).frame(width: 9, height: 9)
      } compactTrailing: {
        countdown.frame(width: 64)
      } minimal: {
        Circle().fill(color).frame(width: 9, height: 9)
      }
    }
  }
}

struct NowActivityView: View {
  let block: NowActivityAttributes
  let end: Date
  /// The block's end has passed.
  let isOver: Bool

  var body: some View {
    // Always the dark card. With the phone in light appearance iOS takes the
    // background from the light scheme and draws the content in the dark
    // one, which put pale ink on a pale card.
    let theme = Theme(scheme: .dark, renderingMode: .fullColor)
    let endTime = end.formatted(date: .omitted, time: .shortened)
    let isRunning = !isOver && end > .now
    VStack(alignment: .leading, spacing: 0) {
      HStack {
        Eyebrow(text: isOver ? "Kompose · Time's up" : "Kompose · Now", dot: theme.dot(block.color))
        Spacer()
        Eyebrow(text: isOver ? "Ended \(endTime)" : "Until \(endTime)")
      }
      HStack(alignment: .firstTextBaseline, spacing: 10) {
        Text(block.title).font(.serif(18, medium: true)).lineLimit(1).layoutPriority(1)
        if isRunning {
          // Text the system updates takes all the width it is offered, so it
          // is aligned inside that width. `fixedSize` on it gives the card an
          // endless width and the Lock Screen draws nothing. Over an hour it
          // reads "3 hours, 26 minutes left" and needs more of the row.
          Agenda.timeLeft(until: end)
            .font(.label(11.5, .semibold)).lineLimit(1).minimumScaleFactor(0.8)
            .multilineTextAlignment(.trailing)
            .frame(minWidth: end.timeIntervalSinceNow > 3600 ? 150 : 108, maxWidth: .infinity, alignment: .trailing)
        }
      }
      .padding(.top, 6)
      if isRunning {
        // Like the time left, it counts from the real clock, so no update has
        // to be pushed.
        ProgressView(timerInterval: min(block.start, end)...end, countsDown: false, label: { EmptyView() }, currentValueLabel: { EmptyView() })
          .tint(theme.surface(block.color).bar)
          .padding(.top, 8)
      }
      if block.isTask {
        HStack(spacing: 8) {
          Button(intent: FinishPinnedTaskIntent(taskID: block.blockID)) {
            Pill(title: "Done", symbol: "checkmark", style: .accent)
          }
          Button(intent: ExtendPinnedTaskIntent(taskID: block.blockID)) {
            Pill(title: "+15 min")
          }
        }
        .buttonStyle(.plain)
        .padding(.top, 12)
      }
    }
    .padding(16)
    .foregroundStyle(theme.ink)
    .environment(\.theme, theme)
    .environment(\.colorScheme, .dark)
    .activityBackgroundTint(theme.background)
    .activitySystemActionForegroundColor(theme.ink)
  }
}
