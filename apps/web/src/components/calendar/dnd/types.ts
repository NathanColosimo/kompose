import type { Task } from "@kompose/api/routers/task/contract";
import type { GoogleEventWithSource } from "@kompose/state/atoms/google-data";
import type { Temporal } from "temporal-polyfill";

export type DragDirection = "start" | "end";

export interface DayColumnDropData {
  date: Temporal.PlainDate;
  timeZone: string;
  type: "day-column";
}

export interface PreviewRect {
  height: number;
  left: number;
  top: number;
  width: number;
}

/** A drag carries the whole event's times, even when only part of it is drawn. */
interface GoogleDrag extends GoogleEventWithSource {
  end: Temporal.ZonedDateTime;
  start: Temporal.ZonedDateTime;
}

export type DragData =
  | {
      type: "task";
      /**
       * Set when one block of the task is dragged: `task` then has that
       * block's date, time and length in place of its own, and the drop
       * changes the block.
       */
      blockId?: string;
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
      blockId?: string;
      task: Task;
      direction: DragDirection;
    }
  | (GoogleDrag & {
      type: "google-event";
      /**
       * Minutes from the item's start to the top of the dragged block: zero,
       * except on a continuation after midnight or a covered start. Unset
       * for an all-day bar.
       */
      grabOffsetMinutes?: number;
    })
  | (GoogleDrag & {
      type: "google-event-resize";
      direction: DragDirection;
    });

export type ActiveGoogleEventData = Extract<
  DragData,
  { type: "google-event" | "google-event-resize" }
>;
