import { afterAll, beforeAll, expect, test } from "bun:test";
import { monthWindows } from "@kompose/state/atoms/current-date";
import { PLUGIN_CONNECTIONS_QUERY_KEY } from "@kompose/state/atoms/plugin-connections";
import { TASKS_QUERY_KEY } from "@kompose/state/atoms/tasks";
import { visibleCalendarsAtom } from "@kompose/state/atoms/visible-calendars";
import {
  getGoogleCalendarsQueryKey,
  getGoogleEventsQueryKey,
} from "@kompose/state/google-calendar-query-keys";
import { StateProvider } from "@kompose/state/state-provider";
import {
  onlineManager,
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
import { createStore, Provider } from "jotai";
import { renderToStaticMarkup } from "react-dom/server";
import { Temporal } from "temporal-polyfill";
import { orpc } from "@/utils/orpc";
import { useDayItems } from "./use-day-items";

const [NOVEMBER, DECEMBER] = monthWindows(
  Temporal.PlainDate.from("2026-11-29"),
  Temporal.PlainDate.from("2026-12-05"),
  "UTC"
);
const WINDOWS = [NOVEMBER, DECEMBER].filter((window) => window !== undefined);

const NOTHING_STORED = { getItem: () => null, setItem: () => undefined };

// What isn't loaded yet has failed then, without a wait for its retries.
beforeAll(() => onlineManager.setOnline(false));
afterAll(() => onlineManager.setOnline(true));

function MissingEvents() {
  return useDayItems(WINDOWS).missing.events;
}

/** What the calendar says is missing with only these events loaded. */
function missingEvents(loaded: { calendarId: string; months: number[] }[]) {
  const client = new QueryClient();
  client.setQueryData(TASKS_QUERY_KEY, []);
  client.setQueryData(PLUGIN_CONNECTIONS_QUERY_KEY, [
    { pluginId: "google-calendar", providerAccountId: "1" },
  ]);
  const calendars = ["Home", "Work"].map((summary) => ({
    accountId: "1",
    calendar: { id: summary, summary },
  }));
  client.setQueryData(getGoogleCalendarsQueryKey("1"), calendars);
  for (const { calendarId, months } of loaded) {
    for (const month of months) {
      const window = WINDOWS[month];
      if (window) {
        client.setQueryData(
          getGoogleEventsQueryKey({ accountId: "1", calendarId }, window),
          []
        );
      }
    }
  }
  const store = createStore();
  store.set(
    visibleCalendarsAtom,
    calendars.map(({ accountId, calendar }) => ({
      accountId,
      calendarId: calendar.id,
    }))
  );
  return renderToStaticMarkup(
    <Provider store={store}>
      <QueryClientProvider client={client}>
        <StateProvider config={{ orpc }} storage={NOTHING_STORED}>
          <MissingEvents />
        </StateProvider>
      </QueryClientProvider>
    </Provider>
  );
}

test("the calendar says which events it looks free without", () => {
  const all = [0, 1];
  expect(missingEvents([])).toBe("your events");
  expect(missingEvents([{ calendarId: "Home", months: all }])).toBe("Work");
  // Neither has December.
  expect(
    missingEvents([
      { calendarId: "Home", months: [0] },
      { calendarId: "Work", months: [0] },
    ])
  ).toBe("some of your events");
  expect(
    missingEvents([
      { calendarId: "Home", months: all },
      { calendarId: "Work", months: all },
    ])
  ).toBe("");
});
