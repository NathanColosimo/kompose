import { expect, test } from "bun:test";
import type { AppRouterClient } from "@kompose/api/routers/index";
import { monthWindows, timezoneAtom } from "@kompose/state/atoms/current-date";
import { visibleCalendarsAtom } from "@kompose/state/atoms/visible-calendars";
import { stateConfigAtom } from "@kompose/state/config";
import { createORPCClient } from "@orpc/client";
import { createStore, Provider } from "jotai";
import type { ReactElement } from "react";
import { Temporal } from "temporal-polyfill";
import type { CalendarView } from "./use-failed-days";
import { useFailedDays } from "./use-failed-days";

// The native workspace ships React DOM without its optional type package.
const render: (tree: ReactElement) => string =
  require("react-dom/server").renderToStaticMarkup;

const day = Temporal.PlainDate.from;
const march = monthWindows(day("2027-03-01"), day("2027-03-01"), "UTC");

let days: ReturnType<typeof useFailedDays>;
function Calendar(props: Parameters<typeof useFailedDays>[0]) {
  days = useFailedDays(props);
  return null;
}

/** The calendar on `picked`, with March 2027's events not loaded. */
function show(view: CalendarView, picked: string, count = 1) {
  const store = createStore();
  store.set(timezoneAtom, "UTC");
  store.set(stateConfigAtom, {
    orpc: createORPCClient<AppRouterClient>({
      call: () => new Promise<never>(() => undefined),
    }),
  });
  store.set(visibleCalendarsAtom, [
    { accountId: "personal", calendarId: "primary" },
  ]);
  render(
    <Provider store={store}>
      <Calendar
        count={count}
        failedMonths={march.map(({ timeMin }) => timeMin)}
        first={day(picked)}
        picked={day(picked)}
        tasksFailed={false}
        view={view}
      />
    </Provider>
  );
  return days;
}

test("a month's six weeks count the next month's days as not loaded", () => {
  const { hasDayFailed, hasFailed } = show("month", "2027-02-10");
  expect(hasFailed).toBe(true);
  expect(hasDayFailed(day("2027-03-13"))).toBe(true);
  expect(hasDayFailed(day("2027-02-12"))).toBe(false);
  expect(show("month", "2027-01-10").hasFailed).toBe(false);
});

test("the days view counts only the days it shows", () => {
  expect(show("days", "2027-02-27", 2).hasFailed).toBe(false);
  expect(show("days", "2027-02-27", 3).hasFailed).toBe(true);
});
