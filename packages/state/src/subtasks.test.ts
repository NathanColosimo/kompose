import { describe, expect, test } from "bun:test";
import type { TaskSelectDecoded } from "@kompose/api/routers/task/contract";
import { Temporal } from "temporal-polyfill";
import {
  finishSubtasksQuestion,
  moveSubtasksQuestion,
  newSubtaskStartDate,
  outsideParent,
  scheduleProblem,
  subtasksGoing,
  subtasksOf,
  subtaskTotals,
  subtaskWhen,
} from "./subtasks";

const created = Temporal.Instant.from("2026-12-01T09:00:00Z");
const date = (day: number) =>
  Temporal.PlainDate.from({ day, month: 12, year: 2026 });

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
      "Outside English project 4 range: start Dec 10 - due Dec 20"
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

test("the refusal names the parent and each end of its range it has", () => {
  const later = { startDate: date(30) };
  const openStart = { ...project, startDate: null };
  expect(scheduleProblem([openStart, draft], "draft", later)).toBe(
    "Outside English project 4 range: due Dec 20"
  );
  const openEnd = { ...project, dueDate: null };
  expect(outsideParent({ ...draft, startDate: date(1) }, openEnd)).toBe(
    "Outside English project 4 range: start Dec 10"
  );
  expect(outsideParent(draft, openEnd)).toBeNull();
});

test("subtasks are in their set order, then the order they were added", () => {
  const added = (id: string, minutes: number, subtaskPosition: number) =>
    makeTask({
      createdAt: created.add({ minutes }),
      id,
      parentTaskId: "project",
      subtaskPosition,
    });
  const list = [
    added("third", 0, 2),
    added("first", 2, 0),
    added("second-older", 1, 1),
    added("second-newer", 3, 1),
    other,
  ];
  expect(subtasksOf(list, "project").map(({ id }) => id)).toEqual([
    "first",
    "second-older",
    "second-newer",
    "third",
  ]);
});

describe("newSubtaskStartDate", () => {
  const today = date(15);
  test("the parent's start date, when it has one", () => {
    expect(newSubtaskStartDate(project, today)).toEqual(date(10));
  });
  test("without one, today while today is inside the parent's range", () => {
    const dueLater = { ...project, startDate: null };
    expect(newSubtaskStartDate(dueLater, today)).toEqual(today);
    expect(newSubtaskStartDate(other, today)).toEqual(today);
  });
  test("without one, the parent's due date once today is past it", () => {
    const duePast = { ...project, dueDate: date(12), startDate: null };
    expect(newSubtaskStartDate(duePast, today)).toEqual(date(12));
  });
  test("none for a parent that starts after its due date, as Do today leaves an overdue task", () => {
    const overdue = { ...project, dueDate: date(14), startDate: today };
    expect(newSubtaskStartDate(overdue, today)).toBeNull();
  });
});

test("totals count the task and its subtasks, done in full or not at all", () => {
  const parent = makeTask({ durationMinutes: 120, title: "Project 4" });
  const doneStep = makeTask({ durationMinutes: 30, status: "done" });
  const openStep = makeTask({ durationMinutes: 45, status: "in_progress" });
  expect(subtaskTotals(parent, [doneStep])).toBe("30m of 2h 30m done");
  expect(subtaskTotals(parent, [doneStep, openStep])).toBe(
    "30m of 3h 15m done"
  );
  expect(
    subtaskTotals({ ...parent, status: "done" }, [doneStep, openStep])
  ).toBe("2h 30m of 3h 15m done");
});

test("the questions and the delete warning count and name the subtasks", () => {
  expect(finishSubtasksQuestion(1)).toEqual({
    message:
      "Otherwise only this task is marked done, and its subtask stays open.",
    title: "Also finish 1 open subtask?",
  });
  expect(finishSubtasksQuestion(3, 2).message).toBe(
    "Otherwise only the selected tasks are marked done, and their subtasks stay open."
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
  expect(subtasksGoing(3, 2)).toBe("Their 3 subtasks go with them. ");
  expect(subtasksGoing(1, 2)).toBe("Their 1 subtask goes with them. ");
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
