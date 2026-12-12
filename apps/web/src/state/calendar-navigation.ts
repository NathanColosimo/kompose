import {
  currentDateAtom,
  todayPlainDateAtom,
  todayTickAtom,
  visibleDaysCountAtom,
} from "@kompose/state/atoms/current-date";
import { atom } from "jotai";
import { dashboardResponsiveLayoutAtom } from "./sidebar";

export const calendarRangeAtom = atom((get) => {
  const start = get(currentDateAtom);
  const count = Math.min(
    get(visibleDaysCountAtom),
    get(dashboardResponsiveLayoutAtom).maxDaysForCurrentLayout
  );
  const days = Array.from({ length: count }, (_, i) => start.add({ days: i }));
  return { start, end: start.add({ days: count - 1 }), days };
});

export const moveCalendarAtom = atom(
  null,
  (get, set, direction: 1 | -1, byDay = false) => {
    const step = byDay ? 1 : get(calendarRangeAtom).days.length;
    set(currentDateAtom, get(currentDateAtom).add({ days: direction * step }));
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
