import { afterAll, afterEach, expect, setSystemTime, test } from "bun:test";
import type { Event } from "@kompose/google-cal/schema";
import { ORPCError } from "@orpc/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createStore, Provider } from "jotai";
import type { ReactTestRenderer } from "react-test-renderer";
import { act, create } from "react-test-renderer";
import type { StateConfig } from "./config";
import { stateConfigAtom } from "./config";
import type { CreateGoogleEventVariables } from "./hooks/use-google-event-mutations";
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
/** How many calls the server is working on, but for creates. */
let working = 0;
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
        create: async (input: { calendarId: string; event: Event }) => {
          const { calendarId, event } = input;
          calls.push(`create ${event.summary}`);
          const { promise, resolve } = Promise.withResolvers<Answer>();
          answers.push(resolve);
          const answer = await promise;
          if (answer !== "refused") {
            save(
              event.id,
              event,
              stored.get(event.id)?.calendarId ?? calendarId
            );
          }
          if (answer === "lost") {
            throw new TypeError("Failed to fetch");
          }
          if (answer === "refused") {
            throw new ORPCError("BAD_GATEWAY", { message: "Google is down" });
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
          await work(0);
          return listed;
        },
        move: (input: { destinationCalendarId: string; eventId: string }) => {
          calls.push("move");
          const event = stored.get(input.eventId);
          return Promise.resolve(
            event && save(event.id, event, input.destinationCalendarId)
          );
        },
        update: async (input: { event: Event; eventId: string }) => {
          calls.push(`update ${input.event.summary}`);
          // Of two sent together, the first lands last.
          await work(calls.length === 2 ? 10 : 0);
          return save(input.eventId, input.event);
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
  /** Answers the oldest create still out. */
  const answer = (given: Answer) => settle(() => answers.shift()?.(given));
  return {
    answer,
    calls,
    client,
    /** Loses the answer to an add, and to the second try. */
    lose: async () => {
      await answer("lost");
      await answer("lost");
    },
    save,
    told,
  };
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function work(ms: number) {
  working += 1;
  await wait(ms);
  working -= 1;
}

async function serverIsDone() {
  await wait(1);
  if (working > 0) {
    await serverIsDone();
  }
  // The queries tell React in a timer of their own.
  await wait(1);
}

/** Runs `action`, and lets everything it starts finish. */
async function settle(action: () => void) {
  // Effects, like a first read of the list, run as an `act` ends.
  await act(async () => action());
  await act(serverIsDone);
}

const make = (variables?: Partial<CreateGoogleEventVariables>) =>
  settle(() =>
    mutations.createEvent.mutate({ ...calendar, event: lunch, ...variables })
  );

/** Makes "Lunch" on a phone, which says each failure with what adds it again. */
async function makeAsking() {
  const asked: CreateGoogleEventVariables[] = [];
  await make({ onFail: (_error, newest) => asked.push(newest) });
  return asked;
}

const rename = (summary: string, optimistic?: boolean) =>
  settle(() =>
    mutations.updateEvent.mutate({
      ...calendar,
      event: { ...lunch, summary },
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

test("an add that fails says so once, with what was changed since, and adding it again sends it all", async () => {
  const { answer, calls, told } = await render();
  const asked = await makeAsking();
  await rename("Brunch");
  await moveHome();
  await answer("refused");
  expect(asked).toMatchObject([
    { calendarId: home.calendarId, event: { id: "lunch", summary: "Brunch" } },
  ]);
  expect(titles).toEqual([]);

  const [newest] = asked;
  await make(newest);
  expect(titles).toEqual(["Brunch"]);
  // Changed while it's sent again: still one add, and one failure.
  await rename("Dinner");
  await answer("refused");
  expect(calls).toEqual(["create Lunch", "create Brunch"]);
  expect(asked).toHaveLength(2);
  await make(asked[1]);
  await answer("made");
  expect(calls.slice(2)).toEqual(["create Dinner"]);
  expect(titles).toEqual(["Dinner"]);
  expect(told).toEqual([]);
});

test("an event deleted before its add failed is no news, and is deleted if Google made it after all", async () => {
  const { calls, lose, told } = await render();
  const asked = await makeAsking();
  await rename("Brunch");
  await remove();
  await lose();
  expect(calls).toEqual(["create Lunch", "create Lunch", "delete"]);
  expect(titles).toEqual([]);
  expect([...asked, ...told]).toEqual([]);
});

test("an editor still open on an event that couldn't be added adds it first", async () => {
  const { answer, calls } = await render();
  await make();
  await answer("refused");
  await rename("Brunch", false);
  await answer("made");
  expect(calls).toEqual(["create Lunch", "create Lunch", "update Brunch"]);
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

test("an add whose answer was lost is sent again, and the event stays", async () => {
  const { answer, calls, told } = await render();
  const asked = await makeAsking();
  await answer("lost");
  await answer("made");
  expect(calls).toEqual(["create Lunch", "create Lunch"]);
  expect(shown).toEqual(["", "Lunch"]);
  expect([...asked, ...told]).toEqual([]);
});

test("an add that lost its answer long ago isn't sent again", async () => {
  const { answer, calls } = await render();
  const asked = await makeAsking();
  // The app was in the background meanwhile.
  setSystemTime(Date.now() + 3_600_000);
  await answer("lost");
  setSystemTime();
  expect(calls).toEqual(["create Lunch"]);
  expect(asked).toHaveLength(1);
});

test("an event Google made whose answer was lost is one event, however it's changed", async () => {
  const { calls, lose } = await render();
  const asked = await makeAsking();
  await rename("Brunch");
  await lose();
  // The list brought it back.
  expect(titles).toEqual(["Lunch"]);

  await make(asked[0]);
  await lose();
  expect(titles).toEqual(["Brunch"]);
  shown = [];
  await rename("Dinner");
  await remove();
  expect(calls.slice(3)).toEqual(["create Brunch", "update Dinner", "delete"]);
  expect(shown).toEqual(["Dinner", ""]);
});

test("an event whose answer was lost isn't added again once it's in another calendar", async () => {
  const { calls, lose } = await render();
  await make();
  await lose();
  await moveHome();
  await settle(() =>
    mutations.updateEvent.mutate({
      ...home,
      event: { ...lunch, summary: "Brunch" },
      eventId: lunch.id,
    })
  );
  expect(calls.slice(2)).toEqual(["move", "update Brunch"]);
});
