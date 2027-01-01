import { expect, test } from "bun:test";
import type { AppRouterClient } from "@kompose/api/routers/index";
import { monthWindows, timezoneAtom } from "@kompose/state/atoms/current-date";
import { visibleCalendarsAtom } from "@kompose/state/atoms/visible-calendars";
import { stateConfigAtom } from "@kompose/state/config";
import { createORPCClient } from "@orpc/client";
import { createStore, Provider } from "jotai";
import { Temporal } from "temporal-polyfill";
import { render } from "@/test/render";
import type { CalendarView } from "./use-failed-days";
import { useFailedDays } from "./use-failed-days";

const day = (iso: string) => Temporal.PlainDate.from(iso);
const november = monthWindows(day("2026-11-01"), day("2026-11-01"), "UTC");

let days: ReturnType<typeof useFailedDays>;
function Calendar(props: Parameters<typeof useFailedDays>[0]) {
  days = useFailedDays(props);
  return null;
}

/** The calendar on `picked`, with November 2026's events not loaded. */
function show(view: CalendarView, picked: string, count = 1) {
  const store = createStore();
  store.set(timezoneAtom, "UTC");
  store.set(stateConfigAtom, {
    orpc: createORPCClient<AppRouterClient>({
      call: () => Promise.withResolvers<never>().promise,
    }),
  });
  store.set(visibleCalendarsAtom, [
    { accountId: "personal", calendarId: "primary" },
  ]);
  render(
    <Provider store={store}>
      <Calendar
        count={count}
        failedMonths={november.map(({ timeMin }) => timeMin)}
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
  // October's grid starts September 27. November first appears in week six.
  const { hasDayFailed, hasFailed } = show("month", "2026-10-10");
  expect(hasFailed).toBe(true);
  expect(hasDayFailed(day("2026-11-07"))).toBe(true);
  expect(hasDayFailed(day("2026-10-12"))).toBe(false);
  expect(show("month", "2026-09-10").hasFailed).toBe(false);
});

test("the days view counts only the days it shows", () => {
  expect(show("days", "2026-10-30", 2).hasFailed).toBe(false);
  expect(show("days", "2026-10-30", 3).hasFailed).toBe(true);
});
