import { expect, mock, test } from "bun:test";
import type { AppRouterClient } from "@kompose/api/routers/index";
import { timezoneAtom } from "@kompose/state/atoms/current-date";
import type { StateConfig } from "@kompose/state/config";
import { stateConfigAtom } from "@kompose/state/config";
import { getGoogleEventMastersByCalendarQueryKey } from "@kompose/state/google-calendar-query-keys";
import { createORPCClient } from "@orpc/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createStore, Provider } from "jotai";
import type { ComponentProps, ReactElement } from "react";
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
mock.module("react-native", () => ({
  Alert: { alert },
  Keyboard: { dismiss: mock() },
}));
const push = mock();
mock.module("expo-router", () => ({ router: { push } }));
const { draftFromEvent, newEventDraft, useEventEditor } = await import(
  "./use-event-editor"
);
const { failedAddAtom } = await import("@/lib/failed-add");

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
    editsState: useState(edits),
    initialDraft: draft,
    onClose: () => undefined,
    reading: null,
  }));
  return null;
}

/** Saves what an editor holds, and returns its store. */
function saveFrom(
  editor: ComponentProps<typeof Editor>,
  client: QueryClient,
  config: StateConfig
) {
  const store = createStore();
  store.set(timezoneAtom, "UTC");
  store.set(stateConfigAtom, config);
  alert.mockClear();
  render(
    <Provider store={store}>
      <QueryClientProvider client={client}>
        <Editor {...editor} />
      </QueryClientProvider>
    </Provider>
  );
  save();
  return store;
}

async function failedMove(edits: EventEdits) {
  const client = new QueryClient();
  client.setQueryData(
    [...getGoogleEventMastersByCalendarQueryKey(source), "series"],
    { recurrence }
  );
  const writes: unknown[] = [];
  const failure = Promise.withResolvers<Error>();
  saveFrom({ draft: initialDraft, edits: { calendar, ...edits } }, client, {
    notifyError: failure.resolve,
    orpc: createORPCClient<AppRouterClient>({
      call(path, input) {
        const method = path.at(-1);
        writes.push([method, input]);
        return method === "update"
          ? Promise.resolve({ id: "series" })
          : Promise.reject(new Error("move failed"));
      },
    }),
  });
  const buttons = alert.mock.lastCall?.[2];
  const confirm = buttons?.find((button) => button.text === "Entire series");
  expect(confirm?.onPress).toBeDefined();
  confirm?.onPress?.();
  return { message: (await failure.promise).message, writes };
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
  expect(writes).toMatchObject([
    [
      "update",
      { eventId: "exception", event: { summary: "Changed" }, scope: "all" },
    ],
    ["move", { ...move, eventId: "series" }],
  ]);
  expect(message).toBe(
    "Saved your changes, but couldn't move the event to the other calendar."
  );
});

test("an event that couldn't be added keeps what was typed", async () => {
  const typed = {
    draft: newEventDraft(calendar, Temporal.PlainDate.from("2026-11-09"), 540),
    edits: { description: "Bring the slides", summary: "Standup" },
  };
  const create = mock(() => Promise.reject(new Error("no")));
  const opened = Promise.withResolvers<string>();
  push.mockImplementationOnce(opened.resolve);
  for (const answer of ["Try again", "Keep editing"]) {
    alert.mockImplementationOnce((_title, _message, buttons) =>
      buttons?.find(({ text }) => text === answer)?.onPress?.()
    );
  }
  const store = saveFrom(typed, new QueryClient(), {
    orpc: createORPCClient<AppRouterClient>({ call: create }),
  });
  expect(await opened.promise).toBe("/failed-add");
  expect(create).toHaveBeenCalledTimes(2);
  expect(store.get(failedAddAtom)).toMatchObject({
    edits: typed.edits,
    initialDraft: typed.draft,
  });
});
