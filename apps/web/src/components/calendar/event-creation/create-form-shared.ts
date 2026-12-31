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
