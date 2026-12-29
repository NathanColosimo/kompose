import type { Task } from "@kompose/api/routers/task/contract";
import { formatDayLabel } from "@kompose/state/temporal-utils";
import { Temporal } from "temporal-polyfill";
import { formatPlainTime } from "@/lib/time-format";
import type { BaseList } from "./picked-list";
import { LIST_NAMES } from "./picked-list";

/**
 * The start date determines the task's home. Skip the notice there and,
 * for a task that doesn't repeat, in any of its tags.
 */
export function addedNotice(
  task: Pick<Task, "recurrence" | "startDate" | "startTime"> & {
    tagIds: readonly string[];
  },
  list: string,
  today: Temporal.PlainDate
): { label: string; list: BaseList } | null {
  let home: BaseList = "inbox";
  if (task.startDate) {
    home =
      Temporal.PlainDate.compare(task.startDate, today) > 0
        ? "upcoming"
        : "today";
  }
  // A tag's list leaves out tasks that repeat.
  if (list === home || (task.tagIds.includes(list) && !task.recurrence)) {
    return null;
  }
  const when = [
    // Today's list is the day already.
    task.startDate && home === "upcoming"
      ? formatDayLabel(task.startDate, today)
      : null,
    task.startDate && task.startTime ? formatPlainTime(task.startTime) : null,
  ]
    .filter(Boolean)
    .join(" ");
  const name = LIST_NAMES[home];
  return { label: when ? `${name} · ${when}` : name, list: home };
}
