import { afterAll, expect, setSystemTime, test } from "bun:test";
import type { AppRouterClient } from "@kompose/api/routers/index";
import { createORPCClient } from "@orpc/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createStore, Provider } from "jotai";
import { queryClientAtom } from "jotai-tanstack-query";
import type { ReactTestRenderer } from "react-test-renderer";
import { act, create } from "react-test-renderer";
import { Temporal } from "temporal-polyfill";
import type { Alert } from "../alerts";
import { monthWindows, timezoneAtom } from "../atoms/current-date";
import { PLUGIN_CONNECTIONS_QUERY_KEY } from "../atoms/plugin-connections";
import { TASKS_QUERY_KEY } from "../atoms/tasks";
import { visibleCalendarsAtom } from "../atoms/visible-calendars";
import { stateConfigAtom } from "../config";
import {
  getGoogleCalendarsQueryKey,
  getGoogleEventsQueryKey,
} from "../google-calendar-query-keys";
import { useAlerts } from "./use-alerts";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
afterAll(() => {
  Reflect.deleteProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT");
  setSystemTime();
});

let alerts: Alert[] | null = null;

function Harness() {
  alerts = useAlerts();
  return null;
}

test("a reminder four weeks before its event is known when it's due", async () => {
  setSystemTime(new Date("2026-12-18T12:00:00Z"));
  const timeZone = "America/New_York";
  const calendar = { accountId: "acct", calendarId: "work" };
  const client = new QueryClient();
  client.setQueryData(PLUGIN_CONNECTIONS_QUERY_KEY, [
    { pluginId: "google-calendar", providerAccountId: "acct" },
  ]);
  client.setQueryData(getGoogleCalendarsQueryKey("acct"), [
    { accountId: "acct", calendar: { id: "work", summary: "Work" } },
  ]);
  client.setQueryData(TASKS_QUERY_KEY, []);
  const review = {
    id: "review",
    reminders: { overrides: [{ method: "popup", minutes: 40_320 }] },
    start: { dateTime: "2027-01-15T18:00:00Z" },
  };
  const today = Temporal.PlainDate.from("2026-12-18");
  for (const window of monthWindows(
    today,
    today.add({ months: 1 }),
    timeZone
  )) {
    client.setQueryData(
      getGoogleEventsQueryKey(calendar, window),
      window.timeMin.startsWith("2027-01") ? [review] : []
    );
  }
  const store = createStore();
  store.set(timezoneAtom, timeZone);
  store.set(queryClientAtom, client);
  store.set(visibleCalendarsAtom, [calendar]);
  store.set(stateConfigAtom, {
    orpc: createORPCClient<AppRouterClient>({
      call: () => Promise.reject(new Error("fresh data is not fetched")),
    }),
  });
  let renderer: ReactTestRenderer | undefined;
  await act(() => {
    renderer = create(
      <Provider store={store}>
        <QueryClientProvider client={client}>
          <Harness />
        </QueryClientProvider>
      </Provider>
    );
  });

  expect(alerts?.map(({ at }) => new Date(at).toISOString())).toEqual([
    "2026-12-18T18:00:00.000Z",
  ]);
  await act(() => renderer?.unmount());
});
