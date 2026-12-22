import { atom, useAtomValue } from "jotai";
import { useMemo } from "react";
import type { DragData, TimeRange } from "./types";

/** Where the dragged item goes if it's let go now. */
export type Landing =
  | ({ type: "hours" } & TimeRange)
  /** The all-day row, this many days from the item's own. */
  | { type: "all-day"; days: number };

interface Drag {
  data: DragData;
  /** Null off the calendar. Unset while the item stays drawn where it was. */
  landing?: Landing | null;
  /** The drop target and slot that `landing` is for. */
  place?: string;
}

/** Classes for a block that was just picked up, before it moves. */
export const PICKED_UP = "shadow-lg transition motion-safe:scale-[1.03]";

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
