import type { Task, TaskBlock } from "@kompose/api/routers/task/contract";
import type { GoogleEventSource } from "@kompose/state/day-items";
import type { Temporal } from "temporal-polyfill";

export type DragDirection = "start" | "end";

export interface TimeRange {
  end: Temporal.ZonedDateTime;
  start: Temporal.ZonedDateTime;
}

export interface DayColumnDropData {
  date: Temporal.PlainDate;
  timeZone: string;
  type: "day-column";
}

/** Outside the hours: a day of the all-day row, or the task list. */
export interface DayDropData {
  /** The day a task gets here, without a time. */
  date: Temporal.PlainDate | null;
  type: "all-day" | "task-list";
}

export type DragData = {
  /** One for each day's part of the item, and its row in the task list. */
  itemId: string;
} & (
  | ({ source: GoogleEventSource; type: "event" } & TimeRange)
  | ({
      /** Dragged alone, where a task has blocks. */
      block: TaskBlock | null;
      task: Task;
      type: "task";
    } & Partial<TimeRange>)
) &
  (
    | ({ direction: DragDirection } & TimeRange)
    | {
        direction?: undefined;
        /**
         * Minutes from the item's start to the top of the dragged block: zero,
         * except on a continuation after midnight or a covered start. Unset
         * for one from the task list or the all-day row.
         */
        grabOffsetMinutes?: number;
        /** Its length in the hours. */
        minutes: number;
      }
  );

export type EventDragData = Extract<DragData, { type: "event" }>;
export type TaskDragData = Extract<DragData, { type: "task" }>;
