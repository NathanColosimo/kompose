import {
  currentDateAtom,
  todayPlainDateAtom,
  todayTickAtom,
  visibleDaysCountAtom,
} from "@kompose/state/atoms/current-date";
import { atom } from "jotai";
import { dashboardResponsiveLayoutAtom } from "./sidebar";

/**
 * The days the calendar draws, from the selected date. The toolbar's title,
 * its arrows, the arrow keys and keyboard creation all read this, so they
 * agree with the grid. A window without room for the chosen count shows
 * as many days as fit.
 */
export const visibleDaysAtom = atom((get) => {
  const first = get(currentDateAtom);
  const count = Math.max(
    1,
    Math.min(
      get(visibleDaysCountAtom),
      get(dashboardResponsiveLayoutAtom).maxDaysForCurrentLayout
    )
  );
  return Array.from({ length: count }, (_, i) => first.add({ days: i }));
});

/** ‹ and › (and ← →): the page before or after, by the days shown. */
export const turnPageAtom = atom(null, (get, set, pages: 1 | -1) => {
  const days = get(visibleDaysAtom).length * pages;
  set(currentDateAtom, (date) => date.add({ days }));
});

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
