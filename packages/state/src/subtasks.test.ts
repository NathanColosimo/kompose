import { describe, expect, test } from "bun:test";
import type { TaskSelectDecoded } from "@kompose/api/routers/task/contract";
import { isSubtaskInsideParent } from "@kompose/api/routers/task/subtasks";
import { Temporal } from "temporal-polyfill";
import {
  canHaveSubtasks,
  outsideParentMessage,
  parentLeftBy,
  subtaskProgressByParent,
  withOpenSubtasksDone,
  withoutTaskAndSubtasks,
  withSubtasksMovedInside,
} from "./subtasks";

// ICU puts thin spaces around the dash.
const BOTH_ENDS = /^Outside English project 4 \(Dec 10\s*–\s*20\)$/u;
const created = Temporal.Instant.from("2026-12-01T09:00:00Z");
const date = (day: number) =>
  Temporal.PlainDate.from({ day, month: 12, year: 2026 });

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

const project = makeTask({
  dueDate: date(20),
  id: "project",
  startDate: date(10),
  title: "English project 4",
});
const outline = makeTask({
  dueDate: date(12),
  id: "outline",
  parentTaskId: "project",
  startDate: date(11),
  title: "Outline",
});
const call = makeTask({
  durationMinutes: 120,
  id: "call",
  parentTaskId: "project",
  startDate: date(19),
  startTime: Temporal.PlainTime.from("23:00"),
  status: "done",
  title: "Call teacher",
});
const draft = makeTask({
  id: "draft",
  parentTaskId: "project",
  startDate: date(18),
  title: "Final draft",
});
const other = makeTask({ id: "other", title: "Groceries" });
const otherStep = makeTask({
  id: "other-step",
  parentTaskId: "other",
  startDate: date(1),
  title: "List",
});
const tasks = [project, outline, call, draft, other, otherStep];

test("progress counts each parent's subtasks, done out of all", () => {
  const progress = subtaskProgressByParent(tasks);
  expect(Object.fromEntries(progress)).toEqual({
    other: { done: 0, total: 1 },
    project: { done: 1, total: 3 },
  });
});

describe("parentLeftBy", () => {
  test("a subtask moved past its parent's due date leaves it", () => {
    expect(parentLeftBy(tasks, "draft", { startDate: date(21) })).toBe(project);
  });

  test("a subtask kept inside, inclusive of both ends, doesn't", () => {
    expect(parentLeftBy(tasks, "draft", { startDate: date(20) })).toBeNull();
    expect(parentLeftBy(tasks, "draft", { startDate: date(10) })).toBeNull();
  });

  test("a time change alone is checked against the end of the due day", () => {
    const late = {
      ...call,
      startDate: date(20),
      startTime: Temporal.PlainTime.from("21:00"),
    };
    const withLate = [project, late];
    // Two hours from 22:00 ends at midnight, which is allowed; from 23:00 it
    // runs past it.
    const at = (time: string) => ({ startTime: Temporal.PlainTime.from(time) });
    expect(parentLeftBy(withLate, "call", at("22:00"))).toBeNull();
    expect(parentLeftBy(withLate, "call", at("23:00"))).toBe(project);
  });

  test("a task that isn't a subtask, or whose parent isn't loaded, isn't refused", () => {
    expect(parentLeftBy(tasks, "project", { startDate: date(30) })).toBeNull();
    expect(
      parentLeftBy([outline], "outline", { startDate: date(30) })
    ).toBeNull();
  });
});

test("moving inside changes only that parent's subtasks outside its new dates", () => {
  const shrunk = { ...project, dueDate: date(18), startDate: date(15) };
  const moved = withSubtasksMovedInside(
    [shrunk, outline, call, draft, otherStep],
    shrunk
  );
  const byId = new Map(moved.map((task) => [task.id, task]));
  expect(byId.get("outline")?.startDate?.toString()).toBe("2026-12-15");
  // Keeps its time and length, a day earlier, so it ends by midnight.
  expect(byId.get("call")?.startDate?.toString()).toBe("2026-12-17");
  expect(byId.get("call")?.durationMinutes).toBe(120);
  expect(byId.get("draft")).toBe(draft);
  expect(byId.get("other-step")).toBe(otherStep);
  for (const task of moved.filter((t) => t.parentTaskId === "project")) {
    expect(isSubtaskInsideParent(task, shrunk)).toBe(true);
  }
});

test("finishing open subtasks leaves done ones and other parents' alone", () => {
  const now = Temporal.Instant.from("2026-12-13T12:00:00Z");
  const finished = withOpenSubtasksDone(tasks, "project", now);
  expect(
    finished.map((task) => [task.id, task.status, task.updatedAt === now])
  ).toEqual([
    ["project", "todo", false],
    ["outline", "done", true],
    ["call", "done", false],
    ["draft", "done", true],
    ["other", "todo", false],
    ["other-step", "todo", false],
  ]);
});

test("a deleted parent takes its subtasks with it", () => {
  expect(withoutTaskAndSubtasks(tasks, "project").map((t) => t.id)).toEqual([
    "other",
    "other-step",
  ]);
});

test("subtasks are one level deep and never repeat", () => {
  expect(canHaveSubtasks(project)).toBe(true);
  expect(canHaveSubtasks(outline)).toBe(false);
  expect(canHaveSubtasks(makeTask({ seriesMasterId: "task" }))).toBe(false);
});

test("the refusal names the parent and its dates", () => {
  expect(outsideParentMessage(project)).toMatch(BOTH_ENDS);
  expect(outsideParentMessage({ ...project, startDate: null })).toBe(
    "Outside English project 4 (until Dec 20)"
  );
});
