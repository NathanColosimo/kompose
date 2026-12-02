import AppIntents
import SwiftUI
import WidgetKit

/// The small capital label that opens most widgets: "UP NEXT · IN 12 MIN".
struct Eyebrow: View {
  @Environment(\.theme) private var theme
  let text: Text
  /// A leading dot in this color, for the block the label is about.
  var dot: Color?
  var color: Color?
  var symbol: String?

  init(_ text: Text, dot: Color? = nil, color: Color? = nil, symbol: String? = nil) {
    self.text = text
    self.dot = dot
    self.color = color
    self.symbol = symbol
  }

  init(text: String, dot: Color? = nil, color: Color? = nil, symbol: String? = nil) {
    self.init(Text(text), dot: dot, color: color, symbol: symbol)
  }

  var body: some View {
    HStack(spacing: 5) {
      if let dot {
        Circle().fill(dot).frame(width: 7, height: 7).widgetAccentable()
      }
      if let symbol {
        Image(systemName: symbol).font(.system(size: 9, weight: .bold))
      }
      text.textCase(.uppercase).font(.label(10, .semibold)).kerning(0.6).lineLimit(1)
    }
    .foregroundStyle(color ?? theme.muted)
  }
}

/// A capsule button. `accent` is ink on paper inverted; `soft` is a quiet fill.
struct Pill: View {
  enum Style {
    case accent
    case soft
  }

  @Environment(\.theme) private var theme
  let title: String
  var symbol: String?
  var style: Style = .soft
  var height: CGFloat = 32

  var body: some View {
    HStack(spacing: 6) {
      if let symbol {
        Image(systemName: symbol).font(.system(size: height * 0.36, weight: .semibold))
      }
      if !title.isEmpty {
        Text(title).font(.label(height * 0.4, .semibold)).lineLimit(1)
      }
    }
    .foregroundStyle(style == .accent && !theme.isAccented ? theme.background : theme.ink)
    .frame(maxWidth: .infinity)
    .frame(height: height)
    .background(style == .accent ? AnyShapeStyle(accentFill) : AnyShapeStyle(theme.soft), in: .capsule)
  }

  private var accentFill: Color {
    theme.isAccented ? .white.opacity(0.28) : theme.ink
  }
}

/// One task. Tapping the row ticks it off in place.
struct TaskRow: View {
  @Environment(\.theme) private var theme
  let task: Snapshot.TaskItem
  var meta: String?

  var body: some View {
    Toggle(isOn: task.isDone, intent: SetTaskDoneIntent(taskID: task.id, done: !task.isDone)) {
      HStack(spacing: 6) {
        Text(task.title).font(.serif(13)).lineLimit(1).frame(maxWidth: .infinity, alignment: .leading)
        if let color = task.color {
          Circle().fill(theme.dot(color)).frame(width: 6, height: 6).widgetAccentable()
        }
        if let meta {
          Text(meta).font(.label(10.5)).foregroundStyle(theme.muted)
        }
      }
    }
    .toggleStyle(CheckboxStyle())
  }
}

/// Draws the row as done the moment it is tapped; the server catches up after.
private struct CheckboxStyle: ToggleStyle {
  @Environment(\.theme) private var theme

  func makeBody(configuration: Configuration) -> some View {
    HStack(spacing: 7) {
      Image(systemName: configuration.isOn ? "checkmark.circle.fill" : "circle")
        .font(.system(size: 16, weight: .regular))
        .foregroundStyle(theme.muted)
      configuration.label
        .foregroundStyle(configuration.isOn ? theme.muted : theme.ink)
        .strikethrough(configuration.isOn, color: theme.muted.opacity(0.6))
    }
    .contentShape(.rect)
  }
}

/// An event or scheduled task as the calendar draws it: tinted fill and
/// border, color bar.
struct BlockSurface<Content: View>: View {
  @Environment(\.theme) private var theme
  let color: String?
  var barWidth: CGFloat = 3
  var radius: CGFloat = 5
  @ViewBuilder var content: Content

  var body: some View {
    let surface = theme.surface(color)
    content
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
      .padding(.leading, barWidth)
      .background(surface.fill)
      .overlay(alignment: .leading) {
        Rectangle().fill(surface.bar).frame(width: barWidth).widgetAccentable()
      }
      .clipShape(.rect(cornerRadius: radius))
      .overlay { RoundedRectangle(cornerRadius: radius).strokeBorder(surface.border, lineWidth: 1) }
  }
}

/// A ring that fills clockwise from the top.
struct ProgressRing: View {
  @Environment(\.theme) private var theme
  let value: Double
  private let lineWidth: CGFloat = 7

  var body: some View {
    ZStack {
      Circle().stroke(theme.line, lineWidth: lineWidth)
      if value > 0 {
        Circle()
          .trim(from: 0, to: min(1, value))
          .stroke(theme.ink, style: StrokeStyle(lineWidth: lineWidth, lineCap: .round))
          .rotationEffect(.degrees(-90))
          .widgetAccentable()
      }
    }
    .padding(lineWidth / 2)
  }
}

/// The round "+" that opens the new-task sheet.
struct AddButton: View {
  @Environment(\.theme) private var theme
  var size: CGFloat = 26

  var body: some View {
    Image(systemName: "plus")
      .font(.system(size: size * 0.46, weight: .semibold))
      .foregroundStyle(theme.isAccented ? theme.ink : theme.background)
      .frame(width: size, height: size)
      .background(theme.isAccented ? Color.white.opacity(0.28) : theme.ink, in: .circle)
  }
}

struct Hairline: View {
  @Environment(\.theme) private var theme
  var vertical = false

  var body: some View {
    Rectangle().fill(theme.line).frame(width: vertical ? 1 : nil, height: vertical ? nil : 1)
  }
}
