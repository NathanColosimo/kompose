import ExpoModulesCore

public final class HourClockModule: Module {
  public func definition() -> ModuleDefinition {
    Name("HourClock")

    Function("is24Hour") { Locale.current.hourCycle == .zeroToTwentyThree }
  }
}
