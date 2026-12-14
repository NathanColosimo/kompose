import { describe, expect, test } from "bun:test";
import type { TaskSelectDecoded } from "@kompose/api/routers/task/contract";
import { Temporal } from "temporal-polyfill";
import { outsideParentMessage, parentLeftBy } from "./subtasks";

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

test("the refusal names the parent and its dates, without formatRange, which Hermes lacks", () => {
  const { formatRange } = Intl.DateTimeFormat.prototype;
  Reflect.deleteProperty(Intl.DateTimeFormat.prototype, "formatRange");
  try {
    expect(outsideParentMessage(project)).toBe(
      "Outside English project 4 (Dec 10 – Dec 20)"
    );
    expect(outsideParentMessage({ ...project, startDate: null })).toBe(
      "Outside English project 4 (until Dec 20)"
    );
  } finally {
    Intl.DateTimeFormat.prototype.formatRange = formatRange;
  }
});
