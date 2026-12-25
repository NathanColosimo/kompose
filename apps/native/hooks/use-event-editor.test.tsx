import { expect, mock, test } from "bun:test";
import type { AppRouterClient } from "@kompose/api/routers/index";
import type { Event as GoogleEvent } from "@kompose/google-cal/schema";
import { timezoneAtom } from "@kompose/state/atoms/current-date";
import { stateConfigAtom } from "@kompose/state/config";
import { getGoogleEventMastersByCalendarQueryKey } from "@kompose/state/google-calendar-query-keys";
import { createORPCClient } from "@orpc/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createStore, Provider } from "jotai";
import type { ReactElement } from "react";
import { useState } from "react";
import type { Alert } from "react-native";
import { Temporal } from "temporal-polyfill";
import type {
  EventDraft,
  EventEdits,
} from "@/components/calendar/calendar-editor-types";

// The native workspace ships React DOM without its optional type package.
const render: (tree: ReactElement) => string =
  require("react-dom/server").renderToStaticMarkup;

const alert = mock<typeof Alert.alert>();
mock.module("react-native", () => ({ Alert: { alert } }));
const { draftFromEvent, useEventEditor } = await import("./use-event-editor");

const source = { accountId: "account", calendarId: "source" };
const calendar = { ...source, calendarId: "target" };
const recurrence = ["RRULE:FREQ=WEEKLY"];
const event = {
  id: "exception",
  recurringEventId: "series",
  summary: "Standup",
  originalStartTime: { dateTime: "2026-11-09T09:00:00Z" },
  start: { dateTime: "2026-11-09T11:00:00Z" },
  end: { dateTime: "2026-11-09T12:00:00Z" },
};
const initialDraft = draftFromEvent({ ...source, event }, "UTC");

let save: () => void;
function Editor({ draft, edits }: { draft: EventDraft; edits: EventEdits }) {
  ({ save } = useEventEditor({
    editsState: useState<EventEdits>(edits),
    initialDraft: draft,
    onClose: () => undefined,
    reading: null,
  }));
  return null;
}

/** Saves an event of a series for `scope`. */
function saveFor(
  scope: string,
  edits: EventEdits,
  draft = initialDraft,
  master: Partial<GoogleEvent> = { recurrence, start: event.start }
) {
  const client = new QueryClient();
  client.setQueryData(
    [...getGoogleEventMastersByCalendarQueryKey(source), "series"],
    master
  );
  const store = createStore();
  store.set(timezoneAtom, "UTC");
  const writes: unknown[] = [];
  const written = Promise.withResolvers<void>();
  const failure = Promise.withResolvers<Error>();
  store.set(stateConfigAtom, {
    notifyError: failure.resolve,
    orpc: createORPCClient<AppRouterClient>({
      call(path, input) {
        const method = path.at(-1);
        writes.push([method, input]);
        written.resolve();
        return method === "update"
          ? Promise.resolve({ id: "series" })
          : Promise.reject(new Error("move failed"));
      },
    }),
  });
  alert.mockClear();
  render(
    <Provider store={store}>
      <QueryClientProvider client={client}>
        <Editor draft={draft} edits={edits} />
      </QueryClientProvider>
    </Provider>
  );
  save();
  const buttons = alert.mock.lastCall?.[2];
  const confirm = buttons?.find((button) => button.text === scope);
  expect(confirm?.onPress).toBeDefined();
  confirm?.onPress?.();
  return { failure: failure.promise, writes, written: written.promise };
}

async function failedMove(edits: EventEdits) {
  const { failure, writes } = saveFor("Entire series", { calendar, ...edits });
  return { message: (await failure).message, writes };
}

const move = { ...source, destinationCalendarId: "target", scope: "all" };
const moveOnly = {
  message: "Couldn't move the event to the other calendar.",
  writes: [["move", { ...move, eventId: "exception" }]],
};

test("moving a rescheduled occurrence leaves its time off the series", async () => {
  expect(await failedMove({})).toEqual(moveOnly);
});

test("putting the repeat back still moves without updating", async () => {
  expect(await failedMove({ recurrence, recurrenceEdited: true })).toEqual(
    moveOnly
  );
});

test("a move after an edit uses the saved ID and reports partial success", async () => {
  const { message, writes } = await failedMove({ summary: "Changed" });
  expect(writes).toEqual([
    [
      "update",
      {
        ...source,
        changes: { summary: "Changed" },
        eventId: "exception",
        scope: "all",
      },
    ],
    ["move", { ...move, eventId: "series" }],
  ]);
  expect(message).toBe(
    "Saved your changes, but couldn't move the event to the other calendar."
  );
});

test("the first of a daily series can take the rest along to another day", async () => {
  const at = (hour: string) => ({ dateTime: `2026-11-09T${hour}:00:00Z` });
  const tuesday = Temporal.PlainDate.from("2026-11-10");
  const first = { ...event, end: at("10"), start: at("09") };
  const { writes, written } = saveFor(
    "This and following",
    { endDate: tuesday, startDate: tuesday },
    draftFromEvent({ ...source, event: first }, "UTC"),
    { ...first, recurrence: ["RRULE:FREQ=DAILY"] }
  );
  await written;
  expect(writes).toMatchObject([
    [
      "update",
      {
        changes: { start: { dateTime: "2026-11-10T09:00:00Z" } },
        scope: "following",
      },
    ],
  ]);
});
