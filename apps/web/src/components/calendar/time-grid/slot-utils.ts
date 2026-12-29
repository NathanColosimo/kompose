import { Temporal } from "temporal-polyfill";
import { PIXELS_PER_HOUR } from "../constants";
import { MINUTES_STEP } from "../dnd/helpers";

export function minutesAtPointer(clientY: number, rect: DOMRect) {
  const offsetY = Math.min(Math.max(clientY - rect.top, 0), rect.height);
  return (offsetY / PIXELS_PER_HOUR) * 60;
}

export function slotDateTime({
  date,
  minutes,
  timeZone,
}: {
  date: Temporal.PlainDate | Temporal.ZonedDateTime;
  minutes: number;
  timeZone: string;
}) {
  return Temporal.ZonedDateTime.from({
    day: date.day,
    hour: Math.floor(minutes / 60),
    minute: minutes % 60,
    month: date.month,
    timeZone,
    year: date.year,
  });
}

const HOURS = Array.from({ length: 24 }, (_, i) => i);

/** Start minute of each 15-minute slot within an hour */
export const SLOT_MINUTES = [
  0,
  MINUTES_STEP,
  MINUTES_STEP * 2,
  MINUTES_STEP * 3,
];

export function getHoursRange(): number[] {
  return HOURS;
}
