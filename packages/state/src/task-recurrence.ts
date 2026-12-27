import { haveSameTexts } from "@kompose/api/routers/task/checklist";
import type {
  ChecklistItem,
  Task,
  TaskRecurrence,
  UpdateScope,
} from "@kompose/api/routers/task/contract";
import {
  dayId,
  dayInId,
  editFollowing,
  isOwnDay,
  listedTasks,
  newRule,
  repeatDays,
  startSeries,
} from "@kompose/api/routers/task/series";
import { Temporal } from "temporal-polyfill";

export const TASK_RECURRENCE_DAYS = [
  { label: "Mon", shortLabel: "M", value: "MO" },
  { label: "Tue", shortLabel: "T", value: "TU" },
  { label: "Wed", shortLabel: "W", value: "WE" },
  { label: "Thu", shortLabel: "T", value: "TH" },
  { label: "Fri", shortLabel: "F", value: "FR" },
  { label: "Sat", shortLabel: "S", value: "SA" },
  { label: "Sun", shortLabel: "S", value: "SU" },
] as const;

export type TaskRecurrenceDayCode =
  (typeof TASK_RECURRENCE_DAYS)[number]["value"];
export type TaskRecurrenceFrequency = "DAILY" | "WEEKLY" | "MONTHLY" | "YEARLY";
export type TaskRecurrenceEndType = "never" | "until" | "count";

export interface TaskRecurrenceEditorState {
  byDay: TaskRecurrenceDayCode[];
  byMonthDay: number;
  count: number;
  endType: TaskRecurrenceEndType;
  freq: TaskRecurrenceFrequency;
  interval: number;
  until: Temporal.PlainDate | null;
}

function normalizePositiveInt(value: number | undefined, fallback = 1): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return fallback;
  }
  const rounded = Math.round(value);
  return rounded > 0 ? rounded : fallback;
}

function clampMonthDay(day: number | undefined): number {
  if (typeof day !== "number" || !Number.isFinite(day)) {
    return 1;
  }
  const rounded = Math.round(day);
  return Math.max(1, Math.min(31, rounded));
}

function defaultByDay(
  referenceDate?: Temporal.PlainDate | null
): TaskRecurrenceDayCode[] {
  if (!referenceDate) {
    return ["MO"];
  }
  const index = referenceDate.dayOfWeek - 1;
  const fallback = TASK_RECURRENCE_DAYS[index];
  return [fallback?.value ?? "MO"];
}

function normalizeByDay(byDay: string[] | undefined): TaskRecurrenceDayCode[] {
  const valid = new Set(
    TASK_RECURRENCE_DAYS.map((day) => day.value)
  ) as Set<TaskRecurrenceDayCode>;
  const selected = (byDay ?? []).filter((day): day is TaskRecurrenceDayCode =>
    valid.has(day as TaskRecurrenceDayCode)
  );
  if (selected.length > 0) {
    return selected;
  }
  return ["MO"];
}

export function getTaskRecurrenceEditorState(
  value: TaskRecurrence | null,
  referenceDate?: Temporal.PlainDate | null
): TaskRecurrenceEditorState {
  let endType: TaskRecurrenceEndType;
  if (value?.until) {
    endType = "until";
  } else if (value?.count) {
    endType = "count";
  } else {
    endType = "never";
  }

  return {
    byDay:
      value?.freq === "WEEKLY"
        ? normalizeByDay(value.byDay)
        : defaultByDay(referenceDate),
    byMonthDay:
      value?.freq === "MONTHLY"
        ? clampMonthDay(value.byMonthDay)
        : clampMonthDay(referenceDate?.day ?? 1),
    count: normalizePositiveInt(value?.count, 10),
    endType,
    freq: (value?.freq ?? "WEEKLY") as TaskRecurrenceFrequency,
    interval: normalizePositiveInt(value?.interval, 1),
    until: value?.until ? Temporal.PlainDate.from(value.until) : null,
  };
}

export function buildTaskRecurrence(
  value: TaskRecurrenceEditorState
): TaskRecurrence {
  const interval = normalizePositiveInt(value.interval, 1);
  const count = normalizePositiveInt(value.count, 1);

  const end: { until?: string; count?: number } = {};
  if (value.endType === "until" && value.until) {
    end.until = value.until.toString();
  } else if (value.endType === "count") {
    end.count = count;
  }

  if (value.freq === "WEEKLY") {
    return {
      byDay: normalizeByDay(value.byDay),
      freq: "WEEKLY",
      interval,
      ...end,
    };
  }

  if (value.freq === "MONTHLY") {
    return {
      byMonthDay: clampMonthDay(value.byMonthDay),
      freq: "MONTHLY",
      interval,
      ...end,
    };
  }

  if (value.freq === "YEARLY") {
    return {
      freq: "YEARLY",
      interval,
      ...end,
    };
  }

  return {
    freq: "DAILY",
    interval,
    ...end,
  };
}

export function getTaskRecurrenceIntervalLabel(
  freq: TaskRecurrenceFrequency,
  interval: number
): string {
  const labelMap: Record<TaskRecurrenceFrequency, [string, string]> = {
    DAILY: ["day", "days"],
    MONTHLY: ["month", "months"],
    WEEKLY: ["week", "weeks"],
    YEARLY: ["year", "years"],
  };
  return normalizePositiveInt(interval, 1) === 1
    ? labelMap[freq][0]
    : labelMap[freq][1];
}

export function getTaskRecurrenceDisplayText(
  value: TaskRecurrence | null
): string {
  if (!value) {
    return "Repeat";
  }

  const interval = normalizePositiveInt(value.interval, 1);
  const prefix = interval > 1 ? `Every ${interval} ` : "";

  switch (value.freq) {
    case "DAILY":
      return interval > 1 ? `${prefix}days` : "Daily";
    case "WEEKLY": {
      const days = normalizeByDay(value.byDay)
        .map(
          (code) =>
            TASK_RECURRENCE_DAYS.find((day) => day.value === code)?.label
        )
        .join(", ");
      return interval > 1 ? `${prefix}weeks on ${days}` : `Weekly on ${days}`;
    }
    case "MONTHLY":
      return `${interval > 1 ? `${prefix}months` : "Monthly"} on day ${value.byMonthDay}`;
    case "YEARLY":
      return interval > 1 ? `${prefix}years` : "Yearly";
    default:
      return "Repeat";
  }
}

export function toggleTaskRecurrenceDay(
  current: TaskRecurrenceDayCode[],
  day: TaskRecurrenceDayCode
): TaskRecurrenceDayCode[] {
  if (current.includes(day)) {
    return current.length === 1
      ? current
      : current.filter((value) => value !== day);
  }
  return [...current, day];
}

function normalizeRecurrenceForCompare(
  value: TaskRecurrence | null | undefined
): TaskRecurrence | null {
  if (!value) {
    return null;
  }

  const normalized = buildTaskRecurrence(
    getTaskRecurrenceEditorState(value, null)
  );

  if (normalized.freq === "WEEKLY") {
    return {
      ...normalized,
      byDay: [...normalized.byDay].sort(),
    };
  }

  return normalized;
}

export function taskRecurrenceEquals(
  a: TaskRecurrence | null | undefined,
  b: TaskRecurrence | null | undefined
): boolean {
  return (
    JSON.stringify(normalizeRecurrenceForCompare(a)) ===
    JSON.stringify(normalizeRecurrenceForCompare(b))
  );
}

/** The days of a new series, as the server lists them once `task` repeats. */
export function startSeriesDays(
  task: Task,
  recurrence: TaskRecurrence,
  newSeriesId: string
): Task[] {
  const [first, rule] = startSeries(task, recurrence, newSeriesId).rows;
  const taken = new Set(
    first.originalDate ? [dayId(newSeriesId, first.originalDate)] : []
  );
  // The server lists from its own date, which is UTC's.
  const today = Temporal.Now.plainDateISO("UTC");
  return [{ ...first, recurrence }, ...listedTasks(rule, {}, taken, today)];
}

/**
 * `tasks` as the server lists them once it has saved `edit` for `task` and the
 * later days of its series. It runs the server's own `editFollowing`, on each
 * listed day as a row and one rule from `task`'s day on.
 */
export function editFollowingDays(
  tasks: Task[],
  task: Task & {
    originalDate: Temporal.PlainDate;
    recurrence: TaskRecurrence;
    seriesMasterId: string;
  },
  edit: Partial<Task>,
  newSeriesId: string
): Task[] {
  const { originalDate, recurrence, seriesMasterId } = task;
  const days = tasks
    .filter((day) => day.seriesMasterId === seriesMasterId && day.originalDate)
    .map((day) => ({ ...day, recurrence: null }));
  const { remove, rows } = editFollowing<Task>(
    [
      newRule({ ...task, startDate: originalDate }, recurrence, seriesMasterId),
      ...days,
    ],
    task,
    edit,
    newSeriesId
  );
  const rule = rows.find((row) => row.recurrence);
  const shown: Task[] = rows
    .filter((row) => row !== rule)
    .map((row) => ({
      ...row,
      // In a new series, a day without changes of its own gets a new ID.
      id:
        row.seriesMasterId === newSeriesId &&
        row.originalDate &&
        dayInId(row.id) &&
        !isOwnDay(row)
          ? dayId(newSeriesId, row.originalDate)
          : row.id,
      recurrence: rule?.recurrence ?? null,
    }));
  if (rule && edit.recurrence) {
    const taken = new Set(
      shown.flatMap((day) =>
        day.originalDate ? dayId(newSeriesId, day.originalDate) : []
      )
    );
    // A day of the old pattern that isn't listed was deleted, and stays so. The
    // pattern can end before a listed day that was changed on its own.
    const listed = days.map((day) => String(day.originalDate));
    const until =
      days
        .filter((day) => !isOwnDay(day))
        .map((day) => String(day.originalDate))
        .sort()
        .at(-1) ?? String(originalDate);
    for (const day of repeatDays({ ...recurrence, until }, originalDate)) {
      if (!listed.includes(String(day))) {
        taken.add(dayId(newSeriesId, day));
      }
    }
    // The server lists from its own date, which is UTC's.
    const today = Temporal.Now.plainDateISO("UTC");
    shown.push(...listedTasks(rule, {}, taken, today));
  }
  return tasks.flatMap((other) => {
    if (other.id === task.id) {
      return shown;
    }
    return remove.includes(other.id) ? [] : other;
  });
}

export function haveTaskTagIdsChanged(
  previous: string[],
  next: string[]
): boolean {
  if (previous.length !== next.length) {
    return true;
  }

  const normalizedPrevious = [...previous].sort();
  const normalizedNext = [...next].sort();
  return normalizedPrevious.some(
    (value, index) => value !== normalizedNext[index]
  );
}

function normalizeText(value: string | null | undefined): string {
  return value?.trim() ?? "";
}

function temporalChanged<T extends { equals: (other: T) => boolean }>(
  previous: T | null,
  next: T | null
): boolean {
  if (previous === null || next === null) {
    return previous !== next;
  }
  return !previous.equals(next);
}

export interface TaskScopeComparableFields {
  checklist: readonly ChecklistItem[];
  description: string | null | undefined;
  dueDate: Temporal.PlainDate | null;
  durationMinutes: number | null | undefined;
  startDate: Temporal.PlainDate | null;
  startTime: Temporal.PlainTime | null;
  title: string | null | undefined;
}

export function haveTaskCoreFieldsChanged(params: {
  previous: TaskScopeComparableFields;
  next: TaskScopeComparableFields;
}): boolean {
  const previousTitle = normalizeText(params.previous.title);
  const nextTitle = normalizeText(params.next.title);
  if (previousTitle !== nextTitle) {
    return true;
  }

  const previousDescription = normalizeText(params.previous.description);
  const nextDescription = normalizeText(params.next.description);
  if (previousDescription !== nextDescription) {
    return true;
  }

  // Ticks belong to one occurrence, so they never ask how far they go.
  if (!haveSameTexts(params.previous.checklist, params.next.checklist)) {
    return true;
  }

  if (params.previous.durationMinutes !== params.next.durationMinutes) {
    return true;
  }

  return (
    temporalChanged(params.previous.startDate, params.next.startDate) ||
    temporalChanged(params.previous.startTime, params.next.startTime) ||
    temporalChanged(params.previous.dueDate, params.next.dueDate)
  );
}

export type TaskUpdateScopeDecision =
  | { action: "apply"; scope: UpdateScope }
  | { action: "prompt"; defaultScope: UpdateScope };

export function getTaskUpdateScopeDecision(params: {
  isRecurring: boolean;
  hasCoreFieldChanges: boolean;
  previousRecurrence: TaskRecurrence | null | undefined;
  nextRecurrence: TaskRecurrence | null | undefined;
  previousTagIds: string[];
  nextTagIds: string[];
}): TaskUpdateScopeDecision {
  if (!params.isRecurring) {
    return { action: "apply", scope: "this" };
  }

  const recurrenceChanged = !taskRecurrenceEquals(
    params.previousRecurrence,
    params.nextRecurrence
  );
  const tagsChanged = haveTaskTagIdsChanged(
    params.previousTagIds,
    params.nextTagIds
  );
  const hasChanges =
    params.hasCoreFieldChanges || recurrenceChanged || tagsChanged;

  if (!hasChanges) {
    return { action: "apply", scope: "this" };
  }

  return {
    action: "prompt",
    defaultScope: recurrenceChanged ? "following" : "this",
  };
}
