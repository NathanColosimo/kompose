import type { Active, Collision } from "@dnd-kit/core";
import type { Task, UpdateScope } from "@kompose/api/routers/task/contract";
import { isOthersMeeting } from "@kompose/google-cal/event-guests";
import type { Event as GoogleEvent } from "@kompose/google-cal/schema";
import {
  canSplitGoogleSeries,
  eventTimeZone,
} from "@kompose/state/google-event-recurrence";
import { withEditedTime } from "@kompose/state/google-event-times";
import type { UpdateGoogleEventInput } from "@kompose/state/hooks/use-google-event-mutations";
import {
  eventSaveDescription,
  eventSaveDisabledScopes,
  followingNote,
} from "@kompose/state/recurrence-scope-options";
import type { Temporal } from "temporal-polyfill";
import { saveFacts } from "../events/event-edit-utils";
import type { DropSlot } from "./day-column-slots";
import { slotDateTime } from "./day-column-slots";
import {
  durationInMinutes,
  edgeDay,
  MINUTES_STEP,
  resizedRange,
} from "./helpers";
import type { DragData, EventDragData, TaskDragData, TimeRange } from "./types";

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

/**
 * A drop on the all-day row or the sidebar's list: that day without a time, or
 * no day for any list but Today. A task already there returns null, as a save
 * would still move it to the top of the Inbox.
 */
export function buildTaskUnscheduleUpdate(
  task: Task,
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
    scope: "this" as const,
    task: {
      startDate,
      startTime: null,
    },
  };
}

/** A drop back where the item already was changes nothing, so it returns null. */
export function buildTaskUpdate(
  { direction, task, ...from }: TaskDragData,
  { end, start }: TimeRange
): TaskDropUpdate | null {
  if (from.start?.equals(start) && from.end?.equals(end)) {
    return null;
  }
  return {
    id: task.id,
    // Default scope; CalendarDndProvider asks for scope on recurring tasks.
    scope: "this",
    task: {
      ...(direction && { durationMinutes: durationInMinutes(start, end) }),
      startDate: start.toPlainDate(),
      startTime: start.toPlainTime(),
    },
  };
}

/** Keep the UTC offset but omit Temporal annotations that Google does not accept. */
function toGoogleDateTime(dateTime: Temporal.ZonedDateTime): string {
  return dateTime.toString({
    calendarName: "never",
    timeZoneName: "never",
  });
}

// Compare the same ISO values as the server, including all-day dates.
const startInstant = (start: GoogleEvent["start"]) =>
  Date.parse(start.dateTime ?? start.date ?? "");

/** The server updates the master for "all", and for "following" on the
 * first occurrence. A drop on another day offers neither. */
export function googleDropScopes(
  event: GoogleEvent,
  edited: GoogleEvent,
  series: { data?: GoogleEvent; ruleReady: boolean; ruleFailed: boolean },
  timeZone: string
) {
  const changes = {
    ...saveFacts({ edited, event, timeZone }),
    calendarMoved: false,
    othersMeeting: isOthersMeeting(event),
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
  const first = startInstant(original) <= startInstant(master.start);
  // The day in the series' own zone can change even when the drop stays on
  // the same displayed day.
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
    disabled: { all: true, following: first || changes.othersMeeting },
    description: first
      ? "Only this occurrence can change. Both series options keep the first event’s date and all-day setting."
      : `Entire series keeps the original date and all-day setting.${followingNote(changes)}`,
  };
}

function googleUpdate(
  { source: { accountId, calendarId, event } }: EventDragData,
  times: Pick<GoogleEvent, "start" | "end">
): UpdateGoogleEventInput {
  return {
    accountId,
    calendarId,
    eventId: event.id,
    event: {
      ...event,
      start: withEditedTime(event.start, times.start),
      end: withEditedTime(event.end, times.end),
    },
  };
}

/** Shift the whole span, even when only its middle is on screen. Google ends are exclusive. */
export function buildAllDayUpdate(data: EventDragData, days: number) {
  if (data.source.event.start.date && days === 0) {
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

/** A drop back where the event already was changes nothing, so it returns null. */
export function buildEventUpdate(
  data: EventDragData,
  { end, start }: TimeRange
): UpdateGoogleEventInput | null {
  const { event } = data.source;
  if (!event.start.date && start.equals(data.start) && end.equals(data.end)) {
    return null;
  }
  const timeZone = eventTimeZone(event, start.timeZoneId);
  const at = (time: Temporal.ZonedDateTime) => ({
    dateTime: toGoogleDateTime(time.withTimeZone(timeZone)),
    timeZone,
  });
  return googleUpdate(data, { start: at(start), end: at(end) });
}

/**
 * The item's times if it's let go now, or null off the hours. Its block shows
 * them and the drop saves them.
 */
export function draggedRange({
  active,
  collisions,
}: {
  active: Active | null;
  collisions: Collision[] | null;
}): TimeRange | null {
  const data = active?.data.current as DragData | undefined;
  // The item can go while it's held.
  if (!data?.itemId) {
    return null;
  }
  const slot = collisions?.[0]?.data?.slot as DropSlot | undefined;
  const target = slot && slotDateTime(slot);
  if (data.direction) {
    const range =
      target &&
      resizedRange({
        ...data,
        // An end takes in the slot it's on.
        target:
          data.direction === "end"
            ? target.add({ minutes: MINUTES_STEP })
            : target,
      });
    return range ?? data;
  }
  if (!target) {
    return null;
  }
  const start = target.subtract({ minutes: data.grabOffsetMinutes ?? 0 });
  return { end: start.add({ minutes: data.minutes }), start };
}
