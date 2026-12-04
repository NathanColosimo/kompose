import type { TaskSelectDecoded } from "@kompose/api/routers/task/contract";
import { Temporal } from "temporal-polyfill";
import { formatDayLabel } from "@/lib/time-format";

type DatedTask = Pick<TaskSelectDecoded, "startDate" | "startTime" | "status">;

/**
 * The tasks still to do that start after `today`, a section per day
 * ("Tomorrow", "Fri, Dec 4"), soonest first. In a day, tasks with no time
 * come first, as Today lists them, then the rest by time.
 */
export function upcomingSections<Task extends DatedTask>(
  tasks: readonly Task[],
  today: Temporal.PlainDate
): { data: Task[]; title: string }[] {
  const upcoming: { date: Temporal.PlainDate; task: Task }[] = [];
  for (const task of tasks) {
    const date = task.startDate;
    if (
      task.status !== "done" &&
      date &&
      Temporal.PlainDate.compare(date, today) > 0
    ) {
      upcoming.push({ date, task });
    }
  }
  const midnight = new Temporal.PlainTime();
  upcoming.sort(
    (a, b) =>
      Temporal.PlainDate.compare(a.date, b.date) ||
      Number(a.task.startTime !== null) - Number(b.task.startTime !== null) ||
      Temporal.PlainTime.compare(
        a.task.startTime ?? midnight,
        b.task.startTime ?? midnight
      )
  );

  const sections: { data: Task[]; title: string }[] = [];
  let day: Temporal.PlainDate | null = null;
  for (const { date, task } of upcoming) {
    if (day?.equals(date)) {
      sections.at(-1)?.data.push(task);
    } else {
      sections.push({ data: [task], title: formatDayLabel(date, today) });
      day = date;
    }
  }
  return sections;
}
