import { RRuleTemporal } from "rrule-temporal";
import { Temporal } from "temporal-polyfill";
import type {
  TaskRecurrence,
  TaskSelectDecoded,
  TaskSnapshot,
} from "./contract";
import { localCompletionDate } from "./presentation";
import { taskReference } from "./task-reference";

interface Schedule {
  recurrence: TaskRecurrence;
  startDate: Temporal.PlainDate;
}

interface DateRange {
  from: Temporal.PlainDate;
  to: Temporal.PlainDate;
}

// The earlier of the requested day and the month's last day. Invalid
// dates drop out before BYSETPOS, so Feb 28 can stand in for the 31st.
function monthDay(day: number) {
  return day < 29
    ? { byMonthDay: [day] }
    : { byMonthDay: [day, -1], bySetPos: [1] };
}

function pattern({ recurrence, startDate }: Schedule) {
  switch (recurrence.freq) {
    case "DAILY":
      return {};
    case "WEEKLY":
      return { byDay: recurrence.byDay, wkst: "MO" };
    case "MONTHLY":
      return monthDay(recurrence.byMonthDay);
    case "YEARLY":
      return {
        byMonth: [startDate.month],
        ...monthDay(recurrence.byMonthDay ?? startDate.day),
      };
    default:
      return recurrence satisfies never;
  }
}

// UTC midnight carries a calendar date through the rule engine. Task times
// belong to the viewer's zone and are applied only after expansion.
export function taskRule({ recurrence, startDate }: Schedule) {
  return new RRuleTemporal({
    ...pattern({ recurrence, startDate }),
    temporal: Temporal,
    dtstart: startDate.toZonedDateTime("UTC"),
    freq: recurrence.freq,
    interval: recurrence.interval,
    count: recurrence.count,
    until: recurrence.until
      ? Temporal.PlainDate.from(recurrence.until).toZonedDateTime("UTC")
      : undefined,
  });
}

export function firstTaskDate(schedule: Schedule) {
  return taskRule(schedule)
    .next(schedule.startDate.toZonedDateTime("UTC"), true)
    ?.toPlainDate();
}

export function taskDates(schedule: Schedule, { from, to }: DateRange) {
  if (Temporal.PlainDate.compare(from, to) >= 0) {
    return [];
  }
  return taskRule(schedule)
    .between(
      from.toZonedDateTime("UTC"),
      to.subtract({ days: 1 }).toZonedDateTime("UTC"),
      true
    )
    .map((value) => value.toPlainDate());
}

export function occurrenceAt<Time>(
  template: Pick<
    TaskSelectDecoded,
    "title" | "description" | "durationMinutes" | "links"
  > & {
    startTime: Time;
  },
  startDate: Temporal.PlainDate,
  offset: Temporal.Duration | null
) {
  const { title, description, startTime, durationMinutes, links } = template;
  return {
    title,
    description,
    startTime,
    durationMinutes,
    links,
    startDate,
    dueDate: offset && startDate.add(offset),
  };
}

type Series = TaskSnapshot["series"][number];
type Template = Series["template"];

export function generatedTask(
  template: Template,
  date: Temporal.PlainDate
): TaskSelectDecoded {
  const offset = template.dueDate && template.startDate.until(template.dueDate);
  return {
    ...template,
    ...occurrenceAt(template, date, offset),
    seriesId: template.id,
    id: taskReference.encode({ seriesId: template.id, originalDate: date }),
  };
}

export function taskById(snapshot: TaskSnapshot, id: string) {
  const ref = taskReference.safeParse(id);
  if (!ref.success) {
    return;
  }
  if ("id" in ref.data) {
    return snapshot.standalone.find((task) => task.id === id);
  }
  const { seriesId, originalDate } = ref.data;
  const series = snapshot.series.find((item) => item.template.id === seriesId);
  if (!series) {
    return;
  }
  const saved = series.exceptions.find((row) =>
    row.originalDate.equals(originalDate)
  );
  if (saved) {
    return saved.task ?? undefined;
  }
  const slots = taskDates(series.template, {
    from: originalDate,
    to: originalDate.add({ days: 1 }),
  });
  return slots.length
    ? generatedTask(series.template, originalDate)
    : undefined;
}

interface Window extends DateRange {
  timeZone: string;
}

function inRange(date: Temporal.PlainDate | null, { from, to }: DateRange) {
  return (
    date &&
    Temporal.PlainDate.compare(date, from) >= 0 &&
    Temporal.PlainDate.compare(date, to) < 0
  );
}

function overlaps(task: TaskSelectDecoded, range: Window) {
  if (
    inRange(task.startDate, range) ||
    inRange(task.dueDate, range) ||
    inRange(localCompletionDate(task, range.timeZone), range)
  ) {
    return true;
  }
  if (
    !(task.startDate && task.startTime) ||
    Temporal.PlainDate.compare(task.startDate, range.from) >= 0
  ) {
    return false;
  }
  const end = task.startDate
    .toZonedDateTime({ timeZone: range.timeZone, plainTime: task.startTime })
    .add({ minutes: task.durationMinutes });
  return (
    Temporal.ZonedDateTime.compare(
      end,
      range.from.toZonedDateTime(range.timeZone)
    ) > 0
  );
}

function compareStarts(a: TaskSelectDecoded, b: TaskSelectDecoded) {
  if (!(a.startDate && b.startDate)) {
    return Number(!!b.startDate) - Number(!!a.startDate);
  }
  return (
    Temporal.PlainDate.compare(a.startDate, b.startDate) ||
    String(a.startTime ?? "").localeCompare(String(b.startTime ?? "")) ||
    a.id.localeCompare(b.id)
  );
}

export function expandTaskSeries(
  { template, exceptions }: Series,
  range: Window
) {
  const { from, to, timeZone } = range;
  if (Temporal.PlainDate.compare(from, to) >= 0) {
    return [];
  }
  const replaced = new Set(exceptions.map((e) => e.originalDate.toString()));
  const tasks: TaskSelectDecoded[] = [];
  for (const { task } of exceptions) {
    if (task && overlaps(task, range)) {
      tasks.push(task);
    }
  }
  // A due date can be far from its start. Query the shifted window separately
  // so the gap between them never becomes part of the expansion.
  const earliest = template.startTime
    ? from
        .toZonedDateTime(timeZone)
        .subtract({ minutes: template.durationMinutes })
        .toPlainDate()
    : from;
  const offset = template.dueDate && template.startDate.until(template.dueDate);
  const slots = taskDates(template, { from: earliest, to });
  if (offset && !offset.blank) {
    slots.push(
      ...taskDates(template, {
        from: from.subtract(offset),
        to: to.subtract(offset),
      })
    );
  }
  for (const date of slots) {
    if (replaced.has(date.toString())) {
      continue;
    }
    replaced.add(date.toString());
    const task = generatedTask(template, date);
    if (overlaps(task, range)) {
      tasks.push(task);
    }
  }
  return tasks.sort(compareStarts);
}

/** Windows can overlap, and one task can start and come due in different windows. */
export function projectTasks(snapshot: TaskSnapshot, windows: Window[]) {
  const tasks = new Map(snapshot.standalone.map((task) => [task.id, task]));
  for (const series of snapshot.series) {
    for (const window of windows) {
      for (const task of expandTaskSeries(series, window)) {
        tasks.set(task.id, task);
      }
    }
  }
  return [...tasks.values()];
}
