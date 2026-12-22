import SwiftUI
import WidgetKit

/// One tap to the new-task sheet; the wide size can start it in a tag.
struct QuickAddWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "QuickAdd", provider: KomposeProvider()) { entry in
      QuickAddView(entry: entry)
    }
    .configurationDisplayName("Quick Add")
    .description("Add a task in one tap.")
    .supportedFamilies([.systemSmall, .systemMedium])
    .contentMarginsDisabled()
  }
}

struct QuickAddView: View {
  @Environment(\.widgetFamily) private var family
  let entry: KomposeEntry

  var body: some View {
    WidgetShell(entry: entry) { agenda in
      if family == .systemMedium {
        CaptureBar(agenda: agenda)
      } else {
        QuickAdd(agenda: agenda)
      }
    }
    .widgetURL(AppLink.newTask())
  }
}

struct QuickAdd: View {
  @Environment(\.theme) private var theme
  let agenda: Agenda

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      AddButton(size: 46)
      Spacer(minLength: 0)
      Text("Add task").font(.kompose(19, medium: true))
      Text(left).font(.kompose(12)).foregroundStyle(theme.muted).padding(.top, 2)
    }
  }

  private var left: String {
    let count = agenda.openTasks.count
    return count == 0 ? "Nothing left today" : "\(count) left today"
  }
}

struct CaptureBar: View {
  @Environment(\.theme) private var theme
  let agenda: Agenda

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      // The widget's own link: a tap anywhere else opens the same sheet.
      HStack(spacing: 8) {
        Image(systemName: "plus").font(.system(size: 14, weight: .semibold))
        Text("Add a task…").font(.kompose(15))
        Spacer()
      }
      .foregroundStyle(theme.muted)
      .padding(.horizontal, 15)
      .frame(height: 44)
      .background(theme.soft, in: .capsule)
      Spacer(minLength: 0)
      Text("Add straight to").font(.kompose(11.5)).foregroundStyle(theme.muted)
      HStack(spacing: 6) {
        Link(destination: AppLink.newInboxTask) {
          Chip(title: "Inbox", symbol: "tray", color: nil)
        }
        ForEach(agenda.snapshot.tags.prefix(3)) { tag in
          Link(destination: AppLink.newTask(tagID: tag.id)) {
            Chip(title: tag.name, symbol: nil, color: tag.color)
          }
        }
      }
      .padding(.top, 7)
    }
  }
}

struct Chip: View {
  @Environment(\.theme) private var theme
  let title: String
  let symbol: String?
  let color: String?

  var body: some View {
    HStack(spacing: 5) {
      if let symbol {
        Image(systemName: symbol).font(.system(size: 10, weight: .semibold))
      } else {
        Circle().fill(theme.dot(color)).frame(width: 6, height: 6).widgetAccentable()
      }
      Text(title).font(.label(11.5)).lineLimit(1)
    }
    .foregroundStyle(theme.ink)
    .padding(.horizontal, 9)
    .frame(height: 24)
    .background(theme.surface(color).fill, in: .capsule)
  }
}
