import type { TaskSelectDecoded } from "@kompose/api/routers/task/contract";
import { Temporal } from "temporal-polyfill";
import { formatDayLabel, formatPlainTime } from "@/lib/time-format";

const LIST_NAMES = { inbox: "Inbox", today: "Today", upcoming: "Upcoming" };

/**
 * What the composer says about a task it has just added, when the task
 * isn't in `list`, the one on screen ("inbox", "today", "upcoming" or a
 * tag's ID): the list it went to and when it starts, as in "Upcoming ·
 * Tomorrow 1:00 PM", which the composer shows after a check mark and reads
 * as "Added to …". Null when the task is in the list on screen, where its
 * row says the same.
 *
 * A task with no start date is in Inbox, one for today or before in Today,
 * and one for a later day in Upcoming; a tag's list has every task with
 * the tag.
 */
export function addedNotice(
  task: Pick<TaskSelectDecoded, "startDate" | "startTime"> & {
    tagIds: readonly string[];
  },
  list: string,
  today: Temporal.PlainDate
): { label: string; list: keyof typeof LIST_NAMES } | null {
  let home: keyof typeof LIST_NAMES = "inbox";
  if (task.startDate) {
    home =
      Temporal.PlainDate.compare(task.startDate, today) > 0
        ? "upcoming"
        : "today";
  }
  if (list === home || task.tagIds.includes(list)) {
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
