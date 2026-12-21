import SwiftUI
import WidgetKit

/// The frame every widget sits in: Kompose's paper background, the theme for
/// the current look, and the signed-out and couldn't-load messages. It pads
/// the content itself (every widget turns the system's margins off), so the
/// layout is the same on every screen size.
struct WidgetShell<Content: View>: View {
  @Environment(\.colorScheme) private var scheme
  @Environment(\.widgetRenderingMode) private var renderingMode
  let entry: KomposeEntry
  var padding: CGFloat = 14
  @ViewBuilder var content: (Agenda) -> Content

  var body: some View {
    let theme = Theme(scheme: scheme, renderingMode: renderingMode)
    Group {
      switch entry.content {
      case .agenda(let agenda):
        content(agenda)
      case .signedOut:
        Notice(symbol: "person.crop.circle", title: "Sign in", detail: "Open Kompose to sign in.")
      case .unavailable:
        Notice(symbol: "wifi.slash", title: "Couldn't load", detail: "Kompose will try again shortly.")
      }
    }
    .padding(padding)
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    .foregroundStyle(theme.ink)
    .environment(\.theme, theme)
    .containerBackground(theme.background, for: .widget)
  }
}

private struct Notice: View {
  @Environment(\.theme) private var theme
  let symbol: String
  let title: String
  let detail: String

  var body: some View {
    VStack(alignment: .leading, spacing: 4) {
      Image(systemName: symbol).font(.system(size: 20)).foregroundStyle(theme.muted)
      Spacer(minLength: 0)
      Text(title).font(.kompose(17, medium: true))
      Text(detail).font(.kompose(12)).foregroundStyle(theme.muted)
    }
  }
}
