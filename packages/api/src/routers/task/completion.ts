import type { Temporal } from "temporal-polyfill";
import type { Task } from "./contract";

/**
 * What a write of `nextStatus` does to the `completedAt` of a task stored
 * with `status`. Only a status change moves it: done stamps `now`, anything
 * else clears it. The server and the apps' optimistic updates both spread
 * this into the task.
 */
export function completedAtChange(
  status: Task["status"],
  nextStatus: Task["status"] | undefined,
  now: Temporal.Instant
): { completedAt?: Temporal.Instant | null } {
  if (nextStatus === undefined || nextStatus === status) {
    return {};
  }
  return { completedAt: nextStatus === "done" ? now : null };
}
