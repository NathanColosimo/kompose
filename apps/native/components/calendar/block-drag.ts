import type { Temporal } from "temporal-polyfill";

/** A dragged block (a task or an event) snaps to this many minutes. */
const SLOT_MINUTES = 15;

export interface BlockChange {
  days: number;
  /** Minutes its end moves on top of that; negative makes it shorter. */
  lengthen: number;
  minutes: number;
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
    return { days: 0, lengthen: 0, minutes: 0 };
  }
  const from = edge === "start" ? startMinutes : endMinutes;
  const [earliest, latest] =
    edge === "start"
      ? [0, endMinutes - SLOT_MINUTES]
      : [startMinutes + SLOT_MINUTES, 24 * 60];
  const slot = Math.round((from + travelMinutes) / SLOT_MINUTES) * SLOT_MINUTES;
  const to = Math.min(Math.max(slot, earliest), latest);
  return edge === "start"
    ? { days: 0, lengthen: from - to, minutes: to - from }
    : { days: 0, lengthen: to - from, minutes: 0 };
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
