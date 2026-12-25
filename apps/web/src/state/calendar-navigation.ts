import { linkedDay } from "@kompose/desktop/calendar-link";
import {
  currentDateAtom,
  todayPlainDateAtom,
  todayTickAtom,
  visibleDaysCountAtom,
} from "@kompose/state/atoms/current-date";
import { monthDate } from "@kompose/state/month-grid";
import { weekOf } from "@kompose/state/temporal-utils";
import { atom } from "jotai";
import { selectAtom } from "jotai/utils";
import type { Temporal } from "temporal-polyfill";
import {
  dashboardResponsiveLayoutAtom,
  sidebarLeftNarrowOpenAtom,
} from "./sidebar";

/**
 * What fills the calendar area: the hours grid over `visibleDaysAtom`, the
 * agenda from the selected date, or the selected date's month. Not saved;
 * the day count is, and comes back when the agenda or month is left.
 */
export const calendarViewAtom = atom<"agenda" | "days" | "month">("days");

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

/**
 * ‹ and › (and ← →): the page before or after, by the days shown, or a
 * month, which opens on today in this month and on the 1st in another.
 */
export const turnPageAtom = atom(null, (get, set, pages: 1 | -1) => {
  const view = get(calendarViewAtom);
  if (view === "agenda") {
    return;
  }
  if (view === "month") {
    const month = get(currentDateAtom).toPlainYearMonth();
    set(
      currentDateAtom,
      monthDate(month.add({ months: pages }), get(todayPlainDateAtom))
    );
    return;
  }
  const days = get(visibleDaysAtom).length * pages;
  set(currentDateAtom, (date) => date.add({ days }));
});

/** ⇧← and ⇧→: a day back or on, where the days shown aren't the week. */
export const moveDayAtom = atom(null, (get, set, days: 1 | -1) => {
  if (
    get(calendarViewAtom) !== "days" ||
    get(visibleDaysAtom).length === WEEK_DAYS
  ) {
    return;
  }
  set(currentDateAtom, (date) => date.add({ days }));
});

/** Whether the day shown was opened from the week, which offers "‹ Week". */
export const openedFromWeekAtom = atom(false);

/**
 * The View menu and the number keys. Agenda is left on the day it's scrolled
 * to; in the other views its list is at the selected date.
 */
export const chooseDayCountAtom = atom(null, (get, set, count: number) => {
  set(currentDateAtom, get(get(agendaListAtom)));
  set(calendarViewAtom, "days");
  set(openedFromWeekAtom, false);
  set(visibleDaysCountAtom, count);
});

/** A link opens the hours grid without changing the preferred day count. */
export const openLinkedDayAtom = atom(null, (_get, set, dates: string[]) => {
  const day = linkedDay(dates);
  if (day) {
    set(currentDateAtom, day);
    set(calendarViewAtom, "days");
    set(openedFromWeekAtom, false);
    set(sidebarLeftNarrowOpenAtom, false);
  }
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

// Match AgendaList's React key. Picking the same day can give us a new
// PlainDate without replacing the scrolled list.
const agendaStartAtom = selectAtom(
  currentDateAtom,
  (day) => day,
  (previous, next) => previous.equals(next)
);

/** Each agenda list starts with its own first day at the top. */
export const agendaListAtom = atom((get) => {
  // Switching views also replaces the list, even when the date stays put.
  get(calendarViewAtom);
  const start = get(agendaStartAtom);
  const topDay = atom(start);
  // The dashboard can unmount and reopen on the same date.
  topDay.onMount = (set) => () => set(start);
  return topDay;
});

/**
 * The View menu's Agenda, as on the phone: from the first of the days shown, or
 * from today if it's one of them. From Month, the selected date.
 */
export const showAgendaAtom = atom(null, (get, set) => {
  if (get(calendarViewAtom) === "days") {
    const today = get(todayPlainDateAtom);
    const days = get(visibleDaysAtom);
    set(
      currentDateAtom,
      (date) => days.find((day) => day.equals(today)) ?? days[0] ?? date
    );
  }
  set(calendarViewAtom, "agenda");
  set(openedFromWeekAtom, false);
});

/** The View menu's Month: the selected date's, or the one Agenda's scrolled to. */
export const showMonthAtom = atom(null, (get, set) => {
  set(currentDateAtom, get(get(agendaListAtom)));
  set(calendarViewAtom, "month");
  set(openedFromWeekAtom, false);
});

/** A day opened from the month: that day alone in the hours grid. */
export const openDayFromMonthAtom = atom(
  null,
  (_get, set, day: Temporal.PlainDate) => {
    set(calendarViewAtom, "days");
    set(currentDateAtom, day);
    set(visibleDaysCountAtom, 1);
  }
);

/**
 * The days the toolbar's title names: those drawn, the agenda's top one,
 * or the selected date, whose month is shown.
 */
export const titleDaysAtom = atom((get) => {
  const view = get(calendarViewAtom);
  if (view === "days") {
    return get(visibleDaysAtom);
  }
  if (view === "month") {
    return [get(currentDateAtom)];
  }
  const topDayAtom = get(agendaListAtom);
  return [get(topDayAtom)];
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
