import { expect, test } from "bun:test";
import type { Task, UpdateTaskInput } from "@kompose/api/routers/task/contract";
import { taskFixture } from "@kompose/api/routers/task/task-fixture.test";
import { Temporal } from "temporal-polyfill";
import {
  outsideParent,
  questionBeforeUpdate,
  subtaskTotals,
  subtaskWhen,
} from "./subtasks";
import { hourBlock } from "./task-fixtures.test";

const day = (date: string) => Temporal.PlainDate.from(date);
const created = Temporal.Instant.from("2026-12-01T09:00:00Z");

const now = created.toZonedDateTimeISO("UTC");

function makeTask(overrides: Partial<Task>): Task {
  return taskFixture(now, {
    completedAt: null,
    id: "task",
    title: "Task",
    ...overrides,
  });
}

const project = makeTask({
  dueDate: day("2026-12-20"),
  durationMinutes: 60,
  id: "project",
  startDate: day("2026-12-10"),
  title: "English project 4",
});
const outline = makeTask({
  dueDate: day("2026-12-18"),
  id: "outline",
  parentTaskId: "project",
  startDate: day("2026-12-12"),
  status: "done",
  title: "Outline",
});
const call = makeTask({
  durationMinutes: 60,
  id: "call",
  parentTaskId: "project",
  startDate: day("2026-12-19"),
  title: "Call teacher",
});
const tasks = [project, outline, call];

test("dates outside the parent's name the parent and the ends it has", () => {
  const late = { blocks: [], dueDate: null, startDate: day("2026-12-21") };
  expect(outsideParent(call, project)).toBeNull();
  expect(outsideParent(late, project)).toBe(
    "Outside English project 4 range: start Dec 10 - due Dec 20"
  );
  expect(outsideParent(late, { ...project, startDate: null })).toBe(
    "Outside English project 4 range: due Dec 20"
  );
});

test("a task with blocks is held by its open ones, and holds its subtasks by its due date alone", () => {
  const worked = hourBlock("2026-12-08", true);
  expect(
    outsideParent(
      { ...call, blocks: [worked, hourBlock("2026-12-19", false)] },
      project
    )
  ).toBeNull();

  const split = {
    ...project,
    blocks: [hourBlock("2026-12-15", false)],
    startDate: day("2026-12-15"),
  };
  const late = { ...call, blocks: [worked, hourBlock("2026-12-21", false)] };
  expect(outsideParent(outline, split)).toBeNull();
  expect(outsideParent(late, split)).toBe(
    "Outside English project 4 range: due Dec 20"
  );
});

test("totals count the task and its subtasks, and the done ones", () => {
  expect(subtaskTotals(project, [outline, call])).toBe("30m of 2h 30m done");
});

test("subtask totals count worked blocks until the whole task is done", () => {
  const split = {
    ...call,
    blocks: [
      { ...hourBlock("2026-12-12", true), durationMinutes: 45 },
      hourBlock("2026-12-13", false),
    ],
  };
  expect(subtaskTotals(project, [split])).toBe("45m of 2h 45m done");
  expect(subtaskTotals(project, [{ ...split, status: "done" }])).toBe(
    "1h 45m of 2h 45m done"
  );
});

test("marking a task done asks about its open subtasks, once", () => {
  const update = {
    id: "project",
    scope: "this",
    task: { status: "done" },
  } as const;
  expect(questionBeforeUpdate(tasks, update)).toMatchObject({
    flag: "completeOpenSubtasks",
    title: "Also finish 1 open subtask?",
  });
  expect(
    questionBeforeUpdate(tasks, { ...update, completeOpenSubtasks: false })
  ).toBeNull();
  expect(questionBeforeUpdate(tasks, { ...update, id: "outline" })).toBeNull();
});

test("new dates that leave subtasks outside ask to move them, naming them", () => {
  const update = {
    id: "project",
    scope: "this",
    task: { dueDate: day("2026-12-15") },
  } as const;
  expect(questionBeforeUpdate(tasks, update)).toMatchObject({
    flag: "moveSubtasksInside",
    message: "The new dates leave these outside them: Outline, Call teacher.",
  });
  expect(
    questionBeforeUpdate(tasks, { ...update, moveSubtasksInside: true })
  ).toBeNull();
  expect(
    questionBeforeUpdate(tasks, {
      ...update,
      task: { dueDate: day("2026-12-19") },
    })
  ).toBeNull();
});

test("Cancel keeps the words of an editor, without what it refuses", () => {
  const words = { description: "Ask Sam", title: "School project" };
  const rest = (task: UpdateTaskInput["task"]) =>
    questionBeforeUpdate(tasks, { id: "project", scope: "this", task })?.rest;
  const dates = {
    dueDate: day("2026-12-15"),
    startDate: null,
    startTime: null,
  };
  expect(rest({ ...words, ...dates })).toEqual({
    id: "project",
    moveSubtasksInside: false,
    scope: "this",
    task: words,
  });
  const newTime = { startTime: Temporal.PlainTime.from("14:00") };
  const sameDay = { ...dates, startDate: project.startDate, ...newTime };
  expect(rest({ ...words, ...sameDay })?.task).toEqual({
    ...words,
    ...newTime,
  });
  // An `undefined` time would take the task's own away.
  expect(rest({ ...words, dueDate: day("2026-12-15") })?.task).toStrictEqual(
    words
  );
  expect(rest({ ...words, status: "done" })).toEqual({
    id: "project",
    scope: "this",
    task: words,
  });
  // A save sends only what was changed, so there may be no title.
  expect(rest({ description: "Ask Sam", ...dates })?.task).toEqual({
    description: "Ask Sam",
  });
  expect(rest({ ...dates, durationMinutes: 60 })?.task).toEqual({
    durationMinutes: 60,
  });
  expect(rest(dates)).toBeNull();
  expect(rest({ status: "done" })).toBeNull();
});

test("a subtask's day is short, also in the next year", () => {
  const when = (dates: Partial<Task>) =>
    subtaskWhen(makeTask(dates), day("2026-12-30"));
  expect(when({ startDate: day("2026-12-31") })).toBe("Tomorrow");
  expect(when({ startDate: day("2027-01-04") })).toBe("Mon");
  expect(when({ startDate: day("2027-01-11") })).toBe("Jan 11");
  expect(when({ dueDate: day("2027-01-04") })).toBe("Due Mon");
  // Both have passed: the one that matters.
  expect(
    when({ dueDate: day("2026-12-29"), startDate: day("2026-12-28") })
  ).toBe("Due yesterday");
  expect(when({})).toBeNull();
});
