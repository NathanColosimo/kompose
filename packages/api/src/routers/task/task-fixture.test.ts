import type { Temporal } from "temporal-polyfill";
import type { Task } from "./contract";

export function taskFixture(
  now: Temporal.ZonedDateTime,
  overrides: Pick<Task, "id" | "title"> & Partial<Task>
): Task {
  return {
    blocks: [],
    checklist: [],
    completedAt: overrides.status === "done" ? now.toInstant() : null,
    createdAt: now.toInstant(),
    description: null,
    dueDate: null,
    durationMinutes: 30,
    isException: false,
    links: [],
    originalDate: null,
    parentTaskId: null,
    recurrence: null,
    seriesMasterId: null,
    startDate: null,
    startTime: null,
    status: "todo",
    subtaskPosition: 0,
    tags: [],
    updatedAt: now.toInstant(),
    userId: "user",
    ...overrides,
  };
}
