import type { TaskRecurrence, TaskSelect } from "@kompose/db/schema/task";
import { Temporal } from "temporal-polyfill";
import { uuidv7 } from "uuidv7";
import { haveSameTexts, unticked } from "./checklist";
import type { TaskListParams } from "./contract";

/**
 * A repeating task is stored as rules and changed days. A rule holds a repeat
 * from its startDate on, and what each day copies from it. A day gets a row of
 * its own only when something is changed on it. See "Repeating tasks" in
 * documents/state.md.
 */
export interface SeriesRow extends TaskSelect {
  tagIds: string[];
}

interface Repeat {
  recurrence: TaskRecurrence;
  startDate: Temporal.PlainDate;
}

/** The rows of a series to delete, and those to insert in their place. */
export interface SeriesChange {
  remove: string[];
  rows: SeriesRow[];
}

const WEEKDAYS = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"] as const;

const isBefore = (a: Temporal.PlainDate, b: Temporal.PlainDate) =>
  Temporal.PlainDate.compare(a, b) < 0;

export function isRule<
  Row extends Pick<TaskSelect, "recurrence" | "seriesMasterId" | "startDate">,
>(row: Row): row is Row & Repeat & { seriesMasterId: string } {
  return row.recurrence !== null;
}

/** Every day the pattern falls on, from the start of startDate's week or month. */
function* patternDays({ recurrence, startDate }: Repeat) {
  // A longer way from the start doesn't fit in a PlainDate, or an ID.
  for (let step = 0; step < 100_000; step += recurrence.interval) {
    switch (recurrence.freq) {
      case "DAILY":
        yield startDate.add({ days: step });
        break;
      case "WEEKLY": {
        const monday = startDate
          .subtract({ days: startDate.dayOfWeek - 1 })
          .add({ weeks: step });
        for (const [index, weekday] of WEEKDAYS.entries()) {
          if (recurrence.byDay.includes(weekday)) {
            yield monday.add({ days: index });
          }
        }
        break;
      }
      case "MONTHLY":
        // In a month without that day, `with` gives its last one.
        yield startDate
          .with({ day: 1 })
          .add({ months: step })
          .with({ day: recurrence.byMonthDay });
        break;
      case "YEARLY":
        yield startDate.add({ years: step });
        break;
      default:
        return recurrence satisfies never;
    }
  }
}

/** The days of a repeat, earliest first. Without an end, take what you need. */
export function* repeatDays(repeat: Repeat) {
  const { count = Number.POSITIVE_INFINITY, until } = repeat.recurrence;
  const last = Temporal.PlainDate.from(until ?? "9999-12-31");
  let days = 0;
  for (const day of patternDays(repeat)) {
    if (isBefore(day, repeat.startDate)) {
      continue;
    }
    if (days === count || isBefore(last, day)) {
      return;
    }
    days += 1;
    yield day;
  }
}

/** How many days of a repeat a list shows before today, and from today on. */
const LISTED_DAYS = 52;

/** The days of a repeat to list. Start dates asked for replace either end. */
function listedDays(
  repeat: Repeat,
  { startDateMax, startDateMin }: TaskListParams,
  today: Temporal.PlainDate
) {
  const from = startDateMin ?? today;
  const before: Temporal.PlainDate[] = [];
  const ahead: Temporal.PlainDate[] = [];
  for (const day of repeatDays(repeat)) {
    if (
      startDateMax ? isBefore(startDateMax, day) : ahead.length === LISTED_DAYS
    ) {
      break;
    }
    (isBefore(day, from) ? before : ahead).push(day);
  }
  return startDateMin ? ahead : [...before.slice(-LISTED_DAYS), ...ahead];
}

/**
 * The ID of a day without a row, which it keeps once it gets one: the
 * series' ID with the date for its last eight digits. uuidv7 fills those at
 * random and counts in the ones before, so two series never share a day's ID.
 */
export const dayId = (seriesId: string, day: Temporal.PlainDate) =>
  seriesId.slice(0, -8) + day.toString().replaceAll("-", "");

/** The date in an ID `dayId` made, or null for another ID. */
export function dayInId(id: string): Temporal.PlainDate | null {
  try {
    return Temporal.PlainDate.from(id.slice(-8));
  } catch {
    return null;
  }
}

/** `task` on another day, due as long after it as before. */
function onDay<T extends Pick<TaskSelect, "dueDate" | "startDate">>(
  task: T,
  day: Temporal.PlainDate
): T & { startDate: Temporal.PlainDate } {
  const start = task.startDate ?? day;
  return {
    ...task,
    dueDate: task.dueDate?.add(start.until(day)) ?? null,
    startDate: day,
  };
}

/**
 * The days of `rule` a list shows, without those that have a row (`taken`,
 * by ID). A search without dates only finds those around today and the next.
 */
export function ruleTasks<Row extends TaskSelect & Repeat>(
  rule: Row & { seriesMasterId: string },
  params: TaskListParams,
  taken: ReadonlySet<string>,
  today: Temporal.PlainDate
) {
  const { dueDateMax, dueDateMin, startDateMax, startDateMin } = params;
  if (
    params.completedAtMax ||
    params.completedAtMin ||
    (params.status?.length && !params.status.includes("todo"))
  ) {
    return [];
  }
  const tasks = listedDays(rule, params, today)
    .map((day) => ({
      ...onDay(rule, day),
      id: dayId(rule.seriesMasterId, day),
      originalDate: day,
    }))
    .filter(
      ({ dueDate, id }) =>
        !(
          taken.has(id) ||
          (dueDateMin && !(dueDate && !isBefore(dueDate, dueDateMin))) ||
          (dueDateMax && !(dueDate && !isBefore(dueDateMax, dueDate)))
        )
    );
  const searches = Object.values(params).some((param) => param != null);
  if (!searches || dueDateMax || dueDateMin || startDateMax || startDateMin) {
    return tasks;
  }
  // Where the user is, it can be the day before or after.
  const yesterday = today.subtract({ days: 1 });
  const tomorrow = today.add({ days: 1 });
  const near = tasks.filter((task) => !isBefore(task.startDate, yesterday));
  const next = near.findIndex((task) => !isBefore(task.startDate, tomorrow));
  if (near.length === 0) {
    return tasks.slice(-1);
  }
  return next === -1 ? near : near.slice(0, next + 1);
}

/** The repeat of a series. Its rules share one pattern; the last has its end. */
export const repeatOf = (
  rules: readonly Pick<
    TaskSelect,
    "recurrence" | "seriesMasterId" | "startDate"
  >[],
  seriesMasterId: string | null
): TaskRecurrence | null =>
  rules
    .filter(isRule)
    .filter((rule) => rule.seriesMasterId === seriesMasterId)
    .sort((a, b) => Temporal.PlainDate.compare(a.startDate, b.startDate))
    .at(-1)?.recurrence ?? null;

/**
 * Whether two values of a task's field are the same. Postgres returns jsonb
 * keys in its own order, and toggling a weekday in an editor reorders `byDay`.
 */
function isSame(a: unknown, b: unknown): boolean {
  const text = (value: unknown) =>
    JSON.stringify(value ?? null, (_key, part) => {
      if (Array.isArray(part)) {
        return part.every((item) => typeof item === "string")
          ? [...part].sort()
          : part;
      }
      return part && typeof part === "object"
        ? Object.fromEntries(Object.entries(part).sort())
        : part;
    });
  return text(a) === text(b);
}

/** The fields of `edit` that `task` has another value for. */
export function changedFields(
  task: SeriesRow,
  edit: Partial<SeriesRow>
): Partial<SeriesRow> {
  // Object.entries and fromEntries widen the keys to string.
  return Object.fromEntries(
    Object.entries(edit).filter(
      ([key, value]) =>
        value !== undefined && !isSame(value, task[key as keyof SeriesRow])
    )
  );
}

/**
 * The rule of a new series that repeats `task`, from the pattern's first day on
 * or after its own.
 */
function newRule(task: SeriesRow, recurrence: TaskRecurrence): SeriesRow {
  const [first] = task.startDate
    ? repeatDays({ recurrence, startDate: task.startDate })
    : [];
  return {
    ...(first ? onDay(task, first) : task),
    checklist: unticked(task.checklist),
    completedAt: null,
    id: uuidv7(),
    isException: false,
    originalDate: null,
    recurrence,
    seriesMasterId: uuidv7(),
    status: "todo",
  };
}

/** Whether a task has progress, which belongs to one day of a series alone. */
const isStarted = ({ checklist, status }: SeriesRow) =>
  status !== "todo" || checklist.some((item) => item.done);

/** Makes `task` the first day of a series. */
export function startSeries(
  task: SeriesRow,
  recurrence: TaskRecurrence
): SeriesChange {
  const rule = newRule(task, recurrence);
  const { dueDate, seriesMasterId, startDate } = rule;
  const first = {
    ...task,
    dueDate,
    isException: isStarted(task),
    originalDate: startDate,
    recurrence: null,
    seriesMasterId,
    startDate,
  };
  return { remove: [task.id], rows: [first, rule] };
}

/**
 * Ends a series before `day`. `rows` are the rule that ends there, if one
 * does, and `rest` is the series from `day` on.
 */
export function endSeries(
  series: readonly SeriesRow[],
  day: Temporal.PlainDate
): SeriesChange & { rest: SeriesRow[] } {
  const remove: string[] = [];
  const rows: SeriesRow[] = [];
  const rest: SeriesRow[] = [];
  for (const row of series) {
    const rowDay = isRule(row) ? row.startDate : row.originalDate;
    if (rowDay && !isBefore(rowDay, day)) {
      remove.push(row.id);
      rest.push(row);
    } else if (isRule(row)) {
      const next = repeatDays(row).find((each) => !isBefore(each, day));
      if (next) {
        const { count, until, ...pattern } = row.recurrence;
        // A count would start again with the new rule.
        const end = count ? repeatDays(row).toArray().at(-1) : until;
        const dayBefore = day.subtract({ days: 1 });
        remove.push(row.id);
        rows.push({
          ...row,
          recurrence: { ...pattern, until: dayBefore.toString() },
        });
        rest.push({
          ...onDay(row, next),
          id: uuidv7(),
          recurrence: { ...pattern, ...(end && { until: end.toString() }) },
        });
      }
    }
  }
  return { remove, rest, rows };
}

/** The pattern after its days move from `from` to `to`. */
function movedPattern(
  recurrence: TaskRecurrence,
  from: Temporal.PlainDate,
  to: Temporal.PlainDate
): TaskRecurrence {
  const move = from.until(to);
  if (move.blank) {
    return recurrence;
  }
  const { until } = recurrence;
  const moved = {
    ...recurrence,
    ...(until && {
      until: Temporal.PlainDate.from(until).add(move).toString(),
    }),
  };
  if (moved.freq === "MONTHLY") {
    return { ...moved, byMonthDay: to.day };
  }
  if (moved.freq === "WEEKLY") {
    const days = to.dayOfWeek - from.dayOfWeek + 7;
    return {
      ...moved,
      byDay: moved.byDay.map(
        (weekday) => WEEKDAYS[(WEEKDAYS.indexOf(weekday) + days) % 7] ?? weekday
      ),
    };
  }
  return moved;
}

/**
 * `edited` and the days after it on a new pattern, or on none. Of those `days`
 * only the ones changed on their own stay.
 */
function onNewPattern(
  edited: SeriesRow,
  days: SeriesRow[],
  recurrence: TaskRecurrence | null
): SeriesRow[] {
  const kept = [edited, ...days].filter((row) => row.isException);
  if (!recurrence) {
    return kept
      .filter((row) => !row.skipped)
      .map((row) => ({ ...row, seriesMasterId: null }));
  }
  const rule = newRule(edited, recurrence);
  const { seriesMasterId } = rule;
  // The new pattern leaves out the days its kept ones are on now.
  return [
    rule,
    ...kept.map((row) => ({
      ...row,
      originalDate: row.startDate,
      seriesMasterId,
    })),
  ];
}

/**
 * Changes one day of a series and every later one. `edit` holds only fields
 * that change. `status` and ticks only ever change on `task`, and a new pattern
 * keeps the days that were changed on their own.
 */
export function editFollowing(
  series: readonly SeriesRow[],
  task: SeriesRow & { originalDate: Temporal.PlainDate },
  edit: Partial<SeriesRow>
): SeriesChange {
  const {
    checklist,
    completedAt,
    dueDate,
    recurrence,
    startDate,
    status,
    ...fields
  } = edit;
  const { remove, rest, rows } = endSeries(series, task.originalDate);
  const edited: SeriesRow = {
    // Its due date moves with its start, unless it changes too.
    ...(startDate ? onDay(task, startDate) : task),
    ...edit,
    recurrence: null,
  };
  edited.isException ||= recurrence === null || isStarted(edited);
  const others = rest.filter((row) => row.id !== task.id);

  if (recurrence !== undefined) {
    rows.push(...onNewPattern(edited, others, recurrence));
    return { remove, rows };
  }

  const start = edited.startDate ?? task.originalDate;
  const move = (task.startDate ?? task.originalDate).until(start);
  const dueAfter = edited.dueDate && start.until(edited.dueDate);
  const datesChange = startDate !== undefined || dueDate !== undefined;
  const itemsChange = checklist && !haveSameTexts(checklist, task.checklist);
  // Days that move can meet the ones before, so they need IDs of their own.
  const seriesMasterId = move.blank ? task.seriesMasterId : uuidv7();
  for (const row of others) {
    const next = {
      ...row,
      ...fields,
      ...(itemsChange && { checklist: unticked(checklist) }),
      originalDate: row.originalDate?.add(move) ?? null,
      seriesMasterId,
    };
    if (datesChange && row.startDate) {
      next.startDate = row.startDate.add(move);
      next.dueDate = dueAfter && next.startDate.add(dueAfter);
    }
    if (isRule(row)) {
      const { recurrence: pattern, startDate: from } = row;
      next.recurrence = movedPattern(pattern, from, from.add(move));
    }
    rows.push(next);
  }
  if (edited.isException || others.length < rest.length) {
    const originalDate = task.originalDate.add(move);
    rows.push({ ...edited, originalDate, seriesMasterId });
  }
  return { remove, rows };
}
