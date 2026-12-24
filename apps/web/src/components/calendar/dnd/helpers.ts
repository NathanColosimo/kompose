import type { DraggableSyntheticListeners } from "@dnd-kit/core";
import type { SyntheticEvent } from "react";
import { Temporal } from "temporal-polyfill";
import { clampZonedDateTime, getDayBoundsZoned } from "@/lib/temporal-utils";
import type { DragDirection } from "./types";

export const MINUTES_STEP = 15;

/**
 * A draggable's listeners, for presses that start on the element itself.
 * React bubbles a portal's events to its React parents, so a press inside
 * an editor opened from the element would otherwise start dragging it.
 * Control-click is left out: on a Mac it opens the context menu.
 */
export function ownPresses(
  listeners: DraggableSyntheticListeners
): DraggableSyntheticListeners {
  if (!listeners) {
    return listeners;
  }
  return Object.fromEntries(
    Object.entries(listeners).map(([name, handler]) => [
      name,
      (event: SyntheticEvent) => {
        // A press's target is always a node; the event type says less.
        if (
          event.currentTarget.contains(event.target as Node) &&
          !("ctrlKey" in event && event.ctrlKey)
        ) {
          handler(event);
        }
      },
    ])
  );
}

/**
 * After Escape ends a drag the button is still down over the item, and letting
 * go would click it. dnd-kit stops only a click right after the drag.
 */
export function ignoreRelease() {
  const released = new AbortController();
  // Not on window: an open editor (Radix) must hear that the press outside it
  // is over. Until then it doesn't notice Cmd+K taking the focus, and what was
  // typed in it goes without a question.
  document.addEventListener(
    "click",
    (event) => {
      // Enter, Space and `.click()` count no presses.
      if (event.detail > 0) {
        event.stopPropagation();
      }
    },
    { capture: true, signal: released.signal }
  );
  // The click follows the release at once. A lost release ends with a press.
  for (const type of ["pointerup", "pointerdown"]) {
    window.addEventListener(type, () => setTimeout(() => released.abort()), {
      capture: true,
      signal: released.signal,
    });
  }
}

/** The day holding the edge being dragged; an end at midnight belongs to the day before. */
export function edgeDay(
  direction: DragDirection,
  start: Temporal.ZonedDateTime,
  end: Temporal.ZonedDateTime
): Temporal.PlainDate {
  return direction === "start"
    ? start.toPlainDate()
    : end.subtract({ nanoseconds: 1 }).toPlainDate();
}

/**
 * The item's times after dragging one edge to `target`, or null when the
 * target is on another day. The edge stays on its own day and keeps the item
 * at least 15 minutes long, so the end of an overnight item can be dragged
 * from its second day.
 */
export function resizedRange({
  direction,
  end,
  start,
  target,
}: {
  direction: DragDirection;
  end: Temporal.ZonedDateTime;
  start: Temporal.ZonedDateTime;
  target: Temporal.ZonedDateTime;
}): { end: Temporal.ZonedDateTime; start: Temporal.ZonedDateTime } | null {
  const day = edgeDay(direction, start, end);
  // An end target at midnight (dropped on 11:45 PM) belongs to the day before.
  if (!edgeDay(direction, target, target).equals(day)) {
    return null;
  }
  const { dayEnd, dayStart } = getDayBoundsZoned(day, start.timeZoneId);
  if (direction === "start") {
    const latest = end.subtract({ minutes: MINUTES_STEP });
    const upper =
      Temporal.ZonedDateTime.compare(latest, dayEnd) < 0 ? latest : dayEnd;
    return { end, start: clampZonedDateTime(target, dayStart, upper) };
  }
  const from =
    Temporal.ZonedDateTime.compare(start, dayStart) > 0 ? start : dayStart;
  return {
    end: clampZonedDateTime(
      target,
      from.add({ minutes: MINUTES_STEP }),
      dayEnd
    ),
    start,
  };
}

/** The part of a range inside one day, for drawing it in that day's column. */
export function clipToDay(
  range: { end: Temporal.ZonedDateTime; start: Temporal.ZonedDateTime },
  day: Temporal.PlainDate
): { end: Temporal.ZonedDateTime; start: Temporal.ZonedDateTime } {
  const { dayEnd, dayStart } = getDayBoundsZoned(day, range.start.timeZoneId);
  return {
    end: clampZonedDateTime(range.end, dayStart, dayEnd),
    start: clampZonedDateTime(range.start, dayStart, dayEnd),
  };
}

export function durationInMinutes(
  start: Temporal.ZonedDateTime,
  end: Temporal.ZonedDateTime,
  minimum: number = MINUTES_STEP
): number {
  const mins = end.since(start).total({ unit: "minutes" });
  return Math.max(minimum, Math.round(mins));
}
