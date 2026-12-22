import { afterAll, afterEach, expect, test } from "bun:test";
import { withChanges } from "@kompose/google-cal/event-changes";
import type { Event, EventChanges } from "@kompose/google-cal/schema";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createStore, Provider } from "jotai";
import type { ReactTestRenderer } from "react-test-renderer";
import { act, create } from "react-test-renderer";
import type { StateConfig } from "./config";
import { stateConfigAtom } from "./config";
import { isTimeSavedHere } from "./google-event-writes";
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
let titles: (string | undefined)[];
/** The titles of each render, without repeats. */
let shown: string[];

function Harness() {
  mutations = useGoogleEventMutations();
  moveEvent = useMoveGoogleEventMutation();
  titles = useGoogleEvents({ visibleCalendars, windows }).events.map(
    ({ event }) => event.summary
  );
  if (shown.at(-1) !== titles.join()) {
    shown.push(titles.join());
  }
  return null;
}

/** How a create ends. "lost": Google made it, and the app never heard. */
type Answer = "made" | "lost" | "refused";

/** The calendars on a server that answers a create only when told to. */
async function render() {
  shown = [];
  const stored = new Map<string, Event & { calendarId: string }>();
  const calls: string[] = [];
  const told: string[] = [];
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
        delete: ({ eventId }: { eventId: string }) => {
          calls.push("delete");
          stored.delete(eventId);
          return Promise.resolve(null);
        },
        list: async ({ calendarId }: { calendarId: string }) => {
          const listed = [...stored.values()].filter(
            (event) => event.calendarId === calendarId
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
        update: async (input: { changes: EventChanges; eventId: string }) => {
          calls.push(`update ${input.changes.summary}`);
          // Of two sent together, the first lands last.
          await wait(calls.length === 2 ? 10 : 0);
          const event = stored.get(input.eventId);
          return event && save(event.id, withChanges(event, input.changes));
        },
      },
    },
  } as unknown as StateConfig["orpc"];
  const client = new QueryClient();
  const store = createStore();
  store.set(stateConfigAtom, {
    notifyError: (error) => told.push(error.message),
    orpc,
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
    calls,
    client,
    save,
    told,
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

test("a time the event was given here is told from one given elsewhere", async () => {
  const { client, save } = await render();
  save(lunch.id, lunch);
  const end = { dateTime: "2026-11-09T14:30:00-05:00" };
  const start = { dateTime: "2026-11-09T14:00:00-05:00" };
  await settle(() =>
    mutations.updateEvent.mutate({
      ...calendar,
      changes: { end, start },
      eventId: lunch.id,
    })
  );

  // As Google writes it.
  const dragged = {
    ...lunch,
    end,
    start: { dateTime: "2026-11-09T19:00:00Z" },
  };
  expect(isTimeSavedHere(client, dragged)).toBe(true);
  expect(isTimeSavedHere(client, lunch)).toBe(false);
  expect(isTimeSavedHere(client, { ...dragged, id: "dinner" })).toBe(false);
});
