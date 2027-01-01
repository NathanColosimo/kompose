import type { Task } from "@kompose/api/routers/task/contract";
import type { Temporal } from "temporal-polyfill";

export function taskQuickMoves(
  task: Task,
  today: Temporal.PlainDate,
  isDone: boolean
) {
  // A task with blocks moves by them.
  if (isDone || task.blocks.length > 0) {
    return null;
  }
  const tomorrow = today.add({ days: 1 });
  return {
    canMoveToInbox: task.startDate !== null,
    canMoveToTomorrow: !task.startDate?.equals(tomorrow),
    tomorrow,
  };
}
