import { expect, test } from "bun:test";
import { stateConfigAtom } from "@kompose/state/config";
import { googleEventsByDay } from "@kompose/state/day-items";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createStore, Provider } from "jotai";
import { renderToStaticMarkup } from "react-dom/server";
import { Temporal } from "temporal-polyfill";
import { orpc } from "@/utils/orpc";
import { AllDayRow } from "./all-day-row";

function itemsWith(event: {
  end: { date?: string; dateTime?: string };
  start: { date?: string; dateTime?: string };
  summary: string;
}) {
  return {
    ...googleEventsByDay(
      [{ accountId: "a", calendarId: "c", event: { id: "trip", ...event } }],
      [],
      "UTC"
    ),
    allDayTasks: new Map(),
    tasks: new Map(),
    workouts: new Map(),
  };
}

test("a bar with its editor open stays, with its event as it is now", () => {
  // Elsewhere it was renamed and got a time, two days on.
  const store = createStore();
  store.set(stateConfigAtom, { orpc });
  const html = renderToStaticMarkup(
    <Provider store={store}>
      <QueryClientProvider client={new QueryClient()}>
        <AllDayRow
          days={[Temporal.PlainDate.from("2026-12-15")]}
          isOpen={false}
          isOpening={false}
          items={itemsWith({
            end: { dateTime: "2026-12-17T16:00:00Z" },
            start: { dateTime: "2026-12-17T15:00:00Z" },
            summary: "Train to Boston",
          })}
          onOpen={() => undefined}
          pinned={itemsWith({
            end: { date: "2026-12-16" },
            start: { date: "2026-12-15" },
            summary: "Trip",
          })}
          timeZone="UTC"
        />
      </QueryClientProvider>
    </Provider>
  );
  expect(html).toContain("Train to Boston");
});
