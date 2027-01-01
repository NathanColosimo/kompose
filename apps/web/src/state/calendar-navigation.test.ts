import {
  describe,
  expect,
  onTestFinished,
  setSystemTime,
  test,
} from "bun:test";
import {
  currentDateAtom,
  todayPlainDateAtom,
  visibleDaysCountAtom,
} from "@kompose/state/atoms/current-date";
import { createStore } from "jotai";
import { Temporal } from "temporal-polyfill";
import {
  agendaListAtom,
  calendarViewAtom,
  chooseDayCountAtom,
  goToTodayAtom,
  moveDayAtom,
  openDayFromMonthAtom,
  openDayFromWeekAtom,
  openedFromWeekAtom,
  showAgendaAtom,
  showDayAtom,
  showMonthAtom,
  titleDaysAtom,
  turnPageAtom,
  visibleDaysAtom,
  WEEK_DAYS,
} from "./calendar-navigation";
import { dashboardViewportWidthAtom } from "./sidebar";

const date = (iso: string) => Temporal.PlainDate.from(iso);

function storeShowing(count: number, viewportWidth: number) {
  const store = createStore();
  store.set(dashboardViewportWidthAtom, viewportWidth);
  store.set(currentDateAtom, date("2026-12-09"));
  store.set(visibleDaysCountAtom, count);
  return store;
}

describe("calendar navigation", () => {
  test("a page turns by the days shown when the window has room for fewer than chosen", () => {
    // 850px with the task panel open fits three day columns.
    const store = storeShowing(5, 850);
    expect(store.get(visibleDaysAtom).map(String)).toEqual([
      "2026-12-09",
      "2026-12-10",
      "2026-12-11",
    ]);
    store.set(turnPageAtom, 1);
    expect(store.get(currentDateAtom).toString()).toBe("2026-12-12");
    store.set(turnPageAtom, -1);
    expect(store.get(currentDateAtom).toString()).toBe("2026-12-09");
  });

  test("showing a day turns the days only when it isn't one of them", () => {
    const store = storeShowing(3, 1600);
    store.set(showDayAtom, date("2026-12-11"));
    expect(store.get(currentDateAtom).toString()).toBe("2026-12-09");
    store.set(showDayAtom, date("2026-12-12"));
    expect(store.get(currentDateAtom).toString()).toBe("2026-12-12");
  });

  test("showing a day of the week selects it, and the week stays", () => {
    const store = storeShowing(WEEK_DAYS, 1600);
    store.set(showDayAtom, date("2026-12-11"));
    expect(store.get(currentDateAtom).toString()).toBe("2026-12-11");
    expect(store.get(visibleDaysAtom)[0]?.toString()).toBe("2026-12-06");
  });

  test("the week runs Sunday to Saturday around the selected date, which stays selected", () => {
    const store = storeShowing(WEEK_DAYS, 1600);
    expect(store.get(visibleDaysAtom).map(String)).toEqual([
      "2026-12-06",
      "2026-12-07",
      "2026-12-08",
      "2026-12-09",
      "2026-12-10",
      "2026-12-11",
      "2026-12-12",
    ]);
    expect(store.get(currentDateAtom).toString()).toBe("2026-12-09");
    store.set(turnPageAtom, 1);
    expect(store.get(currentDateAtom).toString()).toBe("2026-12-16");
    expect(store.get(visibleDaysAtom)[0]?.toString()).toBe("2026-12-13");
    // A day at a time is for counts that aren't the week.
    store.set(moveDayAtom, 1);
    expect(store.get(currentDateAtom).toString()).toBe("2026-12-16");
  });

  test("a narrow window shows the days that fit from the selected date, and the week when there's room", () => {
    const store = storeShowing(WEEK_DAYS, 850);
    expect(store.get(visibleDaysAtom).map(String)).toEqual([
      "2026-12-09",
      "2026-12-10",
      "2026-12-11",
    ]);
    store.set(moveDayAtom, 1);
    expect(store.get(currentDateAtom).toString()).toBe("2026-12-10");
    // A 1280px window inside a Windows frame.
    store.set(dashboardViewportWidthAtom, 1264);
    expect(store.get(visibleDaysAtom)[0]?.toString()).toBe("2026-12-06");
  });

  test("a day opened from the week offers the way back until another count is chosen", () => {
    const store = storeShowing(WEEK_DAYS, 1600);
    store.set(openDayFromWeekAtom, date("2026-12-11"));
    expect(store.get(visibleDaysAtom).map(String)).toEqual(["2026-12-11"]);
    expect(store.get(openedFromWeekAtom)).toBe(true);
    store.set(chooseDayCountAtom, WEEK_DAYS);
    expect(store.get(visibleDaysAtom)[0]?.toString()).toBe("2026-12-06");
    expect(store.get(openedFromWeekAtom)).toBe(false);
  });

  test("the agenda opens on today, keeps its date on the arrows and keeps the saved day count", () => {
    const store = storeShowing(5, 1600);
    store.set(showAgendaAtom);
    expect(store.get(visibleDaysCountAtom)).toBe(5);
    const today = store.get(todayPlainDateAtom);
    expect(store.get(currentDateAtom).equals(today)).toBe(true);
    store.set(turnPageAtom, 1);
    store.set(moveDayAtom, 1);
    expect(store.get(currentDateAtom).equals(today)).toBe(true);

    const later = today.add({ days: 40 });
    store.set(store.get(agendaListAtom), later);
    expect(store.get(titleDaysAtom).map(String)).toEqual([later.toString()]);
    // The date picker starts a new list, which hasn't scrolled.
    store.set(currentDateAtom, date("2026-03-02"));
    expect(store.get(titleDaysAtom).map(String)).toEqual(["2026-03-02"]);

    store.set(chooseDayCountAtom, 2);
    expect(store.get(calendarViewAtom)).toBe("days");
    expect(store.get(visibleDaysAtom).map(String)).toEqual([
      "2026-03-02",
      "2026-03-03",
    ]);

    store.set(showAgendaAtom);
    expect(store.get(titleDaysAtom).map(String)).toEqual([today.toString()]);
  });

  test("reselecting the date or Agenda keeps the top day until the view closes", () => {
    const store = storeShowing(5, 1600);
    store.set(showAgendaAtom);
    const today = store.get(todayPlainDateAtom);
    const later = today.add({ days: 40 });
    store.set(store.get(agendaListAtom), later);

    store.set(currentDateAtom, date(today.toString()));
    expect(store.get(titleDaysAtom).map(String)).toEqual([later.toString()]);
    store.set(showAgendaAtom);
    expect(store.get(titleDaysAtom).map(String)).toEqual([later.toString()]);

    store.set(chooseDayCountAtom, 2);
    store.set(showAgendaAtom);
    expect(store.get(titleDaysAtom).map(String)).toEqual([today.toString()]);
  });

  test("Today after a date pick does not restore the old agenda's top day", () => {
    const store = storeShowing(5, 1600);
    store.set(showAgendaAtom);
    const today = store.get(todayPlainDateAtom);
    store.set(store.get(agendaListAtom), today.add({ days: 40 }));

    const picked = today.subtract({ months: 1 });
    store.set(currentDateAtom, picked);
    expect(store.get(titleDaysAtom).map(String)).toEqual([picked.toString()]);
    store.set(goToTodayAtom);
    expect(store.get(titleDaysAtom).map(String)).toEqual([today.toString()]);
  });

  test("paging opens the current month on today and other months on the 1st", () => {
    setSystemTime(new Date(2026, 2, 13, 12));
    onTestFinished(() => setSystemTime());
    const store = storeShowing(WEEK_DAYS, 1600);
    store.set(currentDateAtom, date("2026-01-31"));
    store.set(showMonthAtom);
    store.set(turnPageAtom, 1);
    expect(store.get(currentDateAtom).toString()).toBe("2026-02-01");
    expect(store.get(titleDaysAtom).map(String)).toEqual(["2026-02-01"]);
    store.set(moveDayAtom, 1);
    expect(store.get(currentDateAtom).toString()).toBe("2026-02-01");

    store.set(turnPageAtom, 1);
    expect(store.get(currentDateAtom).toString()).toBe("2026-03-13");

    store.set(openDayFromMonthAtom, date("2026-03-12"));
    expect(store.get(calendarViewAtom)).toBe("days");
    expect(store.get(visibleDaysAtom).map(String)).toEqual(["2026-03-12"]);
  });
});
