import type {
  TaskRecurrence,
  TaskSelectDecoded,
  TaskUpdateDecoded,
  UpdateScope,
} from "@kompose/api/routers/task/contract";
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

function taskRecurrenceEquals(
  a: TaskRecurrence | null | undefined,
  b: TaskRecurrence | null | undefined
): boolean {
  return (
    JSON.stringify(normalizeRecurrenceForCompare(a)) ===
    JSON.stringify(normalizeRecurrenceForCompare(b))
  );
}

function haveTaskTagIdsChanged(previous: string[], next: string[]): boolean {
  if (previous.length !== next.length) {
    return true;
  }

  const normalizedPrevious = [...previous].sort();
  const normalizedNext = [...next].sort();
  return normalizedPrevious.some(
    (value, index) => value !== normalizedNext[index]
  );
}

/** Null for a direct save. A schedule edit only offers following. */
export function taskScopePrompt(
  task: TaskSelectDecoded,
  patch: TaskUpdateDecoded
): UpdateScope | null {
  if (!task.seriesId || Object.keys(patch).every((key) => key === "status")) {
    return null;
  }
  return patch.pattern !== undefined || patch.end !== undefined
    ? "following"
    : "this";
}

// A following edit also touches saved occurrences with their own overrides.
// Only fields the user actually changed should replace those values.
export function taskEditPatch(
  task: TaskSelectDecoded,
  { recurrence, tagIds, ...fields }: TaskUpdateDecoded
): TaskUpdateDecoded {
  const patch: TaskUpdateDecoded = Object.fromEntries(
    Object.entries(fields).filter(([key, value]) => {
      if (key === "title" || key === "description") {
        return (task[key]?.trim() ?? "") !== String(value ?? "").trim();
      }
      return (
        JSON.stringify(value) !==
        JSON.stringify(task[key as keyof TaskSelectDecoded])
      );
    })
  );
  if (
    tagIds &&
    haveTaskTagIdsChanged(
      task.tags.map((tag) => tag.id),
      tagIds
    )
  ) {
    patch.tagIds = tagIds;
  }
  if (
    recurrence === undefined ||
    taskRecurrenceEquals(task.recurrence, recurrence)
  ) {
    return patch;
  }
  if (!task.recurrence) {
    return { ...patch, recurrence };
  }
  if (!recurrence) {
    return { ...patch, pattern: null };
  }
  const { count, until, ...pattern } = recurrence;
  const { count: oldCount, until: oldUntil, ...previous } = task.recurrence;
  if (!taskRecurrenceEquals(previous, pattern)) {
    patch.pattern = pattern;
  }
  if (count !== oldCount || until !== oldUntil) {
    patch.end = until ? { until } : null;
    if (count) {
      patch.end = { count };
    }
  }
  return patch;
}
