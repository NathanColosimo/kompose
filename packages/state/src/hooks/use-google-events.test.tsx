import { afterAll, afterEach, expect, mock, test } from "bun:test";
import type { AppRouterClient } from "@kompose/api/routers/index";
import { createORPCClient } from "@orpc/client";
import {
  notifyManager,
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
import { createStore, Provider } from "jotai";
import type { ReactTestRenderer } from "react-test-renderer";
import { act, create } from "react-test-renderer";
import type { CalendarIdentifier } from "../atoms/visible-calendars";
import { stateConfigAtom } from "../config";
import {
  getGoogleEventsByCalendarQueryKey,
  getGoogleEventsQueryKey,
} from "../google-calendar-query-keys";
import { useGoogleEvents } from "./use-google-events";

type ListEvents = AppRouterClient["googleCal"]["events"]["list"];
type ListEventsInput = Parameters<ListEvents>[0];
type CalendarEvents = Awaited<ReturnType<ListEvents>>[number];

let renderer: ReactTestRenderer | undefined;

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
// Query results reach React on a timer by default, after `act` has returned.
notifyManager.setScheduler(queueMicrotask);
afterAll(() => {
  notifyManager.setScheduler((callback) => setTimeout(callback, 0));
  Reflect.deleteProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT");
});
afterEach(async () => {
  await act(() => renderer?.unmount());
});

const work = { accountId: "account-1", calendarId: "work" };
const home = { accountId: "account-1", calendarId: "home" };
const revoked = { accountId: "account-2", calendarId: "revoked" };
const november = {
  timeMax: "2026-12-01T05:00:00Z",
  timeMin: "2026-11-01T04:00:00Z",
};
const december = {
  timeMax: "2027-01-01T05:00:00Z",
  timeMin: "2026-12-01T05:00:00Z",
};

/** The server's answer for one calendar: one event named after it, or a failed account. */
function serverResult(calendar: CalendarIdentifier): CalendarEvents {
  if (calendar.accountId === revoked.accountId) {
    return {
      error: { code: "PRECONDITION_FAILED", message: "Reconnect Google." },
      status: "failed",
    };
  }
  return {
    events: [
      {
        end: { dateTime: "2026-11-16T09:30:00-05:00" },
        id: `${calendar.calendarId}-event`,
        start: { dateTime: "2026-11-16T09:00:00-05:00" },
      },
    ],
    status: "loaded",
  };
}

function Harness({
  onRender,
  ...options
}: Parameters<typeof useGoogleEvents>[0] & {
  onRender: (result: ReturnType<typeof useGoogleEvents>) => void;
}) {
  onRender(useGoogleEvents(options));
  return null;
}

async function setup(
  visibleCalendars: CalendarIdentifier[],
  windows = [november]
) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const requests: ListEventsInput[] = [];
  const call = mock((_path: readonly string[], input: unknown) => {
    const request = input as ListEventsInput;
    requests.push(request);
    return Promise.resolve(request.calendars.map(serverResult));
  });
  const store = createStore();
  store.set(stateConfigAtom, {
    authClient: {
      unlinkAccount: async () => undefined,
    },
    orpc: createORPCClient<AppRouterClient>({ call }),
  });
  let shown: ReturnType<typeof useGoogleEvents> | undefined;
  /** Runs `action` (if any), then waits for the queries it started. */
  const settle = (action?: () => Promise<unknown>) =>
    act(async () => {
      await action?.();
      await new Promise<void>((resolve) => {
        const checkIdle = () => {
          if (queryClient.isFetching() === 0) {
            unsubscribe();
            resolve();
          }
        };
        const unsubscribe = queryClient.getQueryCache().subscribe(checkIdle);
        checkIdle();
      });
    });
  await settle(() => {
    renderer = create(
      <Provider store={store}>
        <QueryClientProvider client={queryClient}>
          <Harness
            onRender={(result) => {
              shown = result;
            }}
            visibleCalendars={visibleCalendars}
            windows={windows}
          />
        </QueryClientProvider>
      </Provider>
    );
    return Promise.resolve();
  });
  return {
    call,
    queryClient,
    requests,
    settle,
    shownEventIds: () => shown?.events.map(({ event }) => event.id),
  };
}

test("a month's calendars load in one request", async () => {
  const { requests, shownEventIds } = await setup([work, home]);

  expect(requests).toEqual([{ calendars: [work, home], ...november }]);
  expect(shownEventIds()).toEqual(["work-event", "home-event"]);
});

test("each month is its own request", async () => {
  const { requests } = await setup([work, home], [november, december]);

  expect(requests).toEqual([
    { calendars: [work, home], ...november },
    { calendars: [work, home], ...december },
  ]);
});

test("a calendar that fails doesn't hide the others", async () => {
  const { queryClient, requests, shownEventIds } = await setup([
    work,
    revoked,
    home,
  ]);

  expect(requests).toHaveLength(1);
  expect(shownEventIds()).toEqual(["work-event", "home-event"]);
  expect(
    queryClient.getQueryState(getGoogleEventsQueryKey(revoked, november))?.error
  ).toMatchObject({
    code: "PRECONDITION_FAILED",
    message: "Reconnect Google.",
  });
  expect(
    queryClient.getQueryState(getGoogleEventsQueryKey(work, november))?.error
  ).toBeNull();
});

test("a request that fails as a whole fails each of its calendars", async () => {
  const { call, queryClient, settle } = await setup([work, home]);
  const offline = new TypeError("Network request failed");
  call.mockImplementationOnce(() => Promise.reject(offline));

  await settle(() => queryClient.refetchQueries());

  for (const calendar of [work, home]) {
    expect(
      queryClient.getQueryState(getGoogleEventsQueryKey(calendar, november))
        ?.error
    ).toBe(offline);
  }
});

test("invalidating one calendar reloads only that calendar", async () => {
  const { queryClient, requests, settle } = await setup([work, home]);
  requests.length = 0;

  await settle(() =>
    queryClient.invalidateQueries({
      queryKey: getGoogleEventsByCalendarQueryKey(home),
    })
  );

  expect(requests).toEqual([{ calendars: [home], ...november }]);
});
