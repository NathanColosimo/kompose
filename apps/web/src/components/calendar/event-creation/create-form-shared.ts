import { atom, useSetAtom } from "jotai";
import { useLayoutEffect } from "react";
import { Temporal } from "temporal-polyfill";
import { pickerDateToTemporal } from "@/lib/temporal-utils";

export interface CalendarCreateSharedFields {
  description: string;
  durationMinutes: number;
  startDate: Date | null;
  startTime: string;
  title: string;
}

/** What one tab hands to the other. */
export interface CalendarCreateHandover extends CalendarCreateSharedFields {
  /** What wins over the title, which the other tab reads again. */
  setByHand: Record<"durationMinutes" | "startDate" | "startTime", boolean>;
}

export interface CalendarCreateFormInterop {
  applySharedFields: (fields: CalendarCreateHandover) => void;
  getSharedFields: () => CalendarCreateHandover;
  /** Escape or a press outside adds a task that has a title. */
  leave?: () => void;
}

export function taskStartFromSharedFields({
  startDate,
  startTime,
}: Pick<CalendarCreateSharedFields, "startDate" | "startTime">) {
  return {
    startDate: startDate ? pickerDateToTemporal(startDate) : null,
    startTime: startTime ? Temporal.PlainTime.from(startTime) : null,
  };
}

/** What the open form would make now, for the days to draw. */
export const newItemAtom = atom<CalendarCreateSharedFields | null>(null);

export function useShowNewItem(
  isShown: boolean | undefined,
  item: CalendarCreateSharedFields
) {
  const setNewItem = useSetAtom(newItemAtom);
  // Before the paint, so that the block and the form change together.
  useLayoutEffect(() => {
    if (!isShown) {
      return;
    }
    setNewItem(item);
    return () => setNewItem(null);
  }, [isShown, item, setNewItem]);
}
