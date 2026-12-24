import ExpoModulesCore

public final class HourClockModule: Module {
  public func definition() -> ModuleDefinition {
    Name("HourClock")

    // "j" is the hour as the phone writes it: "h a" or "HH".
    Function("is24Hour") {
      DateFormatter.dateFormat(fromTemplate: "j", options: 0, locale: .current)?.contains("H") == true
    }
  }
}
