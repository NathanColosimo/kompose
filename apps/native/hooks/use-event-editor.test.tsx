import { expect, mock, test } from "bun:test";
import { setTimeout } from "node:timers/promises";
import type { AppRouterClient } from "@kompose/api/routers/index";
import type { Event as GoogleEvent } from "@kompose/google-cal/schema";
import { monthWindows, timezoneAtom } from "@kompose/state/atoms/current-date";
import { stateConfigAtom } from "@kompose/state/config";
import {
  getGoogleEventMastersByCalendarQueryKey,
  getGoogleEventsQueryKey,
} from "@kompose/state/google-calendar-query-keys";
import { createORPCClient } from "@orpc/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createStore, Provider } from "jotai";
import type { ReactElement } from "react";
import { act, useState } from "react";
import type { Alert } from "react-native";
import { Temporal } from "temporal-polyfill";
import type { EventEdits } from "@/components/calendar/calendar-editor-types";

// The native workspace ships React DOM without its optional type package.
const render: (tree: ReactElement) => string =
  require("react-dom/server").renderToStaticMarkup;

const alert = mock<typeof Alert.alert>();
mock.module("react-native", () => ({ Alert: { alert } }));
const { draftFromEvent, useEventEditor, useLatestDraft } = await import(
  "./use-event-editor"
);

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
function Editor({ edits }: { edits: EventEdits }) {
  ({ save } = useEventEditor({
    editsState: useState<EventEdits>({ calendar, ...edits }),
    initialDraft,
    onClose: () => undefined,
    reading: null,
  }));
  return null;
}

async function failedMove(edits: EventEdits) {
  const client = new QueryClient();
  client.setQueryData(
    [...getGoogleEventMastersByCalendarQueryKey(source), "series"],
    { recurrence }
  );
  const store = createStore();
  store.set(timezoneAtom, "UTC");
  const writes: unknown[] = [];
  const failure = Promise.withResolvers<Error>();
  store.set(stateConfigAtom, {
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
  alert.mockClear();
  render(
    <Provider store={store}>
      <QueryClientProvider client={client}>
        <Editor edits={edits} />
      </QueryClientProvider>
    </Provider>
  );
  save();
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

const lunch = {
  description: "Table for two",
  end: { dateTime: "2026-11-09T12:00:00Z" },
  id: "lunch",
  start: { dateTime: "2026-11-09T11:00:00Z" },
  summary: "Lunch",
};
const opened = draftFromEvent({ ...source, event: lunch }, "UTC");
let editor: ReturnType<typeof useEventEditor> | undefined;
function OpenPage() {
  editor = useEventEditor({
    editsState: useState<EventEdits>({}),
    initialDraft: useLatestDraft(opened) ?? opened,
    onClose: () => undefined,
    reading: null,
  });
  return null;
}

test("an open event takes what changes elsewhere, and keeps what was edited", async () => {
  const client = new QueryClient();
  const [october, november] = monthWindows(
    opened.startDate.subtract({ months: 1 }),
    opened.startDate,
    "UTC"
  );
  const show = (now: GoogleEvent, month = november, updatedAt = Date.now()) =>
    client.setQueryData(getGoogleEventsQueryKey(source, month), [now], {
      updatedAt,
    });
  // Moved here from October, which was read before and still lists it.
  show({ ...lunch, summary: "Old lunch" }, october, opened.readAt - 1);
  const requests: string[] = [];
  const store = createStore();
  store.set(timezoneAtom, "UTC");
  store.set(stateConfigAtom, {
    notifyError: mock(),
    orpc: createORPCClient<AppRouterClient>({
      call(path) {
        requests.push(path.join("."));
        return Promise.withResolvers().promise;
      },
    }),
  });
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  Reflect.set(globalThis, "window", { HTMLIFrameElement: class {} });
  const root = require("react-dom/client").createRoot({
    nodeType: 9,
    addEventListener: mock(),
  });
  const edit = (edits: EventEdits) =>
    act(() => editor?.updateDraft((draft) => ({ ...draft, ...edits })));
  await act(() =>
    root.render(
      <Provider store={store}>
        <QueryClientProvider client={client}>
          <OpenPage />
        </QueryClientProvider>
      </Provider>
    )
  );
  expect(editor?.draft.summary).toBe("Lunch");
  await edit({ endTime: Temporal.PlainTime.from("12:30"), location: "Cafe" });
  await edit({ summary: "Lunch with" });
  await edit({ summary: "Lunch" });
  await act(async () => {
    show({
      ...lunch,
      description: "Table for four",
      end: { dateTime: "2026-11-09T15:00:00Z" },
      start: { dateTime: "2026-11-09T14:00:00Z" },
      summary: "Team lunch",
    });
    await setTimeout(1);
  });

  expect(JSON.parse(JSON.stringify(editor?.draft))).toMatchObject({
    description: "Table for four",
    // The time is one field: a start at 14:00 would pass the edited end.
    endTime: "12:30:00",
    location: "Cafe",
    startTime: "11:00:00",
    // Edited, then put back.
    summary: "Team lunch",
  });
  expect(requests).not.toContain("googleCal.events.list");
  await act(() => root.unmount());
  Reflect.deleteProperty(globalThis, "window");
  Reflect.deleteProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT");
});
