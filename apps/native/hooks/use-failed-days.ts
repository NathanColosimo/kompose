import { monthWindows, timezoneAtom } from "@kompose/state/atoms/current-date";
import {
  googleCalendarsFailedAtom,
  resolvedVisibleCalendarIdsAtom,
} from "@kompose/state/atoms/google-data";
import { MONTH_WEEKS } from "@kompose/state/month-grid";
import { weekOf } from "@kompose/state/temporal-utils";
import { useAtomValue } from "jotai";
import type { Temporal } from "temporal-polyfill";

export type CalendarView = "agenda" | "days" | "month";

/** Which of the calendar's days may look free only because of a failure. */
export function useFailedDays({
  count,
  failedMonths,
  first,
  picked,
  tasksFailed,
  view,
}: {
  /** The days the "days" view shows, from `first`. */
  count: number;
  failedMonths: string[];
  first: Temporal.PlainDate;
  picked: Temporal.PlainDate;
  tasksFailed: boolean;
  view: CalendarView;
}) {
  const timeZone = useAtomValue(timezoneAtom);
  const calendarsFailed = useAtomValue(googleCalendarsFailedAtom);
  // A saved choice of calendars loads their events without the list.
  const hasCalendars = useAtomValue(resolvedVisibleCalendarIdsAtom).length > 0;

  function haveEventsFailed(from: Temporal.PlainDate, days: number) {
    if (!hasCalendars) {
      return calendarsFailed;
    }
    return (
      failedMonths.length > 0 &&
      monthWindows(from, from.add({ days: days - 1 }), timeZone).some(
        ({ timeMin }) => failedMonths.includes(timeMin)
      )
    );
  }

  // The agenda lists every month it loads, or is about to. The other views also
  // load months that aren't on screen, and one of those failing hides nothing.
  let eventsFailed: boolean;
  if (view === "month") {
    eventsFailed = haveEventsFailed(
      weekOf(picked.with({ day: 1 })),
      MONTH_WEEKS * 7
    );
  } else if (view === "agenda" && hasCalendars) {
    eventsFailed = failedMonths.length > 0;
  } else {
    eventsFailed = haveEventsFailed(first, count);
  }
  return {
    eventsFailed,
    hasDayFailed: (day: Temporal.PlainDate) =>
      tasksFailed || haveEventsFailed(day, 1),
    /** For any day on screen. */
    hasFailed: eventsFailed || tasksFailed,
  };
}
