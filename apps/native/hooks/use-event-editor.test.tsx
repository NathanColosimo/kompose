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
import type {
  EventDraft,
  EventEdits,
} from "@/components/calendar/calendar-editor-types";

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

const course = {
  description: "Ten weeks",
  end: { dateTime: "2027-01-18T12:00:00Z" },
  id: "course",
  start: { dateTime: "2026-11-09T11:00:00Z" },
  summary: "Course",
};
let editor: ReturnType<typeof useEventEditor> | undefined;
function OpenPage({ pressed }: { pressed: EventDraft }) {
  const [own, setOwn] = useState(pressed);
  const draft = useLatestDraft(own) ?? own;
  if (draft !== own) {
    setOwn(draft);
  }
  editor = useEventEditor({
    editsState: useState<EventEdits>({}),
    initialDraft: draft,
    onClose: () => undefined,
    reading: null,
  });
  return null;
}

/** An event's page beside the calendar, which has read `october` before. */
async function openPage(pressed: GoogleEvent, october: GoogleEvent[] = []) {
  const client = new QueryClient();
  const opened = draftFromEvent({ ...source, event: pressed }, "UTC");
  const months = monthWindows(
    opened.startDate.subtract({ months: 1 }),
    opened.endDate,
    "UTC"
  ).map((month) => getGoogleEventsQueryKey(source, month));
  client.setQueryData(months[0] ?? [], october, {
    updatedAt: opened.readAt - 1,
  });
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
  await act(() =>
    root.render(
      <Provider store={store}>
        <QueryClientProvider client={client}>
          <OpenPage pressed={opened} />
        </QueryClientProvider>
      </Provider>
    )
  );
  return {
    async close() {
      await act(() => root.unmount());
      Reflect.deleteProperty(globalThis, "window");
      Reflect.deleteProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT");
    },
    edit: (edits: EventEdits) =>
      act(() => editor?.updateDraft((draft) => ({ ...draft, ...edits }))),
    requests,
    /** The calendar reads the month the event ends in again. */
    show: (...events: GoogleEvent[]) =>
      act(async () => {
        client.setQueryData(months.at(-1) ?? [], events);
        await setTimeout(1);
      }),
    /** A change sent from this app, and what Google answers. */
    write: (sent: Record<string, string>, saved: GoogleEvent) =>
      act(() =>
        client
          .getMutationCache()
          .build(client, { mutationFn: () => Promise.resolve(saved) })
          .execute(sent)
      ),
  };
}

test("an open event takes what changes elsewhere, and keeps what was edited", async () => {
  // Moved here from October, which still lists it. The calendar shows January.
  const page = await openPage(course, [{ ...course, summary: "Old course" }]);
  expect(editor?.draft.summary).toBe("Course");
  await page.edit({
    endTime: Temporal.PlainTime.from("12:30"),
    location: "Room 3",
  });
  await page.edit({ summary: "Course with" });
  await page.edit({ summary: "Course" });
  // An answer to its invitation.
  await page.write({ eventId: course.id, scope: "this" }, course);
  await page.show({
    ...course,
    description: "Twelve weeks",
    end: { dateTime: "2027-01-18T15:00:00Z" },
    start: { dateTime: "2026-11-09T14:00:00Z" },
    summary: "Evening course",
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
  // Only a drag here wins over the edited time.
  expect(editor?.draft).toHaveProperty("draggedAt", undefined);
  expect(page.requests).not.toContain("googleCal.events.list");
  await page.close();
});

/** An occurrence on a day of November, as Google lists it. */
const standup = (series: string, day: string, hour: string) => ({
  end: { dateTime: `2026-11-${day}T${hour}:30:00Z` },
  id: `${series}_202611${day}T${hour}0000Z`,
  recurringEventId: series,
  start: { dateTime: `2026-11-${day}T${hour}:00:00Z` },
  summary: "Standup",
});

test("an open event is found again once its series has moved", async () => {
  const page = await openPage(standup("old", "10", "09"));
  await page.edit({ description: "Bring the numbers" });
  // The entire series, to 2 PM.
  await page.show(standup("old", "09", "14"), standup("old", "10", "14"));
  expect(editor?.draft).toMatchObject({
    description: "Bring the numbers",
    eventId: "old_20261110T140000Z",
  });

  // This and following, to the next day: a new series.
  const { end, start } = standup("new", "11", "14");
  const eventId = "old_20261110T140000Z";
  await page.write(
    { eventId, recurrenceScope: "following" },
    { end, id: "new", start }
  );
  // An answer to the invitation, before the calendar shows the new series.
  await page.write({ eventId, scope: "all" }, standup("old", "10", "14"));
  await page.show(
    standup("old", "09", "14"),
    standup("new", "11", "14"),
    standup("new", "12", "14")
  );
  expect(editor?.draft).toMatchObject({
    description: "Bring the numbers",
    draggedAt: expect.any(Number),
    eventId: "new_20261111T140000Z",
  });
  await page.close();
});

test("an event moved onto another one's day isn't taken for that one", async () => {
  // Tuesday's 9 AM, made all-day on Wednesday.
  const moved = {
    ...standup("old", "10", "09"),
    end: { date: "2026-11-12" },
    originalStartTime: { dateTime: "2026-11-10T09:00:00Z" },
    start: { date: "2026-11-11" },
  };
  const page = await openPage(moved);
  // Deleted elsewhere: only Wednesday's own is left.
  await page.show(standup("old", "11", "09"));
  expect(editor?.draft).toMatchObject({ eventId: moved.id });
  await page.close();
});
