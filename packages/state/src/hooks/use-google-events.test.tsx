import { afterAll, expect, test } from "bun:test";
import type { AppRouterClient } from "@kompose/api/routers/index";
import type { Event as GoogleEvent } from "@kompose/google-cal/schema";
import { createORPCClient } from "@orpc/client";
import {
  onlineManager,
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
import { createStore, Provider } from "jotai";
import type { ReactTestRenderer } from "react-test-renderer";
import { act, create } from "react-test-renderer";
import type { GoogleEventWithSource } from "../atoms/google-data";
import type { CalendarIdentifier } from "../atoms/visible-calendars";
import { stateConfigAtom } from "../config";
import type { GoogleEventsWindow } from "../google-calendar-query-keys";
import { getGoogleEventsQueryKey } from "../google-calendar-query-keys";
import { useGoogleEvents } from "./use-google-events";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
afterAll(() => {
  Reflect.deleteProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT");
});

const CALENDAR = { accountId: "a", calendarId: "c" };
const NOVEMBER = {
  timeMax: "2026-12-01T05:00:00Z",
  timeMin: "2026-11-01T04:00:00Z",
};
const DECEMBER = {
  timeMax: "2027-01-01T05:00:00Z",
  timeMin: "2026-12-01T05:00:00Z",
};

const allDay = (id: string, date: string): GoogleEvent => ({
  end: { date },
  id,
  start: { date },
});

/** The events the harness last drew, and the months without them. */
let events: GoogleEventWithSource[] = [];
let failedMonths: string[] = [];
let loadingMonths: string[] = [];

function Harness({
  calendars = [CALENDAR],
  windows,
}: {
  calendars?: CalendarIdentifier[];
  windows: GoogleEventsWindow[];
}) {
  ({ events, failedMonths, loadingMonths } = useGoogleEvents({
    visibleCalendars: calendars,
    windows,
  }));
  return null;
}

test("a month loaded in front keeps the events already loaded", async () => {
  const queryClient = new QueryClient();
  queryClient.setQueryData(getGoogleEventsQueryKey(CALENDAR, NOVEMBER), [
    allDay("nov", "2026-11-20"),
  ]);
  queryClient.setQueryData(getGoogleEventsQueryKey(CALENDAR, DECEMBER), [
    allDay("dec-1", "2026-12-02"),
    allDay("dec-2", "2026-12-09"),
  ]);
  const store = createStore();
  store.set(stateConfigAtom, {
    orpc: createORPCClient<AppRouterClient>({
      call: () => Promise.reject(new Error("fresh data is not fetched")),
    }),
  });
  const tree = (windows: GoogleEventsWindow[]) => (
    <Provider store={store}>
      <QueryClientProvider client={queryClient}>
        <Harness windows={windows} />
      </QueryClientProvider>
    </Provider>
  );
  let renderer: ReactTestRenderer | undefined;
  await act(() => {
    renderer = create(tree([DECEMBER]));
  });
  const december = events.map(({ event }) => event);

  await act(() => renderer?.update(tree([NOVEMBER, DECEMBER])));

  expect(events.map(({ event }) => event.id)).toEqual([
    "nov",
    "dec-1",
    "dec-2",
  ]);
  // The same objects: a copy would draw each of their days again.
  for (const [index, event] of december.entries()) {
    expect(events[index + 1]?.event).toBe(event);
  }
  await act(() => renderer?.unmount());
});

test("a month none of whose calendars loaded has failed, also while it is tried again", async () => {
  const other = { accountId: "a", calendarId: "other" };
  const queryClient = new QueryClient();
  queryClient.setQueryData(getGoogleEventsQueryKey(other, NOVEMBER), []);
  await Promise.all(
    [
      getGoogleEventsQueryKey(CALENDAR, NOVEMBER),
      getGoogleEventsQueryKey(CALENDAR, DECEMBER),
      getGoogleEventsQueryKey(other, DECEMBER),
    ].map((queryKey) =>
      queryClient.prefetchQuery({
        queryFn: () => Promise.reject(new Error("offline")),
        queryKey,
      })
    )
  );
  const store = createStore();
  store.set(stateConfigAtom, {
    orpc: createORPCClient<AppRouterClient>({
      call: () => Promise.withResolvers().promise,
    }),
  });
  let renderer: ReactTestRenderer | undefined;
  await act(() => {
    renderer = create(
      <Provider store={store}>
        <QueryClientProvider client={queryClient}>
          <Harness
            calendars={[CALENDAR, other]}
            windows={[NOVEMBER, DECEMBER]}
          />
        </QueryClientProvider>
      </Provider>
    );
  });

  expect(queryClient.isFetching()).toBe(3);
  expect(failedMonths).toEqual([DECEMBER.timeMin]);
  await act(() => renderer?.unmount());
});

test("a month never loaded is loading, or has failed if the browser is offline", async () => {
  const store = createStore();
  store.set(stateConfigAtom, {
    orpc: createORPCClient<AppRouterClient>({
      call: () => Promise.withResolvers().promise,
    }),
  });
  const show = async () => {
    const queryClient = new QueryClient();
    queryClient.setQueryData(getGoogleEventsQueryKey(CALENDAR, NOVEMBER), []);
    let renderer: ReactTestRenderer | undefined;
    await act(() => {
      renderer = create(
        <Provider store={store}>
          <QueryClientProvider client={queryClient}>
            <Harness windows={[NOVEMBER, DECEMBER]} />
          </QueryClientProvider>
        </Provider>
      );
    });
    await act(() => renderer?.unmount());
    return { failedMonths, loadingMonths };
  };

  expect(await show()).toEqual({
    failedMonths: [],
    loadingMonths: [DECEMBER.timeMin],
  });
  onlineManager.setOnline(false);
  try {
    expect(await show()).toEqual({
      failedMonths: [DECEMBER.timeMin],
      loadingMonths: [],
    });
  } finally {
    onlineManager.setOnline(true);
  }
});
