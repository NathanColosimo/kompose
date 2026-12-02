import ActivityKit
import AppIntents
import WidgetKit

/// The block pinned to the Lock Screen as "Kompose · Now".
struct NowActivityAttributes: ActivityAttributes {
  struct ContentState: Codable, Hashable {
    /// Moves later when the task is given more time.
    var end: Date
  }

  /// The task's id, or the event's.
  let blockID: String
  let isTask: Bool
  let title: String
  let color: String?
  let start: Date
}

/// Pins the block that is on now to the Lock Screen, or takes it off when it
/// is already there. iOS only lets the app start a Live Activity, and a
/// `LiveActivityIntent` runs in the app, which is why these intents are
/// compiled into both the app and the widget extension.
@available(iOS 17.0, *)
struct PinNowIntent: LiveActivityIntent {
  static let title: LocalizedStringResource = "Pin to Lock Screen"
  static let isDiscoverable = false

  @Parameter(title: "Block") var blockID: String
  @Parameter(title: "Is a task") var isTask: Bool
  @Parameter(title: "Title") var name: String
  @Parameter(title: "Color") var color: String?
  @Parameter(title: "Start") var start: Date
  @Parameter(title: "End") var end: Date

  init() {}

  init(blockID: String, isTask: Bool, name: String, color: String?, start: Date, end: Date) {
    self.blockID = blockID
    self.isTask = isTask
    self.name = name
    self.color = color
    self.start = start
    self.end = end
  }

  func perform() async throws -> some IntentResult {
    let pinned = Activity<NowActivityAttributes>.activities
    let wasPinned = pinned.contains { $0.attributes.blockID == blockID }
    // One block at a time: pinning another replaces the one that was there.
    for activity in pinned {
      await activity.end(nil, dismissalPolicy: .immediate)
    }
    if !wasPinned {
      _ = try Activity.request(
        attributes: NowActivityAttributes(blockID: blockID, isTask: isTask, title: name, color: color, start: start),
        content: ActivityContent(state: .init(end: end), staleDate: end)
      )
    }
    return .result()
  }
}

/// Marks the pinned task done and takes it off the Lock Screen.
@available(iOS 17.0, *)
struct FinishPinnedTaskIntent: LiveActivityIntent {
  static let title: LocalizedStringResource = "Mark pinned task done"
  static let isDiscoverable = false

  @Parameter(title: "Task") var taskID: String

  init() {}

  init(taskID: String) {
    self.taskID = taskID
  }

  func perform() async throws -> some IntentResult {
    try await KomposeAPI.updateTask(taskID, .init(status: "done"))
    for activity in Activity<NowActivityAttributes>.activities where activity.attributes.blockID == taskID {
      await activity.end(nil, dismissalPolicy: .immediate)
    }
    WidgetCenter.shared.reloadAllTimelines()
    return .result()
  }
}

/// Gives the pinned task 15 more minutes.
@available(iOS 17.0, *)
struct ExtendPinnedTaskIntent: LiveActivityIntent {
  static let title: LocalizedStringResource = "Extend pinned task"
  static let isDiscoverable = false

  @Parameter(title: "Task") var taskID: String

  init() {}

  init(taskID: String) {
    self.taskID = taskID
  }

  func perform() async throws -> some IntentResult {
    guard let activity = Activity<NowActivityAttributes>.activities.first(where: { $0.attributes.blockID == taskID })
    else {
      return .result()
    }
    let minutes = try await KomposeAPI.extendTask(taskID)
    let end = activity.attributes.start + Double(minutes) * 60
    await activity.update(ActivityContent(state: .init(end: end), staleDate: end))
    WidgetCenter.shared.reloadAllTimelines()
    return .result()
  }
}
