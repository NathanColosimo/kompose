import { expect, test } from "bun:test";
import type { Task } from "@kompose/api/routers/task/contract";
import { stateConfigAtom } from "@kompose/state/config";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createStore, Provider } from "jotai";
import { renderToStaticMarkup } from "react-dom/server";
import { Temporal } from "temporal-polyfill";
import { orpc } from "@/utils/orpc";
import { sectionsWithEditor } from "./sidebar-left";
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

test("a sidebar row asks whether a block that has ended was worked", () => {
  const store = createStore();
  store.set(stateConfigAtom, { orpc });
  const row = renderToStaticMarkup(
    <Provider store={store}>
      <QueryClientProvider client={new QueryClient()}>
        <TaskItem task={{ ...task, blocks: [block] }} />
      </QueryClientProvider>
    </Provider>
  );
  expect(row).toContain("Worked Jan 1?");
});

test("Today keeps a task rescheduled for tomorrow through editor dismissal", () => {
  const tomorrow = {
    ...task,
    startDate: Temporal.Now.plainDateISO().add({ days: 1 }),
  };
  const editing = { id: task.id, index: 0, label: "Overdue", section: 0 };
  const sections = [{ label: "To do", tasks: [{ ...task, id: "other" }] }];
  expect(sectionsWithEditor(sections, editing, tomorrow)).toEqual([
    { label: "Overdue", tasks: [tomorrow] },
    ...sections,
  ]);
  expect(sectionsWithEditor(sections)).toEqual(sections);
});
