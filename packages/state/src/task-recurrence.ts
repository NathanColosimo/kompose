import { haveSameTexts } from "@kompose/api/routers/task/checklist";
import type {
  ChecklistItem,
  TaskRecurrence,
  UpdateScope,
} from "@kompose/api/routers/task/contract";
import { Temporal } from "temporal-polyfill";
import { RECURRENCE_DAYS } from "./recurrence-days";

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

const INTERVAL_UNITS: Record<TaskRecurrenceFrequency, [string, string]> = {
  DAILY: ["day", "days"],
  MONTHLY: ["month", "months"],
  WEEKLY: ["week", "weeks"],
  YEARLY: ["year", "years"],
};

export function getTaskRecurrenceIntervalLabel(
  freq: TaskRecurrenceFrequency,
  interval: number
): string {
  return INTERVAL_UNITS[freq][normalizePositiveInt(interval) === 1 ? 0 : 1];
}

export function getTaskRecurrenceDisplayText(
  value: TaskRecurrence | null
): string {
  if (!value) {
    return "Repeat";
  }

  const interval = normalizePositiveInt(value.interval);
  const frequency = (singular: string) =>
    interval === 1
      ? singular
      : `Every ${interval} ${INTERVAL_UNITS[value.freq][1]}`;

  switch (value.freq) {
    case "DAILY":
      return frequency("Daily");
    case "WEEKLY": {
      const days = normalizeByDay(value.byDay)
        .map(
          (code) =>
            TASK_RECURRENCE_DAYS.find((day) => day.value === code)?.label
        )
        .join(", ");
      return `${frequency("Weekly")} on ${days}`;
    }
    case "MONTHLY":
      return `${frequency("Monthly")} on day ${value.byMonthDay}`;
    case "YEARLY":
      return frequency("Yearly");
    default:
      return "Repeat";
  }
}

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
