import { Temporal } from "temporal-polyfill";

/** A dragged block (a task or an event) snaps to this many minutes. */
const SLOT_MINUTES = 15;

/**
 * What a drag does to a block: its body moves it by whole days and minutes
 * within the day, or into the all-day row and out of it, and a handle on
 * its top or bottom edge moves that edge. The top edge is a move and a
 * change of length at once: the start goes down by `minutes` and `lengthen`
 * takes them back off the end.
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
}

/** Whether a drag left the block it took as it was: `fromRow` if a bar. */
export function isUnchanged(change: BlockChange, fromRow: boolean): boolean {
  return (
    change.allDay === fromRow &&
    change.days === 0 &&
    change.minutes === 0 &&
    change.lengthen === 0
  );
}

/** A block's top edge, which is its start, or its bottom, which is its end. */
export type BlockEdge = "end" | "start";

/**
 * A block's `start` and `end` after `change`. Days and minutes go on
 * separately: a move right and up mixes signs, which one Temporal duration
 * rejects.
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
 * The day column under a finger `x` points from the left edge of the days
 * in view, counted from the first: a finger past either side is on the day
 * at that side.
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
 * How many minutes later a dragged block starts: at the 15-minute slot
 * nearest its moved top, inside its day. Under half a slot of travel keeps
 * the time as it was.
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

/** A finger back in the hours has to come this far below the all-day row. */
const BACK_IN_HOURS_PT = 6;

/**
 * Whether a finger at `y` has what it carries in the all-day row: above
 * `gridTop`, the top of the hours on screen. One already in the row stays
 * there a little way into the hours, so a finger resting on the line
 * between them doesn't flip it back and forth.
 */
export function isOverAllDayRow(
  y: number,
  gridTop: number,
  wasOver: boolean
): boolean {
  "worklet";
  return y < gridTop + (wasOver ? BACK_IN_HOURS_PT : 0);
}

/**
 * When a bar carried out of the all-day row starts: at the 15-minute slot
 * under the finger, `minutes` from midnight, so the finger is in the
 * block's first quarter hour.
 */
function slotUnder(minutes: number): number {
  "worklet";
  const slot = Math.floor(minutes / SLOT_MINUTES) * SLOT_MINUTES;
  return Math.min(Math.max(slot, 0), 24 * 60 - SLOT_MINUTES);
}

/**
 * What a block carried by its body would be dropped as, `days` days on
 * from where the finger took it. In the all-day row it has only its days.
 * In the hours a block from the grid moves as its top moved
 * (`snapBlockMove`), and a bar from the row starts at the slot under the
 * finger.
 */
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
  /** Whether it was taken from the all-day row. */
  fromRow: boolean;
  /** Whether the finger has it in the all-day row. */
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
 * The days a timed item covers, as an all-day one has them: its first day,
 * and the day after its last (Google's exclusive end). An item that ends at
 * midnight isn't on the day that starts then.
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
 * What a carried block or bar was before the drag: a block of the hours,
 * with its times and its top (minutes from midnight on the day the finger
 * took it on), or a bar of the all-day row, with the day the finger took it
 * on and how many minutes long it is once it is given a time.
 */
export type CarriedFrom =
  | {
      end: Temporal.ZonedDateTime;
      start: Temporal.ZonedDateTime;
      top: number;
    }
  | { day: Temporal.PlainDate; length: number };

/**
 * An all-day event carried into the hours is this long: Google keeps no
 * time for one, so there is no length from before to go back to.
 */
export const EVENT_FROM_ROW_MINUTES = 60;

/**
 * The times a carried block or bar has after `change` over the hours, in
 * `timeZone`. A bar starts on the day under the finger, `change.minutes`
 * after its midnight, and is `length` minutes long.
 */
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
 * Where a block's dragged top or bottom edge lands: the 15-minute slot
 * nearest it, which leaves the block at least one slot long and inside its
 * day. The other edge stays. Under half a slot of travel keeps the edge as
 * it was.
 */
export function snapBlockResize({
  edge,
  endMinutes,
  startMinutes,
  travelMinutes,
}: {
  edge: BlockEdge;
  /** Minutes from midnight to the block's bottom on its day. */
  endMinutes: number;
  /** Minutes from midnight to the block's top on its day. */
  startMinutes: number;
  /** The finger's travel down the grid, in minutes at the grid's hour height. */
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
 * How fast the grid scrolls under a block held at `y`, in points a second:
 * negative toward midnight, 0 away from the grid's `top` and `bottom` edges
 * on screen. It is faster the nearer the edge, slowly at first so a block
 * can be eased the last quarter hour, and fastest at the edge and past it.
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

/**
 * Which way a block held at `x` pages the days: -1 to the days before at
 * the `left` edge of the days in view, 1 to the days after at the `right`
 * edge, 0 between them.
 */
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

/** A finger is headed to an edge once it has moved this far toward it. */
const TOWARD_EDGE_PT = 12;

/**
 * Whether a finger that has moved `travel` points since it took a block is
 * headed the way of `direction` (negative for up or left). A block taken
 * near an edge and held still doesn't scroll the grid or turn the page: it
 * has to be dragged toward the edge first.
 */
export function isHeadedTo(direction: number, travel: number): boolean {
  "worklet";
  return direction !== 0 && travel * Math.sign(direction) >= TOWARD_EDGE_PT;
}
