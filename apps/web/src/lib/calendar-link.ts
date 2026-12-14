import { linkedDay } from "@kompose/desktop/calendar-link";

/** Carry only a calendar day through sign-in, never a caller-supplied redirect. */
export function calendarDestination(
  path: "/dashboard" | "/login",
  search: string
) {
  const day = linkedDay(new URLSearchParams(search).getAll("date"));
  return day ? (`${path}?date=${day}` as const) : path;
}
