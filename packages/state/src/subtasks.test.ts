import { describe, expect, test } from "bun:test";
import type { TaskSelectDecoded } from "@kompose/api/routers/task/contract";
import { Temporal } from "temporal-polyfill";
import {
  finishSubtasksQuestion,
  moveSubtasksQuestion,
  scheduleProblem,
  subtasksGoing,
  subtaskWhen,
} from "./subtasks";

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

describe("scheduleProblem", () => {
  test("a subtask kept inside, inclusive of both ends, doesn't", () => {
    expect(scheduleProblem(tasks, "draft", { startDate: date(20) })).toBeNull();
    expect(scheduleProblem(tasks, "draft", { startDate: date(10) })).toBeNull();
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
    expect(scheduleProblem(withLate, "call", at("22:00"))).toBeNull();
    expect(scheduleProblem(withLate, "call", at("23:00"))).toBe(
      "Outside English project 4 (Dec 10 – Dec 20)"
    );
  });

  test("a subtask whose parent isn't loaded isn't refused", () => {
    expect(
      scheduleProblem([outline], "outline", { startDate: date(30) })
    ).toBeNull();
  });

  test("a parent can't start after its due date while it has dated subtasks", () => {
    const late = { dueDate: date(9), startDate: date(30) };
    expect(scheduleProblem(tasks, "project", late)).toBe(
      "A task with dated subtasks can't start after its due date."
    );
    const undated = makeTask({ id: "undated", parentTaskId: "other" });
    expect(scheduleProblem([other, undated], "other", late)).toBeNull();
  });
});

test("the refusal names the parent and its dates, without formatRange, which Hermes lacks", () => {
  const { formatRange } = Intl.DateTimeFormat.prototype;
  Reflect.deleteProperty(Intl.DateTimeFormat.prototype, "formatRange");
  const later = { startDate: date(30) };
  try {
    expect(scheduleProblem(tasks, "draft", later)).toBe(
      "Outside English project 4 (Dec 10 – Dec 20)"
    );
    const openStart = { ...project, startDate: null };
    expect(scheduleProblem([openStart, draft], "draft", later)).toBe(
      "Outside English project 4 (until Dec 20)"
    );
  } finally {
    Intl.DateTimeFormat.prototype.formatRange = formatRange;
  }
});

test("the questions and the delete warning count and name the subtasks", () => {
  expect(finishSubtasksQuestion(1)).toEqual({
    message:
      "Otherwise only this task is marked done, and its subtask stays open.",
    title: "Also finish 1 open subtask?",
  });
  expect(finishSubtasksQuestion(3).message).toBe(
    "Otherwise only this task is marked done, and its subtasks stay open."
  );
  expect(moveSubtasksQuestion([outline, call])).toEqual({
    message:
      "The new dates leave Outline and Call teacher outside them. Moving keeps each one's time and length where it can.",
    move: "Move subtasks",
    title: "Move 2 subtasks inside?",
  });
  expect(
    moveSubtasksQuestion([outline, call, draft, { title: "" }]).message
  ).toContain("Outline, Call teacher and 2 more outside");
  expect(moveSubtasksQuestion([{ title: "" }]).title).toBe(
    "Move 1 subtask inside?"
  );
  expect(subtasksGoing(0)).toBe("");
  expect(subtasksGoing(1)).toBe("Its subtask goes with it. ");
  expect(subtasksGoing(3)).toBe("Its 3 subtasks go with it. ");
});

test("a subtask's row says when it's planned, most exact first", () => {
  const today = date(13);
  const when = (task: Partial<TaskSelectDecoded>) =>
    subtaskWhen(makeTask(task), today, "America/New_York");
  expect(
    when({
      dueDate: date(20),
      startDate: date(13),
      startTime: Temporal.PlainTime.from("09:00"),
    })
  ).toBe("Today 9:00 AM");
  expect(when({ dueDate: date(20), startDate: date(12) })).toBe("Dec 12");
  expect(when({ dueDate: date(14) })).toBe("Due Dec 14");
  expect(when({})).toBeNull();
});
