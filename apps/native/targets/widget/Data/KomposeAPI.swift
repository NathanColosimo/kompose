import Foundation
import WidgetKit

enum KomposeAPIError: Error {
  /// No session on this phone, or the server no longer accepts it.
  case signedOut
  case failed
}

/// Calls Kompose's oRPC routes the way the apps do: a POST to
/// `/api/rpc/<router>/<route>` whose body and answer are wrapped in `json`.
enum KomposeAPI {
  fileprivate struct Envelope<Value> {
    let json: Value
  }

  static func call<Input: Encodable, Output: Decodable>(
    _ path: String,
    input: Input,
    session: KomposeSession
  ) async throws -> Output {
    var request = URLRequest(url: session.serverUrl.appending(path: "api/rpc/\(path)"))
    request.httpMethod = "POST"
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    request.setValue(session.cookie, forHTTPHeaderField: "Cookie")
    // The session cookie is set by hand above, so the shared cookie jar must
    // not add its own.
    request.httpShouldHandleCookies = false
    // WidgetKit gives a timeline reload only a few seconds.
    request.timeoutInterval = 15
    request.httpBody = try JSONEncoder().encode(Envelope(json: input))

    let (data, response) = try await URLSession.shared.data(for: request)
    guard let status = (response as? HTTPURLResponse)?.statusCode else {
      throw KomposeAPIError.failed
    }
    if status == 401 {
      throw KomposeAPIError.signedOut
    }
    guard (200..<300).contains(status) else {
      throw KomposeAPIError.failed
    }
    return try JSONDecoder.kompose.decode(Envelope<Output>.self, from: data).json
  }
}

extension JSONDecoder {
  /// Kompose sends instants in UTC to the second ("2026-12-02T18:04:11Z").
  static let kompose: JSONDecoder = {
    let decoder = JSONDecoder()
    decoder.dateDecodingStrategy = .iso8601
    return decoder
  }()
}

extension JSONEncoder {
  static let kompose: JSONEncoder = {
    let encoder = JSONEncoder()
    encoder.dateEncodingStrategy = .iso8601
    return encoder
  }()
}

extension KomposeAPI.Envelope: Encodable where Value: Encodable {}
extension KomposeAPI.Envelope: Decodable where Value: Decodable {}

extension KomposeAPI {
  /// The task fields a widget can change. One that is nil is left as it is.
  struct TaskChange: Encodable {
    var status: String?
    var durationMinutes: Int?
  }

  /// `tasks.update` for one task. A recurring task changes this occurrence only.
  static func updateTask(_ id: String, _ change: TaskChange) async throws {
    struct Input: Encodable {
      let id: String
      let scope = "this"
      let task: TaskChange
    }
    struct Ignored: Decodable {
      init(from decoder: Decoder) {}
    }
    guard let session = KomposeSession.load() else {
      throw KomposeAPIError.signedOut
    }
    let _: Ignored = try await call("tasks/update", input: Input(id: id, task: change), session: session)
    // WidgetKit reloads only the widget that was tapped, and the others may
    // show the same task.
    WidgetCenter.shared.reloadAllTimelines()
  }

  /// Gives a task 15 more minutes. Its length is read from the server first, because the widget's copy can be older than
  /// an edit made in the app.
  static func extendTask(_ id: String) async throws {
    struct Input: Encodable {
      let id: String
    }
    struct Task: Decodable {
      let durationMinutes: Int
    }
    guard let session = KomposeSession.load() else {
      throw KomposeAPIError.signedOut
    }
    let task: Task = try await call("tasks/get", input: Input(id: id), session: session)
    let length = task.durationMinutes + 15
    try await updateTask(id, .init(durationMinutes: length))
  }
}
