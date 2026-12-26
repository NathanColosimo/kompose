import { expect, mock, test } from "bun:test";
import type { AppRouterClient } from "@kompose/api/routers/index";
import { timezoneAtom } from "@kompose/state/atoms/current-date";
import { stateConfigAtom } from "@kompose/state/config";
import { createORPCClient } from "@orpc/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createStore, Provider } from "jotai";
import type { ReactElement, ReactNode } from "react";
import { Temporal } from "temporal-polyfill";
import type {
  EventDraft,
  EventEdits,
} from "@/components/calendar/calendar-editor-types";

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
mock.module("react-native", () => ({
  Alert: { alert: mock() },
  Switch: (props: typeof allDaySwitch) => {
    allDaySwitch = props;
    return null;
  },
}));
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
const { draftFromEvent, newEventDraft, useEventEditor } = await import(
  "@/hooks/use-event-editor"
);

const NEW_YORK = "America/New_York";
const calendar = { accountId: "account", calendarId: "calendar" };

interface Picked {
  date?: string;
  time?: string;
}

let page: ReturnType<typeof useEventEditor>;
function Page(props: {
  editsState: Parameters<typeof useEventEditor>[0]["editsState"];
  initialDraft: EventDraft;
}) {
  page = useEventEditor({
    ...props,
    onClose: () => undefined,
    reading: null,
  });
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
function openEditor(initialDraft: EventDraft, timeZone: string) {
  let edits: EventEdits = { summary: "Night shift" };
  let sent = Promise.withResolvers<unknown>();
  const store = createStore();
  store.set(timezoneAtom, timeZone);
  store.set(stateConfigAtom, {
    notifyError: () => undefined,
    orpc: createORPCClient<AppRouterClient>({
      call(_path, input) {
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
    hasChanges: () => page.hasChanges,
    pickEnd: (picked: Picked) => pick(1, picked),
    pickStart: (picked: Picked) => pick(0, picked),
    /** The event as Save sends it. */
    saved() {
      expect(page.canSave).toBe(true);
      sent = Promise.withResolvers();
      page.save();
      return sent.promise;
    },
    setAllDay(allDay: boolean) {
      allDaySwitch.onValueChange(allDay);
      draw();
    },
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
  }: { appZone?: string; eventZone?: string } = {}
) {
  const event = {
    end: { dateTime: end, timeZone: eventZone },
    id: "event",
    start: { dateTime: start, timeZone: eventZone },
    summary: "Night shift",
  };
  return openEditor(draftFromEvent({ ...calendar, event }, appZone), appZone);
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
