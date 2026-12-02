import { nearestSlotMinutes } from "@kompose/state/temporal-utils";
import type { Temporal } from "temporal-polyfill";

/** A dragged block (a task or an event) snaps to this many minutes. */
const SLOT_MINUTES = 15;

/** How far a dropped block moves: whole days, and minutes within the day. */
export interface BlockMove {
  days: number;
  minutes: number;
}

/**
 * `time` moved by `move`. Days and minutes go on separately: a move right
 * and up mixes signs, which one Temporal duration rejects.
 */
export function moveTime(
  time: Temporal.ZonedDateTime,
  move: BlockMove
): Temporal.ZonedDateTime {
  return time.add({ days: move.days }).add({ minutes: move.minutes });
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
}): BlockMove {
  const days = Math.min(
    Math.max(Math.floor(fingerX / dayWidth), -daysBefore),
    daysAfter
  );
  const minutes =
    Math.round(travelMinutes / SLOT_MINUTES) === 0
      ? 0
      : nearestSlotMinutes(startMinutes + travelMinutes) - startMinutes;
  return { days, minutes };
}
