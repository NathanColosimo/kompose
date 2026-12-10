import { Temporal } from "temporal-polyfill";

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
  /** Over the tray, which takes a task's day and time. The other fields are then as they were. */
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

export function isUnchanged(
  change: BlockChange,
  from: { fromRow: boolean; fromTray?: boolean }
): boolean {
  return isSameChange(change, unmoved(from));
}

/** The areas are the hours, the all-day row and the tray. */
export function isOtherArea(a: BlockChange, b: BlockChange): boolean {
  "worklet";
  return a.tray !== b.tray || a.allDay !== b.allDay;
}

/** A block's top edge, which is its start, or its bottom, which is its end. */
export type BlockEdge = "end" | "start";

/**
 * Days and minutes go on separately: a move right and up mixes signs, which
 * one Temporal duration rejects.
 */
export function changedTimes(
  start: Temporal.ZonedDateTime,
  end: Temporal.ZonedDateTime,
  change: BlockChange
): { end: Temporal.ZonedDateTime; start: Temporal.ZonedDateTime } {
  return {
    end: end
      .add({ days: change.days })
      .add({ minutes: change.minutes + change.lengthen }),
    start: start.add({ days: change.days }).add({ minutes: change.minutes }),
  };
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
  if (Math.round(travelMinutes / SLOT_MINUTES) === 0) {
    return 0;
  }
  const slot =
    Math.round((startMinutes + travelMinutes) / SLOT_MINUTES) * SLOT_MINUTES;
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

export function carriedChange({
  days,
  fingerMinutes,
  fromRow,
  overRow,
  startMinutes,
  travelMinutes,
}: {
  days: number;
  /** The time under the finger, in minutes from midnight. */
  fingerMinutes: number;
  fromRow: boolean;
  overRow: boolean;
  startMinutes: number;
  travelMinutes: number;
}): BlockChange {
  "worklet";
  if (overRow) {
    return { allDay: true, days, lengthen: 0, minutes: 0 };
  }
  return {
    allDay: false,
    days,
    lengthen: 0,
    minutes: fromRow
      ? slotUnder(fingerMinutes)
      : snapBlockMove({ startMinutes, travelMinutes }),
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

/**
 * A block of the hours, with its `top` in minutes from midnight on the day
 * the finger took it on; or a bar of the all-day row, with the day the
 * finger took it on and its `length` in minutes once it is given a time.
 */
export type CarriedFrom =
  | {
      end: Temporal.ZonedDateTime;
      start: Temporal.ZonedDateTime;
      top: number;
    }
  | { day: Temporal.PlainDate; length: number };

/** Google keeps no time for an all-day event, so there is no earlier length to go back to. */
export const EVENT_FROM_ROW_MINUTES = 60;

export function carriedTimes(
  from: CarriedFrom,
  change: BlockChange,
  timeZone: string
): { end: Temporal.ZonedDateTime; start: Temporal.ZonedDateTime } {
  if ("start" in from) {
    return changedTimes(from.start, from.end, change);
  }
  const start = from.day.add({ days: change.days }).toZonedDateTime({
    plainTime: Temporal.PlainTime.from({
      hour: Math.floor(change.minutes / 60),
      minute: change.minutes % 60,
    }),
    timeZone,
  });
  return { end: start.add({ minutes: from.length }), start };
}

/**
 * The dragged edge leaves the block at least one slot long and inside its
 * day. Under half a slot of travel keeps the edge as it was.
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
  if (Math.round(travelMinutes / SLOT_MINUTES) === 0) {
    return { allDay: false, days: 0, lengthen: 0, minutes: 0 };
  }
  const from = edge === "start" ? startMinutes : endMinutes;
  const [earliest, latest] =
    edge === "start"
      ? [0, endMinutes - SLOT_MINUTES]
      : [startMinutes + SLOT_MINUTES, 24 * 60];
  const slot = Math.round((from + travelMinutes) / SLOT_MINUTES) * SLOT_MINUTES;
  const to = Math.min(Math.max(slot, earliest), latest);
  return edge === "start"
    ? { allDay: false, days: 0, lengthen: from - to, minutes: to - from }
    : { allDay: false, days: 0, lengthen: to - from, minutes: 0 };
}

/** A held block scrolls the grid from this near its top or bottom edge. */
const EDGE_SCROLL_ZONE_PT = 64;
/** The scroll's speed where the zone starts and at the edge itself, in points a second. */
const EDGE_SCROLL_SLOWEST = 90;
const EDGE_SCROLL_FASTEST = 600;

/**
 * In points a second, negative toward midnight. Slow where the zone starts,
 * so a block can be eased the last quarter hour, and fastest at the edge
 * and past it.
 */
export function edgeScrollSpeed({
  bottom,
  top,
  y,
}: {
  bottom: number;
  top: number;
  y: number;
}): number {
  "worklet";
  const into = Math.max(
    top + EDGE_SCROLL_ZONE_PT - y,
    y - (bottom - EDGE_SCROLL_ZONE_PT)
  );
  if (into <= 0) {
    return 0;
  }
  const depth = Math.min(into / EDGE_SCROLL_ZONE_PT, 1);
  const speed =
    EDGE_SCROLL_SLOWEST +
    (EDGE_SCROLL_FASTEST - EDGE_SCROLL_SLOWEST) * depth * depth;
  return y < (top + bottom) / 2 ? -speed : speed;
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
const TRAY_BUTTON_CORNER_PT = 2 * EDGE_SCROLL_ZONE_PT;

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

/** A finger is headed to an edge once it has moved this far toward it. */
const TOWARD_EDGE_PT = 12;

/**
 * `direction` is negative for up or left. A block taken near an edge and
 * held still neither scrolls nor pages: it has to be dragged toward the
 * edge first.
 */
export function isHeadedTo(direction: number, travel: number): boolean {
  "worklet";
  return direction !== 0 && travel * Math.sign(direction) >= TOWARD_EDGE_PT;
}
