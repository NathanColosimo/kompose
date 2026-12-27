import type { Task, TaskBlock } from "@kompose/api/routers/task/contract";
import { Temporal } from "temporal-polyfill";

/** A one-hour task on 5 January 2026 at 9:00, but for what is given. */
export function taskWith(given: Partial<Task> = {}): Task {
  const at = Temporal.Instant.from("2026-01-01T00:00:00Z");
  return {
    blocks: [],
    checklist: [],
    completedAt: null,
    createdAt: at,
    description: null,
    dueDate: null,
    durationMinutes: 60,
    id: "task",
    isException: false,
    links: [],
    parentTaskId: null,
    recurrence: null,
    seriesMasterId: null,
    startDate: Temporal.PlainDate.from("2026-01-05"),
    startTime: Temporal.PlainTime.from("09:00"),
    status: "todo",
    subtaskPosition: 0,
    tags: [],
    title: "Write",
    updatedAt: at,
    userId: "user",
    ...given,
  };
}

/** `date` is "2026-01-05", `time` "09:00". */
export const slot = (date: string, time: string, durationMinutes = 60) => ({
  durationMinutes,
  startDate: Temporal.PlainDate.from(date),
  startTime: Temporal.PlainTime.from(time),
});

/** Dates, times and all as text, so a failure can be read. */
export const shown = (
  blocks: readonly (Omit<TaskBlock, "done" | "id"> &
    Partial<Pick<TaskBlock, "done" | "id">>)[]
) =>
  blocks.map(({ done, durationMinutes, id, startDate, startTime }) =>
    [id, startDate, startTime, durationMinutes, done ? "done" : "open"].join(
      " "
    )
  );
