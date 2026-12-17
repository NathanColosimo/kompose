import type {
  TaskBlockDecoded,
  TaskSelectDecoded,
  UpdateScope,
  UpdateTaskBlockInput,
} from "@kompose/api/routers/task/contract";
import type { Event as GoogleEvent } from "@kompose/google-cal/schema";
import { canSplitGoogleSeries } from "@kompose/state/google-event-recurrence";
import { withEditedTime } from "@kompose/state/google-event-times";
import type { UpdateGoogleEventInput } from "@kompose/state/hooks/use-google-event-mutations";
import {
  eventSaveDescription,
  eventSaveDisabledScopes,
} from "@kompose/state/recurrence-scope-options";
import type { Temporal } from "temporal-polyfill";
import { saveFacts } from "../events/event-edit-utils";
import { durationInMinutes, edgeDay, resizedRange } from "./helpers";
import type { ActiveGoogleEventData, DragData, DragDirection } from "./types";

export interface TaskDropUpdate {
  id: string;
  scope: UpdateScope;
  task: {
    /** Only a resize sets the length of following occurrences. */
    durationMinutes?: number;
    startDate: Temporal.PlainDate;
    startTime: Temporal.PlainTime;
  };
}

/** What a drop moves: a task's own slot, or a split task's block. */
type DroppedSlot = Pick<
  TaskSelectDecoded,
  "durationMinutes" | "startDate" | "startTime"
>;

/** The slot's new start, or null for a drop back where it already was. */
function movedStart(slot: DroppedSlot, targetDateTime: Temporal.ZonedDateTime) {
  if (
    slot.startDate?.equals(targetDateTime.toPlainDate()) &&
    slot.startTime?.equals(targetDateTime.toPlainTime())
  ) {
    return null;
  }
  return {
    startDate: targetDateTime.toPlainDate(),
    startTime: targetDateTime.toPlainTime(),
  };
}

/** A drop back where the task already was changes nothing, so it returns null. */
export function buildTaskMoveUpdate(
  task: TaskSelectDecoded,
  targetDateTime: Temporal.ZonedDateTime
): TaskDropUpdate | null {
  const moved = movedStart(task, targetDateTime);
  // Default scope; CalendarDndProvider asks for scope on recurring tasks.
  return moved && { id: task.id, scope: "this", task: moved };
}

/** A split task's block, moved on its own; its worked minutes stay. */
export function buildBlockMoveUpdate(
  block: TaskBlockDecoded,
  targetDateTime: Temporal.ZonedDateTime
): UpdateTaskBlockInput | null {
  const moved = movedStart(block, targetDateTime);
  return moved && { block: moved, blockId: block.id };
}

/**
 * A drop on the sidebar's list: Today's day without a time, or no day for
 * any other list. A task already there returns null, as a save would still
 * move it to the top of the Inbox.
 */
export function buildTaskUnscheduleUpdate(
  task: TaskSelectDecoded,
  startDate: Temporal.PlainDate | null
) {
  const sameDay =
    startDate === null
      ? task.startDate === null
      : Boolean(task.startDate?.equals(startDate));
  if (sameDay && task.startTime === null) {
    return null;
  }
  return {
    id: task.id,
    // Just this occurrence.
    scope: "this" as const,
    task: {
      durationMinutes: task.durationMinutes,
      startDate,
      startTime: null,
    },
  };
}

/** The slot's times after dragging one edge, or null if they don't change. */
function resizedTimes({
  slot,
  targetDateTime,
  direction,
  timeZone,
}: {
  slot: DroppedSlot;
  targetDateTime: Temporal.ZonedDateTime;
  direction: DragDirection;
  timeZone: string;
}) {
  if (!(slot.startDate && slot.startTime)) {
    return null;
  }
  const originalStart = slot.startDate.toZonedDateTime({
    plainTime: slot.startTime,
    timeZone,
  });
  const range = resizedRange({
    direction,
    end: originalStart.add({ minutes: slot.durationMinutes }),
    start: originalStart,
    target: targetDateTime,
  });
  if (
    !range ||
    (range.start.equals(originalStart) &&
      durationInMinutes(range.start, range.end) === slot.durationMinutes)
  ) {
    return null;
  }
  return {
    durationMinutes: durationInMinutes(range.start, range.end),
    startDate: range.start.toPlainDate(),
    startTime: range.start.toPlainTime(),
  };
}

interface ResizeDrop {
  direction: DragDirection;
  targetDateTime: Temporal.ZonedDateTime;
  timeZone: string;
}

export function buildTaskResizeUpdate({
  task,
  ...drop
}: ResizeDrop & { task: TaskSelectDecoded }): TaskDropUpdate | null {
  const times = resizedTimes({ ...drop, slot: task });
  return times && { id: task.id, scope: "this", task: times };
}

export function buildBlockResizeUpdate({
  block,
  ...drop
}: ResizeDrop & { block: TaskBlockDecoded }): UpdateTaskBlockInput | null {
  const times = resizedTimes({ ...drop, slot: block });
  return times && { block: times, blockId: block.id };
}

/** Keep the UTC offset but omit Temporal annotations that Google does not accept. */
function toGoogleDateTime(dateTime: Temporal.ZonedDateTime): string {
  return dateTime.toString({
    calendarName: "never",
    timeZoneName: "never",
  });
}

/** The server updates the master for "all", and for "following" on the
 * first occurrence. That update preserves both the date and the all-day kind. */
export function googleDropScopes(
  event: GoogleEvent,
  edited: GoogleEvent,
  series: { data?: GoogleEvent; ruleReady: boolean; ruleFailed: boolean },
  timeZone: string
) {
  const changes = {
    ...saveFacts({ edited, event, timeZone }),
    calendarMoved: false,
    patternChanged: false,
    seriesRuleFailed: series.ruleFailed,
    seriesRuleLoaded: series.ruleReady,
  };
  const standard = {
    disabled: eventSaveDisabledScopes(changes),
    description: eventSaveDescription(changes),
  };
  const master = series.data;
  if (!(master && series.ruleReady)) {
    return standard;
  }
  const original = event.originalStartTime ?? event.start;
  // Compare the same ISO values as the server, including all-day dates.
  const instant = (start: GoogleEvent["start"]) =>
    Date.parse(start.dateTime ?? start.date ?? "");
  const first = instant(original) <= instant(master.start);
  // combineDateAndTime on the server keeps the date before the T. That
  // date can change even when the drop stays on the same displayed day.
  const seriesStart = first ? master.start : original;
  const seriesDayChanged =
    seriesStart.dateTime?.slice(0, 10) !== edited.start.dateTime?.slice(0, 10);
  const converted =
    Boolean(edited.start.date) !== Boolean(event.start.date) ||
    Boolean(edited.start.date) !== Boolean(master.start.date);
  const changesDayOrKind = changes.dateMoved || seriesDayChanged || converted;
  if (
    !(
      first ||
      canSplitGoogleSeries(
        master.recurrence,
        edited.start,
        changesDayOrKind,
        timeZone
      )
    )
  ) {
    return {
      disabled: changesDayOrKind
        ? { all: true, following: true }
        : { following: true },
      description:
        "This and following can’t preserve this repeat pattern at the new start.",
    };
  }
  if (!changesDayOrKind) {
    return standard;
  }
  return {
    disabled: { all: true, following: first },
    description: first
      ? "Only this occurrence can change. Both series options keep the first event’s date and all-day setting."
      : "Entire series keeps the original date and all-day setting.",
  };
}

type EventMove = Extract<DragData, { type: "google-event" }>;

function googleUpdate(
  data: ActiveGoogleEventData,
  times: Pick<GoogleEvent, "start" | "end">
): UpdateGoogleEventInput {
  const { event } = data;
  return {
    accountId: data.accountId,
    calendarId: data.calendarId,
    eventId: event.id,
    event: {
      ...event,
      start: withEditedTime(event.start, times.start),
      end: withEditedTime(event.end, times.end),
    },
  };
}

function timedUpdate(
  data: ActiveGoogleEventData,
  start: Temporal.ZonedDateTime,
  end: Temporal.ZonedDateTime
) {
  const timeZone = data.event.start.timeZone ?? start.timeZoneId;
  const at = (time: Temporal.ZonedDateTime) => ({
    dateTime: toGoogleDateTime(time.withTimeZone(timeZone)),
    timeZone,
  });
  return googleUpdate(data, { start: at(start), end: at(end) });
}

/** Shift the whole span, even when only its middle is on screen. Google ends are exclusive. */
export function buildAllDayUpdate(data: EventMove, days: number) {
  if (data.event.start.date && days === 0) {
    return null;
  }
  const first = data.start.toPlainDate();
  const last = data.end.equals(data.start)
    ? first
    : edgeDay("end", data.start, data.end);
  return googleUpdate(data, {
    start: { date: first.add({ days }).toString() },
    end: { date: last.add({ days: days + 1 }).toString() },
  });
}

/** As on iPad, a bar dropped into the hours gets one hour. */
export function movedEventEnd(data: EventMove, start: Temporal.ZonedDateTime) {
  return start.add({
    minutes: data.event.start.date
      ? 60
      : durationInMinutes(data.start, data.end, 0),
  });
}

/** A drop back where the event already was changes nothing, so it returns null. */
export function buildGoogleMoveUpdate(
  data: EventMove,
  start: Temporal.ZonedDateTime
): UpdateGoogleEventInput | null {
  if (!data.event.start.date && start.equals(data.start)) {
    return null;
  }
  return timedUpdate(data, start, movedEventEnd(data, start));
}

export function buildGoogleResizeUpdate({
  data,
  targetDateTime,
}: {
  data: Extract<DragData, { type: "google-event-resize" }>;
  targetDateTime: Temporal.ZonedDateTime;
}) {
  const range = resizedRange({
    direction: data.direction,
    end: data.end,
    start: data.start,
    target: targetDateTime,
  });
  if (
    !range ||
    (range.start.equals(data.start) && range.end.equals(data.end))
  ) {
    return null;
  }
  return timedUpdate(data, range.start, range.end);
}
