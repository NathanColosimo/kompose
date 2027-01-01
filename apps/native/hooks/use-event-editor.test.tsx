import { expect, mock, test } from "bun:test";
import { setTimeout } from "node:timers/promises";
import type { AppRouterClient } from "@kompose/api/routers/index";
import type { Event as GoogleEvent } from "@kompose/google-cal/schema";
import { monthWindows, timezoneAtom } from "@kompose/state/atoms/current-date";
import { visibleCalendarsAtom } from "@kompose/state/atoms/visible-calendars";
import { stateConfigAtom } from "@kompose/state/config";
import {
  getGoogleCalendarsQueryKey,
  getGoogleEventMastersByCalendarQueryKey,
  getGoogleEventsQueryKey,
} from "@kompose/state/google-calendar-query-keys";
import { StateProvider } from "@kompose/state/state-provider";
import { createORPCClient } from "@orpc/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createStore, Provider } from "jotai";
import type { ReactElement } from "react";
import { act, useState } from "react";
import type { Alert } from "react-native";
import type { EventEdits } from "@/components/calendar/calendar-editor-types";
import { createTestRoot, render } from "@/test/render";

const alert = mock<typeof Alert.alert>();
mock.module("react-native", () => ({
  Alert: { alert },
  Platform: { OS: "ios" },
}));
mock.module("expo-router", () => ({ router: {} }));
const {
  draftFromEvent,
  newEventDraft,
  useEventEditor,
  useLatestDraft,
  useNewEventCalendar,
} = await import("./use-event-editor");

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

let editor: ReturnType<typeof useEventEditor>;

async function mountPage(
  page: ReactElement,
  client: QueryClient,
  store = createStore()
) {
  store.set(timezoneAtom, "UTC");
  const orpc = createORPCClient<AppRouterClient>({
    call: () => Promise.withResolvers().promise,
  });
  const root = createTestRoot();
  await act(() =>
    root.render(
      <Provider store={store}>
        <QueryClientProvider client={client}>
          <StateProvider
            config={{ orpc }}
            storage={{ getItem: () => null, setItem: mock() }}
          >
            {page}
          </StateProvider>
        </QueryClientProvider>
      </Provider>
    )
  );
}

function NewPage() {
  const { calendar: chosen } = useNewEventCalendar();
  if (!chosen) {
    throw new Error("Expected a writable calendar");
  }
  editor = useEventEditor({
    editsState: useState<EventEdits>({}),
    initialDraft: newEventDraft(chosen, initialDraft.startDate, 540),
    onClose: () => undefined,
    reading: null,
  });
  return null;
}

test("putting a new event back on its default calendar leaves no unsaved changes", async () => {
  const store = createStore();
  store.set(visibleCalendarsAtom, [source, calendar]);
  const client = new QueryClient();
  client.setQueryData(
    getGoogleCalendarsQueryKey(source.accountId),
    [source, calendar].map(({ accountId, calendarId }) => ({
      accountId,
      calendar: { accessRole: "owner", id: calendarId, summary: calendarId },
    }))
  );
  await mountPage(<NewPage />, client, store);

  const { value, options } = editor.calendarMenu;
  expect(options[0]?.value).toBe(value);
  await act(() => editor.calendarMenu.onChange(options[1]?.value ?? ""));
  expect(editor.hasChanges).toBe(true);
  await act(() => editor.calendarMenu.onChange(value));
  expect(editor.hasChanges).toBe(false);
});

/** An open event's page, as `app/event.tsx` keeps its draft. */
function OpenPage() {
  const [own, setOwn] = useState(initialDraft);
  const draft = useLatestDraft(own) ?? own;
  if (draft !== own) {
    setOwn(draft as typeof own);
  }
  editor = useEventEditor({
    editsState: useState<EventEdits>({}),
    initialDraft: draft,
    onClose: () => undefined,
    reading: null,
  });
  return null;
}

/** The page of `event`, and what the calendar it's in reads next. */
async function openPage() {
  const client = new QueryClient();
  const [month] = monthWindows(
    initialDraft.startDate,
    initialDraft.endDate,
    "UTC"
  );
  if (!month) {
    throw new Error("The event is in no month");
  }
  await mountPage(<OpenPage />, client);
  return {
    /** A drag in the calendar, and what Google answers. */
    drag: (moved: GoogleEvent, recurrenceScope: string, saved: GoogleEvent) =>
      act(() =>
        client
          .getMutationCache()
          .build(client, { mutationFn: () => Promise.resolve(saved) })
          .execute({ event: moved, eventId: event.id, recurrenceScope })
      ),
    edit: (edits: EventEdits) =>
      act(() => editor.updateDraft((draft) => ({ ...draft, ...edits }))),
    show: (...events: GoogleEvent[]) =>
      act(async () => {
        client.setQueryData(getGoogleEventsQueryKey(source, month), events);
        await setTimeout(1);
      }),
  };
}

test("an open event takes what changes elsewhere, and keeps what was edited", async () => {
  const page = await openPage();
  await page.edit({ location: "Room 3", summary: "Standup with" });
  await page.edit({ summary: "Standup" });
  await page.show({
    ...event,
    start: { dateTime: "2026-11-09T10:00:00Z" },
    summary: "Daily",
  });
  expect(JSON.parse(JSON.stringify(editor.draft))).toMatchObject({
    location: "Room 3",
    startTime: "10:00:00",
    // Edited, then put back.
    summary: "Daily",
  });
});

test("an open event's page goes with it when its series is dragged", async () => {
  const page = await openPage();
  await page.edit({ location: "Room 3" });
  const day = (id: string, date: string) => ({
    end: { dateTime: `${date}T14:30:00Z` },
    id,
    recurringEventId: "new series",
    start: { dateTime: `${date}T14:00:00Z` },
  });
  const moved = day("exception", "2026-11-10");
  await page.drag(moved, "following", { ...moved, id: "new series" });
  await page.show(day("next", "2026-11-17"), day("dragged", "2026-11-10"));
  expect(editor.draft).toMatchObject({
    eventId: "dragged",
    location: "Room 3",
  });
});
