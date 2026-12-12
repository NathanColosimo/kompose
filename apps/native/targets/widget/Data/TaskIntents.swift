import AppIntents
import WidgetKit

/// Ticks a task done, or back to to-do, from a widget's checkbox.
struct SetTaskDoneIntent: AppIntent {
  static let title: LocalizedStringResource = "Mark task done"
  static let isDiscoverable = false

  @Parameter(title: "Task") var taskID: String
  @Parameter(title: "Done") var done: Bool

  init() {}

  init(taskID: String, done: Bool) {
    self.taskID = taskID
    self.done = done
  }

  func perform() async throws -> some IntentResult {
    try await KomposeAPI.updateTask(taskID, .init(status: done ? "done" : "todo"))
    // WidgetKit reloads only the widget that was tapped, and the others may
    // show the same task.
    WidgetCenter.shared.reloadAllTimelines()
    return .result()
  }
}

/// Gives the task that is on now 15 more minutes.
struct ExtendTaskIntent: AppIntent {
  static let title: LocalizedStringResource = "Extend task"
  static let isDiscoverable = false

  @Parameter(title: "Task") var taskID: String

  init() {}

  init(taskID: String) {
    self.taskID = taskID
  }

  func perform() async throws -> some IntentResult {
    try await KomposeAPI.extendTask(taskID)
    // WidgetKit reloads only the widget that was tapped, and the others may
    // show the same task.
    WidgetCenter.shared.reloadAllTimelines()
    return .result()
  }
}
