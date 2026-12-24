import { expect, mock, test } from "bun:test";
import { setTimeout } from "node:timers/promises";
import type { AppRouterClient } from "@kompose/api/routers/index";
import { NO_GUEST_EDIT } from "@kompose/google-cal/event-guests";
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
  Keyboard: { dismiss: () => undefined },
}));
const { draftFromEvent, newEventDraft, useEventEditor, useLatestDraft } =
  await import("./use-event-editor");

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

let page: ReturnType<typeof useEventEditor>;
function Editor({ draft, edits }: { draft: EventDraft; edits: EventEdits }) {
  page = useEventEditor({
    editsState: useState(edits),
    initialDraft: draft,
    onClose: () => undefined,
    reading: null,
  });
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
        <Editor draft={initialDraft} edits={{ calendar, ...edits }} />
      </QueryClientProvider>
    </Provider>
  );
  page.save();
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

const course = {
  description: "Ten weeks",
  end: { dateTime: "2027-01-18T12:00:00Z" },
  id: "course",
  start: { dateTime: "2026-11-09T11:00:00Z" },
  summary: "Course",
};
const opened = draftFromEvent({ ...source, event: course }, "UTC");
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
  // It began in November, and the calendar shows January.
  const [october, , , january] = monthWindows(
    opened.startDate.subtract({ months: 1 }),
    opened.endDate,
    "UTC"
  );
  const show = (now: GoogleEvent, month = january, updatedAt = Date.now()) =>
    client.setQueryData(getGoogleEventsQueryKey(source, month), [now], {
      updatedAt,
    });
  // Moved here from October, which was read before and still lists it.
  show({ ...course, summary: "Old course" }, october, opened.readAt - 1);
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
  expect(editor?.draft.summary).toBe("Course");
  await edit({ endTime: Temporal.PlainTime.from("12:30"), location: "Room 3" });
  await edit({ summary: "Course with" });
  await edit({ summary: "Course" });
  await act(async () => {
    show({
      ...course,
      description: "Twelve weeks",
      end: { dateTime: "2027-01-18T15:00:00Z" },
      start: { dateTime: "2026-11-09T14:00:00Z" },
      summary: "Evening course",
    });
    await setTimeout(1);
  });

  expect(JSON.parse(JSON.stringify(editor?.draft))).toMatchObject({
    description: "Twelve weeks",
    // The time is one field: the start stays with the edited end.
    endTime: "12:30:00",
    location: "Room 3",
    startTime: "11:00:00",
    // Edited, then put back.
    summary: "Evening course",
  });
  expect(requests).not.toContain("googleCal.events.list");
  await act(() => root.unmount());
  Reflect.deleteProperty(globalThis, "window");
  Reflect.deleteProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT");
});

const review = {
  attendees: [
    { email: "me@example.com", self: true },
    { email: "dana@example.com" },
  ],
  end: { dateTime: "2026-11-09T12:00:00Z" },
  id: "review",
  organizer: { email: "me@example.com", self: true },
  start: { dateTime: "2026-11-09T11:00:00Z" },
  summary: "Review",
};
const weekly = { ...review, recurringEventId: "series" };

/** Its page with `edits`, and what it writes to Google. */
function meeting(draft: EventDraft, edits: EventEdits) {
  const client = new QueryClient();
  client.setQueryData(
    [...getGoogleEventMastersByCalendarQueryKey(source), "series"],
    { recurrence }
  );
  const writes: unknown[] = [];
  const store = createStore();
  store.set(timezoneAtom, "UTC");
  store.set(stateConfigAtom, {
    notifyError: mock(),
    orpc: createORPCClient<AppRouterClient>({
      call(path, input) {
        writes.push([path.at(-1), input]);
        return Promise.resolve({ id: "saved" });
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
  return { ...page, writes };
}
const opens = (from: GoogleEvent) =>
  draftFromEvent({ ...source, event: from }, "UTC");
const asked = () => alert.mock.calls.map(([title]) => title);
/** Presses it in the question on top, and lets the writes go out. */
async function answer(text: string) {
  const button = alert.mock.lastCall?.[2]?.find((each) => each.text === text);
  expect(button).toBeDefined();
  button?.onPress?.();
  await setTimeout(1);
}

test("a typed address is saved without being entered, and half of one holds the save", async () => {
  const typed = (text: string) => ({ guests: { ...NO_GUEST_EDIT, text } });
  const full = meeting(opens(review), typed("Sam@example.com "));
  expect(full.hasChanges).toBe(true);
  full.save();
  expect(full.writes).toEqual([]);
  await answer("Don't send");
  expect(full.writes).toMatchObject([
    [
      "update",
      {
        guests: {
          add: ["sam@example.com"],
          remove: [],
          sendUpdates: "externalOnly",
        },
      },
    ],
  ]);

  const half = meeting(opens(review), typed("sam@"));
  half.save();
  expect(asked()).toEqual(["Not an email address: sam@"]);
  expect(half.hasChanges).toBe(true);
});

test("a new meeting invites its guests once the question is answered", async () => {
  const draft = newEventDraft(source, opened.startDate, 600);
  const kickoff = meeting(draft, {
    guests: { ...NO_GUEST_EDIT, add: ["sam@example.com"] },
    summary: "Kickoff",
  });
  kickoff.save();
  expect(kickoff.writes).toEqual([]);
  await answer("Send");
  expect(kickoff.writes).toMatchObject([
    [
      "create",
      {
        event: { attendees: [{ email: "sam@example.com" }] },
        sendUpdates: "all",
      },
    ],
  ]);
});

test("a repeating meeting asks for the scope, then about emails unless only its color changed", async () => {
  const color = meeting(opens(weekly), { colorId: "7" });
  color.save();
  await answer("Only this occurrence");
  expect(asked()).toEqual(["Save recurring event"]);
  expect(color.writes).toMatchObject([
    ["update", { guests: { sendUpdates: "none" } }],
  ]);

  const moved = meeting(opens(weekly), {
    calendar,
    guests: { ...NO_GUEST_EDIT, add: ["sam@example.com"] },
  });
  moved.save();
  await answer("Entire series");
  expect(moved.writes).toEqual([]);
  await answer("Send");
  expect(moved.writes).toMatchObject([
    [
      "update",
      {
        guests: { add: ["sam@example.com"], sendUpdates: "all" },
        scope: "all",
      },
    ],
    ["move", { sendUpdates: "all" }],
  ]);
});

test("deleting a meeting says whether to email its guests", async () => {
  const one = meeting(opens(review), {});
  one.requestDelete();
  await answer("Delete without emailing");
  expect(one.writes).toMatchObject([
    ["delete", { scope: "this", sendUpdates: "externalOnly" }],
  ]);

  const series = meeting(opens(weekly), {});
  series.requestDelete();
  await answer("Entire series");
  expect(series.writes).toEqual([]);
  await answer("Send");
  expect(series.writes).toMatchObject([
    ["delete", { scope: "all", sendUpdates: "all" }],
  ]);
});
