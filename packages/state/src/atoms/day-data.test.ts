import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import type { DayData } from "@kompose/api/routers/days/contract";
import type { AppRouterClient } from "@kompose/api/routers/index";
import type { PluginConnection } from "@kompose/api/routers/plugins/contract";
import type { PluginId } from "@kompose/plugins";
import { createORPCClient } from "@orpc/client";
import { QueryClient } from "@tanstack/query-core";
import type { Atom } from "jotai";
import { createStore } from "jotai";
import { queryClientAtom } from "jotai-tanstack-query";
import { Temporal } from "temporal-polyfill";
import { stateConfigAtom } from "../config";
import { currentDateAtom } from "./current-date";
import {
  dayMetricsByDayAtom,
  hasDayDataAtom,
  refreshDayData,
  workoutsAtom,
} from "./day-data";
import { PLUGIN_CONNECTIONS_QUERY_KEY } from "./plugin-connections";

function connection(
  id: string,
  pluginId: PluginId = "whoop"
): PluginConnection {
  return {
    email: "",
    id,
    image: null,
    name: "",
    pluginId,
    providerAccountId: `provider-${id}`,
    status: "active",
    syncedAt: null,
  };
}

function dayData(day: string, recovery = 80): DayData {
  const date = Temporal.PlainDate.from(day);
  return {
    activities: [
      {
        date,
        details: { strain: 8.2 },
        endAt: Temporal.Instant.from(`${day}T18:00:00.000Z`),
        id: crypto.randomUUID(),
        kind: "workout",
        pluginId: "whoop",
        startAt: Temporal.Instant.from(`${day}T17:00:00.000Z`),
        title: "running",
      },
    ],
    metrics: [
      { date, metric: "recovery_score", pluginId: "whoop", value: recovery },
    ],
  };
}

function waitForAtom<T>(
  store: ReturnType<typeof createStore>,
  target: Atom<T>,
  predicate: (value: T) => boolean
) {
  return new Promise<void>((resolve) => {
    const unsubscribe = store.sub(target, () => {
      if (predicate(store.get(target))) {
        unsubscribe();
        resolve();
      }
    });
    if (predicate(store.get(target))) {
      unsubscribe();
      resolve();
    }
  });
}

/**
 * A store showing November 2026. `connections` is what the user's
 * connections answered, or null while that request is still out.
 */
function createHarness(
  connections: PluginConnection[] | null = [connection("whoop-a")]
) {
  const store = createStore();
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { gcTime: Number.POSITIVE_INFINITY, retry: false },
    },
  });
  const requests: { input: unknown; resolve: (data: DayData) => void }[] = [];
  const onRequest: (() => void)[] = [];

  if (connections) {
    queryClient.setQueryData(PLUGIN_CONNECTIONS_QUERY_KEY, connections);
  }
  store.set(queryClientAtom, queryClient);
  store.set(currentDateAtom, Temporal.PlainDate.from("2026-11-06"));
  store.set(stateConfigAtom, {
    orpc: createORPCClient<AppRouterClient>({
      call: (path, input) => {
        if (path.join("/") === "plugins/connections") {
          const answered = queryClient.getQueryData(
            PLUGIN_CONNECTIONS_QUERY_KEY
          );
          return answered === undefined
            ? new Promise<never>(() => undefined)
            : Promise.resolve(answered);
        }
        const { promise, resolve } = Promise.withResolvers<DayData>();
        requests.push({ input, resolve });
        for (const started of onRequest.splice(0)) {
          started();
        }
        return promise;
      },
    }),
  });
  const unsubscribe = store.sub(dayMetricsByDayAtom, () => undefined);

  return {
    dispose: () => {
      unsubscribe();
      queryClient.clear();
    },
    /** Resolves when the next day data request starts. */
    nextRequest: () =>
      new Promise<void>((resolve) => {
        onRequest.push(resolve);
      }),
    queryClient,
    request: (index: number) => {
      const request = requests[index];
      if (!request) {
        throw new Error(`Day data request ${index} has not started`);
      }
      return request;
    },
    requests,
    store,
  };
}

describe("day data atoms", () => {
  let harness: ReturnType<typeof createHarness>;

  beforeEach(() => {
    harness = createHarness();
  });

  afterEach(() => {
    harness.dispose();
  });

  test("shows a day's numbers and workouts, and clears them when the plugin is unlinked", async () => {
    const { queryClient, store } = harness;
    expect(harness.request(0).input).toEqual({
      endDate: Temporal.PlainDate.from("2026-12-07"),
      startDate: Temporal.PlainDate.from("2026-10-25"),
    });
    harness.request(0).resolve(dayData("2026-11-06"));
    await waitForAtom(store, dayMetricsByDayAtom, (map) =>
      map.has("2026-11-06")
    );
    expect(store.get(dayMetricsByDayAtom).get("2026-11-06")).toEqual({
      recovery_score: 80,
    });
    expect(store.get(workoutsAtom)).toHaveLength(1);

    // Google Calendar records no day data.
    queryClient.setQueryData(PLUGIN_CONNECTIONS_QUERY_KEY, [
      connection("google-a", "google-calendar"),
    ]);
    await waitForAtom(store, hasDayDataAtom, (linked) => !linked);
    expect(store.get(dayMetricsByDayAtom).size).toBe(0);
    expect(store.get(workoutsAtom)).toEqual([]);
    expect(harness.requests).toHaveLength(1);
  });

  test("keeps the last month on screen while the next loads", async () => {
    const { store } = harness;
    harness.request(0).resolve(dayData("2026-11-06"));
    await waitForAtom(store, dayMetricsByDayAtom, (map) =>
      map.has("2026-11-06")
    );

    store.set(currentDateAtom, Temporal.PlainDate.from("2026-12-06"));
    await waitForAtom(
      store,
      dayMetricsByDayAtom,
      () => harness.requests.length === 2
    );
    expect(store.get(dayMetricsByDayAtom).has("2026-11-06")).toBe(true);
    harness.request(1).resolve(dayData("2026-12-06"));
    await waitForAtom(store, dayMetricsByDayAtom, (map) =>
      map.has("2026-12-06")
    );
    expect(store.get(dayMetricsByDayAtom).has("2026-11-06")).toBe(false);
  });

  test("a refresh while the first request is still out shows the later answer, not the earlier one", async () => {
    const { queryClient, store } = harness;
    // The first request is out. A plugin then writes, and tells this client.
    const second = harness.nextRequest();
    const refreshed = refreshDayData(queryClient);
    await second;
    // The first request was answered before the write.
    harness.request(0).resolve(dayData("2026-11-06", 10));
    harness.request(1).resolve(dayData("2026-11-06", 80));
    await refreshed;
    await waitForAtom(store, dayMetricsByDayAtom, (map) => map.size === 1);
    expect(store.get(dayMetricsByDayAtom).get("2026-11-06")).toEqual({
      recovery_score: 80,
    });
  });
});

test("day data is requested before the connections answer, and only once", async () => {
  const harness = createHarness(null);
  const { queryClient, store } = harness;
  try {
    expect(harness.requests).toHaveLength(1);
    expect(
      queryClient.isFetching({ queryKey: PLUGIN_CONNECTIONS_QUERY_KEY })
    ).toBe(1);

    // Day data answers first, and shows once the connections name its plugin.
    harness.request(0).resolve(dayData("2026-11-06"));
    queryClient.setQueryData(PLUGIN_CONNECTIONS_QUERY_KEY, [
      connection("whoop-a"),
    ]);
    await waitForAtom(store, dayMetricsByDayAtom, (map) =>
      map.has("2026-11-06")
    );
    expect(harness.requests).toHaveLength(1);
  } finally {
    harness.dispose();
  }
});
