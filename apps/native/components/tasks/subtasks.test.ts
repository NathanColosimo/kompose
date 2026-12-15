import { expect, test } from "bun:test";
import type { TaskSelectDecoded } from "@kompose/api/routers/task/contract";
import { Temporal } from "temporal-polyfill";
import {
  completedMessage,
  openSubtasksOf,
  subtasksDeletedWith,
} from "./subtasks";

const created = Temporal.Instant.from("2026-12-01T09:00:00Z");

function makeTask(overrides: Partial<TaskSelectDecoded>): TaskSelectDecoded {
  return {
    completedAt: null,
    createdAt: created,
    description: null,
    dueDate: null,
    durationMinutes: 30,
    id: "task",
    isException: false,
    links: [],
    parentTaskId: null,
    recurrence: null,
    seriesMasterId: null,
    startDate: null,
    startTime: null,
    status: "todo",
    subtaskPosition: 0,
    tags: [],
    title: "Task",
    updatedAt: created,
    userId: "user",
    ...overrides,
  };
}

const project = makeTask({ id: "project", title: "English project 4" });
const outline = makeTask({
  id: "outline",
  parentTaskId: "project",
  title: "Outline",
});
const call = makeTask({
  id: "call",
  parentTaskId: "project",
  title: "Call teacher",
});
const drafted = makeTask({
  id: "drafted",
  parentTaskId: "project",
  status: "done",
  title: "Draft",
});
const errand = makeTask({ id: "errand", title: "Errand" });
const tasks = [project, outline, call, drafted, errand];

test("finds the open subtasks of the tasks being finished", () => {
  expect(openSubtasksOf(tasks, [project])).toEqual(
    new Map([["project", [outline, call]]])
  );
  expect(openSubtasksOf(tasks, [errand]).size).toBe(0);
});

test("leaves out subtasks that are being finished with their parent", () => {
  // Selected together: Outline is finished either way, so only Call is asked about.
  expect(openSubtasksOf(tasks, [project, outline])).toEqual(
    new Map([["project", [call]]])
  );
  expect(openSubtasksOf(tasks, [project, outline, call]).size).toBe(0);
});

test("the Undo notice counts the subtasks a finish took with it", () => {
  expect(completedMessage([{ subtasks: [], task: errand }])).toBe(
    "Completed “Errand”"
  );
  expect(completedMessage([{ subtasks: [outline, call], task: project }])).toBe(
    "Completed “English project 4” and 2 subtasks"
  );
  expect(
    completedMessage([
      { subtasks: [outline], task: project },
      { subtasks: [], task: errand },
    ])
  ).toBe("Completed 2 tasks and 1 subtask");
  expect(
    completedMessage([
      { subtasks: [], task: project },
      { subtasks: [], task: errand },
    ])
  ).toBe("Completed 2 tasks");
});

test("a delete says how many subtasks go with it", () => {
  expect(subtasksDeletedWith(tasks, [project])).toBe(3);
  // Selected with its parent, a subtask is counted as a task, not as going with it.
  expect(subtasksDeletedWith(tasks, [project, outline, errand])).toBe(2);
  expect(subtasksDeletedWith(tasks, [errand])).toBe(0);
});
