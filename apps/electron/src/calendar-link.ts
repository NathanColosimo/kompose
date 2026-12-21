import { linkedDay } from "@kompose/desktop/calendar-link";

/** Widgets use kompose:///calendar. Accept kompose://calendar too. */
export function calendarLinkDate(raw: string) {
  const url = URL.parse(raw);
  if (
    url?.protocol !== "kompose:" ||
    url.username ||
    url.password ||
    url.port
  ) {
    return null;
  }
  const calendar =
    url.host === "calendar"
      ? url.pathname === "" || url.pathname === "/"
      : !url.host && url.pathname === "/calendar";
  return calendar
    ? (linkedDay(url.searchParams.getAll("date"))?.toString() ?? null)
    : null;
}

export function calendarLinkFromArgs(args: string[]) {
  for (const arg of args) {
    const date = calendarLinkDate(arg);
    if (date) {
      return date;
    }
  }
  return null;
}
