import { expect, test } from "bun:test";
import type { TaskSelectDecoded } from "@kompose/api/routers/task/contract";
import { Temporal } from "temporal-polyfill";
import {
  completedMessage,
  completionsFor,
  finishSubtasksQuestion,
  moveSubtasksQuestion,
  openSubtasksOf,
  subtasksDeletedWith,
  subtasksGoing,
  subtaskWhen,
} from "./subtasks";

const created = Temporal.Instant.from("2026-12-01T09:00:00Z");

function makeTask(overrides: Partial<TaskSelectDecoded>): TaskSelectDecoded {
  return {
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

test("sends the answer only for parents that were asked about", () => {
  const open = openSubtasksOf(tasks, [project, errand]);
  expect(completionsFor([project, errand], open, true)).toEqual([
    { completeOpenSubtasks: true, subtasks: [outline, call], task: project },
    { subtasks: [], task: errand },
  ]);
  // "No, just this task": the flag is sent, and Undo has no subtasks to reopen.
  expect(completionsFor([project], open, false)).toEqual([
    { completeOpenSubtasks: false, subtasks: [], task: project },
  ]);
  expect(completionsFor([errand], new Map(), null)).toEqual([
    { subtasks: [], task: errand },
  ]);
});

test("the Undo notice counts the subtasks a finish took with it", () => {
  const open = openSubtasksOf(tasks, [project, errand]);
  expect(completedMessage(completionsFor([errand], open, null))).toBe(
    "Completed “Errand”"
  );
  expect(completedMessage(completionsFor([project], open, true))).toBe(
    "Completed “English project 4” and 2 subtasks"
  );
  expect(completedMessage(completionsFor([project, errand], open, true))).toBe(
    "Completed 2 tasks and 2 subtasks"
  );
  expect(completedMessage(completionsFor([project, errand], open, false))).toBe(
    "Completed 2 tasks"
  );
});

test("asks in the web's words", () => {
  expect(finishSubtasksQuestion({ openCount: 1, taskCount: 1 })).toEqual({
    message:
      "Otherwise only this task is marked done, and its subtask stays open.",
    title: "Also finish 1 open subtask?",
  });
  expect(finishSubtasksQuestion({ openCount: 3, taskCount: 2 }).message).toBe(
    "Otherwise only the selected tasks are marked done, and their subtasks stay open."
  );
  expect(moveSubtasksQuestion([outline, call])).toEqual({
    message:
      "The new dates leave Outline and Call teacher outside them. Moving keeps each one's time and length where it can.",
    move: "Move subtasks",
    title: "Move 2 subtasks inside?",
  });
  expect(
    moveSubtasksQuestion([outline, call, drafted, { title: "" }]).message
  ).toContain("Outline, Call teacher and 2 more outside");
  expect(moveSubtasksQuestion([{ title: "" }]).title).toBe(
    "Move 1 subtask inside?"
  );
});

test("a delete says how many subtasks go with it", () => {
  expect(subtasksDeletedWith(tasks, [project])).toBe(3);
  // Selected with its parent, a subtask is counted as a task, not as going with it.
  expect(subtasksDeletedWith(tasks, [project, outline, errand])).toBe(2);
  expect(subtasksDeletedWith(tasks, [errand])).toBe(0);
  expect(subtasksGoing(0)).toBe("");
  expect(subtasksGoing(1)).toBe("Its subtask goes with it. ");
  expect(subtasksGoing(3)).toBe("Its 3 subtasks go with it. ");
  expect(subtasksGoing(3, 2)).toBe("Their 3 subtasks go with them. ");
});

test("a subtask's row says when it's planned, most exact first", () => {
  const today = Temporal.PlainDate.from("2026-12-13");
  const zone = "America/New_York";
  const day = (date: string) => Temporal.PlainDate.from(date);
  expect(
    subtaskWhen(
      {
        dueDate: day("2026-12-20"),
        startDate: day("2026-12-13"),
        startTime: Temporal.PlainTime.from("09:00"),
      },
      today,
      zone
    )
  ).toBe("Today 9:00 AM");
  expect(
    subtaskWhen(
      {
        dueDate: day("2026-12-20"),
        startDate: day("2026-12-12"),
        startTime: null,
      },
      today,
      zone
    )
  ).toBe("Dec 12");
  expect(
    subtaskWhen(
      { dueDate: day("2026-12-14"), startDate: null, startTime: null },
      today,
      zone
    )
  ).toBe("Due Dec 14");
  expect(
    subtaskWhen(
      { dueDate: null, startDate: null, startTime: null },
      today,
      zone
    )
  ).toBeNull();
});
