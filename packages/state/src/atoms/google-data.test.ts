import { expect, test } from "bun:test";
import type { AppRouterClient } from "@kompose/api/routers/index";
import type { PluginConnection } from "@kompose/api/routers/plugins/contract";
import { createORPCClient } from "@orpc/client";
import { QueryClient } from "@tanstack/react-query";
import { createStore } from "jotai";
import { queryClientAtom } from "jotai-tanstack-query";
import { Temporal } from "temporal-polyfill";
import { stateConfigAtom } from "../config";
import { getGoogleCalendarsQueryKey } from "../google-calendar-query-keys";
import { setStorageAdapter } from "../storage";
import {
  calendarSelectionAtom,
  googleAccountsDataAtom,
  googleAccountsLoadedAtom,
  googleCalendarsDataAtom,
  googleCalendarsFailedAtom,
  resolvedVisibleCalendarIdsAtom,
} from "./google-data";
import {
  PLUGIN_CONNECTIONS_QUERY_KEY,
  pluginConnectionsQueryAtom,
} from "./plugin-connections";
import { visibleCalendarsAtom } from "./visible-calendars";

/**
 * Two Google accounts and a WHOOP one, as `plugins.connections` returns them.
 * Calendar data is keyed by Google's ID, never the Better Auth row.
 */
function connections(
  whoopSyncedAt: Temporal.Instant | null
): PluginConnection[] {
  const google = ["personal", "work"].map(
    (providerAccountId): PluginConnection => ({
      email: `${providerAccountId}@example.com`,
      id: crypto.randomUUID(),
      image: null,
      name: "",
      pluginId: "google-calendar",
      providerAccountId,
      status: "active",
      syncedAt: null,
    })
  );
  return [
    ...google,
    {
      email: "",
      id: crypto.randomUUID(),
      image: null,
      name: "",
      pluginId: "whoop",
      providerAccountId: "whoop-user",
      status: "active",
      syncedAt: whoopSyncedAt,
    },
  ];
}

/**
 * A store with `saved` as the saved calendar choice. Its requests never
 * answer; `requests` lists them.
 */
function createHarness(saved: { accountId: string; calendarId: string }[]) {
  setStorageAdapter({
    getItem: () => JSON.stringify(saved),
    setItem: () => undefined,
  });
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, retryOnMount: false } },
  });
  const store = createStore();
  const requests: { input: unknown; path: string }[] = [];
  store.set(queryClientAtom, client);
  store.set(stateConfigAtom, {
    orpc: createORPCClient<AppRouterClient>({
      call: (path, input) => {
        requests.push({ input, path: path.join(".") });
        // Keep every request pending; the query cache supplies the results.
        return new Promise<never>(() => undefined);
      },
    }),
  });
  return { client, requests, store };
}

/** TanStack Query tells its subscribers of new data on the next timer tick. */
const subscribersNotified = () =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });

test("a failed calendar list keeps saved IDs while successful lists filter missing IDs", async () => {
  const saved = [
    { accountId: "personal", calendarId: "primary" },
    { accountId: "work", calendarId: "removed" },
  ];
  const { client, store } = createHarness(saved);
  client.setQueryData(PLUGIN_CONNECTIONS_QUERY_KEY, connections(null));
  client.setQueryData(getGoogleCalendarsQueryKey("work"), []);
  await expect(
    client.query({
      queryFn: () => Promise.reject(new Error("Calendar discovery failed")),
      queryKey: getGoogleCalendarsQueryKey("personal"),
    })
  ).rejects.toThrow("Calendar discovery failed");

  const unsubscribe = store.sub(calendarSelectionAtom, () => undefined);
  try {
    expect(store.get(resolvedVisibleCalendarIdsAtom)).toEqual([
      { accountId: "personal", calendarId: "primary" },
    ]);
    expect(store.get(visibleCalendarsAtom)).toEqual(saved);

    // The only row is unchecked, despite the saved ID on the failed account.
    client.setQueryData(getGoogleCalendarsQueryKey("work"), [
      { accountId: "work", calendar: { id: "primary" } },
    ]);
    await subscribersNotified();
    expect(store.get(calendarSelectionAtom)).toMatchObject({
      allShown: false,
      totalCount: 1,
      visibleCount: 0,
    });
    store.set(calendarSelectionAtom, "all");
    expect(store.get(visibleCalendarsAtom)).toBeNull();
  } finally {
    unsubscribe();
    client.clear();
  }
});

test("the calendars failed to load once a request fails and none are listed", async () => {
  const { client, store } = createHarness([]);
  const unsubscribe = store.sub(calendarSelectionAtom, () => undefined);
  const settle = (queryKey: readonly unknown[], queryFn: () => unknown) =>
    client
      .query({ queryFn, queryKey })
      .catch(() => undefined)
      .then(subscribersNotified);
  const fail = () => Promise.reject(new Error("offline"));
  const failed = () => store.get(googleCalendarsFailedAtom);
  try {
    expect(failed()).toBe(false);
    await client.cancelQueries();
    await settle(PLUGIN_CONNECTIONS_QUERY_KEY, fail);
    expect(failed()).toBe(true);

    client.setQueryData(PLUGIN_CONNECTIONS_QUERY_KEY, connections(null));
    await subscribersNotified();
    expect(failed()).toBe(false);
    await client.cancelQueries();
    await settle(getGoogleCalendarsQueryKey("personal"), fail);
    expect(failed()).toBe(true);
    expect(store.get(calendarSelectionAtom).emptyText).toBe(
      "Couldn't load your calendars"
    );

    // One account's calendars are enough to show a calendar.
    client.setQueryData(getGoogleCalendarsQueryKey("work"), [
      { accountId: "work", calendar: { id: "primary" } },
    ]);
    await subscribersNotified();
    expect(failed()).toBe(false);
  } finally {
    unsubscribe();
    client.clear();
  }
});

test("Google asks to be reconnected only when every account lost access", async () => {
  const { client, store } = createHarness([]);
  const unsubscribe = store.sub(calendarSelectionAtom, () => undefined);
  const lose = (...lost: string[]) => {
    client.setQueryData(
      PLUGIN_CONNECTIONS_QUERY_KEY,
      connections(null).map((connection) =>
        lost.includes(connection.providerAccountId ?? "")
          ? { ...connection, status: "needs-reauth" }
          : connection
      )
    );
    return subscribersNotified();
  };
  try {
    await lose("personal");
    await client.cancelQueries();
    await Promise.allSettled(
      ["personal", "work"].map((account) =>
        client.query({
          queryFn: () => Promise.reject(new Error("no answer")),
          queryKey: getGoogleCalendarsQueryKey(account),
        })
      )
    );
    await subscribersNotified();
    // Trying again can still bring back the other account's.
    expect(store.get(calendarSelectionAtom).emptyText).toBe(
      "Couldn't load your calendars"
    );
    await lose("personal", "work");
    expect(store.get(calendarSelectionAtom).emptyText).toBe(
      "Reconnect Google in Settings"
    );
  } finally {
    unsubscribe();
    client.clear();
  }
});

test("the saved choice's calendars are requested before the connections answer", async () => {
  const { client, requests, store } = createHarness([
    { accountId: "personal", calendarId: "primary" },
  ]);
  const unsubscribe = store.sub(googleCalendarsDataAtom, () => undefined);
  try {
    // Both are out at once: the calendars don't wait for the connections.
    expect(requests).toEqual([
      { input: undefined, path: "plugins.connections" },
      { input: { accountId: "personal" }, path: "googleCal.calendars.list" },
    ]);

    // The connections then add the account the saved choice left out.
    client.setQueryData(PLUGIN_CONNECTIONS_QUERY_KEY, connections(null));
    await subscribersNotified();
    expect(requests.slice(2)).toEqual([
      { input: { accountId: "work" }, path: "googleCal.calendars.list" },
    ]);
  } finally {
    unsubscribe();
    client.clear();
  }
});

test("a plugin sync that refetches connections leaves the calendar's accounts and choice as they were", async () => {
  const { client, store } = createHarness([
    { accountId: "personal", calendarId: "primary" },
  ]);
  client.setQueryData(PLUGIN_CONNECTIONS_QUERY_KEY, connections(null));
  const unsubscribe = [
    store.sub(googleAccountsDataAtom, () => undefined),
    store.sub(resolvedVisibleCalendarIdsAtom, () => undefined),
  ];
  try {
    const accounts = store.get(googleAccountsDataAtom);
    const visible = store.get(resolvedVisibleCalendarIdsAtom);
    expect(accounts).toEqual([
      { accountId: "personal", email: "personal@example.com", name: "" },
      { accountId: "work", email: "work@example.com", name: "" },
    ]);

    const syncedAt = Temporal.Instant.from("2026-12-01T00:00:00.000Z");
    client.setQueryData(PLUGIN_CONNECTIONS_QUERY_KEY, connections(syncedAt));
    await subscribersNotified();
    expect(store.get(pluginConnectionsQueryAtom).data?.[2]?.syncedAt).toBe(
      syncedAt
    );

    // The same arrays, so nothing that reads them recomputes.
    expect(store.get(googleAccountsDataAtom)).toBe(accounts);
    expect(store.get(resolvedVisibleCalendarIdsAtom)).toBe(visible);
  } finally {
    for (const stop of unsubscribe) {
      stop();
    }
    client.clear();
  }
});

test("a failed connections refetch keeps the accounts read before", async () => {
  const { client, store } = createHarness([
    { accountId: "personal", calendarId: "primary" },
  ]);
  client.setQueryData(PLUGIN_CONNECTIONS_QUERY_KEY, connections(null));
  // An account the saved choice leaves out: only the connections name it.
  client.setQueryData(getGoogleCalendarsQueryKey("work"), [
    { accountId: "work", calendar: { id: "team" } },
  ]);
  const unsubscribe = store.sub(googleCalendarsDataAtom, () => undefined);
  try {
    await expect(
      client.query({
        queryFn: () => Promise.reject(new Error("Connections failed")),
        queryKey: PLUGIN_CONNECTIONS_QUERY_KEY,
      })
    ).rejects.toThrow("Connections failed");
    await subscribersNotified();
    expect(store.get(pluginConnectionsQueryAtom).isError).toBe(true);

    expect(
      store.get(googleCalendarsDataAtom).map(({ calendar }) => calendar.id)
    ).toEqual(["team"]);
  } finally {
    unsubscribe();
    client.clear();
  }
});

test("signing out and back in shows no account from the session before", async () => {
  const { client, requests, store } = createHarness([]);
  client.setQueryData(PLUGIN_CONNECTIONS_QUERY_KEY, connections(null));
  const signedInScreens = () =>
    store.sub(googleAccountsDataAtom, () => undefined);
  const closeScreens = signedInScreens();
  expect(store.get(googleAccountsDataAtom)).toHaveLength(2);

  // Sign-out closes the signed-in screens, then resets the cache.
  closeScreens();
  client.resetQueries();

  const unsubscribe = signedInScreens();
  try {
    await subscribersNotified();
    expect(store.get(googleAccountsLoadedAtom)).toBe(false);
    expect(store.get(googleAccountsDataAtom)).toEqual([]);
    expect(requests).toEqual([
      { input: undefined, path: "plugins.connections" },
    ]);
  } finally {
    unsubscribe();
    client.clear();
  }
});
