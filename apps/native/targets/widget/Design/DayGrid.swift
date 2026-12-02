import SwiftUI
import WidgetKit

/// Today's blocks on a time grid, like the app's calendar: hour lines, tinted
/// blocks side by side where they overlap, and a red line at now. The grid
/// starts an hour before now and shows `span` hours.
struct DayGrid: View {
  @Environment(\.theme) private var theme
  let agenda: Agenda
  let span: Int
  /// Width kept for the hour numbers.
  let gutter: CGFloat
  var fontSize: CGFloat = 11
  /// Marks the first free stretch of an hour or more left today.
  var showsFreeTime = false

  var body: some View {
    GeometryReader { proxy in
      let hourHeight = proxy.size.height / CGFloat(span)
      let left = gutter + 5
      let width = proxy.size.width - left
      let nowY = y(agenda.now, hourHeight)
      ZStack(alignment: .topLeading) {
        hourLines(hourHeight: hourHeight, left: left)
        // The line runs under the blocks so it never strikes out a title;
        // its dot stays on top.
        Rectangle().fill(theme.now).frame(width: width, height: 1.5).offset(x: left, y: nowY - 0.75)
        if showsFreeTime, let gap = freeTime {
          freeMarker(gap, hourHeight: hourHeight).frame(width: width - 2).offset(x: left + 2)
        }
        // A block is never drawn shorter than its title.
        let minimumHeight = fontSize + 3
        ForEach(placed(minimumHours: Double(minimumHeight / hourHeight)), id: \.block.id) { item in
          // A block that began before the window is cut at the top edge, so
          // its title stays in view.
          let top = max(0, y(item.block.start, hourHeight))
          let height = max(minimumHeight, y(item.block.end, hourHeight) - top - 1.5)
          let lane = (width - 2) / CGFloat(item.lanes)
          blockView(item.block, height: height)
            .frame(width: lane - (item.lanes > 1 ? 1.5 : 0), height: height)
            .offset(x: left + 2 + lane * CGFloat(item.lane), y: top + 1)
            .opacity(item.block.end <= agenda.now ? 0.45 : 1)
        }
        Circle().fill(theme.now).frame(width: 7, height: 7).offset(x: left - 3, y: nowY - 3.5).widgetAccentable()
      }
    }
    .clipped()
  }

  /// An hour before now, kept inside the day.
  private var startHour: Int {
    max(0, min(agenda.calendar.component(.hour, from: agenda.now) - 1, 24 - span))
  }

  private var windowStart: Date {
    agenda.startOfDay(0) + Double(startHour) * 3600
  }

  private func y(_ date: Date, _ hourHeight: CGFloat) -> CGFloat {
    // Clamped to the day, so a block that crosses midnight is cut at the edge.
    let hours = min(24, max(0, date.timeIntervalSince(agenda.startOfDay(0)) / 3600))
    return CGFloat(hours - Double(startHour)) * hourHeight
  }

  private func hourLines(hourHeight: CGFloat, left: CGFloat) -> some View {
    // Hour numbers need about 18 points each; below that, every second one.
    let step = hourHeight < 18 ? 2 : 1
    return ForEach(0..<span, id: \.self) { index in
      ZStack(alignment: .topLeading) {
        Rectangle().fill(theme.line).frame(height: 1).padding(.leading, left)
        if index % step == 0 {
          Text(hourLabel(startHour + index))
            .font(.label(9, .medium))
            .foregroundStyle(theme.muted)
            .fixedSize()
            .frame(width: gutter, alignment: .trailing)
            .offset(y: index == 0 ? 0 : -5.5)
        }
      }
      .offset(y: CGFloat(index) * hourHeight)
    }
  }

  private func hourLabel(_ hour: Int) -> String {
    var style = Date.FormatStyle.dateTime.hour(.defaultDigits(amPM: .omitted))
    style.timeZone = agenda.calendar.timeZone
    return (agenda.startOfDay(0) + Double(hour) * 3600).formatted(style)
  }

  @ViewBuilder
  private func blockView(_ block: Snapshot.Block, height: CGFloat) -> some View {
    let oneLine = height < fontSize * 2.6
    BlockSurface(color: block.color, barWidth: fontSize < 11 ? 2.5 : 3) {
      VStack(alignment: .leading, spacing: 0) {
        let title = HStack(spacing: 4) {
          if block.kind == .task {
            // The calendar's small square, not a task list's circle.
            Image(systemName: block.done == true ? "checkmark.square.fill" : "square")
              .font(.system(size: fontSize - 0.5))
              .foregroundStyle(theme.muted)
          }
          Text(block.title).font(.serif(fontSize, medium: true)).foregroundStyle(theme.ink).lineLimit(1)
        }
        if oneLine {
          // The start time rides along only when the whole title fits too.
          ViewThatFits(in: .horizontal) {
            HStack(spacing: 4) {
              title
              Text(agenda.time(block.start)).font(.label(fontSize - 1.5)).foregroundStyle(theme.muted)
            }
            title
          }
        } else {
          title
          Text(detail(block)).font(.label(fontSize - 1.5)).foregroundStyle(theme.muted).lineLimit(1)
        }
      }
      .padding(.horizontal, fontSize < 11 ? 3 : 5)
      .padding(.vertical, oneLine ? 0 : 2.5)
      .frame(maxHeight: .infinity, alignment: oneLine ? .leading : .topLeading)
    }
  }

  private func detail(_ block: Snapshot.Block) -> String {
    guard let place = block.meeting?.label ?? block.location else {
      return agenda.timeRange(block)
    }
    return "\(agenda.time(block.start)) · \(place)"
  }

  // MARK: Free time

  /// The first gap of at least an hour between now and the day's last block.
  private var freeTime: DateInterval? {
    let windowEnd = windowStart + Double(span) * 3600
    var cursor = agenda.now
    for block in agenda.remainingToday where block.start < windowEnd {
      if block.start.timeIntervalSince(cursor) >= 3600 {
        return DateInterval(start: cursor, end: block.start)
      }
      cursor = max(cursor, block.end)
    }
    return nil
  }

  private func freeMarker(_ gap: DateInterval, hourHeight: CGFloat) -> some View {
    // Start on the next quarter hour, so the outline doesn't touch the now line.
    let start = gap.start.nextQuarterHour
    let top = y(start, hourHeight)
    let height = y(gap.end, hourHeight) - top - 3
    return Link(destination: AppLink.newTask(start: start)) {
      Text("Free \(Agenda.span(gap.end.timeIntervalSince(start))) · tap to plan")
        .font(.serif(11))
        .foregroundStyle(theme.muted)
        .padding(.horizontal, 6)
        .background(theme.background)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .overlay {
          RoundedRectangle(cornerRadius: 5).strokeBorder(theme.line, style: StrokeStyle(lineWidth: 1.2, dash: [4, 3]))
        }
    }
    .frame(height: max(0, height))
    .offset(y: top + 2)
    .opacity(height < 22 ? 0 : 1)
  }

  // MARK: Lanes

  private struct Placed {
    let block: Snapshot.Block
    let lane: Int
    let lanes: Int
  }

  /// Blocks in the window, with overlapping ones split into side-by-side
  /// lanes. A short block takes up `minimumHours` on the grid, so the block
  /// after it moves aside instead of covering its title.
  private func placed(minimumHours: Double) -> [Placed] {
    let windowEnd = windowStart + Double(span) * 3600
    let blocks = agenda.today.blocks
      .filter { $0.end > windowStart && $0.start < windowEnd }
      .sorted { ($0.start, $0.end) < ($1.start, $1.end) }

    var result: [Placed] = []
    var cluster: [(block: Snapshot.Block, lane: Int)] = []
    var laneEnds: [Date] = []
    func flush() {
      result += cluster.map { Placed(block: $0.block, lane: $0.lane, lanes: laneEnds.count) }
      cluster = []
      laneEnds = []
    }
    for block in blocks {
      if let latest = laneEnds.max(), block.start >= latest {
        flush()
      }
      // Measured from where the block is drawn: one that began before the
      // window starts at its top edge.
      let end = max(block.end, max(block.start, windowStart) + minimumHours * 3600)
      let lane = laneEnds.firstIndex { $0 <= block.start } ?? laneEnds.count
      if lane == laneEnds.count {
        laneEnds.append(end)
      } else {
        laneEnds[lane] = end
      }
      cluster.append((block, lane))
    }
    flush()
    return result
  }
}
