import { afterAll, expect, test } from "bun:test";
import type { Task } from "@kompose/api/routers/task/contract";
import type { ReactTestRenderer } from "react-test-renderer";
import { act, create } from "react-test-renderer";
import { Temporal } from "temporal-polyfill";
import type { ItemsByDay } from "../day-items";
import { dayItemsInOrder, tasksByDay } from "../day-items";
import { useSteadyItems } from "./use-steady-items";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
afterAll(() => {
  Reflect.deleteProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT");
});

const monday = "2026-11-09";
const tuesday = "2026-11-10";

function itemsOf(
  ...tasks: [title: string, day: string, time: string, minutes?: number][]
) {
  const { allDay, timed } = tasksByDay(
    tasks.map(
      ([title, day, time, durationMinutes = 30]) =>
        ({
          durationMinutes,
          id: title.toLowerCase().slice(0, 4),
          startDate: Temporal.PlainDate.from(day),
          startTime: Temporal.PlainTime.from(time),
          status: "todo",
          title,
        }) as Task
    ),
    "UTC"
  );
  const none = new Map();
  const items: ItemsByDay = {
    allDay: none,
    allDayTasks: allDay,
    tasks: timed,
    timed: none,
    workouts: none,
  };
  return items;
}

let list: ReturnType<typeof useSteadyItems> | undefined;
function List({ items }: { items: ItemsByDay }) {
  list = useSteadyItems(items);
  return null;
}

test("while an editor is open, a row stays in its place and shows its item as it is now", async () => {
  let renderer: ReactTestRenderer | undefined;
  await act(() => {
    renderer = create(
      <List
        items={itemsOf(["Lunch", monday, "12:00"], ["Walk", monday, "13:00"])}
      />
    );
  });
  const rows = () =>
    list &&
    dayItemsInOrder(monday, list.placed).map((row) => {
      const now = list?.latest(row, monday);
      return now?.type === "task" && now.item.task.title;
    });

  let close: (() => void) | undefined;
  await act(() => {
    close = list?.pin();
  });
  // Another device renames Lunch and moves it to Tuesday, and adds Call.
  await act(() =>
    renderer?.update(
      <List
        items={itemsOf(
          ["Lunch with Ana", tuesday, "12:00"],
          ["Walk", monday, "13:00"],
          ["Call", monday, "09:00"]
        )}
      />
    )
  );
  expect(rows()).toEqual(["Lunch with Ana", "Walk"]);
  await act(() => close?.());
  expect(rows()).toEqual(["Call", "Walk"]);
  await act(() => renderer?.unmount());
});

test("an item over midnight that moved shows when it starts", async () => {
  let renderer: ReactTestRenderer | undefined;
  await act(() => {
    renderer = create(<List items={itemsOf(["Lunch", monday, "12:00"])} />);
  });
  await act(() => {
    list?.pin();
  });
  await act(() =>
    renderer?.update(<List items={itemsOf(["Lunch", tuesday, "23:00", 120])} />)
  );
  const [lunch] = list ? dayItemsInOrder(monday, list.placed) : [];
  const now = lunch && list?.latest(lunch, monday);
  expect(now?.type === "task" && now.item.segmentStart.hour).toBe(23);
  await act(() => renderer?.unmount());
});
