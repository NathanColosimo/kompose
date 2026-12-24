import { afterAll, expect, test } from "bun:test";
import type { RespondToEventInput } from "@kompose/api/routers/google-cal/contract";
import type { AppRouterClient } from "@kompose/api/routers/index";
import { eventReply, withEventReply } from "@kompose/google-cal/event-guests";
import type { Event as GoogleEvent } from "@kompose/google-cal/schema";
import { createORPCClient } from "@orpc/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createStore, Provider } from "jotai";
import type { ReactTestRenderer } from "react-test-renderer";
import { act, create } from "react-test-renderer";
import type { GoogleEventWithSource } from "../atoms/google-data";
import { stateConfigAtom } from "../config";
import type { GoogleEventsWindow } from "../google-calendar-query-keys";
import { getGoogleEventsQueryKey } from "../google-calendar-query-keys";
import { useGoogleEventMutations } from "./use-google-event-mutations";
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

const CALENDARS = [CALENDAR];
const WINDOWS = [NOVEMBER];
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** The events the harness last drew. */
let events: GoogleEventWithSource[] = [];

function Harness({ windows }: { windows: GoogleEventsWindow[] }) {
  ({ events } = useGoogleEvents({ visibleCalendars: [CALENDAR], windows }));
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

let respondToEvent: ReturnType<
  typeof useGoogleEventMutations
>["respondToEvent"];
/** The answers the harness drew, in order. */
const repliesShown: unknown[] = [];

function Invitation() {
  ({ respondToEvent } = useGoogleEventMutations());
  const { events: listed } = useGoogleEvents({
    visibleCalendars: CALENDARS,
    windows: WINDOWS,
  });
  const reply = listed[0] && eventReply(listed[0].event);
  if (repliesShown.at(-1) !== reply) {
    repliesShown.push(reply);
  }
  return null;
}

test("a change of mind isn't undone while the first answer is read back", async () => {
  // Google's copy. An answer reaches it when the test says so.
  let inGoogle: GoogleEvent = {
    ...allDay("dinner", "2026-11-20"),
    attendees: [
      { email: "me@example.com", responseStatus: "needsAction", self: true },
    ],
  };
  const saves: (() => void)[] = [];
  let reads = 0;
  const store = createStore();
  store.set(stateConfigAtom, {
    orpc: createORPCClient<AppRouterClient>({
      call: async ([, , route], input) => {
        if (route === "respond") {
          await new Promise<void>((resolve) => saves.push(resolve));
          const { response } = input as RespondToEventInput;
          inGoogle = withEventReply(inGoogle, response);
          return inGoogle;
        }
        reads += 1;
        return [inGoogle];
      },
    }),
  });
  const queryClient = new QueryClient();
  /** Lets the hooks run until `done`; the test's own time limit ends it. */
  const until = async (done: () => boolean) => {
    if (!done()) {
      await act(async () => {
        await wait(1);
      });
      await until(done);
    }
  };
  const answer = (response: RespondToEventInput["response"]) =>
    act(() =>
      respondToEvent.mutate({
        ...CALENDAR,
        eventId: "dinner",
        response,
        scope: "this",
      })
    );
  let renderer: ReactTestRenderer | undefined;
  await act(() => {
    renderer = create(
      <Provider store={store}>
        <QueryClientProvider client={queryClient}>
          <Invitation />
        </QueryClientProvider>
      </Provider>
    );
  });
  await until(() => repliesShown.includes("needsAction"));

  await answer("accepted");
  await until(() => repliesShown.includes("accepted"));
  await answer("declined");
  await until(() => repliesShown.includes("declined"));
  saves[0]?.();
  // The first answer is read back while the second is on its way.
  await until(
    () => saves.length === 2 && reads === 2 && !queryClient.isFetching()
  );
  saves[1]?.();
  await until(() => reads === 3 && !queryClient.isFetching());

  expect(eventReply(inGoogle)).toBe("declined");
  expect(repliesShown).toEqual(["needsAction", "accepted", "declined"]);
  await act(() => renderer?.unmount());
});
