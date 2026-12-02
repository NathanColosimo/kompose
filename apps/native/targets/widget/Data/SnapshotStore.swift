import Foundation

/// Fetches the snapshot, and keeps the last one for when the server can't be
/// reached.
enum SnapshotStore {
  enum Loaded {
    case signedOut
    /// The fetch failed and nothing saved is from today.
    case unavailable
    case snapshot(Snapshot)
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

  static func load() async -> Loaded {
    // Read every time, so signing out empties the widgets at once.
    guard let session = KomposeSession.load() else {
      try? FileManager.default.removeItem(at: savedURL)
      return .signedOut
    }
    do {
      let snapshot: Snapshot = try await KomposeAPI.call(
        "widgets/snapshot",
        input: Input(timeZone: TimeZone.current.identifier, calendars: session.calendars),
        session: session
      )
      try? JSONEncoder.kompose.encode(snapshot).write(to: savedURL, options: .atomic)
      return .snapshot(snapshot)
    } catch KomposeAPIError.signedOut {
      try? FileManager.default.removeItem(at: savedURL)
      return .signedOut
    } catch {
      // Offline or the server is down: the last answer is still mostly right.
      guard let data = try? Data(contentsOf: savedURL),
        let saved = try? JSONDecoder.kompose.decode(Snapshot.self, from: data),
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
