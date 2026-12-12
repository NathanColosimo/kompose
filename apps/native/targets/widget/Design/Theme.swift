import SwiftUI
import WidgetKit

/// Kompose's paper and ink, as the app's cards use them (`lib/theme.ts`,
/// documents/mobile-theme.md). A widget can't read the app's CSS tokens, so
/// the values are repeated here.
struct Theme {
  let background: Color
  let ink: Color
  let muted: Color
  let line: Color
  let danger: Color
  /// The line at the current time on a calendar.
  let now: Color
  /// Share of an event's color in its fill and in its border; the rest is
  /// the background.
  private let fillAmount: Double
  private let borderAmount: Double
  private let isDark: Bool
  /// The Home Screen's Tinted and Clear looks: iOS drops every color and
  /// keeps only opacity, so shapes are told apart by how see-through they are.
  let isAccented: Bool

  init(scheme: ColorScheme, renderingMode: WidgetRenderingMode) {
    isDark = scheme == .dark
    isAccented = renderingMode != .fullColor
    if isAccented {
      background = .clear
      ink = .white
      muted = .white.opacity(0.62)
      line = .white.opacity(0.14)
      danger = .white
      now = .white
      fillAmount = 0
      borderAmount = 0
    } else if isDark {
      background = Color(hue: 0, saturation: 0, lightness: 0.11)
      ink = Color(hue: 39, saturation: 0.23, lightness: 0.88)
      muted = Color(hue: 38, saturation: 0.05, lightness: 0.58)
      line = Color(hue: 0, saturation: 0, lightness: 0.21)
      danger = Color(hue: 0, saturation: 0.84, lightness: 0.66)
      now = Color(hue: 5, saturation: 0.72, lightness: 0.59)
      fillAmount = 0.24
      borderAmount = 0.32
    } else {
      background = Color(hue: 41, saturation: 0.42, lightness: 0.94)
      ink = Color(hue: 0, saturation: 0, lightness: 0.12)
      muted = Color(hue: 40, saturation: 0.07, lightness: 0.4)
      line = Color(hue: 42, saturation: 0.22, lightness: 0.84)
      danger = Color(hue: 0, saturation: 0.72, lightness: 0.42)
      now = Color(hue: 5, saturation: 0.72, lightness: 0.59)
      fillAmount = 0.4
      borderAmount = 0.55
    }
  }

  /// A quiet raised surface, such as a secondary button.
  var soft: Color {
    isAccented ? .white.opacity(0.16) : ink.mix(with: background, by: 0.91, in: .perceptual)
  }

  /// How an event or a colored task is drawn: a tint of its color inside a
  /// stronger tint's border, with the full color as a bar, the same as the
  /// app's calendar blocks (`useEventSurface`). No color means a plain card.
  func surface(_ hex: String?) -> (fill: Color, border: Color, bar: Color) {
    if isAccented {
      return (.white.opacity(0.16), .clear, .white)
    }
    guard let color = hex.flatMap(Color.init(hex:)) else {
      return (background.mix(with: ink, by: 0.08, in: .perceptual), line, muted)
    }
    return (
      fill: background.mix(with: color, by: fillAmount, in: .perceptual),
      border: background.mix(with: color, by: borderAmount, in: .perceptual),
      bar: isDark ? color : ink.mix(with: color, by: 0.8, in: .perceptual)
    )
  }

  /// A tag's color at full strength, readable on the background.
  func dot(_ hex: String?) -> Color {
    surface(hex).bar
  }
}

extension EnvironmentValues {
  @Entry var theme = Theme(scheme: .light, renderingMode: .fullColor)
}

extension Color {
  /// CSS `hsl()`: hue in degrees, the rest from 0 to 1.
  init(hue: Double, saturation: Double, lightness: Double) {
    let chroma = saturation * min(lightness, 1 - lightness)
    func channel(_ n: Double) -> Double {
      let k = (n + hue / 30).truncatingRemainder(dividingBy: 12)
      return lightness - chroma * max(-1, min(k - 3, 9 - k, 1))
    }
    self.init(red: channel(0), green: channel(8), blue: channel(4))
  }

  /// "#rrggbb", or nil for anything else.
  init?(hex: String) {
    let digits = hex.hasPrefix("#") ? String(hex.dropFirst()) : hex
    guard digits.count == 6, let value = UInt32(digits, radix: 16) else {
      return nil
    }
    self.init(
      red: Double((value >> 16) & 0xff) / 255,
      green: Double((value >> 8) & 0xff) / 255,
      blue: Double(value & 0xff) / 255
    )
  }
}

extension Font {
  /// Sentient, the app's typeface, for titles and task names.
  static func serif(_ size: CGFloat, medium: Bool = false) -> Font {
    .custom(medium ? "Sentient-Medium" : "Sentient-Regular", fixedSize: size)
  }

  /// The system face with even-width digits, for labels, times and counts.
  static func label(_ size: CGFloat, _ weight: Font.Weight = .medium) -> Font {
    .system(size: size, weight: weight).monospacedDigit()
  }
}
