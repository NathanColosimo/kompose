import type { Task } from "@kompose/api/routers/task/contract";
import type { Temporal } from "temporal-polyfill";
import { blockTotalLabel } from "./task-blocks";
import { NEW_TASK_MINUTES } from "./task-reading";

/** The length every new task starts with says nothing about this one. */
export function taskRowDuration(task: Task) {
  if (task.blocks.length === 0 && task.durationMinutes === NEW_TASK_MINUTES) {
    return null;
  }
  return blockTotalLabel(task);
}

export function taskQuickMoves(
  task: Task,
  today: Temporal.PlainDate,
  isDone: boolean
) {
  // A repeating task moves from the editor, where the change can be scoped.
  // A task with blocks moves by them.
  if (isDone || task.seriesMasterId !== null || task.blocks.length > 0) {
    return null;
  }
  const tomorrow = today.add({ days: 1 });
  return {
    canMoveToInbox: task.startDate !== null,
    canMoveToTomorrow: !task.startDate?.equals(tomorrow),
    tomorrow,
  };
}
