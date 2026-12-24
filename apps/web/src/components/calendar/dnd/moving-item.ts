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
 * Whether the dragged item has left its place. A hold that opens the menu
 * never does, and dnd-kit doesn't report the end of one let go at once.
 */
export const isCarryingAtom = atom(
  (get) => get(dragAtom)?.landing !== undefined
);

/**
 * The item a finger held last (its key), which has its resize handles out
 * until the next press elsewhere. Its blocks are marked `data-held`.
 */
export const heldAtom = atom<string | null>(null);
heldAtom.onMount = (setHeld) => {
  const letGo = (event: PointerEvent) => {
    const pressed = event.target as Element;
    // With a menu open, a press outside it only closes that. A dialog can be
    // asking which days of a repeat the drop was for.
    const keeps = document.querySelector("[role=menu]")
      ? !pressed.closest("[role=menu]")
      : pressed.closest("[data-held], [role=dialog]");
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
 * it hides where it was. Re-renders only when that changes.
 */
export function useIsItemMoving(key: string) {
  const isMovingAtom = useMemo(
    () =>
      atom((get) => {
        const drag = get(dragAtom);
        return drag?.landing !== undefined && draggedItemKey(drag.data) === key;
      }),
    [key]
  );
  return useAtomValue(isMovingAtom);
}

export function useIsItemHeld(key: string) {
  const isHeldAtom = useMemo(() => atom((get) => get(heldAtom) === key), [key]);
  return useAtomValue(isHeldAtom);
}
