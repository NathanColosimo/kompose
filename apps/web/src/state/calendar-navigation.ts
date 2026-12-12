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

// Drilling into a day leaves the saved count alone.
const fromWeekAtom = atom(false);
export const calendarViewAtom = atom(
  (get) => (get(fromWeekAtom) ? 1 : get(visibleDaysCountAtom)),
  (_get, set, view: number) => {
    set(fromWeekAtom, false);
    set(visibleDaysCountAtom, view);
  }
);
export const toggleWeekDayAtom = atom(
  null,
  (get, set, date: Temporal.PlainDate) => {
    set(currentDateAtom, date);
    set(fromWeekAtom, !get(fromWeekAtom));
  }
);
export const weekHeaderAtom = atom((get) => {
  if (get(fromWeekAtom)) {
    return "back";
  }
  return get(calendarViewAtom) === 7 ? "week" : null;
});

export const calendarRangeAtom = atom((get) => {
  const selected = get(currentDateAtom);
  const count = Math.min(
    get(calendarViewAtom),
    get(dashboardResponsiveLayoutAtom).maxDaysForCurrentLayout
  );
  const start = count === 7 ? weekOf(selected) : selected;
  const days = Array.from({ length: count }, (_, i) => start.add({ days: i }));
  return { start, end: start.add({ days: count - 1 }), days };
});

export const moveCalendarAtom = atom(
  null,
  (get, set, direction: 1 | -1, byDay = false) => {
    const count = get(calendarRangeAtom).days.length;
    if (byDay && count === 7) {
      return;
    }
    const step = byDay ? 1 : count;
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
