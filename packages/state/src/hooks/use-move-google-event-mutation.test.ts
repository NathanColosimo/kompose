import { expect, test } from "bun:test";
import { MutationObserver, QueryClient } from "@tanstack/react-query";
import type { StateConfig } from "../config";
import {
  getGoogleEventMastersByCalendarQueryKey,
  getGoogleEventsByCalendarQueryKey,
  getGoogleEventsQueryKey,
} from "../google-calendar-query-keys";
import { moveGoogleEventMutationOptions } from "./use-move-google-event-mutation";

const move = {
  accountId: "acct",
  calendarId: "work",
  destinationCalendarId: "home",
  eventId: "event",
  scope: "all" as const,
};
const destination = {
  accountId: move.accountId,
  calendarId: move.destinationCalendarId,
};
const november = {
  timeMax: "2026-12-01T05:00:00Z",
  timeMin: "2026-11-01T04:00:00Z",
};

/**
 * A move the server fails, the errors the app was told about, and the
 * calendars' lists after it, which the realtime sync refreshed while
 * the move was out.
 */
async function failedMove(held: { failureMessage?: string }) {
  const told: Error[] = [];
  const sent: unknown[] = [];
  const queryClient = new QueryClient();
  const work = getGoogleEventsQueryKey(move, november);
  const home = getGoogleEventsQueryKey(destination, november);
  queryClient.setQueryData(work, [{ id: "event" }]);
  queryClient.setQueryData(home, []);
  const orpc = {
    googleCal: {
      events: {
        move: (input: unknown) => {
          sent.push(input);
          queryClient.setQueryData(work, [{ id: "event" }, { id: "new" }]);
          queryClient.setQueryData(home, [{ id: "other" }]);
          return Promise.reject(new Error("failed"));
        },
      },
    },
    // Only the call a move makes: the client's type has every route.
  } as unknown as StateConfig["orpc"];
  const observer = new MutationObserver(
    queryClient,
    moveGoogleEventMutationOptions(queryClient, {
      notifyError: (error) => told.push(error),
      orpc,
    })
  );
  await observer.mutate({ ...move, ...held }).catch(() => undefined);
  return {
    home: queryClient.getQueryData(home),
    sent,
    told,
    work: queryClient.getQueryData(work),
  };
}

test("a failed move reports the server error", async () => {
  const { told } = await failedMove({});
  expect(told.map((error) => error.message)).toEqual(["failed"]);
});

test("a failed move otherwise says what failed, in the editor's words", async () => {
  const { told } = await failedMove({ failureMessage: "Couldn't move it." });
  expect(told.map((error) => error.message)).toEqual(["Couldn't move it."]);
  expect(told[0]?.cause).toEqual(new Error("failed"));
});

test("the server gets the move alone, not the editor's options", async () => {
  const { sent } = await failedMove({ failureMessage: "x" });
  expect(sent).toEqual([move]);
});

test("a failed move leaves the lists as they've since been refreshed", async () => {
  // Nothing changed them before the move, so nothing is put back.
  const { work, home } = await failedMove({});
  expect(work).toEqual([{ id: "event" }, { id: "new" }]);
  expect(home).toEqual([{ id: "other" }]);
});

test("a move marks both calendars' events and series stale, moved or failed", async () => {
  const keys = [move, destination].flatMap((calendar) => [
    getGoogleEventsQueryKey(calendar, november),
    [
      ...getGoogleEventsByCalendarQueryKey(calendar),
      "search",
      "2025-11-01T04:00:00Z",
      "2027-12-01T05:00:00Z",
      "Standup",
    ],
    [...getGoogleEventMastersByCalendarQueryKey(calendar), "series"],
  ]);
  const answers = [
    () => Promise.resolve(null),
    () => Promise.reject(new Error("failed")),
  ];
  const runs = answers.map(async (answer) => {
    const queryClient = new QueryClient();
    for (const key of keys) {
      queryClient.setQueryData(key, []);
    }
    // Only the call a move makes: the client's type has every route.
    const orpc = {
      googleCal: { events: { move: answer } },
    } as unknown as StateConfig["orpc"];
    const observer = new MutationObserver(
      queryClient,
      moveGoogleEventMutationOptions(queryClient, { orpc })
    );
    await observer.mutate(move).catch(() => undefined);
    return keys.map((key) => queryClient.getQueryState(key)?.isInvalidated);
  });
  expect(await Promise.all(runs)).toEqual([
    [true, true, true, true, true, true],
    [true, true, true, true, true, true],
  ]);
});
