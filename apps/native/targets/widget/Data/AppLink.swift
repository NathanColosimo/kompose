import Foundation

/// Links into the app. The Tasks and Calendar screens read them; see
/// documents/widgets.md.
enum AppLink {
  /// The new-task sheet for a task today, optionally with a tag chosen or a
  /// start time set. The start is moved up to the next quarter hour.
  static func newTask(tagID: String? = nil, start: Date? = nil) -> URL {
    var items = [URLQueryItem(name: "compose", value: "task")]
    if let tagID {
      items.append(URLQueryItem(name: "tag", value: tagID))
    }
    if let start {
      items.append(URLQueryItem(name: "start", value: start.nextQuarterHour.formatted(.iso8601)))
    }
    return url("/(tasks)", items)
  }

  /// The new-task sheet for a task with no date.
  static let newInboxTask = url("/(tasks)", [URLQueryItem(name: "compose", value: "inbox")])

  /// The Tasks tab on Today.
  static let today = url("/(tasks)", [URLQueryItem(name: "view", value: "today")])

  /// The Calendar tab on a day ("YYYY-MM-DD").
  static func day(_ date: String) -> URL {
    url("/(calendar)", [URLQueryItem(name: "date", value: date)])
  }

  private static func url(_ path: String, _ items: [URLQueryItem]) -> URL {
    var components = URLComponents()
    components.scheme = "kompose"
    components.host = ""
    components.path = path
    components.queryItems = items
    return components.url!
  }
}

extension Date {
  /// This moment, or the quarter hour after it when it isn't on one.
  var nextQuarterHour: Date {
    Date(timeIntervalSinceReferenceDate: (timeIntervalSinceReferenceDate / 900).rounded(.up) * 900)
  }
}
