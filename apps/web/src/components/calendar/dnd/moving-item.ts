import { atom, useAtomValue } from "jotai";
import { useMemo } from "react";
import type { Temporal } from "temporal-polyfill";
import type { DragData } from "./types";

/** Where the dragged item goes if it's let go now. */
export type Landing =
  | {
      type: "hours";
      end: Temporal.ZonedDateTime;
      start: Temporal.ZonedDateTime;
      /** The time the dragged block's top, or its dragged edge, is at. */
      target: Temporal.ZonedDateTime;
    }
  /** The all-day row, this many days from the item's own. */
  | { type: "all-day"; days: number };

interface Drag {
  data: DragData;
  /** Null off the calendar. Unset while the item stays drawn where it was. */
  landing?: Landing | null;
  /** The drop target and slot that `landing` is for. */
  place?: string;
}

export const dragAtom = atom<Drag | null>(null);

/** Changes only as a drag starts and ends. */
export const draggedDataAtom = atom((get) => get(dragAtom)?.data);

export function taskItemKey(taskId: string) {
  return `task:${taskId}`;
}

export function googleItemKey(
  accountId: string,
  calendarId: string,
  eventId: string
) {
  return `google:${accountId}:${calendarId}:${eventId}`;
}

function movingItemKey(data: DragData): string {
  return "task" in data
    ? taskItemKey(data.task.id)
    : googleItemKey(data.accountId, data.calendarId, data.event.id);
}

/**
 * Whether `key`'s item is drawn where a drag would put it, so every day of
 * it hides where it was. Re-renders only when that changes.
 */
export function useIsItemMoving(key: string) {
  const isMovingAtom = useMemo(
    () =>
      atom((get) => {
        const drag = get(dragAtom);
        return drag?.landing !== undefined && movingItemKey(drag.data) === key;
      }),
    [key]
  );
  return useAtomValue(isMovingAtom);
}
