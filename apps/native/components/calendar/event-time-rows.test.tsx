import { expect, mock, test } from "bun:test";
import { setTimeout } from "node:timers/promises";
import type { AppRouterClient } from "@kompose/api/routers/index";
import { timezoneAtom } from "@kompose/state/atoms/current-date";
import { stateConfigAtom } from "@kompose/state/config";
import { readOnDay } from "@kompose/state/event-reading";
import { parsedTask } from "@kompose/task-parser/parser";
import { parseMarkup } from "@kompose/task-parser/spans";
import { createORPCClient } from "@orpc/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createStore, Provider } from "jotai";
import type { ReactElement, ReactNode } from "react";
import type { Alert } from "react-native";
import { Temporal } from "temporal-polyfill";
import type {
  EventDraft,
  EventEdits,
} from "@/components/calendar/calendar-editor-types";
import type { EventTitleReading } from "@/hooks/use-event-editor";

// The native workspace ships React DOM without its optional type package.
const render: (tree: ReactElement) => string =
  require("react-dom/server").renderToStaticMarkup;

// The native controls, as what they'd be given. In each list the first is
// the start's and the second the end's.
let days: { onChange: (day: Temporal.PlainDate) => void }[] = [];
let times: { onChange: (time: Temporal.PlainTime) => void }[] = [];
let allDaySwitch: { onValueChange: (allDay: boolean) => void };
function Row({ children, trailing }: Record<string, ReactNode>) {
  return (
    <>
      {trailing}
      {children}
    </>
  );
}
const alert = mock<typeof Alert.alert>();
mock.module("react-native", () => ({
  Alert: { alert },
  Switch: (props: typeof allDaySwitch) => {
    allDaySwitch = props;
    return null;
  },
}));
const push = mock<(href: { params: { title: string } }) => void>();
mock.module("expo-router", () => ({ router: { push } }));
mock.module("@/hooks/use-color", () => ({ useColor: () => "black" }));
mock.module("@/components/form/day-picker", () => ({
  DayPicker: (props: (typeof days)[number]) => {
    days.push(props);
    return null;
  },
}));
mock.module("@/components/form/form", () => ({
  animateFormLayout: () => undefined,
  FormChip: () => null,
  FormDrawer: ({ children }: { children: ReactNode }) => children,
  FormRow: Row,
  FormTimePicker: (props: (typeof times)[number]) => {
    times.push(props);
    return null;
  },
}));
const { EventTimeRows } = await import("./event-time-rows");
const { draftFromEvent, eventEditorDraftAtom, newEventDraft, useEventEditor } =
  await import("@/hooks/use-event-editor");

const NEW_YORK = "America/New_York";
const calendar = { accountId: "account", calendarId: "calendar" };

interface Picked {
  date?: string;
  time?: string;
}

let page: ReturnType<typeof useEventEditor>;
function Page(
  props: Pick<
    Parameters<typeof useEventEditor>[0],
    "editsState" | "initialDraft" | "reading"
  >
) {
  page = useEventEditor({ ...props, onClose: () => undefined });
  return (
    <EventTimeRows
      draft={page.draft}
      openPicker={null}
      today={Temporal.PlainDate.from("2026-06-01")}
      togglePicker={() => undefined}
      updateDraft={page.updateDraft}
    />
  );
}

/** Opens the editor's page on `initialDraft`, with its rows' pickers to use. */
function openEditor(
  initialDraft: EventDraft,
  timeZone: string,
  reading: EventTitleReading | null = null,
  summary = "Night shift"
) {
  let edits: EventEdits = { summary };
  let sent = Promise.withResolvers<unknown>();
  let writes = 0;
  const store = createStore();
  store.set(timezoneAtom, timeZone);
  store.set(stateConfigAtom, {
    notifyError: () => undefined,
    orpc: createORPCClient<AppRouterClient>({
      call(_path, input) {
        writes += 1;
        sent.resolve((input as { event: unknown }).event);
        return Promise.resolve({ id: "event" });
      },
    }),
  });
  function draw() {
    days = [];
    times = [];
    render(
      <Provider store={store}>
        <QueryClientProvider client={new QueryClient()}>
          <Page
            editsState={[
              edits,
              (next) => {
                edits = typeof next === "function" ? next(edits) : next;
              },
            ]}
            initialDraft={initialDraft}
            reading={reading}
          />
        </QueryClientProvider>
      </Provider>
    );
  }
  function pick(row: 0 | 1, { date, time }: Picked) {
    if (date) {
      days[row]?.onChange(Temporal.PlainDate.from(date));
      draw();
    }
    if (time) {
      times[row]?.onChange(Temporal.PlainTime.from(time));
      draw();
    }
  }
  draw();
  return {
    /** Why Save is off, with nothing sent when it's pressed anyway. */
    async blocked() {
      expect(page.canSave).toBe(false);
      page.save();
      await setTimeout(0);
      expect(writes).toBe(0);
      return page.blockedReason;
    },
    hasChanges: () => page.hasChanges,
    /** Whatever else the page's fields set. */
    edit(fields: EventEdits) {
      page.updateDraft((draft) => ({ ...draft, ...fields }));
      draw();
    },
    /** The draft left for the next page to open on. */
    left: () => store.get(eventEditorDraftAtom),
    pickEnd: (picked: Picked) => pick(1, picked),
    pickStart: (picked: Picked) => pick(0, picked),
    /** The event as Save sends it. */
    saved() {
      expect(page.canSave).toBe(true);
      sent = Promise.withResolvers();
      page.save();
      return sent.promise;
    },
    setRepeat(rule: string | null) {
      page.repeat.setRule(rule);
      draw();
    },
    setAllDay(allDay: boolean) {
      allDaySwitch.onValueChange(allDay);
      draw();
    },
    writes: () => writes,
    shown() {
      const { endDate, endTime, startDate, startTime } = page.draft;
      return `${startDate} ${startTime} to ${endDate} ${endTime}`;
    },
  };
}

function openEvent(
  start: string,
  end: string,
  {
    appZone = NEW_YORK,
    eventZone = appZone,
    recurrence,
  }: { appZone?: string; eventZone?: string; recurrence?: string[] } = {}
) {
  const event = {
    end: { dateTime: end, timeZone: eventZone },
    id: "event",
    recurrence,
    start: { dateTime: start, timeZone: eventZone },
    summary: "Night shift",
  };
  return openEditor(draftFromEvent({ ...calendar, event }, appZone), appZone);
}

/** The page of a new event in the slot at `time`, its title read as marked. */
function openSlot(
  date: string,
  time: string,
  title?: string,
  status: "done" | "reading" = "done"
) {
  const { hour, minute } = Temporal.PlainTime.from(time);
  const day = Temporal.PlainDate.from(date);
  const slot = newEventDraft(calendar, day, hour * 60 + minute);
  if (!title) {
    return openEditor(slot, NEW_YORK);
  }
  const { spans, text } = parseMarkup(title);
  const now = Temporal.ZonedDateTime.from(`2026-01-01T12:00[${NEW_YORK}]`);
  const task = readOnDay(parsedTask(text, now, spans, [], []), slot, now);
  return openEditor(slot, NEW_YORK, {
    parse: { status, task: status === "done" ? task : null },
    resolve: () => Promise.resolve(task),
  });
}

const instants = (start: string, end: string, timeZone = NEW_YORK) => ({
  end: { dateTime: end, timeZone },
  start: { dateTime: start, timeZone },
});

test.each([
  {
    // 10 PM to 6 AM the night before: now to 5 AM.
    event: ["2026-10-30T22:00:00-04:00", "2026-10-31T06:00:00-04:00"],
    name: "8 hours onto the night the clocks go back",
    picked: { date: "2026-10-31" },
    saved: ["2026-11-01T02:00:00Z", "2026-11-01T10:00:00Z"],
  },
  {
    event: ["2026-10-31T22:00:00-04:00", "2026-11-01T05:00:00-05:00"],
    name: "8 hours off that night",
    picked: { date: "2026-11-02" },
    saved: ["2026-11-03T03:00:00Z", "2026-11-03T11:00:00Z"],
  },
  {
    event: ["2026-03-06T22:00:00-05:00", "2026-03-07T06:00:00-05:00"],
    name: "8 hours onto the night the clocks go forward",
    picked: { date: "2026-03-07" },
    saved: ["2026-03-08T03:00:00Z", "2026-03-08T11:00:00Z"],
  },
  {
    // 2:30 doesn't happen that day: it starts at 3:30.
    event: ["2026-03-07T02:30:00-05:00", "2026-03-07T03:00:00-05:00"],
    name: "30 minutes into the hour the clocks skip",
    picked: { date: "2026-03-08" },
    saved: ["2026-03-08T07:30:00Z", "2026-03-08T08:00:00Z"],
  },
  {
    // 1:45 to 1:15, the second time: earlier on the clock than it starts.
    event: ["2026-10-31T01:45:00-04:00", "2026-10-31T02:15:00-04:00"],
    name: "30 minutes that end in the repeated hour's second half",
    picked: { date: "2026-11-01" },
    saved: ["2026-11-01T05:45:00Z", "2026-11-01T06:15:00Z"],
  },
  {
    event: ["2026-10-29T09:00:00-04:00", "2026-10-31T17:00:00-04:00"],
    name: "56 hours over three days",
    picked: { date: "2026-10-30" },
    saved: ["2026-10-30T13:00:00Z", "2026-11-01T21:00:00Z"],
  },
  {
    // The clocks go back by 30 minutes there.
    appZone: "Australia/Lord_Howe",
    event: ["2026-04-03T22:00:00+11:00", "2026-04-04T06:00:00+11:00"],
    name: "8 hours over a half-hour change",
    picked: { date: "2026-04-04" },
    saved: ["2026-04-04T11:00:00Z", "2026-04-04T19:00:00Z"],
  },
  {
    // The clocks go forward in London that night, not in New York.
    event: ["2026-03-27T18:00:00-04:00", "2026-03-28T02:00:00-04:00"],
    eventZone: "Europe/London",
    name: "8 hours over a change in the event's own zone only",
    picked: { date: "2026-03-28" },
    saved: ["2026-03-28T22:00:00Z", "2026-03-29T06:00:00Z"],
  },
])(
  "a new start keeps $name",
  async ({
    appZone = NEW_YORK,
    event: [start = "", end = ""],
    eventZone = appZone,
    picked,
    saved: [savedStart = "", savedEnd = ""],
  }) => {
    const editor = openEvent(start, end, { appZone, eventZone });
    editor.pickStart(picked);
    expect(await editor.saved()).toMatchObject(
      instants(savedStart, savedEnd, eventZone)
    );
  }
);

test("a start picked and put back changes nothing", () => {
  // Two hours, over the change to 1 AM the second time and back.
  const plain = openEvent(
    "2026-10-31T00:00:00-04:00",
    "2026-10-31T02:00:00-04:00"
  );
  plain.pickStart({ date: "2026-11-01" });
  expect(plain.shown()).toBe("2026-11-01 00:00:00 to 2026-11-01 01:00:00");
  expect(plain.hasChanges()).toBe(true);
  plain.pickStart({ date: "2026-10-31" });
  expect(plain.shown()).toBe("2026-10-31 00:00:00 to 2026-10-31 02:00:00");
  expect(plain.hasChanges()).toBe(false);

  // From 1:30 the second time: the clock alone would put it back on the first.
  const repeated = openEvent(
    "2026-11-01T01:30:00-05:00",
    "2026-11-01T02:30:00-05:00"
  );
  repeated.pickStart({ time: "03:00" });
  repeated.pickStart({ time: "01:30" });
  expect(repeated.shown()).toBe("2026-11-01 01:30:00 to 2026-11-01 02:30:00");
  expect(repeated.hasChanges()).toBe(false);
});

test("a new length counts as a change where the clock looks the same", async () => {
  const editor = openEvent(
    "2026-11-01T00:30:00-04:00",
    "2026-11-01T01:30:00-04:00"
  );
  // Two hours from 1:30, then from 12:30: to 1:30 the second time.
  editor.pickStart({ time: "01:30" });
  editor.pickEnd({ time: "02:30" });
  editor.pickStart({ time: "00:30" });
  expect(editor.shown()).toBe("2026-11-01 00:30:00 to 2026-11-01 01:30:00");
  expect(await editor.saved()).toMatchObject(
    instants("2026-11-01T04:30:00Z", "2026-11-01T06:30:00Z")
  );
});

test("an event over the repeated hour opens as it is", () => {
  // Half an hour, from 1:45 to 1:15 the second time.
  const editor = openEvent(
    "2026-11-01T01:45:00-04:00",
    "2026-11-01T01:15:00-05:00"
  );
  expect(editor.shown()).toBe("2026-11-01 01:45:00 to 2026-11-01 01:15:00");
  expect(editor.hasChanges()).toBe(false);
});

test("an end picked after a new start is the one saved", async () => {
  const editor = openEvent(
    "2026-10-31T00:00:00-04:00",
    "2026-10-31T02:00:00-04:00"
  );
  // Ends at 1 AM the second time until another end is picked.
  editor.pickStart({ date: "2026-11-01" });
  editor.pickEnd({ time: "04:00" });
  expect(await editor.saved()).toMatchObject(
    instants("2026-11-01T04:00:00Z", "2026-11-01T09:00:00Z")
  );
  // Picking 1 AM again is the same 1 AM.
  editor.pickEnd({ time: "01:00" });
  expect(await editor.saved()).toMatchObject(
    instants("2026-11-01T04:00:00Z", "2026-11-01T06:00:00Z")
  );
});

test("a timed event made all day keeps its days when it moves", async () => {
  // Three days on the calendar, though only 33.5 hours.
  const editor = openEvent(
    "2026-10-29T15:00:00-04:00",
    "2026-10-31T00:30:00-04:00"
  );
  editor.setAllDay(true);
  editor.pickStart({ date: "2026-10-31" });
  expect(await editor.saved()).toMatchObject({
    end: { date: "2026-11-03" },
    start: { date: "2026-10-31" },
  });
  // Timed again, it has the times it had.
  editor.setAllDay(false);
  expect(editor.shown()).toBe("2026-10-31 15:00:00 to 2026-11-02 00:30:00");

  // A new event does too.
  const slot = newEventDraft(
    calendar,
    Temporal.PlainDate.from("2026-10-29"),
    15 * 60
  );
  const fresh = openEditor(
    {
      ...slot,
      endDate: Temporal.PlainDate.from("2026-10-31"),
      endTime: Temporal.PlainTime.from("00:30"),
    },
    NEW_YORK
  );
  fresh.setAllDay(true);
  fresh.pickStart({ date: "2026-10-31" });
  expect(await fresh.saved()).toMatchObject({
    end: { date: "2026-11-03" },
    start: { date: "2026-10-31" },
  });
});

test("a new event keeps its length too, also one set by hand", async () => {
  // Two hours, as its title gave it.
  const slot = newEventDraft(
    calendar,
    Temporal.PlainDate.from("2026-10-31"),
    0
  );
  const editor = openEditor(
    { ...slot, endTime: Temporal.PlainTime.from("02:00") },
    NEW_YORK
  );
  editor.pickStart({ date: "2026-11-01" });
  expect(await editor.saved()).toMatchObject(
    instants("2026-11-01T04:00:00Z", "2026-11-01T06:00:00Z")
  );
  // Then an hour and 45 minutes. 15 minutes later, that ends just where the
  // two hours did: at 1 AM the second time.
  editor.pickEnd({ time: "01:45" });
  editor.pickStart({ time: "00:15" });
  expect(await editor.saved()).toMatchObject(
    instants("2026-11-01T04:15:00Z", "2026-11-01T06:00:00Z")
  );
});

test.each([
  {
    name: "30 minutes, off the night the clocks go back",
    picked: "2026-11-02",
    saved: ["2026-11-02T06:30:00Z", "2026-11-02T07:00:00Z"],
    slot: ["2026-11-01", "01:30"],
  },
  {
    name: "8 hours, off that night",
    picked: "2026-11-03",
    saved: ["2026-11-04T03:00:00Z", "2026-11-04T11:00:00Z"],
    slot: ["2026-10-31", "22:00"],
    title: "[T:Night shift] [M:8h]",
  },
  {
    name: "8 hours, off the night the clocks go forward",
    picked: "2026-03-10",
    saved: ["2026-03-11T02:00:00Z", "2026-03-11T10:00:00Z"],
    slot: ["2026-03-07", "22:00"],
    title: "[T:Night shift] [M:8h]",
  },
  {
    name: "8 hours, onto the night the clocks go back",
    picked: "2026-10-31",
    saved: ["2026-11-01T02:00:00Z", "2026-11-01T10:00:00Z"],
    slot: ["2026-10-20", "22:00"],
    title: "[T:Night shift] [M:8h]",
  },
])(
  "a new event keeps the length its slot or title gave: $name",
  async ({
    picked,
    saved: [start = "", end = ""],
    slot: [date = "", time = ""],
    title,
  }) => {
    const editor = openSlot(date, time, title);
    editor.pickStart({ date: picked });
    expect(await editor.saved()).toMatchObject(instants(start, end));
  }
);

test("a new event's start put back has the end it had", () => {
  const editor = openSlot("2026-10-31", "22:00", "[T:Night shift] [M:8h]");
  const opened = editor.shown();
  editor.pickStart({ time: "23:00" });
  editor.pickStart({ time: "22:00" });
  expect(editor.shown()).toBe(opened);
});

test("a new event made all day has the days it showed", async () => {
  // The slot runs into the next day; 9:00 to 9:30 doesn't.
  const late = openSlot("2026-06-10", "23:30");
  late.pickStart({ time: "09:00" });
  late.setAllDay(true);
  expect(await late.saved()).toMatchObject({
    end: { date: "2026-06-11" },
    start: { date: "2026-06-10" },
  });
  // And the other way around: 11:45 PM to 12:15 AM is on two.
  const early = openSlot("2026-06-10", "09:00");
  early.pickStart({ time: "23:45" });
  early.setAllDay(true);
  expect(await early.saved()).toMatchObject({
    end: { date: "2026-06-12" },
    start: { date: "2026-06-10" },
  });
});

// Through June 12 in New York.
const DAILY = "RRULE:FREQ=DAILY;UNTIL=20260613T035959Z";
const REPEAT_ENDS_EARLY =
  "Choose a repeat end date on or after the start date.";

test("a repeat that ends before the event starts keeps Save off", async () => {
  const editor = openSlot("2026-06-10", "09:00");
  editor.setRepeat(DAILY);
  editor.pickStart({ date: "2026-06-13" });
  expect(await editor.blocked()).toBe(REPEAT_ENDS_EARLY);
  editor.pickStart({ date: "2026-06-12" });
  expect(await editor.saved()).toMatchObject({
    recurrence: [DAILY],
    start: { dateTime: "2026-06-12T13:00:00Z" },
  });
});

test("only a repeat that's saved keeps Save off", async () => {
  const [start, end] = [
    "2026-06-10T09:00:00-04:00",
    "2026-06-10T10:00:00-04:00",
  ] as const;
  const repeating = openEvent(start, end, { recurrence: [DAILY] });
  repeating.pickStart({ date: "2026-06-15" });
  expect(page.canSave).toBe(true);

  const single = openEvent(start, end);
  single.setRepeat(DAILY);
  single.pickStart({ date: "2026-06-15" });
  expect(await single.blocked()).toBe(REPEAT_ENDS_EARLY);
});

test("times the clocks put out of order keep Save off", async () => {
  // 2:30 to 3:00 AM on the day the clocks skip from 2 to 3: 2:30 is 3:30.
  const editor = openSlot("2026-03-08", "02:30");
  expect(await editor.blocked()).toBe("Ends before it starts.");
});

test("an event its title makes invalid after Add can still be edited", async () => {
  alert.mockClear();
  const editor = openSlot(
    "2026-03-07",
    "09:00",
    "[T:Night shift] [S:mar 8 2:30am]",
    "reading"
  );
  editor.edit({ location: "Room 3" });
  expect(page.canSave).toBe(true);
  page.save();
  await setTimeout(0);
  expect(editor.writes()).toBe(0);
  const [question, reason, buttons] = alert.mock.lastCall ?? [];
  expect(question).toBe("Couldn't create “Night shift”.");
  expect(reason).toBe("Ends before it starts.");
  buttons?.find(({ text }) => text === "Keep editing")?.onPress?.();

  const { params } = push.mock.lastCall?.[0] ?? {};
  const draft = editor.left();
  if (!(draft && params)) {
    throw new Error("No page opened.");
  }
  const again = openEditor(draft, NEW_YORK, null, params.title);
  expect(again.shown()).toBe("2026-03-08 02:30:00 to 2026-03-08 03:00:00");
  expect(await again.blocked()).toBe("Ends before it starts.");
  again.pickStart({ time: "04:00" });
  expect(await again.saved()).toMatchObject({
    ...instants("2026-03-08T08:00:00Z", "2026-03-08T08:30:00Z"),
    location: "Room 3",
    summary: "Night shift",
  });
});
