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

const { valueAtom: visibleDaysCountBaseAtom } = createPersistedAtom<number>(
  "visible-days-count",
  7,
  "until-written"
);

export const visibleDaysCountAtom = atom(
  (get) => get(visibleDaysCountBaseAtom),
  (_get, set, newValue: number) => {
    const rounded = Math.round(newValue);
    const clamped = Number.isNaN(rounded)
      ? 7
      : Math.max(1, Math.min(7, rounded));
    set(visibleDaysCountBaseAtom, clamped);
  }
);

/** In points, on the mobile time grid. Kept until the app is closed. */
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

/** Internal refresh signal; components read todayPlainDateAtom or nowZonedDateTimeAtom. See refreshTodayAtom. */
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

// The day that was today when the calendar was last on today. Past midnight
// it stays behind while the calendar does, so one watched into the new day
// still counts as left on today.
const followedDayAtom = atom(todayPlainDate());

/** With `mayMove`, a calendar left on today goes to the new today. */
export const refreshTodayAtom = atom(null, (get, set, mayMove: boolean) => {
  set(todayTickAtom, (tick) => tick + 1);
  const today = get(todayPlainDateAtom);
  const shown = get(currentDateAtom);
  if (shown.equals(get(followedDayAtom))) {
    if (!mayMove || shown.equals(today)) {
      return;
    }
    set(currentDateAtom, today);
  }
  set(followedDayAtom, today);
});

export const nowZonedDateTimeAtom = atom((get) => {
  get(todayTickAtom);
  return Temporal.Now.zonedDateTimeISO(get(timezoneAtom));
});
