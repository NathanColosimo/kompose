import { afterAll, expect, test } from "bun:test";
import type { AppRouterClient } from "@kompose/api/routers/index";
import type { Event as GoogleEvent } from "@kompose/google-cal/schema";
import { createORPCClient } from "@orpc/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createStore, Provider } from "jotai";
import type { ReactTestRenderer } from "react-test-renderer";
import { act, create } from "react-test-renderer";
import type { GoogleEventWithSource } from "../atoms/google-data";
import { stateConfigAtom } from "../config";
import type { GoogleEventsWindow } from "../google-calendar-query-keys";
import {
  getGoogleCalendarsQueryKey,
  getGoogleEventsQueryKey,
} from "../google-calendar-query-keys";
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

/** The events the harness last drew. */
let events: GoogleEventWithSource[] = [];
let drawn: ReturnType<typeof useGoogleEvents>[] = [];

function Harness({ windows }: { windows: GoogleEventsWindow[] }) {
  const result = useGoogleEvents({ visibleCalendars: [CALENDAR], windows });
  ({ events } = result);
  drawn.push(result);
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

/** Draws December, whose one event is loaded, before anything else answers. */
async function drawDecember() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: 1, retryDelay: 0 } },
  });
  queryClient.setQueryData(getGoogleEventsQueryKey(CALENDAR, DECEMBER), [
    allDay("dec", "2026-12-02"),
  ]);
  /** The last request of each kind. */
  const requests = new Map<string, PromiseWithResolvers<unknown>>();
  const store = createStore();
  store.set(stateConfigAtom, {
    orpc: createORPCClient<AppRouterClient>({
      call: (path) => {
        const request = Promise.withResolvers<unknown>();
        requests.set(path.join("."), request);
        return request.promise;
      },
    }),
  });
  /** Does it, and waits for TanStack Query's timers and the drawing. */
  const settle = (action: () => unknown) =>
    act(async () => {
      action();
      await new Promise((resolve) => {
        setTimeout(resolve, 10);
      });
    });
  drawn = [];
  let renderer: ReactTestRenderer | undefined;
  await settle(() => {
    renderer = create(
      <Provider store={store}>
        <QueryClientProvider client={queryClient}>
          <Harness windows={[DECEMBER]} />
        </QueryClientProvider>
      </Provider>
    );
  });
  const stop = async () => {
    await act(() => renderer?.unmount());
    queryClient.clear();
  };
  return { queryClient, requests, settle, stop };
}

test("the first events drawn have their calendar, and their own colors are asked for", async () => {
  const { requests, settle, stop } = await drawDecember();
  expect(requests.has("googleCal.colors.list")).toBe(true);

  await settle(() =>
    requests.get("googleCal.calendars.list")?.resolve([{ id: "c" }])
  );
  expect(
    drawn.find((result) => result.events.length > 0)?.calendars
  ).toHaveLength(1);
  await stop();
});

test("events wait for their calendar list only until its first answer or failure", async () => {
  const { queryClient, requests, settle, stop } = await drawDecember();
  const failList = () =>
    requests.get("googleCal.calendars.list")?.reject(new Error("no list"));
  expect(events).toEqual([]);

  // It fails, and is tried again.
  await settle(failList);
  expect(events.map(({ event }) => event.id)).toEqual(["dec"]);

  // It has failed for good, and is asked for afresh.
  await settle(failList);
  await settle(() => {
    queryClient.refetchQueries({ queryKey: getGoogleCalendarsQueryKey("a") });
  });
  expect(events.map(({ event }) => event.id)).toEqual(["dec"]);
  await stop();
});
