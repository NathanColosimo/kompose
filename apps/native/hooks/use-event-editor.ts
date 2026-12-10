import type {
  Event as GoogleEvent,
  RecurrenceScope,
} from "@kompose/google-cal/schema";
import { timezoneAtom } from "@kompose/state/atoms/current-date";
import type { CalendarWithSource } from "@kompose/state/atoms/google-data";
import { googleCalendarsDataAtom } from "@kompose/state/atoms/google-data";
import type { CalendarIdentifier } from "@kompose/state/atoms/visible-calendars";
import { describeEventRecurrence } from "@kompose/state/event-recurrence-words";
import { calendarEventEditBlockReason } from "@kompose/state/google-event-editability";
import type { EventRecurrencePattern } from "@kompose/state/google-event-recurrence";
import {
  buildGoogleEventRecurrenceRule,
  eventTimeZone,
  getPrimaryRecurrenceRule,
  isRecurringGoogleEvent,
  occurrenceRepeatShown,
  parseGoogleEventRecurrenceRule,
  repeatChanged,
  setPrimaryRecurrenceRule,
} from "@kompose/state/google-event-recurrence";
import { withEditedTime } from "@kompose/state/google-event-times";
import { useGoogleEventMutations } from "@kompose/state/hooks/use-google-event-mutations";
import { useMoveGoogleEventMutation } from "@kompose/state/hooks/use-move-google-event-mutation";
import { useRecurringEventMaster } from "@kompose/state/hooks/use-recurring-event-master";
import type { EventSaveChanges } from "@kompose/state/recurrence-scope-options";
import {
  RECURRENCE_SCOPE_OPTIONS,
  SCOPE_DIALOG_COPY,
} from "@kompose/state/recurrence-scope-options";
import {
  savedSeriesRecurrence,
  seriesEditFields,
} from "@kompose/state/series-edit";
import { atom, useAtomValue } from "jotai";
import { useState } from "react";
import { Alert } from "react-native";
import { Temporal } from "temporal-polyfill";
import type {
  CalendarOption,
  CreateEventDraft,
  EditEventDraft,
  EventDraft,
} from "@/components/calendar/calendar-editor-types";
import { draftTimes } from "@/components/calendar/event-times";
import { askEventSaveScope, askScope } from "@/lib/scope-alert";

/** An event has no address of its own, so whoever opens `/event` sets this first. */
export const eventEditorDraftAtom = atom<EventDraft | null>(null);

function calendarOption(entry: CalendarWithSource): CalendarOption {
  return {
    accessRole: entry.calendar.accessRole ?? null,
    accountId: entry.accountId,
    calendarId: entry.calendar.id,
    color: entry.calendar.backgroundColor ?? null,
    label: entry.calendar.summary ?? "Calendar",
  };
}

/** A new 30-minute event starting `minutes` after midnight on `day`. */
export function newEventDraft(
  calendar: CalendarIdentifier,
  day: Temporal.PlainDate,
  minutes: number
): CreateEventDraft {
  const startTime = Temporal.PlainTime.from({
    hour: Math.floor(minutes / 60),
    minute: minutes % 60,
  });
  // Onto the next day from 11:45 PM.
  const end = day.toPlainDateTime(startTime).add({ minutes: 30 });
  return {
    allDay: false,
    calendar,
    colorId: null,
    conferenceData: null,
    description: "",
    endDate: end.toPlainDate(),
    endTime: end.toPlainTime(),
    location: "",
    mode: "create",
    recurrence: [],
    startDate: day,
    startTime,
    summary: "",
  };
}

export function draftFromEvent(
  { accountId, calendarId, event }: CalendarIdentifier & { event: GoogleEvent },
  timeZone: string
): EditEventDraft {
  const calendar = { accountId, calendarId };
  const fields = {
    calendar,
    colorId: event.colorId ?? null,
    conferenceData: event.conferenceData ?? null,
    description: event.description ?? "",
    eventId: event.id,
    location: event.location ?? "",
    mode: "edit",
    recurrence: event.recurrence ?? [],
    sourceCalendar: calendar,
    sourceEvent: event,
    summary: event.summary ?? "",
  } as const;
  if (event.start.dateTime && event.end.dateTime) {
    const start = Temporal.Instant.from(
      event.start.dateTime
    ).toZonedDateTimeISO(timeZone);
    const end = Temporal.Instant.from(event.end.dateTime).toZonedDateTimeISO(
      timeZone
    );
    return {
      ...fields,
      allDay: false,
      endDate: end.toPlainDate(),
      endTime: end.toPlainTime(),
      startDate: start.toPlainDate(),
      startTime: start.toPlainTime(),
    };
  }
  if (!event.start.date) {
    throw new Error("A Google event has a start date or a start time.");
  }
  const startDate = Temporal.PlainDate.from(event.start.date);
  // Google's all-day end date is the day after the last one.
  const lastDate = event.end.date
    ? Temporal.PlainDate.from(event.end.date).subtract({ days: 1 })
    : startDate;
  return {
    ...fields,
    allDay: true,
    endDate:
      Temporal.PlainDate.compare(lastDate, startDate) < 0
        ? startDate
        : lastDate,
    endTime: null,
    startDate,
    startTime: null,
  };
}

function withEndAfterStart(draft: EventDraft): EventDraft {
  const endDate =
    Temporal.PlainDate.compare(draft.endDate, draft.startDate) < 0
      ? draft.startDate
      : draft.endDate;
  const endsEarlyThatDay =
    !draft.allDay &&
    draft.startTime !== null &&
    draft.endTime !== null &&
    endDate.equals(draft.startDate) &&
    Temporal.PlainTime.compare(draft.endTime, draft.startTime) < 0;
  return {
    ...draft,
    endDate,
    endTime: endsEarlyThatDay ? draft.startTime : draft.endTime,
  };
}

/** Undefined keeps the series' pattern; an empty list means "doesn't repeat". */
function recurrenceToSend(
  draft: EventDraft,
  seriesRecurrence: string[]
): string[] | undefined {
  if (draft.mode === "create") {
    return draft.recurrence.length > 0 ? draft.recurrence : undefined;
  }
  const changed = repeatChanged({
    edited: Boolean(draft.recurrenceEdited),
    recurrence: draft.recurrence,
    source: savedSeriesRecurrence(draft.sourceEvent, seriesRecurrence),
  });
  return changed ? draft.recurrence : undefined;
}

// The page has closed by the time a write fails, so these say what didn't
// happen rather than what's still in the editor.
const CREATE_FAILED = "Couldn't create the event.";
const SAVE_FAILED = "Couldn't save your changes to the event.";
const DELETE_FAILED = "Couldn't delete the event.";
const SAVED_NOT_MOVED =
  "Saved your changes, but couldn't move the event to the other calendar.";

export function useEventEditor({
  initialDraft,
  onClose,
}: {
  initialDraft: EventDraft;
  onClose: () => void;
}) {
  const appTimeZone = useAtomValue(timezoneAtom);
  const googleCalendars = useAtomValue(googleCalendarsDataAtom);
  const { createEvent, updateEvent, deleteEvent } = useGoogleEventMutations();
  const moveEvent = useMoveGoogleEventMutation();
  const [draft, setDraft] = useState(initialDraft);

  function updateDraft(updater: (previous: EventDraft) => EventDraft) {
    setDraft((current) => withEndAfterStart(updater(current)));
  }

  const sourceEvent = draft.mode === "edit" ? draft.sourceEvent : undefined;
  const series = useRecurringEventMaster({
    accountId: initialDraft.calendar.accountId,
    calendarId: initialDraft.calendar.calendarId,
    enabled: draft.mode === "edit",
    event: sourceEvent ?? null,
  });
  const seriesRecurrence = series.data?.recurrence ?? [];
  // An occurrence carries no rule of its own: until the user changes the
  // repeat, the form's is its series', which can load after the page opens.
  const recurrence =
    sourceEvent?.recurringEventId &&
    !series.ruleUnavailable &&
    !draft.recurrenceEdited
      ? seriesRecurrence
      : draft.recurrence;
  const repeatRule = getPrimaryRecurrenceRule(recurrence);
  const repeatPattern = parseGoogleEventRecurrenceRule(repeatRule);

  /** Sets the series' rule (null: doesn't repeat), keeping its other lines. */
  function setRepeatRule(rule: string | null) {
    updateDraft((current) => ({
      ...current,
      recurrence: setPrimaryRecurrenceRule(recurrence, rule),
      recurrenceEdited: true,
    }));
  }

  // Editing keeps the event within its account; a new one can go anywhere.
  const calendarOptions: CalendarOption[] = googleCalendars
    .filter(
      (entry) =>
        draft.mode === "create" ||
        entry.accountId === draft.sourceCalendar.accountId
    )
    .map(calendarOption);
  const sourceCalendarOption =
    draft.mode === "edit"
      ? calendarOptions.find(
          (option) => option.calendarId === draft.sourceCalendar.calendarId
        )
      : undefined;

  // An existing event keeps its own zone (Google repeats a series in its
  // start's zone); a new one takes the app's.
  const seriesTimeZone = eventTimeZone(sourceEvent, appTimeZone);
  const sentTimes = draftTimes(draft, appTimeZone, seriesTimeZone, sourceEvent);
  // The form keeps the end after the start; this also covers the hour a DST
  // change repeats, read from the same instants as the save.
  const endsInOrder = sentTimes.allDay
    ? Temporal.PlainDate.compare(sentTimes.end.date, sentTimes.start.date) > 0
    : Temporal.Instant.compare(
        sentTimes.end.dateTime,
        sentTimes.start.dateTime
      ) >= 0;

  const sentRecurrence = recurrenceToSend(draft, seriesRecurrence);
  const payload = {
    colorId: draft.colorId ?? undefined,
    conferenceData: draft.conferenceData ?? undefined,
    description: draft.description.trim() || undefined,
    end: sentTimes.end,
    location: draft.location.trim() || undefined,
    recurrence: sentRecurrence,
    start: sentTimes.start,
    summary: draft.summary.trim(),
  };

  function commitUpdate(current: EditEventDraft, scope: RecurrenceScope) {
    const { accountId, calendarId } = current.sourceCalendar;
    // For the series, only what the user changed: a rescheduled
    // occurrence's own title doesn't spread to it, and a field the editor
    // never showed (guests, say) can't carry an old copy onto the series.
    const event =
      scope === "this"
        ? { ...current.sourceEvent, ...payload }
        : {
            id: current.eventId,
            ...seriesEditFields({
              edited: payload,
              occurrence: current.sourceEvent,
            }),
            recurrence: payload.recurrence,
          };
    const destinationCalendarId =
      current.calendar.calendarId === calendarId
        ? null
        : current.calendar.calendarId;
    updateEvent
      .mutateAsync({
        accountId,
        calendarId,
        event: {
          ...event,
          end: withEditedTime(current.sourceEvent.end, payload.end),
          start: withEditedTime(current.sourceEvent.start, payload.start),
        },
        eventId: current.eventId,
        failureMessage: SAVE_FAILED,
        recurrenceScope: scope,
      })
      // A new calendar is a second write, with the ID the first returned.
      .then((saved) =>
        destinationCalendarId
          ? moveEvent.mutateAsync({
              accountId,
              calendarId,
              destinationCalendarId,
              eventId: saved.id,
              failureMessage: SAVED_NOT_MOVED,
              scope,
            })
          : null
      )
      // Each write reports its own failure.
      .catch(() => null);
    onClose();
  }

  function saveChanges(current: EditEventDraft): EventSaveChanges {
    return {
      calendarMoved:
        current.calendar.calendarId !== current.sourceCalendar.calendarId,
      // The draft opened on the occurrence's own day (`draftFromEvent`).
      dateMoved: !initialDraft.startDate.equals(current.startDate),
      patternChanged: sentRecurrence !== undefined,
      seriesRuleFailed: series.ruleFailed,
      seriesRuleLoaded: Boolean(
        current.sourceEvent.recurrence?.length || series.ruleReady
      ),
    };
  }

  function repeats(current: EditEventDraft): boolean {
    return (
      isRecurringGoogleEvent({
        event: current.sourceEvent,
        masterRecurrence: savedSeriesRecurrence(
          current.sourceEvent,
          seriesRecurrence
        ),
      }) || Boolean(current.sourceEvent.originalStartTime)
    );
  }

  const hasChanges = JSON.stringify(draft) !== JSON.stringify(initialDraft);
  const canSave = draft.summary.trim().length > 0 && endsInOrder && hasChanges;

  function save() {
    if (!canSave) {
      return;
    }
    if (draft.mode === "create") {
      createEvent.mutate({
        accountId: draft.calendar.accountId,
        calendarId: draft.calendar.calendarId,
        event: payload,
        failureMessage: CREATE_FAILED,
      });
      onClose();
      return;
    }
    if (!repeats(draft)) {
      commitUpdate(draft, "this");
      return;
    }
    askEventSaveScope(
      saveChanges(draft),
      (scope) => commitUpdate(draft, scope),
      series.retry
    );
  }

  function requestDelete() {
    if (draft.mode !== "edit") {
      return;
    }
    const { accountId, calendarId } = draft.sourceCalendar;
    const deleteIn = (scope: RecurrenceScope) => {
      deleteEvent.mutate({
        accountId,
        calendarId,
        eventId: draft.eventId,
        failureMessage: DELETE_FAILED,
        scope,
      });
      onClose();
    };
    if (repeats(draft)) {
      askScope({
        destructive: true,
        message: SCOPE_DIALOG_COPY.deleteEvent.description,
        onPick: deleteIn,
        options: RECURRENCE_SCOPE_OPTIONS,
        title: SCOPE_DIALOG_COPY.deleteEvent.title,
      });
      return;
    }
    Alert.alert("Delete event?", "This can't be undone.", [
      { style: "cancel", text: "Cancel" },
      { onPress: () => deleteIn("this"), style: "destructive", text: "Delete" },
    ]);
  }

  // The day the repeat's unstated days count from: the start, in the
  // series' zone.
  const repeatDay = sentTimes.allDay
    ? Temporal.PlainDate.from(sentTimes.start.date)
    : Temporal.Instant.from(sentTimes.start.dateTime)
        .toZonedDateTimeISO(seriesTimeZone)
        .toPlainDate();
  const repeatShown = occurrenceRepeatShown({
    edited: Boolean(draft.recurrenceEdited),
    recurrence,
    seriesRecurrence,
    unusable: series.ruleUnavailable,
  });

  return {
    calendarOptions,
    canSave,
    draft,
    hasChanges,
    readOnlyReason: sourceEvent
      ? calendarEventEditBlockReason(
          sourceEvent,
          sourceCalendarOption?.accessRole
        )
      : null,
    repeat: {
      day: repeatDay,
      failed: series.ruleFailed,
      pattern: repeatPattern,
      retry: series.retry,
      rule: repeatRule,
      setRule: setRepeatRule,
      shown: repeatShown,
      timeZone: seriesTimeZone,
      /** The series' rule can't be used yet (loading, or its load failed). */
      unavailable: series.ruleUnavailable,
      update: (patch: Partial<EventRecurrencePattern>) =>
        setRepeatRule(
          buildGoogleEventRecurrenceRule(
            { ...repeatPattern, ...patch },
            repeatRule
          )
        ),
      words: describeEventRecurrence({
        rules: repeatShown.rules,
        start: repeatDay,
        timeZone: seriesTimeZone,
      }),
    },
    requestDelete,
    save,
    updateDraft,
  };
}

export type EventRepeat = ReturnType<typeof useEventEditor>["repeat"];
