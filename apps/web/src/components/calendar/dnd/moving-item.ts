import type { Task } from "@kompose/api/routers/task/contract";
import { atom, useAtomValue } from "jotai";
import { useMemo } from "react";
import type { DayRange, DragData, TimeRange } from "./types";

/** Where the dragged item goes if it's let go now. */
export type Landing =
  | ({ type: "hours" } & TimeRange)
  /** A day of the month, at its own time. */
  | ({ type: "month" } & TimeRange)
  /** The all-day row, from its first day to its last. */
  | ({ type: "all-day" } & DayRange)
  /** A day of the month for several tasks, each at its own time. */
  | ({ type: "own-times" } & DayRange);

interface Drag {
  data: DragData;
  /** Null off the calendar. Unset while the item stays drawn where it was. */
  landing?: Landing | null;
  /** The drop target and slot that `landing` is for. */
  place?: string;
  /**
   * The selected tasks that move together when the row of one is dragged,
   * itself among them, in the list's order.
   */
  tasks?: Task[];
}

/**
 * Classes for a block that was just picked up, before it moves. Not `scale`:
 * dnd-kit leaves out only a `transform` when it measures how far it moved.
 */
export const PICKED_UP =
  "shadow-lg transition-[transform,box-shadow] motion-safe:[transform:scale(1.03)]";

export const dragAtom = atom<Drag | null>(null);

/** Changes only as a drag starts and ends. */
export const draggedDataAtom = atom((get) => get(dragAtom)?.data);

/**
 * The item a finger held last (its key), which has its resize handles out
 * until the next press elsewhere. Its blocks are marked `data-held`.
 */
export const heldAtom = atom<string | null>(null);
heldAtom.onMount = (setHeld) => {
  const letGo = (event: PointerEvent) => {
    const pressed = event.target as Element;
    // With a menu open, a press outside it only closes that.
    const keeps = document.querySelector("[role=menu]")
      ? !pressed.closest("[role=menu]")
      : pressed.closest("[data-held]");
    if (!keeps) {
      setHeld(null);
    }
  };
  document.addEventListener("pointerdown", letGo, true);
  return () => document.removeEventListener("pointerdown", letGo, true);
};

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

export function draggedItemKey(data: DragData): string {
  return "task" in data
    ? taskItemKey(data.task.id)
    : googleItemKey(data.accountId, data.calendarId, data.event.id);
}

/**
 * Whether `key`'s item is drawn where a drag would put it, so every day of
 * it hides where it was. Its row in the list hides only when rows are
 * dragged. Re-renders only when that changes.
 */
export function useIsItemMoving(key: string, isRow = false) {
  const isMovingAtom = useMemo(
    () =>
      atom((get) => {
        const drag = get(dragAtom);
        if (drag?.landing === undefined || (isRow && !("isRow" in drag.data))) {
          return false;
        }
        return (
          draggedItemKey(drag.data) === key ||
          Boolean(drag.tasks?.some(({ id }) => taskItemKey(id) === key))
        );
      }),
    [isRow, key]
  );
  return useAtomValue(isMovingAtom);
}

export function useIsItemHeld(key: string) {
  const isHeldAtom = useMemo(() => atom((get) => get(heldAtom) === key), [key]);
  return useAtomValue(isHeldAtom);
}
