import type { TaskSegment } from "@kompose/state/day-items";
import { daySegment } from "@kompose/state/day-items";
import { EDGE_SCROLL_ZONE } from "@kompose/state/edge-scroll";
import type { Temporal } from "temporal-polyfill";
import { slotTime } from "@/lib/time-format";

/** A dragged block (a task or an event) snaps to this many minutes. */
const SLOT_MINUTES = 15;

/**
 * A dragged top edge is a move and a change of length at once: the start
 * goes down by `minutes` and `lengthen` takes them back off the end.
 */
export interface BlockChange {
  /** Whether it is in the all-day row, where it has its days and no time. */
  allDay: boolean;
  /** How many days later it starts. */
  days: number;
  /** Minutes its end moves on top of that; negative makes it shorter. */
  lengthen: number;
  /**
   * Minutes later it starts. For an all-day bar carried into the hours,
   * which had no time, they count from midnight.
   */
  minutes: number;
  /** Over the tray, which takes a task's day and time. Prior day and time changes are discarded. */
  tray?: true;
}

/** A block carried over the tray, or a task taken from it and not moved. */
export const INTO_TRAY: BlockChange = {
  allDay: false,
  days: 0,
  lengthen: 0,
  minutes: 0,
  tray: true,
};

/** The change a drag starts with: none, where the block was taken from. */
export function unmoved(from: {
  fromRow: boolean;
  fromTray?: boolean;
}): BlockChange {
  "worklet";
  return from.fromTray
    ? INTO_TRAY
    : { allDay: from.fromRow, days: 0, lengthen: 0, minutes: 0 };
}

export function isSameChange(a: BlockChange, b: BlockChange): boolean {
  "worklet";
  return (
    a.tray === b.tray &&
    a.allDay === b.allDay &&
    a.days === b.days &&
    a.minutes === b.minutes &&
    a.lengthen === b.lengthen
  );
}

type TimedBlock = Pick<TaskSegment, "start" | "end">;

export function isUnchanged(
  change: BlockChange,
  from: TimedBlock | CarriedBar,
  fromTray = false
) {
  if ("day" in from) {
    return isSameChange(change, unmoved({ fromRow: true, fromTray }));
  }
  // A drop in the skipped hour can resolve to the original start.
  return (
    !(change.allDay || change.tray) &&
    changedTimes(from.start, from.end, change).start.equals(from.start)
  );
}

/** The areas are the hours, the all-day row and the tray. */
export function isOtherArea(a: BlockChange, b: BlockChange): boolean {
  "worklet";
  return a.tray !== b.tray || a.allDay !== b.allDay;
}

/** A block's top edge, which is its start, or its bottom, which is its end. */
export type BlockEdge = "end" | "start";

export function changedTimes(
  start: Temporal.ZonedDateTime,
  end: Temporal.ZonedDateTime,
  change: BlockChange,
  offset: "prefer" | "ignore" = "prefer"
): TimedBlock {
  if (change.lengthen !== 0) {
    // A handle moves just one edge.
    return {
      end: end.add({ minutes: change.minutes + change.lengthen }),
      start: start.add({ minutes: change.minutes }),
    };
  }
  // Move by clock slots, keeping the elapsed length. Days and minutes can have opposite signs.
  const { year, month, day, hour, minute } = start
    .toPlainDateTime()
    .add({ days: change.days })
    .add({ minutes: change.minutes });
  const moved = start.with({ year, month, day, hour, minute }, { offset });
  return { end: moved.add(end.since(start)), start: moved };
}

/**
 * `x` is from the left edge of the days in view. A finger past either side
 * is on the day at that side.
 */
export function columnUnder(
  x: number,
  dayWidth: number,
  count: number
): number {
  "worklet";
  return Math.min(Math.max(Math.floor(x / dayWidth), 0), count - 1);
}

/** The gap between timed blocks, half above and half below each block. */
export const BLOCK_GAP_PT = 1;

export function resizedHeight(
  height: number,
  minHeight: number,
  lengthen: number,
  hourHeight: number
): number {
  "worklet";
  return Math.max(height + (lengthen * hourHeight) / 60, minHeight);
}

/** Small movements leave even an off-grid edge where it was. */
function snappedSlot(from: number, travelMinutes: number): number | null {
  "worklet";
  if (Math.round(travelMinutes / SLOT_MINUTES) === 0) {
    return null;
  }
  return Math.round((from + travelMinutes) / SLOT_MINUTES) * SLOT_MINUTES;
}

/**
 * How many minutes later a dragged block starts. Under half a slot of
 * travel keeps the time as it was.
 */
export function snapBlockMove({
  startMinutes,
  travelMinutes,
}: {
  /** Minutes from midnight to the block's top on its day. */
  startMinutes: number;
  /** The finger's travel down the grid, in minutes at the grid's hour height. */
  travelMinutes: number;
}): number {
  "worklet";
  const slot = snappedSlot(startMinutes, travelMinutes);
  if (slot === null) {
    return 0;
  }
  return Math.min(Math.max(slot, 0), 24 * 60 - SLOT_MINUTES) - startMinutes;
}

/**
 * Open, the tray starts at the grid's bottom on screen. Closed, it is only
 * its button, at the tab bar's left.
 */
export function isOverTray({
  buttonRight,
  gridBottom,
  isOpen,
  x,
  y,
}: {
  buttonRight: number;
  gridBottom: number;
  isOpen: boolean;
  x: number;
  y: number;
}): boolean {
  "worklet";
  return y > gridBottom && (isOpen || x < buttonRight);
}

/** A finger back in the hours has to come this far below the all-day row. */
const BACK_IN_HOURS_PT = 6;

/**
 * One already in the row stays there a little way into the hours, so a
 * finger resting on the line between them doesn't flip it back and forth.
 */
export function isOverAllDayRow(
  y: number,
  gridTop: number,
  wasOver: boolean
): boolean {
  "worklet";
  return y < gridTop + (wasOver ? BACK_IN_HOURS_PT : 0);
}

/** Rounded down, so the finger is in the block's first quarter hour. */
function slotUnder(minutes: number): number {
  "worklet";
  const slot = Math.floor(minutes / SLOT_MINUTES) * SLOT_MINUTES;
  return Math.min(Math.max(slot, 0), 24 * 60 - SLOT_MINUTES);
}

/**
 * Over the all-day row only the day matters. In the hours a bar follows
 * the finger's slot and a timed block follows the travel of its top.
 */
export function carriedChange(
  days: number,
  time?:
    | { fingerMinutes: number }
    | { startMinutes: number; travelMinutes: number }
): BlockChange {
  "worklet";
  if (!time) {
    return { allDay: true, days, lengthen: 0, minutes: 0 };
  }
  return {
    allDay: false,
    days,
    lengthen: 0,
    minutes:
      "fingerMinutes" in time
        ? slotUnder(time.fingerMinutes)
        : snapBlockMove(time),
  };
}

/**
 * `end` is the day after its last (Google's exclusive end). An item that
 * ends at midnight isn't on the day that starts then.
 */
export function allDayDates(
  start: Temporal.ZonedDateTime,
  end: Temporal.ZonedDateTime
): { end: Temporal.PlainDate; start: Temporal.PlainDate } {
  const first = start.toPlainDate();
  const endsAtMidnight = end.equals(end.startOfDay());
  const last =
    endsAtMidnight && !end.toPlainDate().equals(first)
      ? end.toPlainDate().subtract({ days: 1 })
      : end.toPlainDate();
  return { end: last.add({ days: 1 }), start: first };
}

export interface CarriedBar {
  day: Temporal.PlainDate;
  length: number;
}

export type CarriedFrom =
  | (TimedBlock & { segmentStart: Temporal.ZonedDateTime })
  | CarriedBar;

export function carriedTimes(
  from: TimedBlock | CarriedBar,
  change: BlockChange,
  timeZone: string,
  offset: "prefer" | "ignore" = "prefer"
): TimedBlock {
  if ("start" in from) {
    return changedTimes(from.start, from.end, change, offset);
  }
  const start = from.day.add({ days: change.days }).toZonedDateTime({
    plainTime: slotTime(change.minutes),
    timeZone,
  });
  return { end: start.add({ minutes: Math.max(0, from.length) }), start };
}

/** Keep the visible piece at pickup, even when another block covers its start. */
export function carriedSegment(
  from: CarriedFrom,
  change: BlockChange,
  timeZone: string,
  offset: "prefer" | "ignore"
) {
  const { start, end } = carriedTimes(from, change, timeZone, offset);
  const visibleStart =
    "start" in from && start.equals(from.start) ? from.segmentStart : start;
  const day = "day" in from ? from.day : from.segmentStart.toPlainDate();
  const target = day.add({ days: change.days });
  const piece = daySegment(visibleStart, end, target, timeZone);
  return piece && { start, end, ...piece };
}

/**
 * The dragged edge stays inside its day, and leaves the block at least one
 * slot long where the day has room for that. Under half a slot of travel
 * keeps the edge as it was.
 */
export function snapBlockResize({
  edge,
  endMinutes,
  startMinutes,
  travelMinutes,
}: {
  edge: BlockEdge;
  endMinutes: number;
  startMinutes: number;
  travelMinutes: number;
}): BlockChange {
  "worklet";
  const from = edge === "start" ? startMinutes : endMinutes;
  const slot = snappedSlot(from, travelMinutes);
  if (slot === null) {
    return { allDay: false, days: 0, lengthen: 0, minutes: 0 };
  }
  const [earliest, latest] =
    edge === "start"
      ? [0, Math.max(endMinutes - SLOT_MINUTES, 0)]
      : [startMinutes + SLOT_MINUTES, 24 * 60];
  const to = Math.min(Math.max(slot, earliest), latest);
  return edge === "start"
    ? { allDay: false, days: 0, lengthen: from - to, minutes: to - from }
    : { allDay: false, days: 0, lengthen: to - from, minutes: 0 };
}

/** A held block pages the days from this near the left or right edge. */
const EDGE_PAGE_ZONE_PT = 24;

export function edgePageDirection({
  left,
  right,
  x,
}: {
  left: number;
  right: number;
  x: number;
}): -1 | 0 | 1 {
  "worklet";
  if (x < left + EDGE_PAGE_ZONE_PT) {
    return -1;
  }
  return x > right - EDGE_PAGE_ZONE_PT ? 1 : 0;
}

/** How far above the grid's bottom the corner over the closed tray's button reaches. */
const TRAY_BUTTON_CORNER_PT = 2 * EDGE_SCROLL_ZONE;

/**
 * The grid's bottom left corner, over the closed tray's button, where a
 * slow drag down to the button lingers.
 */
export function isOverTrayButtonCorner({
  bottom,
  left,
  x,
  y,
}: {
  bottom: number;
  left: number;
  x: number;
  y: number;
}): boolean {
  "worklet";
  return x < left + EDGE_PAGE_ZONE_PT && y > bottom - TRAY_BUTTON_CORNER_PT;
}

/** Above the block, below it, or inside it if neither end fits. */
export function timeTagTop(top: number, height: number, viewport: number) {
  "worklet";
  const room = 22;
  return top >= room ? -room : Math.min(height + 6, viewport - top - room);
}
