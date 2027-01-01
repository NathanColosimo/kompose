import { haveSameTexts } from "@kompose/api/routers/task/checklist";
import type {
  Task,
  TaskChanges,
  TaskRecurrence,
  UpdateScope,
} from "@kompose/api/routers/task/contract";
import { Temporal } from "temporal-polyfill";
import { describeEventRecurrence } from "./event-recurrence-words";
import { weekOrdered } from "./google-event-recurrence";
import { RECURRENCE_DAYS } from "./recurrence-days";
import { recurrenceIntervalUnit } from "./recurrence-interval";

export const TASK_RECURRENCE_DAYS = RECURRENCE_DAYS;

export type TaskRecurrenceDayCode =
  (typeof TASK_RECURRENCE_DAYS)[number]["value"];
export type TaskRecurrenceFrequency = TaskRecurrence["freq"];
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
  return Math.min(31, normalizePositiveInt(day));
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
    byMonthDay: clampMonthDay(
      value?.freq === "MONTHLY" ? value.byMonthDay : referenceDate?.day
    ),
    count: normalizePositiveInt(value?.count, 10),
    endType,
    freq: value?.freq ?? "WEEKLY",
    interval: normalizePositiveInt(value?.interval),
    until: value?.until ? Temporal.PlainDate.from(value.until) : null,
  };
}

export function buildTaskRecurrence(
  value: TaskRecurrenceEditorState
): TaskRecurrence {
  const interval = normalizePositiveInt(value.interval);

  const end: { until?: string; count?: number } = {};
  if (value.endType === "until" && value.until) {
    end.until = value.until.toString();
  } else if (value.endType === "count") {
    end.count = normalizePositiveInt(value.count);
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

  return {
    freq: value.freq === "YEARLY" ? "YEARLY" : "DAILY",
    interval,
    ...end,
  };
}

export function getTaskRecurrenceIntervalLabel(
  freq: TaskRecurrenceFrequency,
  interval: number
): string {
  return recurrenceIntervalUnit(freq, normalizePositiveInt(interval));
}

/** A task's repeat as an event's, whose box and words it has. */
export function taskRecurrenceRule(value: TaskRecurrence): string {
  return [
    `RRULE:FREQ=${value.freq}`,
    `INTERVAL=${value.interval}`,
    value.freq === "WEEKLY" && `BYDAY=${weekOrdered(value.byDay).join(",")}`,
    value.freq === "MONTHLY" && `BYMONTHDAY=${value.byMonthDay}`,
    value.until && `UNTIL=${value.until.replaceAll("-", "")}`,
    value.count && `COUNT=${value.count}`,
  ]
    .filter(Boolean)
    .join(";");
}

export const getTaskRecurrenceDisplayText = (value: TaskRecurrence) =>
  describeEventRecurrence({
    rules: [taskRecurrenceRule(value)],
    timeZone: "UTC",
  }) ?? "Repeats";

export function toggleTaskRecurrenceDay(
  current: TaskRecurrenceDayCode[],
  day: TaskRecurrenceDayCode
): TaskRecurrenceDayCode[] {
  if (current.includes(day)) {
    const remaining = current.filter((value) => value !== day);
    return remaining.length > 0 ? remaining : current;
  }
  return [...current, day];
}

/**
 * The answer that the question about a series starts on, or null when saving
 * `changes` over `task` has nothing to ask.
 */
export function scopeToAsk(
  task: Pick<Task, "checklist" | "seriesMasterId" | "startDate">,
  { checklist, links, status, ...shared }: TaskChanges
): UpdateScope | null {
  if (!task.seriesMasterId) {
    return null;
  }
  if ("recurrence" in shared) {
    return "following";
  }
  // Nothing follows a day that leaves the repeat for the Inbox or comes back
  // from there, and links, the status and ticks belong to one occurrence.
  const asks =
    Object.keys(shared).length > 0 ||
    (checklist && !haveSameTexts(task.checklist, checklist));
  return task.startDate && shared.startDate !== null && asks ? "this" : null;
}
