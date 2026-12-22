import { afterAll, afterEach, expect, test } from "bun:test";
import type { Event } from "@kompose/google-cal/schema";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createStore, Provider } from "jotai";
import type { ReactTestRenderer } from "react-test-renderer";
import { act, create } from "react-test-renderer";
import type { StateConfig } from "./config";
import { stateConfigAtom } from "./config";
import { useGoogleEventMutations } from "./hooks/use-google-event-mutations";
import { useGoogleEvents } from "./hooks/use-google-events";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
afterAll(() => {
  Reflect.deleteProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT");
});

const calendar = { accountId: "acct", calendarId: "work" };
const visibleCalendars = [calendar];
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
let titles: (string | undefined)[];
/** The titles of each render, without repeats. */
let shown: string[];

function Harness() {
  mutations = useGoogleEventMutations();
  titles = useGoogleEvents({ visibleCalendars, windows }).events.map(
    ({ event }) => event.summary
  );
  if (shown.at(-1) !== titles.join()) {
    shown.push(titles.join());
  }
  return null;
}

/** The calendar on a server that answers a create only when told to. */
async function render() {
  shown = [];
  const stored = new Map<string, Event>();
  const calls: string[] = [];
  const told: string[] = [];
  const answers: ((made: boolean) => void)[] = [];
  const save = (id: string, event: Omit<Event, "id">) => {
    stored.set(id, { ...event, id });
    return stored.get(id);
  };
  const orpc = {
    googleCal: {
      events: {
        create: async ({ event }: { event: Event }) => {
          calls.push(`create ${event.summary}`);
          const { promise, resolve } = Promise.withResolvers<boolean>();
          answers.push(resolve);
          if (!(await promise)) {
            throw new Error("Google is down");
          }
          return save(event.id, event);
        },
        delete: ({ eventId }: { eventId: string }) => {
          calls.push("delete");
          stored.delete(eventId);
          return Promise.resolve(null);
        },
        list: async () => {
          const listed = [...stored.values()];
          await wait(0);
          return listed;
        },
        update: async (input: { event: Event; eventId: string }) => {
          calls.push(`update ${input.event.summary}`);
          // Of two sent together, the first lands last.
          await wait(calls.length === 2 ? 10 : 0);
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
  return {
    /** Answers the oldest create still out. */
    answer: (made: boolean) => settle(() => answers.shift()?.(made)),
    calls,
    client,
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
      event: { ...lunch, summary },
      eventId: lunch.id,
      optimistic,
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

  await answer(true);
  expect(calls).toEqual(["create Lunch", "update Brunch", "update Dinner"]);
  expect(shown).toEqual(["", "Lunch", "Brunch", "Dinner"]);
});

test("a list read while a change is being saved doesn't undo it", async () => {
  const { answer, client } = await render();
  await make();
  await settle(() => client.invalidateQueries());
  expect(titles).toEqual(["Lunch"]);
  await answer(true);
  expect(shown).toEqual(["", "Lunch"]);
});

test("an event deleted before the server has it stays gone", async () => {
  const { answer, calls } = await render();
  await make();
  await remove();
  expect(titles).toEqual([]);
  await answer(true);
  expect(calls).toEqual(["create Lunch", "delete"]);
  expect(titles).toEqual([]);
});

test("when the create fails, a change isn't sent and only the create says so", async () => {
  const { answer, calls, told } = await render();
  await make();
  await rename("Brunch");
  await answer(false);
  expect(calls).toEqual(["create Lunch"]);
  expect(told).toEqual(["Google is down"]);
  expect(titles).toEqual([]);

  // Its editor is still open, and saves again.
  await rename("Brunch", false);
  expect(calls).toEqual(["create Lunch", "create Lunch"]);
  await answer(true);
  expect(calls.at(-1)).toBe("update Brunch");
  expect(titles).toEqual(["Brunch"]);
});

test("when the create fails, a delete is done", async () => {
  const { answer, calls, told } = await render();
  await make();
  await remove();
  await answer(false);
  await remove();
  expect(calls).toEqual(["create Lunch"]);
  expect(told).toEqual(["Google is down"]);
  expect(titles).toEqual([]);
});
