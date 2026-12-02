import { nearestSlotMinutes } from "@kompose/state/temporal-utils";
import type { Temporal } from "temporal-polyfill";

/** A dragged block (a task or an event) snaps to this many minutes. */
const SLOT_MINUTES = 15;

/**
 * What a drag does to a block: its body moves it by whole days and minutes
 * within the day, and a handle on its top or bottom edge moves that edge.
 * The top edge is a move and a change of length at once: the start goes
 * down by `minutes` and `lengthen` takes them back off the end.
 */
export interface BlockChange {
  days: number;
  /** Minutes its end moves on top of that; negative makes it shorter. */
  lengthen: number;
  minutes: number;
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
 * Where a dragged block lands: the visible day under the finger, and the
 * 15-minute slot nearest its moved top. Under half a slot of travel keeps
 * the time as it was.
 */
export function snapBlockMove({
  dayWidth,
  daysAfter,
  daysBefore,
  fingerX,
  startMinutes,
  travelMinutes,
}: {
  dayWidth: number;
  /** Visible days after the block's day. */
  daysAfter: number;
  /** Visible days before the block's day. */
  daysBefore: number;
  /** The finger's x in points from the left edge of the block's day. */
  fingerX: number;
  /** Minutes from midnight to the block's top on its day. */
  startMinutes: number;
  /** The finger's travel down the grid, in minutes at the grid's hour height. */
  travelMinutes: number;
}): BlockChange {
  const days = Math.min(
    Math.max(Math.floor(fingerX / dayWidth), -daysBefore),
    daysAfter
  );
  const minutes =
    Math.round(travelMinutes / SLOT_MINUTES) === 0
      ? 0
      : nearestSlotMinutes(startMinutes + travelMinutes) - startMinutes;
  return { days, lengthen: 0, minutes };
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
