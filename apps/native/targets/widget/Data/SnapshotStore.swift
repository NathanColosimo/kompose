import Foundation
import WidgetKit

/// Fetches the snapshot for every widget in this process. A reload asks all
/// of them at once, so calls that arrive together share one request.
actor SnapshotStore {
  enum Loaded {
    case signedOut
    /// The fetch failed and nothing saved is from today.
    case unavailable
    case snapshot(Snapshot)
  }

  static let shared = SnapshotStore()

  private enum Fetched {
    case snapshot(Snapshot)
    case signedOut
    case failed
  }

  /// The fetch every caller shares, and what it came to.
  private var request: (task: Task<Fetched, Never>, answer: (loaded: Loaded, at: Date)?)?

  func load() async -> Loaded {
    // Read every time, so signing out empties the widgets at once.
    guard let session = KomposeSession.load() else {
      request = nil
      try? FileManager.default.removeItem(at: Self.savedURL)
      return .signedOut
    }
    let task: Task<Fetched, Never>
    if let request, request.answer.map({ $0.at.timeIntervalSinceNow > -5 }) ?? true {
      task = request.task
    } else {
      task = Task { await Self.fetch(session) }
      request = (task, nil)
    }
    let fetched = await task.value
    // Signing out or `serverChanged` during the fetch made its answer old:
    // it is neither drawn nor saved.
    guard request?.task == task, KomposeSession.load() != nil else {
      return await load()
    }
    if let answer = request?.answer {
      return answer.loaded
    }
    let loaded = Self.save(fetched)
    request?.answer = (loaded, .now)
    return loaded
  }

  /// Call after changing something on the server. The next load fetches
  /// again, and every widget redraws: WidgetKit only reloads the one that was
  /// tapped, and the others show the same task.
  func serverChanged() {
    request = nil
    WidgetCenter.shared.reloadAllTimelines()
  }

  private struct Input: Encodable {
    let timeZone: String
    let calendars: [KomposeSession.CalendarRef]?

    // The route takes null for "every calendar", so the key is always sent.
    func encode(to encoder: Encoder) throws {
      var container = encoder.container(keyedBy: CodingKeys.self)
      try container.encode(timeZone, forKey: .timeZone)
      try container.encode(calendars, forKey: .calendars)
    }

    enum CodingKeys: CodingKey {
      case timeZone
      case calendars
    }
  }

  private static func fetch(_ session: KomposeSession) async -> Fetched {
    do {
      return .snapshot(
        try await KomposeAPI.call(
          "widgets/snapshot",
          input: Input(timeZone: TimeZone.current.identifier, calendars: session.calendars),
          session: session,
          decoder: Snapshot.decoder
        ))
    } catch KomposeAPIError.signedOut {
      return .signedOut
    } catch {
      return .failed
    }
  }

  /// Keeps a fetched snapshot for the next time the server can't be reached,
  /// and answers a failed fetch with the one kept.
  private static func save(_ fetched: Fetched) -> Loaded {
    switch fetched {
    case .snapshot(let snapshot):
      try? Snapshot.encoder.encode(snapshot).write(to: savedURL, options: .atomic)
      return .snapshot(snapshot)
    case .signedOut:
      try? FileManager.default.removeItem(at: savedURL)
      return .signedOut
    case .failed:
      // Offline or the server is down: the last answer is still mostly right.
      guard let data = try? Data(contentsOf: savedURL),
        let saved = try? Snapshot.decoder.decode(Snapshot.self, from: data),
        Agenda(snapshot: saved, now: .now) != nil
      else {
        return .unavailable
      }
      return .snapshot(saved)
    }
  }

  private static let savedURL = FileManager.default
    .urls(for: .cachesDirectory, in: .userDomainMask)[0]
    .appending(path: "snapshot.json")
}
