import type { TaskRecurrence, TaskSelect } from "@kompose/db/schema/task";
import { Temporal } from "temporal-polyfill";
import { uuidv7 } from "uuidv7";
import { haveSameTexts } from "./checklist";
import type { Task, TaskList, TaskListParams } from "./contract";

/**
 * A repeating task is stored as rules and changed days. A rule holds a repeat
 * from its startDate on, and what each day copies from it. A day gets a row of
 * its own only when something is changed on it. See "Repeating tasks" in
 * documents/state.md.
 */
export interface SeriesRow extends TaskSelect {
  tagIds: string[];
}

/** The rows of a series to delete, and those to insert in their place. */
export interface SeriesChange {
  remove: string[];
  rows: SeriesRow[];
}

const WEEKDAYS = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"] as const;

/** Every day the pattern falls on, from the start of startDate's week or month. */
function* patternDays(
  recurrence: TaskRecurrence,
  startDate: Temporal.PlainDate
) {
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
export function* repeatDays(
  recurrence: TaskRecurrence,
  startDate: Temporal.PlainDate
) {
  const { count = Number.POSITIVE_INFINITY, until } = recurrence;
  const last = Temporal.PlainDate.from(until ?? "9999-12-31");
  let days = 0;
  for (const day of patternDays(recurrence, startDate)) {
    if (Temporal.PlainDate.compare(day, startDate) < 0) {
      continue;
    }
    if (days === count || Temporal.PlainDate.compare(day, last) > 0) {
      return;
    }
    days += 1;
    yield day;
  }
}

/** How many days of a repeat a list shows before today, and from today on. */
const LISTED_DAYS = 52;

/**
 * The ID of a day without a row, which it keeps once it gets one: the
 * series' ID with the date for its last eight digits. uuidv7 fills those at
 * random and counts in the ones before, so two series never share a day's ID.
 */
export const dayId = (seriesId: string, day: Temporal.PlainDate) =>
  seriesId.slice(0, -8) + day.toString().replaceAll("-", "");

/** A candidate day from the ID's last eight digits, or null for an invalid date. */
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

/** Of a rule's days in order: those around today, and the next. */
function aroundToday<Row extends { startDate: Temporal.PlainDate }>(
  tasks: Row[],
  today: Temporal.PlainDate
) {
  // Where the user is, it can be the day before or after.
  const yesterday = today.subtract({ days: 1 });
  const tomorrow = today.add({ days: 1 });
  const near = tasks.filter(
    (task) => Temporal.PlainDate.compare(task.startDate, yesterday) >= 0
  );
  const next = near.findIndex(
    (task) => Temporal.PlainDate.compare(task.startDate, tomorrow) >= 0
  );
  if (near.length === 0) {
    return tasks.slice(-1);
  }
  return next === -1 ? near : near.slice(0, next + 1);
}

/**
 * The tasks a list shows for a row: a rule's days, without those that have a
 * row (`taken`, by ID), or the task itself. Start dates asked for replace
 * either end of the days. A search without dates only finds those around today
 * and the next.
 */
export function listedTasks<
  Row extends Pick<
    TaskSelect,
    "dueDate" | "id" | "recurrence" | "seriesMasterId" | "startDate"
  >,
>(
  row: Row,
  params: TaskListParams,
  taken: ReadonlySet<string>,
  today: Temporal.PlainDate
): Row[] {
  const { recurrence, seriesMasterId, startDate } = row;
  if (!(recurrence && seriesMasterId && startDate)) {
    return [row];
  }
  const { dueDateMax, dueDateMin, startDateMax, startDateMin } = params;
  if (
    params.completedAtMax ||
    params.completedAtMin ||
    (params.status?.length && !params.status.includes("todo"))
  ) {
    return [];
  }
  const before: Temporal.PlainDate[] = [];
  const ahead: Temporal.PlainDate[] = [];
  for (const day of repeatDays(recurrence, startDate)) {
    if (
      startDateMax
        ? Temporal.PlainDate.compare(day, startDateMax) > 0
        : ahead.length === LISTED_DAYS
    ) {
      break;
    }
    if (Temporal.PlainDate.compare(day, startDateMin ?? today) < 0) {
      before.push(day);
    } else {
      ahead.push(day);
    }
  }
  const tasks = [...(startDateMin ? [] : before.slice(-LISTED_DAYS)), ...ahead]
    .map((day) => ({
      ...onDay(row, day),
      id: dayId(seriesMasterId, day),
      originalDate: day,
    }))
    .filter(
      ({ dueDate, id }) =>
        !taken.has(id) &&
        (!dueDateMin ||
          (dueDate && Temporal.PlainDate.compare(dueDate, dueDateMin) >= 0)) &&
        (!dueDateMax ||
          (dueDate && Temporal.PlainDate.compare(dueDate, dueDateMax) <= 0))
    );
  const searches = Object.values(params).some((param) => param != null);
  if (!searches || dueDateMax || dueDateMin || startDateMax || startDateMin) {
    return tasks;
  }
  return aroundToday(tasks, today);
}

/** The days of repeating tasks from `first` to `last` that don't have a row. */
export function repeatingTasks(
  { rules, taken }: TaskList["repeats"],
  first: Temporal.PlainDate,
  last: Temporal.PlainDate
): Task[] {
  // A series' rules share one pattern, and the last has its end.
  const repeats = new Map(
    rules.map((rule) => [rule.seriesMasterId, rule.recurrence])
  );
  const params = { startDateMax: last, startDateMin: first };
  const ids = new Set(taken);
  return rules
    .flatMap((rule) => listedTasks(rule, params, ids, first))
    .map((task) => ({
      ...task,
      recurrence: repeats.get(task.seriesMasterId) ?? null,
    }));
}

// Postgres returns jsonb keys in its own order, and toggling a weekday in an
// editor reorders `byDay`.
const comparableJson = (value: unknown) =>
  JSON.stringify(value ?? null, (_key, part: unknown) => {
    if (Array.isArray(part)) {
      const list: unknown[] = part;
      return list.every((item) => typeof item === "string")
        ? [...list].sort()
        : list;
    }
    return part && typeof part === "object"
      ? Object.fromEntries(
          Object.entries(part).sort(([a], [b]) => (a < b ? -1 : 1))
        )
      : part;
  });

/** The fields of `edit` that `task` has another value for. */
export function changedFields<Fields extends object>(
  task: Fields,
  edit: Partial<Fields>
): Partial<Fields> {
  const changed: Partial<Fields> = {};
  for (const key in edit) {
    if (
      edit[key] !== undefined &&
      comparableJson(edit[key]) !== comparableJson(task[key])
    ) {
      changed[key] = edit[key];
    }
  }
  return changed;
}

/** Progress belongs to one occurrence, so later days start unticked. */
const unticked = (checklist: SeriesRow["checklist"]) =>
  checklist.map((item) => ({ ...item, done: false }));

/**
 * The rule of a new series that repeats `task`, from the pattern's first day on
 * or after its own.
 */
function newRule(task: SeriesRow, recurrence: TaskRecurrence): SeriesRow {
  const [first] = task.startDate ? repeatDays(recurrence, task.startDate) : [];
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

/** Makes `task` the first day of a series. */
export function startSeries(
  task: SeriesRow,
  recurrence: TaskRecurrence
): SeriesChange {
  const rule = newRule(task, recurrence);
  // A done task stays on its own day, before the days still to do.
  const { dueDate, startDate } = task.status === "done" ? task : rule;
  const first = {
    ...task,
    dueDate,
    isException: false,
    originalDate: startDate,
    recurrence: null,
    seriesMasterId: rule.seriesMasterId,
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
    const { recurrence, startDate } = row;
    const rowDay = recurrence ? startDate : row.originalDate;
    if (rowDay && Temporal.PlainDate.compare(rowDay, day) >= 0) {
      remove.push(row.id);
      rest.push(row);
    } else if (recurrence && startDate) {
      const next = repeatDays(recurrence, startDate).find(
        (each) => Temporal.PlainDate.compare(each, day) >= 0
      );
      if (next) {
        const { count, until, ...pattern } = recurrence;
        // A count would start again with the new rule.
        const end = count
          ? repeatDays(recurrence, startDate).toArray().at(-1)
          : until;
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
 * `edited` and the days after it on a new pattern, or on none. Only the ones
 * changed on their own stay, or with progress: a done task made to repeat.
 * Without a pattern, `edited` stays too.
 */
function onNewPattern(
  edited: SeriesRow,
  days: SeriesRow[],
  recurrence: TaskRecurrence | null
): SeriesRow[] {
  const kept = [edited, ...days].filter(
    (row) =>
      (row === edited && !recurrence) ||
      row.isException ||
      row.status !== "todo" ||
      row.checklist.some((item) => item.done)
  );
  if (!recurrence) {
    return kept
      .filter((row) => !row.skipped)
      .map((row) => ({ ...row, seriesMasterId: null }));
  }
  const rule = newRule(edited, recurrence);
  const { seriesMasterId } = rule;
  // The new pattern leaves out the days its kept ones are on now, and the ones
  // that wait in the Inbox were on.
  return [
    rule,
    ...kept.map((row) => ({
      ...row,
      originalDate: row.startDate ?? row.originalDate,
      seriesMasterId,
    })),
  ];
}

/** What changes on a row whose series moves by `move`. Its own dates stay. */
function inMovedSeries(
  { originalDate, recurrence, startDate }: SeriesRow,
  move: Temporal.Duration
): Pick<SeriesRow, "originalDate" | "recurrence"> {
  return {
    originalDate: originalDate?.add(move) ?? null,
    recurrence:
      recurrence && startDate
        ? movedPattern(recurrence, startDate, startDate.add(move))
        : recurrence,
  };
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
      ...inMovedSeries(row, move),
      ...(itemsChange && { checklist: unticked(checklist) }),
      seriesMasterId,
    };
    if (datesChange && row.startDate) {
      next.startDate = row.startDate.add(move);
      next.dueDate = dueAfter && next.startDate.add(dueAfter);
    }
    rows.push(next);
  }
  // A day without a row needs one only for progress of its own.
  if (
    status ||
    checklist?.some((item) => item.done) ||
    others.length < rest.length
  ) {
    const originalDate = task.originalDate.add(move);
    rows.push({ ...edited, originalDate, seriesMasterId });
  }
  return { remove, rows };
}
