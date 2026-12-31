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

export interface CalendarCreateFormInterop {
  applySharedFields: (fields: CalendarCreateSharedFields) => void;
  getSharedFields: () => CalendarCreateSharedFields;
  /** Escape or a press outside adds a task that has a title. */
  leave?: () => void;
  /** Waits for the reading of the typed title in progress, if any (the event form). */
  settle?: () => Promise<void>;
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
