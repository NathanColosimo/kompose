import { afterAll, afterEach, expect, test } from "bun:test";
import type { Event } from "@kompose/google-cal/schema";
import { ORPCError } from "@orpc/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createStore, Provider } from "jotai";
import type { ReactTestRenderer } from "react-test-renderer";
import { act, create } from "react-test-renderer";
import { timezoneAtom } from "./atoms/current-date";
import { undoLastAtom } from "./atoms/undo";
import type { StateConfig } from "./config";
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
  const calls: string[] = [];
  const told: string[] = [];
  let notice: string | null = null;
  let isDown = false;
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
        update: async (input: { event: Event; eventId: string }) => {
          calls.push(`update ${input.event.summary}`);
          if (isDown) {
            await wait(5);
            // The server has an answer for it, but not Google's.
            throw Object.assign(
              new ORPCError("BAD_GATEWAY", { message: "Google is down" }),
              { defined: true }
            );
          }
          // Of two sent together, the first lands last.
          await wait(calls.length === 2 ? 10 : 0);
          return save(input.eventId, input.event);
        },
      },
    },
  } as unknown as StateConfig["orpc"];
  const client = new QueryClient();
  await prepare?.(client);
  const store = createStore();
  store.set(timezoneAtom, "America/New_York");
  store.set(stateConfigAtom, {
    notifyError: (error) => told.push(error.message),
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
    calls,
    client,
    notice: () => notice,
    save,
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
      event: { ...lunch, ...times },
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
  expect(told).toEqual(["“Lunch” has changed since, so it stays as it is."]);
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

test("an undo that was saved, but whose answer was lost, isn't a change since", async () => {
  const { answer, client, notice, save, setDown, told, undo } = await render();
  await make();
  await answer("made");
  await drag(at("08:00", "08:30"));
  setDown(true);
  await undo();
  save("lunch", lunch);
  await settle(() => client.invalidateQueries());
  await undo();
  expect(notice()).toBe("Undone: Moved “Lunch” to Mon, Nov 9 at 8:00 AM");
  expect(told).toEqual([]);
});

test("Google may have a drag when no answer comes, so its undo can be pressed until it's saved", async () => {
  const { answer, notice, setDown, store, told, undo } = await render();
  await make();
  await answer("made");
  setDown(true);
  let failure: unknown = null;
  await act(async () => {
    mutations
      .saveEventDrag({
        ...calendar,
        event: { ...lunch, ...at("15:00", "15:30") },
        eventId: lunch.id,
      })
      .catch((error) => {
        failure = error;
      });
    await wait(0);
    store.set(undoLastAtom);
  });
  await settle(() => undefined);
  expect(told).toEqual([]);
  expect(failure).toBeNull();
  expect(notice()).toBe(
    "Couldn't undo: Moved “Lunch” to Mon, Nov 9 at 3:00 PM"
  );
  setDown(false);
  await undo();
  expect(events).toMatchObject([lunch]);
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

test("a drag of an event Google never made says nothing after the create has, undone or not", async () => {
  const { answer, notice, told, undo } = await render();
  await make();
  await drag(at("15:00", "15:30"));
  await answer("refused");
  expect(told).toEqual(["Google is down"]);
  expect(notice()).toBeNull();

  await make();
  await drag(at("15:00", "15:30"));
  await undo();
  await answer("refused");
  expect(told).toEqual(["Google is down", "Google is down"]);
  expect(notice()).toStartWith("Undone: ");
});
