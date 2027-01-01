import { afterEach, expect, mock, test, vi } from "bun:test";
import { GOOGLE_CALENDAR_LIST_SYNC_CALENDAR_ID } from "@kompose/api/realtime/events";
import type { AppRouterClient } from "@kompose/api/routers/index";
import type { SyncEvent } from "@kompose/api/routers/sync/contract";
import { createORPCClient } from "@orpc/client";
import {
  onlineManager,
  QueryClient,
  QueryClientProvider,
  QueryObserver,
} from "@tanstack/react-query";
import { createStore, Provider } from "jotai";
import type { ReactTestRenderer } from "react-test-renderer";
import { act, create } from "react-test-renderer";
import { DAY_DATA_QUERY_KEY } from "../atoms/day-data";
import { PLUGIN_CONNECTIONS_QUERY_KEY } from "../atoms/plugin-connections";
import { TASKS_QUERY_KEY } from "../atoms/tasks";
import { stateConfigAtom } from "../config";
import { CLIENT_ID } from "../connection";
import {
  getGoogleCalendarsQueryKey,
  getGoogleEventMastersByCalendarQueryKey,
  getGoogleEventsQueryKey,
} from "../google-calendar-query-keys";
import { setupReactAct } from "./setup-react-act";
import type { RealtimeSyncOptions } from "./use-realtime-sync";
import { useRealtimeSync } from "./use-realtime-sync";

let renderer: ReactTestRenderer | undefined;
let queryClient: QueryClient;
const originalDocument = Object.getOwnPropertyDescriptor(
  globalThis,
  "document"
);
const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");

setupReactAct();

afterEach(async () => {
  await act(() => renderer?.unmount());
  queryClient.clear();
  vi.useRealTimers();
  for (const [key, descriptor] of [
    ["document", originalDocument],
    ["window", originalWindow],
  ] as const) {
    if (descriptor) {
      Object.defineProperty(globalThis, key, descriptor);
    } else {
      Reflect.deleteProperty(globalThis, key);
    }
  }
});

function Harness(options: RealtimeSyncOptions) {
  useRealtimeSync({ userId: "test", ...options });
  return null;
}

async function setup() {
  vi.useFakeTimers();
  queryClient = new QueryClient();
  const streams: ReadableStreamDefaultController<SyncEvent>[] = [];
  const closed = mock();
  const call = mock(
    (_path: string[], _input: unknown, { signal }: { signal?: AbortSignal }) =>
      Promise.resolve(
        new ReadableStream<SyncEvent>({
          start(controller) {
            streams.push(controller);
            signal?.addEventListener(
              "abort",
              () => {
                closed();
                controller.error(signal.reason);
              },
              { once: true }
            );
          },
          cancel: closed,
        }).values()
      )
  );
  const close = mock((_input: unknown) => Promise.resolve());
  const listTags = mock(() => Promise.resolve([]));
  const store = createStore();
  store.set(stateConfigAtom, {
    orpc: createORPCClient<AppRouterClient>({
      call: (path, input, options) => {
        if (path[0] === "tags") {
          return listTags();
        }
        return path.at(-1) === "close"
          ? close(input)
          : call(path, input, options);
      },
    }),
  });
  const render = async (options: RealtimeSyncOptions = {}) => {
    const tree = (
      <Provider store={store}>
        <QueryClientProvider client={queryClient}>
          <Harness {...options} />
        </QueryClientProvider>
      </Provider>
    );
    await act(() => {
      if (renderer) {
        renderer.update(tree);
      } else {
        renderer = create(tree);
      }
    });
  };
  renderer = undefined;
  await render();
  const send = (event?: SyncEvent) =>
    act(() =>
      streams.at(-1)?.enqueue(event ?? { type: "keepalive", payload: {} })
    );
  const advance = async (ms: number) => {
    await act(() => {
      vi.advanceTimersByTime(ms);
    });
  };
  return { advance, call, close, closed, listTags, render, send, streams };
}

const work = { accountId: "a", calendarId: "work" };
const month = { timeMin: "a", timeMax: "b" };
const windowKey = getGoogleEventsQueryKey(work, month);
const masterKey = [...getGoogleEventMastersByCalendarQueryKey(work), "series"];
const listKeys = [TASKS_QUERY_KEY, getGoogleCalendarsQueryKey(work.accountId)];
const eventKeys = [windowKey, masterKey];
const dayKeys = [
  [...DAY_DATA_QUERY_KEY, "start", "end"],
  PLUGIN_CONNECTIONS_QUERY_KEY,
];
const change: SyncEvent = { type: "google-calendar", payload: work };
const listChange: SyncEvent = {
  type: "google-calendar",
  payload: {
    accountId: work.accountId,
    calendarId: GOOGLE_CALENDAR_LIST_SYNC_CALENDAR_ID,
  },
};
const tasksChange: SyncEvent = { type: "tasks", payload: {} };

function hold(queryKey: readonly unknown[]) {
  const requests: ((value: string) => void)[] = [];
  const observer = new QueryObserver(queryClient, {
    queryKey,
    queryFn: () =>
      new Promise<string>((resolve) => {
        requests.push(resolve);
      }),
    staleTime: Number.POSITIVE_INFINITY,
  });
  const stop = observer.subscribe(() => undefined);
  return {
    stop,
    requests,
    data: () => queryClient.getQueryData(queryKey),
  };
}

function answer(...reads: ReturnType<typeof hold>[]) {
  return act(() => {
    for (const { requests } of reads) {
      requests[1]?.("new");
      requests[0]?.("old");
    }
  });
}

function expectRefreshed(reads: ReturnType<typeof hold>[]) {
  for (const read of reads) {
    expect(read.requests).toHaveLength(2);
    expect(read.data()).toBe("new");
  }
}

test("changes during first load replace only the affected reads", async () => {
  const { send } = await setup();
  const affected = [...listKeys, ...eventKeys].map(hold);
  const others = [
    getGoogleCalendarsQueryKey("b"),
    [
      ...getGoogleEventMastersByCalendarQueryKey({ ...work, accountId: "b" }),
      "series",
    ],
    getGoogleEventsQueryKey({ ...work, calendarId: "home" }, month),
    ...dayKeys,
  ].map(hold);
  await send(tasksChange);
  await send(listChange);
  await send(change);
  await answer(...affected, ...others);
  expectRefreshed(affected);
  for (const read of others) {
    expect(read.requests).toHaveLength(1);
    expect(read.data()).toBe("old");
  }
});

test("the tasks load again for a change made elsewhere, not for this app's own", async () => {
  const { send } = await setup();
  const tasks = hold(TASKS_QUERY_KEY);
  await act(() => tasks.requests[0]?.("old"));
  await send({ clientId: CLIENT_ID, payload: {}, type: "tasks" });
  expect(tasks.requests).toHaveLength(1);
  await send({ clientId: "another", payload: {}, type: "tasks" });
  expect(tasks.requests).toHaveLength(2);
});

test("a second change supersedes a still pending replacement", async () => {
  const { send } = await setup();
  const events = hold(windowKey);
  await send(change);
  await send(change);
  await answer(events);
  expect(events.data()).toBeUndefined();
  await act(() => events.requests[2]?.("latest"));
  expect(events.data()).toBe("latest");
});

test("reopened views load fresh data without waiting for obsolete reads", async () => {
  const { send } = await setup();
  const keys = [...listKeys, ...eventKeys, ...dayKeys];
  const initial = keys.map(hold);
  for (const read of initial) {
    read.stop();
  }
  await send(tasksChange);
  await send(listChange);
  await send(change);
  await send({ type: "days", payload: {} });

  const reopened = keys.map(hold);
  await act(() => {
    for (const read of reopened) {
      expect(read.requests).toHaveLength(1);
      read.requests[0]?.("new");
    }
  });
  await answer(...initial);
  for (const read of reopened) {
    expect(read.data()).toBe("new");
  }
});

test("refreshes changes missed during a broken connection after the replacement subscribes", async () => {
  const { advance, call, send, streams } = await setup();
  const reads = [...listKeys, ...eventKeys, ...dayKeys].map(hold);
  await send();
  await act(() => streams[0]?.error(new Error("Connection lost")));
  await advance(1000);
  expect(call).toHaveBeenCalledTimes(2);
  for (const read of reads) {
    expect(read.requests).toHaveLength(1);
  }
  // A change as the first event is covered by catch-up exactly once.
  await send(change);
  await send();
  await answer(...reads);
  expectRefreshed(reads);
});

test("reads wait while Kompose can't be reached, and go on by themselves", async () => {
  const { advance, listTags, send, streams } = await setup();
  await send();
  // Only the live stream is blocked.
  await act(() => streams[0]?.error(new TypeError("offline")));
  expect(onlineManager.isOnline()).toBe(true);
  await advance(1000);
  listTags.mockRejectedValueOnce(new TypeError("offline"));
  await act(() => streams[1]?.error(new TypeError("offline")));
  const read = hold(TASKS_QUERY_KEY);
  await advance(1999);
  expect(read.requests).toHaveLength(0);
  await advance(1);
  await send();
  expect(read.requests).toHaveLength(1);
});

test("the first connection tries again only what failed to load", async () => {
  const { send } = await setup();
  const loaded = hold(TASKS_QUERY_KEY);
  await act(() => loaded.requests[0]?.("tasks"));
  const queryFn = mock(() => Promise.resolve("events"));
  queryFn.mockRejectedValueOnce(new Error("offline"));
  const observer = new QueryObserver(queryClient, {
    queryKey: windowKey,
    queryFn,
    retry: false,
  });
  observer.subscribe(() => undefined);
  const keepsFailing = mock(() => Promise.reject(new Error("offline")));
  new QueryObserver(queryClient, {
    queryKey: masterKey,
    queryFn: keepsFailing,
    retry: false,
  }).subscribe(() => undefined);
  await act(() => Promise.resolve());
  expect(observer.getCurrentResult().isError).toBe(true);

  await send();

  expect(queryClient.getQueryData(windowKey)).toBe("events");
  await send();
  expect(queryFn).toHaveBeenCalledTimes(2);
  expect(keepsFailing).toHaveBeenCalledTimes(2);
  expect(loaded.requests).toHaveLength(1);
});

test("native backgrounding disconnects after 30 seconds and catches up on return", async () => {
  const { advance, call, close, closed, render, send } = await setup();
  const lists = listKeys.map(hold);
  await answer(...lists);
  for (const read of lists) {
    read.stop();
  }
  await send();
  await render({ foreground: false });
  await advance(29_999);
  expect(closed).not.toHaveBeenCalled();
  await send();
  await advance(1);
  expect(closed).toHaveBeenCalledTimes(1);
  // The server only knows from this, and by the ID the stream was opened with.
  expect(close.mock.calls).toEqual([[call.mock.calls[0]?.[1]]]);
  await render({ foreground: true });
  await advance(0);
  expect(call).toHaveBeenCalledTimes(2);
  expect(call.mock.calls[1]?.[1]).not.toEqual(call.mock.calls[0]?.[1]);
  for (const read of lists) {
    expect(read.requests).toHaveLength(1);
  }
  await send();
  await answer(...lists);
  expectRefreshed(lists);
});

function setupBrowser() {
  const window = new EventTarget();
  const document = Object.assign(new EventTarget(), {
    hasFocus: () => document.visibilityState === "visible",
    visibilityState: "visible",
  });
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: window,
  });
  Object.defineProperty(globalThis, "document", {
    configurable: true,
    value: document,
  });
  return { document, window };
}

test("browser blur disconnects at 30 seconds despite keepalives and reconnects on focus", async () => {
  const { document, window } = setupBrowser();
  const { advance, call, closed, send } = await setup();
  await send();
  document.visibilityState = "hidden";
  window.dispatchEvent(new Event("blur"));
  await advance(29_999);
  await send();
  document.dispatchEvent(new Event("visibilitychange"));
  expect(closed).not.toHaveBeenCalled();
  await advance(1);
  expect(closed).toHaveBeenCalledTimes(1);
  document.visibilityState = "visible";
  window.dispatchEvent(new Event("focus"));
  await advance(0);
  expect(call).toHaveBeenCalledTimes(2);
});

test("leaving the page disconnects at once, and Back reconnects and catches up", async () => {
  const { document, window } = setupBrowser();
  const { advance, call, closed, send } = await setup();
  const tasks = hold(TASKS_QUERY_KEY);
  await send();
  window.dispatchEvent(new Event("pagehide"));
  expect(closed).toHaveBeenCalledTimes(1);
  document.visibilityState = "hidden";
  document.dispatchEvent(new Event("visibilitychange"));
  await advance(0);
  expect(call).toHaveBeenCalledTimes(1);

  document.visibilityState = "visible";
  document.dispatchEvent(new Event("visibilitychange"));
  await advance(0);
  expect(call).toHaveBeenCalledTimes(2);
  await send();
  await answer(tasks);
  expectRefreshed([tasks]);
});

test("times out stalled headers and restarts the timeout and backoff on a keepalive", async () => {
  const { advance, call, send, streams } = await setup();
  call.mockImplementationOnce(
    (_path, _input, { signal }) =>
      new Promise((_resolve, reject) => {
        // oxlint-disable-next-line typescript/prefer-promise-reject-errors -- a signal's reason is `any`
        signal?.addEventListener("abort", () => reject(signal.reason));
      })
  );
  await act(() => streams[0]?.enqueue({ type: "reconnect", payload: {} }));
  await advance(0);
  const pending = call.mock.calls[1]?.[2].signal;
  await advance(29_999);
  expect(pending?.aborted).toBe(false);
  await advance(1);
  expect(pending?.aborted).toBe(true);
  await advance(1000);
  expect(call).toHaveBeenCalledTimes(3);

  await advance(20_000);
  await send();
  await advance(29_999);
  expect(call.mock.calls[2]?.[2].signal?.aborted).toBe(false);
  await advance(1);
  await advance(1000);
  expect(call).toHaveBeenCalledTimes(4);
});

test("empty streams are retried less often, but never given up on", async () => {
  const { call, streams } = await setup();
  const delays: number[] = [];
  let last = Date.now();
  call.mockImplementation(() => {
    delays.push(Date.now() - last);
    last = Date.now();
    return Promise.resolve(
      new ReadableStream<SyncEvent>({
        start: (stream) => stream.close(),
      }).values()
    );
  });
  await act(() => streams[0]?.close());
  for (let i = 0; i < 12; i += 1) {
    // oxlint-disable-next-line no-await-in-loop -- each retry schedules the next timer after EOF.
    await act(() => {
      vi.advanceTimersToNextTimer();
    });
  }
  expect(delays).toEqual([
    1000, 2000, 4000, 8000, 10_000, 10_000, 10_000, 10_000, 10_000, 10_000,
    10_000, 10_000,
  ]);
});
