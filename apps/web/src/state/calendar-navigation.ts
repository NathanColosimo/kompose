import {
  currentDateAtom,
  todayPlainDateAtom,
  todayTickAtom,
  visibleDaysCountAtom,
} from "@kompose/state/atoms/current-date";
import { weekOf } from "@kompose/state/temporal-utils";
import { atom } from "jotai";
import type { Temporal } from "temporal-polyfill";
import { dashboardResponsiveLayoutAtom } from "./sidebar";

/** The day count that means Week, Sunday to Saturday (`7` and `w`). */
export const WEEK_DAYS = 7;

/**
 * The days the calendar draws. The selected date stays the selected date
 * (the sidebar's day); Week draws the Sunday to Saturday around it, and
 * other counts start from it. A window without room for the chosen count
 * shows as many days as fit, from the selected date, and the week comes
 * back when there is room again. The toolbar's title, its arrows, the arrow
 * keys and keyboard creation all read this, so they agree with the grid.
 */
export const visibleDaysAtom = atom((get) => {
  const selected = get(currentDateAtom);
  const chosen = get(visibleDaysCountAtom);
  const count = Math.max(
    1,
    Math.min(chosen, get(dashboardResponsiveLayoutAtom).maxDaysForCurrentLayout)
  );
  const first = count === WEEK_DAYS ? weekOf(selected) : selected;
  return Array.from({ length: count }, (_, i) => first.add({ days: i }));
});

/** ‹ and › (and ← →): the page before or after, by the days shown. */
export const turnPageAtom = atom(null, (get, set, pages: 1 | -1) => {
  const days = get(visibleDaysAtom).length * pages;
  set(currentDateAtom, (date) => date.add({ days }));
});

/** ⇧← and ⇧→: a day back or on, where the days shown aren't the week. */
export const moveDayAtom = atom(null, (get, set, days: 1 | -1) => {
  if (get(visibleDaysAtom).length === WEEK_DAYS) {
    return;
  }
  set(currentDateAtom, (date) => date.add({ days }));
});

/** Whether the day shown was opened from the week, which offers "‹ Week". */
export const openedFromWeekAtom = atom(false);

/** The View menu and the number keys. */
export const chooseDayCountAtom = atom(null, (_get, set, count: number) => {
  set(openedFromWeekAtom, false);
  set(visibleDaysCountAtom, count);
});

/** A date clicked in the week: that day alone, with the way back. */
export const openDayFromWeekAtom = atom(
  null,
  (_get, set, day: Temporal.PlainDate) => {
    set(currentDateAtom, day);
    set(visibleDaysCountAtom, 1);
    set(openedFromWeekAtom, true);
  }
);

/**
 * One-shot request, consumed by the calendar grid once rendered. It holds no
 * time, so a request consumed later still scrolls to the actual current time.
 */
export const scrollToNowRequestedAtom = atom(false);

/**
 * One-shot request to open the new-event popover from the keyboard ("c") or
 * the command bar, consumed by the calendar grid: today at the next half
 * hour when today is visible, else 9 AM on the first visible day. Holds the
 * time it was made (Date.now()), so one left waiting goes stale.
 */
export const createEventRequestedAtom = atom<number | null>(null);

/** A request waiting longer than this (calendars never loaded) is dropped. */
export const CREATE_EVENT_REQUEST_TTL_MS = 10_000;

export const goToTodayAtom = atom(null, (get, set) => {
  set(todayTickAtom, (tick) => tick + 1);
  set(currentDateAtom, get(todayPlainDateAtom));
  // A fresh request also scrolls when today is already selected.
  set(scrollToNowRequestedAtom, true);
});
