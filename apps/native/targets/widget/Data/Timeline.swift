import WidgetKit

struct KomposeEntry: TimelineEntry {
  enum Content {
    case signedOut
    case unavailable
    case agenda(Agenda)
  }

  let date: Date
  let content: Content
}

/// One provider for every widget. Each entry is the same snapshot read at a
/// later moment, so "up next" and the now line move without a fetch.
///
/// WidgetKit refuses a timeline whose archive passes about 10 MB, and every
/// entry is drawn once for each size on the Home Screen, so a timeline stays
/// at a few dozen entries. Countdowns are system text that updates itself
/// (`Agenda.relative(to:)`) and need no entries.
struct KomposeProvider: TimelineProvider {
  /// The widget draws a line at now, so its picture also changes between
  /// blocks.
  var showsNowLine = false

  func placeholder(in context: Context) -> KomposeEntry {
    .sample
  }

  func getSnapshot(in context: Context, completion: @escaping (KomposeEntry) -> Void) {
    if context.isPreview {
      completion(.sample)
      return
    }
    Task {
      completion(Self.entry(await SnapshotStore.load(), at: .now))
    }
  }

  func getTimeline(in context: Context, completion: @escaping (Timeline<KomposeEntry>) -> Void) {
    Task {
      let loaded = await SnapshotStore.load()
      // After the fetch: one that crosses midnight answers for the new day.
      let now = Date.now
      let first = Self.entry(loaded, at: now)
      guard case .agenda(let agenda) = first.content else {
        completion(Timeline(entries: [first], policy: .after(now + Self.refresh)))
        return
      }
      // Today's task list is only right until midnight, so the timeline ends
      // there and the next fetch starts the new day.
      let midnight = agenda.startOfDay(1)
      let dates = Self.dates(for: agenda, until: midnight, showsNowLine: showsNowLine)
      let entries = dates.compactMap { date -> KomposeEntry? in
        if date == now { return first }
        return Agenda(snapshot: agenda.snapshot, now: date).map { KomposeEntry(date: date, content: .agenda($0)) }
      }
      completion(Timeline(entries: entries, policy: .after(min(now + Self.refresh, midnight))))
    }
  }

  /// WidgetKit allows roughly 40 to 70 reloads a day.
  private static let refresh: TimeInterval = 30 * 60

  private static func entry(_ loaded: SnapshotStore.Loaded, at date: Date) -> KomposeEntry {
    switch loaded {
    case .signedOut:
      return KomposeEntry(date: date, content: .signedOut)
    case .unavailable:
      return KomposeEntry(date: date, content: .unavailable)
    case .snapshot(let snapshot):
      guard let agenda = Agenda(snapshot: snapshot, now: date) else {
        return KomposeEntry(date: date, content: .unavailable)
      }
      return KomposeEntry(date: date, content: .agenda(agenda))
    }
  }

  /// Now and every moment a block starts or ends. For a now line, also every
  /// ten minutes for two hours (four fetches' worth, in case iOS delays them)
  /// and every half hour after that.
  static func dates(for agenda: Agenda, until end: Date, showsNowLine: Bool) -> [Date] {
    let now = agenda.now
    var dates: Set<Date> = [now]
    for block in agenda.blocks(onDay: 0) {
      dates.insert(block.start)
      dates.insert(block.end)
    }
    if showsNowLine {
      var date = Date(timeIntervalSinceReferenceDate: (now.timeIntervalSinceReferenceDate / 600).rounded(.up) * 600)
      while date < end {
        dates.insert(date)
        date += date.timeIntervalSince(now) < 2 * 3600 ? 600 : 1800
      }
    }
    // The cap keeps a day of many short blocks under the archive limit; the
    // next reload, half an hour on, brings the entries after it.
    return Array(dates.filter { $0 >= now && $0 < end }.sorted().prefix(60))
  }
}
