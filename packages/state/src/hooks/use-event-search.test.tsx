import { afterAll, expect, test } from "bun:test";
import type { AppRouterClient } from "@kompose/api/routers/index";
import { createORPCClient } from "@orpc/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createStore, Provider } from "jotai";
import { queryClientAtom } from "jotai-tanstack-query";
import type { ReactTestRenderer } from "react-test-renderer";
import { act, create } from "react-test-renderer";
import { Temporal } from "temporal-polyfill";
import { timezoneAtom } from "../atoms/current-date";
import { visibleCalendarsAtom } from "../atoms/visible-calendars";
import { stateConfigAtom } from "../config";
import { googleEventsByDay } from "../day-items";
import { useEventSearch } from "./use-event-search";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
afterAll(() => {
  Reflect.deleteProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT");
});

const TIME_ZONE = "America/New_York";
const TODAY = Temporal.PlainDate.from("2026-12-02");
const CALENDAR = { accountId: "a", calendarId: "c" };
const at = (hour: string) => ({ dateTime: `2026-12-02T${hour}:00-05:00` });
const loaded = googleEventsByDay(
  [
    { end: at("08:00"), id: "over", start: at("07:00"), summary: "Gym" },
    { end: at("22:00"), id: "later", start: at("21:00"), summary: "Gym" },
    { end: at("12:00"), id: "other", start: at("11:00"), summary: "Lunch" },
  ].map((event) => ({ ...CALENDAR, event })),
  [],
  TIME_ZONE
);

let search: ReturnType<typeof useEventSearch> | undefined;

function Harness() {
  search = useEventSearch("gym", TODAY, loaded);
  return null;
}

test("a search shows what is loaded before the server answers", async () => {
  const client = new QueryClient();
  const store = createStore();
  store.set(queryClientAtom, client);
  store.set(stateConfigAtom, {
    // Never answers.
    orpc: createORPCClient<AppRouterClient>({
      call: () => Promise.withResolvers<never>().promise,
    }),
  });
  store.set(timezoneAtom, TIME_ZONE);
  store.set(visibleCalendarsAtom, [CALENDAR]);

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

  expect(search?.isSearching).toBe(true);
  // With what is over today, which the answer has above the rest of today.
  expect(
    search?.rows.flatMap((row) =>
      "item" in row ? [row.item.source.event.id] : []
    )
  ).toEqual(["over", "later"]);
  await act(() => renderer?.unmount());
});
