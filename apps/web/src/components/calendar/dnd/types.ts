import type { Task } from "@kompose/api/routers/task/contract";
import type { Event as GoogleEvent } from "@kompose/google-cal/schema";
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

export type DragData =
  | {
      type: "task";
      task: Task;
      /**
       * Minutes from the item's start to the top of the dragged block: zero,
       * except on a continuation after midnight or a covered start. Unset
       * for a task from the list.
       */
      grabOffsetMinutes?: number;
    }
  | {
      type: "task-resize";
      task: Task;
      start: Temporal.ZonedDateTime;
      end: Temporal.ZonedDateTime;
      direction: DragDirection;
    }
  | {
      type: "google-event";
      event: GoogleEvent;
      accountId: string;
      calendarId: string;
      /** The whole event's times, not the drawn day's part. */
      start: Temporal.ZonedDateTime;
      end: Temporal.ZonedDateTime;
      /**
       * Minutes from the item's start to the top of the dragged block: zero,
       * except on a continuation after midnight or a covered start. Unset
       * for an all-day bar.
       */
      grabOffsetMinutes?: number;
    }
  | {
      type: "google-event-resize";
      event: GoogleEvent;
      accountId: string;
      calendarId: string;
      start: Temporal.ZonedDateTime;
      end: Temporal.ZonedDateTime;
      direction: DragDirection;
    };

export type ActiveGoogleEventData = Extract<
  DragData,
  { type: "google-event" | "google-event-resize" }
>;
