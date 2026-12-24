import { afterAll, afterEach, expect, test } from "bun:test";
import { withChanges } from "@kompose/google-cal/event-changes";
import type {
  Event,
  EventChanges,
  RecurrenceScope,
} from "@kompose/google-cal/schema";
import { ORPCError } from "@orpc/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createStore, Provider } from "jotai";
import type { ReactTestRenderer } from "react-test-renderer";
import { act, create } from "react-test-renderer";
import { timezoneAtom } from "./atoms/current-date";
import { undoLastAtom } from "./atoms/undo";
import type { FailedSave, StateConfig } from "./config";
import { stateConfigAtom } from "./config";
import { getGoogleEventsByCalendarQueryKey } from "./google-calendar-query-keys";
import { useGoogleEventMutations } from "./hooks/use-google-event-mutations";
import { useGoogleEvents } from "./hooks/use-google-events";
import { useMoveGoogleEventMutation } from "./hooks/use-move-google-event-mutation";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
afterAll(() => {
  Reflect.deleteProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT");
});

const calendar = { accountId: "acct", calendarId: "work" };
const home = { accountId: "acct", calendarId: "home" };
const visibleCalendars = [calendar, home];
const windows = [
  { timeMax: "2026-12-01T05:00:00Z", timeMin: "2026-11-01T04:00:00Z" },
];
const lunch: Event = {
  end: { dateTime: "2026-11-09T12:30:00-05:00" },
  id: "lunch",
  start: { dateTime: "2026-11-09T12:00:00-05:00" },
  summary: "Lunch",
};

let renderer: ReactTestRenderer | undefined;
let mutations: ReturnType<typeof useGoogleEventMutations>;
let moveEvent: ReturnType<typeof useMoveGoogleEventMutation>;
let events: Event[];
let titles: (string | undefined)[];
/** The titles of each render, without repeats. */
let shown: string[];

function Harness() {
  mutations = useGoogleEventMutations();
  moveEvent = useMoveGoogleEventMutation();
  events = useGoogleEvents({ visibleCalendars, windows }).events.map(
    ({ event }) => event
  );
  titles = events.map(({ summary }) => summary);
  if (shown.at(-1) !== titles.join()) {
    shown.push(titles.join());
  }
  return null;
}

/** How a create ends. "lost": Google made it, and the app never heard. */
type Answer = "made" | "lost" | "refused";

/** The calendars on a server that answers a create only when told to. */
async function render(prepare?: (client: QueryClient) => Promise<void>) {
  shown = [];
  const stored = new Map<string, Event & { calendarId: string }>();
  /** What Google still has of a deleted event. */
  const bin = new Map<string, Event & { calendarId: string }>();
  const calls: string[] = [];
  const told: string[] = [];
  let failed: FailedSave | undefined;
  let notice: string | null = null;
  let isDown = false;
  let areAnswersLost = false;
  const answers: ((answer: Answer) => void)[] = [];
  const save = (id: string, event: Omit<Event, "id">, calendarId = "work") => {
    stored.set(id, { ...event, calendarId, id });
    return stored.get(id);
  };
  const orpc = {
    googleCal: {
      events: {
        create: async ({ event }: { event: Event }) => {
          calls.push(`create ${event.summary}`);
          const { promise, resolve } = Promise.withResolvers<Answer>();
          answers.push(resolve);
          const answer = await promise;
          if (answer !== "refused" && !stored.has(event.id)) {
            save(event.id, event);
          }
          if (answer !== "made") {
            throw new Error("Google is down");
          }
          return stored.get(event.id);
        },
        delete: async (input: { eventId: string; scope: string }) => {
          calls.push("delete");
          await wait(5);
          if (isDown) {
            throw new Error("Google is down");
          }
          const series = stored.get(input.eventId)?.recurringEventId;
          for (const [id, event] of stored) {
            if (
              id === input.eventId ||
              (input.scope === "all" &&
                series &&
                event.recurringEventId === series)
            ) {
              stored.delete(id);
              bin.set(id, event);
            }
          }
          if (areAnswersLost) {
            throw new TypeError("Failed to fetch");
          }
          return null;
        },
        list: async (input: {
          calendarId: string;
          params: { timeMax: string };
        }) => {
          const listed = [...stored.values()].filter(
            ({ calendarId, start }) =>
              calendarId === input.calendarId &&
              String(start.dateTime) < input.params.timeMax
          );
          await wait(0);
          return listed;
        },
        move: (input: { destinationCalendarId: string; eventId: string }) => {
          calls.push("move");
          const event = stored.get(input.eventId);
          return Promise.resolve(
            event && save(event.id, event, input.destinationCalendarId)
          );
        },
        restore: async ({ eventId }: { eventId: string }) => {
          calls.push(`restore ${eventId}`);
          await wait(5);
          if (isDown) {
            throw new Error("Google is down");
          }
          const deleted = [...bin].filter(
            ([id, event]) =>
              id === eventId || event.recurringEventId === eventId
          );
          if (deleted.length === 0) {
            throw new ORPCError("GONE", { message: "It's gone" });
          }
          for (const [id, event] of deleted) {
            stored.set(id, event);
          }
          if (areAnswersLost) {
            throw new TypeError("Failed to fetch");
          }
          return null;
        },
        update: async (input: { changes: EventChanges; eventId: string }) => {
          calls.push(`update ${input.changes.summary}`);
          if (isDown) {
            await wait(5);
            throw new Error("Google is down");
          }
          // Of two sent together, the first lands last.
          await wait(calls.length === 2 ? 10 : 0);
          const event = stored.get(input.eventId);
          return event && save(event.id, withChanges(event, input.changes));
        },
      },
    },
  } as unknown as StateConfig["orpc"];
  const client = new QueryClient();
  await prepare?.(client);
  const store = createStore();
  store.set(timezoneAtom, "America/New_York");
  store.set(stateConfigAtom, {
    notifyError: (error, refused) => {
      told.push(error.message);
      failed = refused;
    },
    orpc,
    undoNotice: {
      hide: ({ message }) => {
        notice = notice === message ? null : notice;
      },
      show: ({ message }) => {
        notice = message;
      },
    },
  });
  await settle(() => {
    renderer = create(
      <Provider store={store}>
        <QueryClientProvider client={client}>
          <Harness />
        </QueryClientProvider>
      </Provider>
    );
  });
  return {
    /** Answers the oldest create still out. */
    answer: (answer: Answer) => settle(() => answers.shift()?.(answer)),
    bin,
    calls,
    client,
    failed: () => failed,
    notice: () => notice,
    save,
    setAnswersLost: (lost: boolean) => {
      areAnswersLost = lost;
    },
    setDown: (down: boolean) => {
      isDown = down;
    },
    store,
    told,
    undo: () => settle(() => store.set(undoLastAtom)),
  };
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Runs `action`, and lets everything it starts finish. */
async function settle(action: () => void) {
  // Effects, like a first read of the list, run as an `act` ends.
  await act(async () => action());
  await act(async () => {
    await wait(25);
  });
}

const make = () =>
  settle(() => mutations.createEvent.mutate({ ...calendar, event: lunch }));

const rename = (summary: string, optimistic?: boolean) =>
  settle(() =>
    mutations.updateEvent.mutate({
      ...calendar,
      changes: { summary },
      eventId: lunch.id,
      optimistic,
    })
  );

const moveHome = () =>
  settle(() =>
    moveEvent.mutate({
      ...calendar,
      destinationCalendarId: home.calendarId,
      eventId: lunch.id,
      scope: "this",
    })
  );

const remove = () =>
  settle(() =>
    mutations.deleteEvent.mutate({
      ...calendar,
      eventId: lunch.id,
      scope: "this",
    })
  );

afterEach(async () => {
  await act(() => renderer?.unmount());
});

test("changes to an event the server doesn't have yet show at once, and are sent in order once it does", async () => {
  const { answer, calls } = await render();
  await make();
  expect(titles).toEqual(["Lunch"]);
  await rename("Brunch");
  await rename("Dinner");
  expect(titles).toEqual(["Dinner"]);
  expect(calls).toEqual(["create Lunch"]);

  await answer("made");
  expect(calls).toEqual(["create Lunch", "update Brunch", "update Dinner"]);
  expect(shown).toEqual(["", "Lunch", "Brunch", "Dinner"]);
});

test("a list read while a change is being saved doesn't undo it", async () => {
  const { answer, client } = await render();
  await make();
  await settle(() => client.invalidateQueries());
  expect(titles).toEqual(["Lunch"]);
  await answer("made");
  expect(shown).toEqual(["", "Lunch"]);
});

test("an event deleted before the server has it stays gone", async () => {
  const { answer, calls } = await render();
  await make();
  await remove();
  expect(titles).toEqual([]);
  await answer("made");
  expect(calls).toEqual(["create Lunch", "delete"]);
  expect(titles).toEqual([]);
});

test("when the create fails, its changes aren't sent and only the create says so", async () => {
  const { answer, calls, told } = await render();
  await make();
  await rename("Brunch");
  await moveHome();
  await remove();
  await answer("refused");
  expect(calls).toEqual(["create Lunch"]);
  expect(told).toEqual(["Google is down"]);
  expect(titles).toEqual([]);

  // Its editor is still open, and saves again.
  await rename("Brunch", false);
  expect(calls).toEqual(["create Lunch", "create Lunch"]);
  await answer("made");
  expect(calls.at(-1)).toBe("update Brunch");
  expect(titles).toEqual(["Brunch"]);
});

test("a move to another calendar waits for the create", async () => {
  const { answer, calls } = await render();
  await make();
  await moveHome();
  expect(calls).toEqual(["create Lunch"]);
  await answer("made");
  expect(calls).toEqual(["create Lunch", "move"]);
  expect(titles).toEqual(["Lunch"]);
});

test("a save in one calendar doesn't hold back another's list", async () => {
  const { client, save } = await render();
  await make();
  save("dentist", { ...lunch, summary: "Dentist" }, home.calendarId);
  await settle(() => client.invalidateQueries());
  expect(titles).toEqual(["Lunch", "Dentist"]);
});

test("an event Google made whose answer was lost can be changed and deleted, and is sent again only once", async () => {
  const { answer, calls } = await render();
  await make();
  await answer("lost");
  // The list brought it back.
  expect(titles).toEqual(["Lunch"]);

  shown = [];
  await rename("Brunch");
  expect(titles).toEqual(["Brunch"]);
  expect(calls).toEqual(["create Lunch", "create Lunch"]);
  await answer("made");
  await remove();
  expect(calls.slice(2)).toEqual(["update Brunch", "delete"]);
  expect(shown).toEqual(["Brunch", ""]);
});

const at = (start: string, end: string) => ({
  end: { dateTime: `2026-11-09T${end}:00-05:00` },
  start: { dateTime: `2026-11-09T${start}:00-05:00` },
});
const drag = (times: Pick<Event, "end" | "start">) =>
  settle(() => {
    mutations.saveEventDrag({
      ...calendar,
      changes: times,
      eventId: lunch.id,
    });
  });

test("undo puts back a dragged event's times and nothing else", async () => {
  const { answer, client, notice, save, told, undo } = await render();
  await make();
  await answer("made");
  await drag(at("15:00", "15:30"));
  expect(notice()).toBe("Moved “Lunch” to Mon, Nov 9 at 3:00 PM");
  await drag(at("15:00", "16:00"));
  expect(notice()).toBe("Made “Lunch” 1h long");

  // Another device renames it, and Google sends the times back in UTC.
  save("lunch", {
    end: { dateTime: "2026-11-09T21:00:00Z" },
    start: { dateTime: "2026-11-09T20:00:00Z" },
    summary: "Brunch",
  });
  await settle(() => client.invalidateQueries());
  await undo();
  expect(notice()).toBe("Undone: Made “Lunch” 1h long");
  const times = at("15:00", "15:30");
  expect(events).toMatchObject([{ ...times, summary: "Brunch" }]);
  await undo();
  expect(events).toMatchObject([{ ...lunch, summary: "Brunch" }]);

  await drag(at("08:00", "08:30"));
  save("lunch", { ...at("17:00", "17:30"), summary: "Lunch" });
  await settle(() => client.invalidateQueries());
  await undo();
  expect(events).toMatchObject([at("17:00", "17:30")]);
  expect(told).toEqual(["“Brunch” has changed since, so it stays as it is."]);
});

const edit = (changes: EventChanges) =>
  settle(() => {
    mutations
      .saveEventEdits({
        ...calendar,
        changes,
        eventId: lunch.id,
        optimistic: false,
      })
      .catch(() => undefined);
  });

test("what an event's editor saved is undone without a notice before it, unless it moved the event", async () => {
  const { notice, undo } = await renderLunch();
  await edit({ location: "Café", summary: "Brunch", ...at("12:00", "14:00") });
  expect(events).toMatchObject([{ location: "Café", summary: "Brunch" }]);
  expect(notice()).toBeNull();
  await undo();
  expect(events).toMatchObject([{ ...lunch, location: undefined }]);
  expect(notice()).toBe("Undone: Edited “Brunch”");

  await edit({ summary: "Brunch", ...at("15:00", "16:00") });
  expect(notice()).toBe(
    "Edited “Brunch” and moved it to Mon, Nov 9 at 3:00 PM"
  );
});

const attendees = [{ email: "dana@example.com" }];

test("undo says once that a save with a repeat, a new calendar or guests stays, then takes back the one before", async () => {
  const { calls, client, notice, save, setDown, undo } = await renderLunch();
  await edit({ location: "Café" });
  await edit({ recurrence: ["RRULE:FREQ=DAILY"], summary: "Brunch" });
  setDown(true);
  await edit({ recurrence: ["RRULE:FREQ=WEEKLY"], summary: "Dinner" });
  setDown(false);
  await undo();
  expect(notice()).toBe("Saving “Brunch” can't be undone");
  await undo();
  expect(notice()).toBe("Undone: Edited “Lunch”");

  await moveHome();
  await undo();
  expect(notice()).toBe("Saving “Brunch” can't be undone");

  save("lunch", { ...lunch, attendees });
  await settle(() => client.invalidateQueries());
  await edit({ summary: "Supper" });
  const sent = calls.length;
  await undo();
  expect(notice()).toBe("Saving “Supper” can't be undone");
  expect(calls).toHaveLength(sent);
});

test("a save isn't undone once the event has guests", async () => {
  const { calls, client, save, told, undo } = await renderLunch();
  await edit({ summary: "Brunch" });
  save("lunch", { ...lunch, attendees, summary: "Brunch" });
  await settle(() => client.invalidateQueries());
  await undo();
  expect(calls).toEqual(["update Brunch"]);
  expect(told).toEqual(["“Brunch” has guests now, so it stays as it is."]);
});

test("an old copy in a closed search's list isn't what an undo goes by", async () => {
  const { answer, client, save, told, undo } = await render(async (cache) => {
    await cache.prefetchQuery({
      queryFn: () => [{ ...lunch, ...at("10:00", "10:30") }],
      queryKey: [
        ...getGoogleEventsByCalendarQueryKey(calendar),
        "search",
        "lunch",
      ],
    });
  });
  await make();
  await answer("made");
  await drag(at("15:00", "15:30"));
  await undo();
  expect(events).toMatchObject([lunch]);

  await drag(at("15:00", "15:30"));
  save("lunch", { ...at("17:00", "17:30"), summary: "Lunch" });
  await settle(() => client.invalidateQueries());
  await undo();
  expect(events).toMatchObject([at("17:00", "17:30")]);
  expect(told).toEqual(["“Lunch” has changed since, so it stays as it is."]);
});

test("undo deletes an added event, before the server has it too", async () => {
  const { answer, bin, notice, told, undo } = await render();
  await make();
  expect(notice()).toBeNull();
  await undo();
  expect(notice()).toBe("Undone: Added “Lunch”");
  expect(events).toEqual([]);
  await answer("made");
  expect(events).toEqual([]);
  expect([...bin.keys()]).toEqual(["lunch"]);
  expect(told).toEqual([]);
});

test("undo deletes an event added to a month that isn't loaded", async () => {
  const { answer, bin, undo } = await render();
  const later = {
    end: { dateTime: "2027-05-12T12:30:00-04:00" },
    start: { dateTime: "2027-05-12T12:00:00-04:00" },
  };
  await settle(() =>
    mutations.createEvent.mutate({ ...calendar, event: { ...lunch, ...later } })
  );
  await answer("made");
  await undo();
  expect([...bin.keys()]).toEqual(["lunch"]);
});

test("undo leaves an added event that has changed since or has guests", async () => {
  const { answer, client, notice, save, told, undo } = await render();
  await make();
  await answer("made");
  save("lunch", { ...lunch, summary: "Brunch" });
  await settle(() => client.invalidateQueries());
  await undo();
  expect(told).toEqual(["“Lunch” has changed since, so it stays as it is."]);

  const more = { attendees: [{ email: "ana@example.com" }] };
  await settle(() =>
    mutations.createEvent.mutate({
      ...calendar,
      event: { ...lunch, ...more, id: "dinner", summary: "Dinner" },
    })
  );
  await answer("made");
  await undo();
  expect(notice()).toBe("Adding “Dinner” can't be undone");
  expect(titles).toEqual(["Brunch", "Dinner"]);
});

test("undo takes back a drag made while an event was being added, and one before an add that's refused", async () => {
  const { answer, notice, undo } = await renderLunch();
  const addDinner = (id: string) =>
    settle(() =>
      mutations.createEvent.mutate({
        ...calendar,
        event: { ...lunch, id, summary: "Dinner" },
      })
    );
  await addDinner("dinner");
  await drag(at("15:00", "15:30"));
  await answer("made");
  await undo();
  expect(notice()).toBe("Undone: Moved “Lunch” to Mon, Nov 9 at 3:00 PM");

  await drag(at("08:00", "08:30"));
  await addDinner("supper");
  await answer("refused");
  await undo();
  expect(notice()).toBe("Undone: Moved “Lunch” to Mon, Nov 9 at 8:00 AM");
});

test("neither a drag nor its undo saved leaves nothing to undo", async () => {
  const { notice, setDown, store, told, undo } = await renderLunch();
  setDown(true);
  await act(async () => {
    mutations.saveEventDrag({
      ...calendar,
      changes: at("15:00", "15:30"),
      eventId: lunch.id,
    });
    await wait(0);
    store.set(undoLastAtom);
  });
  await settle(() => undefined);
  expect(notice()).toBe("Undone: Moved “Lunch” to Mon, Nov 9 at 3:00 PM");
  expect(events).toMatchObject([lunch]);
  await undo();
  expect(told).toEqual(["Google is down"]);
});

test("a drag that isn't saved can't be undone, and an undo that isn't can be tried again", async () => {
  const { answer, notice, setDown, told, undo } = await render();
  await make();
  await answer("made");
  setDown(true);
  await drag(at("15:00", "15:30"));
  expect(notice()).toBeNull();
  expect(events).toMatchObject([lunch]);

  setDown(false);
  await drag(at("08:00", "08:30"));
  setDown(true);
  await undo();
  expect(notice()).toBe(
    "Couldn't undo: Moved “Lunch” to Mon, Nov 9 at 8:00 AM"
  );
  // The move at 3 PM.
  expect(told).toEqual(["Google is down"]);
  expect(events).toMatchObject([at("08:00", "08:30")]);
  setDown(false);
  await undo();
  expect(events).toMatchObject([lunch]);
});

test("a refused drag names the event, and trying again sends it unless the event has changed since", async () => {
  const { calls, client, failed, notice, save, setDown, told } =
    await renderLunch();
  setDown(true);
  await drag(at("15:00", "15:30"));
  expect(failed()?.title).toBe("Couldn't save “Lunch”");
  expect(events).toMatchObject([lunch]);

  setDown(false);
  await settle(() => failed()?.tryAgain());
  expect(events).toMatchObject([at("15:00", "15:30")]);
  expect(notice()).toBe("Moved “Lunch” to Mon, Nov 9 at 3:00 PM");

  setDown(true);
  await drag(at("08:00", "08:30"));
  save("lunch", { ...lunch, ...at("17:00", "17:30") });
  await settle(() => client.invalidateQueries());
  const sent = calls.length;
  await settle(() => failed()?.tryAgain());
  expect(calls).toHaveLength(sent);
  expect(events).toMatchObject([at("17:00", "17:30")]);
  expect(told.at(-1)).toBe("“Lunch” has changed since, so it stays as it is.");
});

test("a refused delete names the event, and can be tried again", async () => {
  const { failed, notice, setDown } = await renderLunch();
  setDown(true);
  await settle(() => discard(lunch));
  expect(failed()?.title).toBe("Couldn't delete “Lunch”");
  expect(titles).toEqual(["Lunch"]);
  setDown(false);
  await settle(() => failed()?.tryAgain());
  expect(titles).toEqual([]);
  expect(notice()).toBe("Deleted “Lunch”");
});

const discard = (event: Event, scope: RecurrenceScope = "this") =>
  mutations
    .deleteEventWithUndo(event, { ...calendar, eventId: event.id, scope })
    .catch(() => undefined);

/** Lunch, which Google has, on the calendar. */
async function renderLunch() {
  const app = await render();
  app.save("lunch", lunch);
  await settle(() => app.client.invalidateQueries());
  shown = [];
  return app;
}

/** Deletes lunch, and undoes it before Google has answered. */
async function discardAndUndo({ store }: Awaited<ReturnType<typeof render>>) {
  await act(async () => {
    discard(lunch);
    await wait(0);
  });
  await settle(() => store.set(undoLastAtom));
}

test("an undone delete shows at once, and is sent after the delete", async () => {
  const app = await renderLunch();
  await discardAndUndo(app);
  expect(app.calls).toEqual(["delete", "restore lunch"]);
  expect(shown).toEqual(["", "Lunch"]);
  expect(app.notice()).toBe("Undone: Deleted “Lunch”");
  await rename("Brunch");
  expect(titles).toEqual(["Brunch"]);
});

test("an undo is sent after a failed delete too, and leaves the event where it is if it fails", async () => {
  const app = await renderLunch();
  app.setDown(true);
  await discardAndUndo(app);
  expect(app.calls).toEqual(["delete", "restore lunch"]);
  expect(shown).toEqual(["", "Lunch"]);
  expect(app.notice()).toBe("Couldn't undo: Deleted “Lunch”");
});

test("a delete of which only the answer is lost is undone, and can be until the undo is answered", async () => {
  const app = await renderLunch();
  app.setAnswersLost(true);
  await discardAndUndo(app);
  expect(app.calls).toEqual(["delete", "restore lunch"]);
  expect(shown).toEqual(["", "Lunch"]);
  expect(app.notice()).toBe("Couldn't undo: Deleted “Lunch”");

  app.setAnswersLost(false);
  await app.undo();
  expect(app.calls).toEqual(["delete", "restore lunch", "restore lunch"]);
  expect(titles).toEqual(["Lunch"]);
  expect(app.notice()).toBe("Undone: Deleted “Lunch”");
});

test("a deleted event that isn't brought back is off the calendar, and can be undone again until Google has thrown it away", async () => {
  const app = await renderLunch();
  await settle(() => discard(lunch));
  expect(app.notice()).toBe("Deleted “Lunch”");
  app.setDown(true);
  await app.undo();
  expect(shown).toEqual(["", "Lunch", ""]);
  expect(app.notice()).toBe("Couldn't undo: Deleted “Lunch”");

  app.setDown(false);
  app.bin.clear();
  await app.undo();
  expect(titles).toEqual([]);
  expect(app.notice()).toBe("Couldn't undo: Deleted “Lunch”");
  expect(app.told).toEqual([]);
  await app.undo();
  expect(app.calls.length).toBe(3);
});

test("an event whose create fails doesn't come back when its delete is undone", async () => {
  const app = await render();
  await make();
  await discardAndUndo(app);
  expect(titles).toEqual(["Lunch"]);
  await app.answer("refused");
  expect(app.calls).toEqual(["create Lunch"]);
  expect(titles).toEqual([]);
  expect(app.told).toEqual(["Google is down"]);
  expect(app.notice()).toBeNull();
});

test("a whole series goes and comes back at once, and one day of it alone", async () => {
  const day = (id: string): Event => ({
    ...lunch,
    id,
    recurringEventId: "series",
    summary: id,
  });
  const app = await render();
  for (const id of ["Mon", "Tue", "Wed"]) {
    app.save(id, day(id));
  }
  await settle(() => app.client.invalidateQueries());
  shown = [];
  await act(async () => {
    discard(day("Tue"), "all");
    await wait(0);
  });
  // Another of its days is changed before the series is back.
  await settle(() => {
    app.store.set(undoLastAtom);
    mutations.updateEvent.mutate({
      ...calendar,
      changes: { summary: "Thu" },
      eventId: "Wed",
    });
  });
  expect(shown).toEqual(["", "Mon,Tue,Thu"]);
  await settle(() => discard(day("Tue")));
  await app.undo();
  expect(titles.toSorted()).toEqual(["Mon", "Thu", "Tue"]);
  expect(app.calls).toEqual([
    "delete",
    "restore series",
    "update Thu",
    "delete",
    "restore Tue",
  ]);

  await settle(() => discard(day("Tue"), "following"));
  expect(app.notice()).toBe("Undone: Deleted “Tue”");
  await app.undo();
  expect(app.notice()).toBe("Deleting “Tue” can't be undone");
  expect(app.calls.length).toBe(6);
});
