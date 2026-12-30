import { expect, test } from "bun:test";
import type { Task } from "@kompose/api/routers/task/contract";
import { stateConfigAtom } from "@kompose/state/config";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createStore, Provider } from "jotai";
import { renderToStaticMarkup } from "react-dom/server";
import { Temporal } from "temporal-polyfill";
import { orpc } from "@/utils/orpc";
import { sectionsWithPins } from "./sidebar-left";
import { TaskItem } from "./task-item";

const now = Temporal.Now.instant();
const block = {
  id: "block",
  startDate: Temporal.PlainDate.from("2020-01-01"),
  startTime: Temporal.PlainTime.from("09:00"),
  durationMinutes: 60,
  done: false,
};
const task: Task = {
  blocks: [],
  checklist: [],
  durationMinutes: block.durationMinutes,
  startDate: block.startDate,
  startTime: block.startTime,
  id: "task",
  completedAt: null,
  createdAt: now,
  description: null,
  dueDate: null,
  isException: false,
  links: [],
  originalDate: null,
  parentTaskId: null,
  recurrence: null,
  seriesMasterId: null,
  status: "todo",
  subtaskPosition: 0,
  tags: [],
  title: "Paper",
  updatedAt: now,
  userId: "user",
};

function renderRow(changes: Partial<Task>) {
  const store = createStore();
  store.set(stateConfigAtom, { orpc });
  return renderToStaticMarkup(
    <Provider store={store}>
      <QueryClientProvider client={new QueryClient()}>
        <TaskItem task={{ ...task, ...changes }} />
      </QueryClientProvider>
    </Provider>
  );
}

test("a sidebar row asks whether a block that has ended was worked", () => {
  const row = renderRow({ blocks: [block] });
  expect(row).toContain("Worked Jan 1?");
  expect(row).not.toContain("1h");
});

test("a row leaves out a new task's length, and shows any other", () => {
  expect(renderRow({ durationMinutes: 30 })).not.toContain("30m");
  expect(renderRow({ durationMinutes: 45 })).toContain("45m");
  const worked = { ...block, done: true };
  const tomorrow = {
    ...block,
    id: "tomorrow",
    startDate: Temporal.Now.plainDateISO().add({ days: 1 }),
  };
  expect(renderRow({ blocks: [worked, tomorrow] })).toContain(
    "1h of 2h worked"
  );
});

const other = { ...task, id: "other" };
const pin = { id: task.id, index: 0, label: "Overdue", section: 0 };

test("a pinned row stays in a list its task has left", () => {
  const sections = [{ label: "Planned", tasks: [other] }];
  expect(sectionsWithPins(sections, [pin], [task])).toEqual([
    { label: "Overdue", tasks: [task] },
    ...sections,
  ]);
  // Its task was deleted.
  expect(sectionsWithPins(sections, [pin], [])).toEqual(sections);
});

test("a pinned row far from today stays, though the task list doesn't have it", () => {
  const sections = [{ label: "Overdue", tasks: [task, other] }];
  expect(sectionsWithPins(sections, [pin], [])).toEqual(sections);
});

test("pinned rows keep their places when their tasks move to another section", () => {
  const second = { ...task, id: "second" };
  expect(
    sectionsWithPins(
      [
        { label: "Overdue", tasks: [other] },
        { label: "Planned", tasks: [task, second] },
      ],
      // Its question was pressed first, and its editor is open too.
      [{ ...pin, id: "second", index: 1 }, pin, pin],
      [task, second]
    )
  ).toEqual([{ label: "Overdue", tasks: [task, second, other] }]);
});
