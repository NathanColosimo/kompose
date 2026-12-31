import type { Active, DraggableSyntheticListeners } from "@dnd-kit/core";
import type { SyntheticEvent } from "react";
import { Temporal } from "temporal-polyfill";
import { clampZonedDateTime, getDayBoundsZoned } from "@/lib/temporal-utils";
import type { DragData, DragDirection } from "./types";

export const MINUTES_STEP = 15;

/** What's dragged, or null once its item is gone: it can be deleted while held. */
export function draggedItem(active: Active | null): DragData | null {
  const data = active?.data.current;
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- dnd-kit types it `any`, and each draggable's `satisfies DragData`
  return data?.itemId ? (data as DragData) : null;
}

/** Where the drag began. Only a pointer can start one (`PointerSensor`). */
export const pressPlace = (press: Event | null) =>
  press instanceof MouseEvent ? press : { clientX: 0, clientY: 0 };

/**
 * A draggable's listeners, for presses that start on the element itself.
 * React bubbles a portal's events to its React parents, so a press inside
 * an editor opened from the element would otherwise start dragging it.
 * Control-click is left out: on a Mac it opens the context menu. So is a
 * finger: it scrolls, and would take the element along.
 */
export function ownPresses(
  listeners: DraggableSyntheticListeners
): DraggableSyntheticListeners {
  if (!listeners) {
    return listeners;
  }
  return Object.fromEntries(
    Object.entries(
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- typed as any function
      listeners as Record<string, (event: SyntheticEvent) => void>
    ).map(([name, handler]) => [
      name,
      (event: SyntheticEvent) => {
        if (
          // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a press's target is always a node
          event.currentTarget.contains(event.target as Node) &&
          !("ctrlKey" in event && event.ctrlKey) &&
          !("pointerType" in event && event.pointerType === "touch")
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
    window.addEventListener(type, () => setTimeout(() => released.abort(), 0), {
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
 * target is on another day. The edge stays on its own day, so the end of an
 * overnight item can be dragged from its second day, and keeps the item at
 * least 15 minutes long where the day has room for that.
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
    return { end, start: clampZonedDateTime(latest, dayStart, target) };
  }
  const from =
    Temporal.ZonedDateTime.compare(start, dayStart) > 0 ? start : dayStart;
  const earliest = from.add({ minutes: MINUTES_STEP });
  return { end: clampZonedDateTime(earliest, target, dayEnd), start };
}

export function durationInMinutes(
  start: Temporal.ZonedDateTime,
  end: Temporal.ZonedDateTime
): number {
  return Math.round(end.since(start).total({ unit: "minutes" }));
}
