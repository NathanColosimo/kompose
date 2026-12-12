import {
  currentDateAtom,
  todayPlainDateAtom,
  todayTickAtom,
  visibleDaysCountAtom,
} from "@kompose/state/atoms/current-date";
import { monthDate } from "@kompose/state/month-grid";
import { weekOf } from "@kompose/state/temporal-utils";
import { atom } from "jotai";
import type { Temporal } from "temporal-polyfill";
import { dashboardResponsiveLayoutAtom } from "./sidebar";

// Temporary views don't overwrite the saved day count.

export const agendaTopAtom = atom<Temporal.PlainDate | null>(null);
export const agendaStartAtom = atom((get) =>
  get(agendaTopAtom) ? get(currentDateAtom) : null
);
const temporaryViewAtom = atom<"Month" | "week-day" | "month-day" | null>(null);
export const openMonthDayAtom = atom(null, (_get, set) => {
  set(temporaryViewAtom, "month-day");
});

export const selectedDateAtom = atom(
  (get) => get(currentDateAtom),
  (get, set, date: Temporal.PlainDate) => {
    set(currentDateAtom, date);
    if (get(agendaStartAtom)) {
      set(agendaTopAtom, date);
      set(scrollToNowRequestedAtom, true);
    }
  }
);

export const calendarViewAtom = atom(
  (get) => {
    if (get(agendaStartAtom)) {
      return "Agenda" as const;
    }
    const temporary = get(temporaryViewAtom);
    if (temporary === "Month") {
      return temporary;
    }
    return temporary ? 1 : get(visibleDaysCountAtom);
  },
  (get, set, view: number | "Agenda" | "Month") => {
    set(temporaryViewAtom, view === "Month" ? "Month" : null);
    if (view === "Agenda") {
      const today = get(todayPlainDateAtom);
      set(agendaTopAtom, today);
      set(currentDateAtom, today);
      return;
    }
    set(agendaTopAtom, null);
    if (view !== "Month") {
      set(visibleDaysCountAtom, view);
    }
  }
);

export const showGridAtom = atom(
  null,
  (get, set, date?: Temporal.PlainDate) => {
    if (get(temporaryViewAtom) === "Month") {
      set(temporaryViewAtom, null);
    }
    set(agendaTopAtom, null);
    if (date) {
      set(currentDateAtom, date);
    }
  }
);

export const toggleWeekDayAtom = atom(
  null,
  (get, set, date: Temporal.PlainDate) => {
    set(currentDateAtom, date);
    set(
      temporaryViewAtom,
      get(temporaryViewAtom) === "week-day" ? null : "week-day"
    );
  }
);
export const weekHeaderAtom = atom((get) => {
  if (get(temporaryViewAtom) === "week-day") {
    return "back";
  }
  return get(calendarViewAtom) === 7 ? "week" : null;
});

export const calendarRangeAtom = atom((get) => {
  const selected = get(currentDateAtom);
  const view = get(calendarViewAtom);
  if (view === "Month") {
    return { start: selected, end: selected, days: [] };
  }
  if (view === "Agenda") {
    const top = get(agendaTopAtom) ?? selected;
    return { start: top, end: top, days: [] };
  }
  const count = Math.min(
    view,
    get(dashboardResponsiveLayoutAtom).maxDaysForCurrentLayout
  );
  const start = count === 7 ? weekOf(selected) : selected;
  const days = Array.from({ length: count }, (_, i) => start.add({ days: i }));
  return { start, end: start.add({ days: count - 1 }), days };
});

export const moveCalendarAtom = atom(
  null,
  (get, set, direction: 1 | -1, byDay = false) => {
    if (get(calendarViewAtom) === "Month") {
      if (!byDay) {
        const month = get(currentDateAtom)
          .toPlainYearMonth()
          .add({ months: direction });
        set(currentDateAtom, monthDate(month, get(todayPlainDateAtom)));
      }
      return;
    }
    const count = get(calendarRangeAtom).days.length;
    if (!count || (byDay && count === 7)) {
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
const creationTimeAtom = atom<number | null>(null);
export const createEventRequestedAtom = atom(
  (get) => get(creationTimeAtom),
  (_get, set, time: number | null) => {
    if (time !== null) {
      set(showGridAtom);
    }
    set(creationTimeAtom, time);
  }
);

/** A request waiting longer than this (calendars never loaded) is dropped. */
export const CREATE_EVENT_REQUEST_TTL_MS = 10_000;

export const goToTodayAtom = atom(null, (get, set) => {
  set(todayTickAtom, (tick) => tick + 1);
  set(selectedDateAtom, get(todayPlainDateAtom));
  // A fresh request also scrolls when today is already selected.
  if (get(calendarViewAtom) !== "Month") {
    set(scrollToNowRequestedAtom, true);
  }
});
