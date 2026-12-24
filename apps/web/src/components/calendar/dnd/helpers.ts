import type { DraggableSyntheticListeners } from "@dnd-kit/core";
import type { MouseEvent, PointerEvent, TouchEvent } from "react";
import { Temporal } from "temporal-polyfill";
import { clampZonedDateTime, getDayBoundsZoned } from "@/lib/temporal-utils";
import type { DragDirection, TimeRange } from "./types";

export const MINUTES_STEP = 15;

/**
 * A draggable's listeners, for presses that start on the element itself.
 * React bubbles a portal's events to its React parents, so a press inside
 * an editor opened from the element would otherwise start dragging it.
 * Control-click is left out: on a Mac it opens the context menu.
 *
 * A finger drags by a hold (`onTouchStart`), as its press may be a scroll,
 * except on a handle no scroll can start from. The menu's own hold is off:
 * letting go without moving opens it (`openHeldMenu`).
 */
export function ownPresses(
  listeners: DraggableSyntheticListeners
): DraggableSyntheticListeners {
  if (!listeners) {
    return listeners;
  }
  const own = Object.entries(listeners).map(([name, handler]) => [
    name,
    (event: PointerEvent | TouchEvent) => {
      // A press's target is always a node; the event type says less.
      if (
        !event.currentTarget.contains(event.target as Node) ||
        event.ctrlKey
      ) {
        return;
      }
      if (
        "pointerType" in event &&
        event.pointerType === "touch" &&
        getComputedStyle(event.currentTarget).touchAction !== "none"
      ) {
        // Radix leaves a prevented press alone. A tap still clicks.
        event.preventDefault();
        return;
      }
      handler(event);
    },
  ]);
  return {
    ...Object.fromEntries(own),
    onContextMenu: ({ nativeEvent }: MouseEvent) => {
      // Android's own long press.
      if ("pointerType" in nativeEvent && nativeEvent.pointerType === "touch") {
        nativeEvent.preventDefault();
      }
    },
    // The browser took the touch for a pinch or a scroll. Chrome says so in
    // the pointer events only, and a hold goes by the touch events.
    onPointerCancel: ({ target }: PointerEvent) =>
      target?.dispatchEvent(new Event("touchcancel")),
  };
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
}): TimeRange | null {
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

export function durationInMinutes(
  start: Temporal.ZonedDateTime,
  end: Temporal.ZonedDateTime,
  minimum: number = MINUTES_STEP
): number {
  const mins = end.since(start).total({ unit: "minutes" });
  return Math.max(minimum, Math.round(mins));
}
