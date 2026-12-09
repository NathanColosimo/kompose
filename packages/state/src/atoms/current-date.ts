import { atom } from "jotai";
import { selectAtom } from "jotai/utils";
import { Temporal } from "temporal-polyfill";
import type { GoogleEventsWindow } from "../google-calendar-query-keys";
import { createPersistedAtom } from "../storage";
import {
  getSystemTimeZone,
  startOfDayZoned,
  todayPlainDate,
} from "../temporal-utils";

export const timezoneAtom = atom<string>(getSystemTimeZone());

export const currentDateAtom = atom<Temporal.PlainDate>(todayPlainDate());

const visibleDaysCountBaseAtom = createPersistedAtom<number>(
  "visible-days-count",
  7
);

/**
 * A day shown alone from the days around it (a tap on a day's header in the
 * iPad's workspace): the count and first day it was picked from, for the way
 * back. While set, one day shows. Held in memory, apart from the chosen
 * count, so the app opens on the days chosen, not on a day left focused.
 */
export const dayFocusAtom = atom<{
  count: number;
  first: Temporal.PlainDate;
} | null>(null);

/** The days shown: the chosen count, or one while a day is focused. Choosing a count ends a focus. */
export const visibleDaysCountAtom = atom(
  (get) => (get(dayFocusAtom) ? 1 : get(visibleDaysCountBaseAtom)),
  (_get, set, newValue: number) => {
    const rounded = Math.round(newValue);
    const clamped = Number.isNaN(rounded)
      ? 7
      : Math.max(1, Math.min(7, rounded));
    set(dayFocusAtom, null);
    set(visibleDaysCountBaseAtom, clamped);
  }
);

/**
 * The height of an hour on the mobile time grid, in points, which a pinch
 * changes. Kept until the app is closed.
 */
export const mobileHourHeightAtom = atom(60);

/**
 * Days loaded past each end of the visible days. At least one page (up to 7
 * days), so paging forward or back finds the next page's events cached.
 */
const EVENTS_PRELOAD_DAYS = 7;

/** The calendar months, in `timeZone`, that the days from `start` to `end` touch. */
export function monthWindows(
  start: Temporal.PlainDate,
  end: Temporal.PlainDate,
  timeZone: string
): GoogleEventsWindow[] {
  const windows: GoogleEventsWindow[] = [];
  const last = end.toPlainYearMonth();
  for (
    let month = start.toPlainYearMonth();
    Temporal.PlainYearMonth.compare(month, last) <= 0;
    month = month.add({ months: 1 })
  ) {
    const next = month.add({ months: 1 });
    windows.push({
      timeMax: startOfDayZoned(next.toPlainDate({ day: 1 }), timeZone)
        .toInstant()
        .toString(),
      timeMin: startOfDayZoned(month.toPlainDate({ day: 1 }), timeZone)
        .toInstant()
        .toString(),
    });
  }
  return windows;
}

/** Cache one query per calendar and month so views reuse loaded events. See documents/state.md. */
export const eventWindowsAtom = atom((get) => {
  const start = get(currentDateAtom);
  return monthWindows(
    start.subtract({ days: EVENTS_PRELOAD_DAYS }),
    start.add({ days: get(visibleDaysCountAtom) - 1 + EVENTS_PRELOAD_DAYS }),
    get(timezoneAtom)
  );
});

/** Internal refresh signal; components read todayPlainDateAtom or nowZonedDateTimeAtom. See useTodayTick. */
export const todayTickAtom = atom(0);

const todayPlainDateTickAtom = atom((get) => {
  get(todayTickAtom);
  return todayPlainDate(get(timezoneAtom));
});

// The tick fires every minute and on focus; only hand out a new date (and
// re-render subscribers) when the day actually changes.
export const todayPlainDateAtom = selectAtom(
  todayPlainDateTickAtom,
  (date) => date,
  (previous, next) => previous.equals(next)
);

export const nowZonedDateTimeAtom = atom((get) => {
  get(todayTickAtom);
  return Temporal.Now.zonedDateTimeISO(get(timezoneAtom));
});
