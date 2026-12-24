import { timezoneAtom } from "@kompose/state/atoms/current-date";
import { atom, useAtomValue, useSetAtom } from "jotai";
import { useLayoutEffect } from "react";
import type { Temporal } from "temporal-polyfill";
import { isoStringToZonedDateTime } from "@/lib/temporal-utils";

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
  /** Waits for the reading of the typed title in progress, if any (the event form). */
  settle?: () => Promise<void>;
}

/** Where the calendar draws a new item. All day, it's from midnight to midnight. */
export interface NewItemSlot {
  allDay?: boolean;
  end: Temporal.ZonedDateTime;
  start: Temporal.ZonedDateTime;
}

/** Not in the slot: each letter typed would draw the whole calendar again. */
export const newItemAtom = atom({ isTask: false, title: "" });

/** Null when the item has no place in the calendar; undefined when no form says. */
export type ShowSlot = (slot: NewItemSlot | null | undefined) => void;

/** As Google has it: a day for an item that is all day, or an ISO time. */
interface FormTime {
  date?: string;
  dateTime?: string;
}

/** Keeps a new item's slot as its form would save it. */
export function useSlotFromForm(
  showSlot: ShowSlot | undefined,
  { isTask, title }: { isTask: boolean; title: string },
  formStart: FormTime | undefined,
  formEnd: FormTime | undefined
) {
  const setNewItem = useSetAtom(newItemAtom);
  const timeZone = useAtomValue(timezoneAtom);
  const allDay = formStart?.date !== undefined;
  const start = formStart?.date ?? formStart?.dateTime;
  const end = formEnd?.date ?? formEnd?.dateTime;
  // Before the page is drawn, so the slot and the form's times change together.
  useLayoutEffect(() => {
    showSlot?.(
      start && end
        ? {
            allDay,
            end: isoStringToZonedDateTime(end, timeZone),
            start: isoStringToZonedDateTime(start, timeZone),
          }
        : null
    );
    return () => showSlot?.(undefined);
  }, [allDay, end, showSlot, start, timeZone]);
  useLayoutEffect(() => {
    if (showSlot) {
      setNewItem({ isTask, title: title.trim() });
      return () => setNewItem({ isTask, title: "" });
    }
  }, [isTask, setNewItem, showSlot, title]);
}
