import ExpoModulesCore
import HealthKit

internal final class UnknownQuantityTypeException: GenericException<String>, @unchecked Sendable {
  override var reason: String {
    "HealthKit has no quantity type named \(param)"
  }
}

/// Reads daily totals from HealthKit. Which types Kompose reads, and what it
/// does with the totals, is in the app's `lib/apple-health.ts`.
public final class AppleHealthModule: Module {
  private let store = HKHealthStore()

  public func definition() -> ModuleDefinition {
    Name("AppleHealth")

    // Shows HealthKit's permission sheet the first time a type is asked for.
    // HealthKit never says which types the user allowed.
    AsyncFunction("requestAuthorization") { (identifiers: [String]) in
      let types = Set(try identifiers.map(quantityType))
      try await self.store.requestAuthorization(toShare: [], read: types)
    }

    // The sum of a quantity for each day from `startDate` to `endDate`, as
    // HealthKit merges it across the apps and devices that recorded it. A day
    // with no samples has no entry. Days are the phone's own, and dates are
    // "yyyy-MM-dd". A null `startDate` reads from the earliest sample
    // HealthKit can hold.
    AsyncFunction("dailySums") {
      (identifier: String, unit: String, startDate: String?, endDate: String) -> [[String: Any]] in
      var calendar = Calendar(identifier: .gregorian)
      calendar.timeZone = .current
      let formatter = DateFormatter()
      formatter.calendar = calendar
      formatter.locale = Locale(identifier: "en_US_POSIX")
      formatter.timeZone = calendar.timeZone
      formatter.dateFormat = "yyyy-MM-dd"

      let type = try quantityType(identifier)
      let quantityUnit = HKUnit(from: unit)
      let start = calendar.startOfDay(
        for: startDate.flatMap(formatter.date) ?? self.store.earliestPermittedSampleDate()
      )
      guard
        let lastDay = formatter.date(from: endDate),
        let end = calendar.date(byAdding: .day, value: 1, to: calendar.startOfDay(for: lastDay))
      else {
        return []
      }

      let query = HKStatisticsCollectionQueryDescriptor(
        predicate: .quantitySample(
          type: type,
          predicate: HKQuery.predicateForSamples(withStart: start, end: end)
        ),
        options: .cumulativeSum,
        anchorDate: start,
        intervalComponents: DateComponents(day: 1)
      )
      let collection = try await query.result(for: self.store)
      var sums: [[String: Any]] = []
      collection.enumerateStatistics(from: start, to: end) { statistics, _ in
        if let sum = statistics.sumQuantity() {
          sums.append([
            "date": formatter.string(from: statistics.startDate),
            "value": sum.doubleValue(for: quantityUnit)
          ])
        }
      }
      return sums
    }
  }
}

private func quantityType(_ identifier: String) throws -> HKQuantityType {
  guard let type = HKObjectType.quantityType(forIdentifier: HKQuantityTypeIdentifier(rawValue: identifier)) else {
    throw UnknownQuantityTypeException(identifier)
  }
  return type
}
