import Foundation

/// Fetches the snapshot, and keeps the last one for when the server can't be
/// reached.
enum SnapshotStore {
  enum Loaded {
    case signedOut
    /// The fetch failed and there is no readable snapshot on disk.
    case unavailable
    case snapshot(Snapshot)
  }

  /// Leaving `calendars` out asks for every calendar.
  private struct Input: Encodable {
    let timeZone: String
    let calendars: [KomposeSession.CalendarRef]?
  }

  static func load() async -> Loaded {
    do {
      // Read every time, so signing out empties the widgets at once.
      guard let session = KomposeSession.load() else {
        throw KomposeAPIError.signedOut
      }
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
        let saved = try? JSONDecoder.kompose.decode(Snapshot.self, from: data)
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
