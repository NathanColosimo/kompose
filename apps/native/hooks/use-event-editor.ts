import type {
  Event as GoogleEvent,
  RecurrenceScope,
  SendUpdates,
} from "@kompose/google-cal/schema";
import { timezoneAtom } from "@kompose/state/atoms/current-date";
import { pastelizeColor } from "@kompose/state/atoms/google-colors";
import {
  googleAccountsDataAtom,
  googleCalendarsDataAtom,
  googleCalendarsLoadingAtom,
  resolvedVisibleCalendarIdsAtom,
} from "@kompose/state/atoms/google-data";
import type { CalendarIdentifier } from "@kompose/state/atoms/visible-calendars";
import { isCalendarVisible } from "@kompose/state/atoms/visible-calendars";
import { eventCreationBlockedReason } from "@kompose/state/event-creation";
import {
  calendarEventEditBlockReason,
  canWriteCalendar,
} from "@kompose/state/google-event-editability";
import { guestsChanged } from "@kompose/state/google-event-guests";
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
import type { ParsedTask } from "@kompose/task-parser/parser";
import { atom, useAtomValue } from "jotai";
import type { Dispatch, SetStateAction } from "react";
import { Alert } from "react-native";
import { Temporal } from "temporal-polyfill";
import type {
  CalendarOption,
  CreateEventDraft,
  EditEventDraft,
  EventDraft,
} from "@/components/calendar/calendar-editor-types";
import { readEventTitle } from "@/components/calendar/event-reading";
import { draftTimes } from "@/components/calendar/event-times";
import type { TitleReading } from "@/hooks/use-task-editor";
import { changedFields } from "@/hooks/use-task-editor";
import {
  askEventSaveScope,
  askGuestInvitations,
  askScope,
} from "@/lib/scope-alert";

/**
 * The draft the event page opens on. An event has no address of its own
 * (it comes from Google per calendar and time window), so whoever opens the
 * page sets this, then pushes `/event`.
 */
export const eventEditorDraftAtom = atom<EventDraft | null>(null);

/** A calendar's value in a menu of calendars. */
export function calendarKey({ accountId, calendarId }: CalendarIdentifier) {
  return `${accountId}::${calendarId}`;
}

/**
 * The calendar a new event goes on: the first shown calendar the user can
 * write to, so it doesn't land somewhere hidden (as on web). Without one,
 * `blockedReason` says why a new event can't be made.
 */
export function useNewEventCalendar(): {
  blockedReason: string | null;
  calendar: CalendarOption | undefined;
} {
  const googleCalendars = useAtomValue(googleCalendarsDataAtom);
  const visibleCalendarIds = useAtomValue(resolvedVisibleCalendarIdsAtom);
  const hasGoogleAccount = useAtomValue(googleAccountsDataAtom).length > 0;
  const loading = useAtomValue(googleCalendarsLoadingAtom);
  const shown = googleCalendars.find(
    (entry) =>
      canWriteCalendar(entry.calendar.accessRole) &&
      isCalendarVisible(visibleCalendarIds, entry.accountId, entry.calendar.id)
  );
  if (!shown) {
    return {
      blockedReason: eventCreationBlockedReason({ hasGoogleAccount, loading }),
      calendar: undefined,
    };
  }
  return {
    blockedReason: null,
    calendar: {
      accessRole: shown.calendar.accessRole ?? null,
      accountId: shown.accountId,
      calendarId: shown.calendar.id,
      color: shown.calendar.backgroundColor ?? null,
      label: shown.calendar.summary ?? "Calendar",
    },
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
    attendees: [],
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

/** The draft for editing `event`, its times shown in `timeZone`. */
export function draftFromEvent(
  { accountId, calendarId, event }: CalendarIdentifier & { event: GoogleEvent },
  timeZone: string
): EditEventDraft {
  const calendar = { accountId, calendarId };
  const fields = {
    attendees: event.attendees ?? [],
    calendar,
    colorId: event.colorId ?? null,
    conferenceData: event.conferenceData ?? null,
    description: event.description ?? "",
    eventId: event.id,
    location: event.location ?? "",
    mode: "edit",
    recurrence: event.recurrence ?? [],
    reminders: event.reminders,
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

/** An event can't end before it starts: the end moves up to the start. */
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

/**
 * What the user has set by hand in the editor. Every other field follows the
 * event, or for a new event what the model reads in its title.
 */
export type EventEdits = Partial<Omit<CreateEventDraft, "mode">>;

/** The model's reading of a new event's title, from `useMagicTask`. */
export type EventTitleReading = Pick<TitleReading, "parse" | "resolve">;

/**
 * The repeat to send with a save: only when it changed, so an empty list
 * means "doesn't repeat" and leaving it out keeps the series' pattern.
 */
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

/**
 * The event editor's draft and what it can do with it. `reading` reads a
 * new event's title for its day, start time, length and repeat; it is null
 * for an existing event. Every action that finishes the edit writes optimistically
 * and calls `onClose` at once; a write that fails shows the app's error
 * alert. See documents/mobile-event-editor.md.
 */
export function useEventEditor({
  editsState: [edits, setEdits],
  initialDraft,
  onClose,
  onCreate,
  reading,
}: {
  editsState: [EventEdits, Dispatch<SetStateAction<EventEdits>>];
  initialDraft: EventDraft;
  onClose: () => void;
  /** A new event, as it is sent: after `onClose`, once the title is read. */
  onCreate?: (event: EventDraft, title: string) => void;
  reading: EventTitleReading | null;
}) {
  const appTimeZone = useAtomValue(timezoneAtom);
  const googleCalendars = useAtomValue(googleCalendarsDataAtom);
  const { createEvent, updateEvent, deleteEvent } = useGoogleEventMutations();
  const moveEvent = useMoveGoogleEventMutation();

  const typedTitle = (edits.summary ?? initialDraft.summary).trim();
  // While a newer reading runs, the one shown is of earlier text.
  const { draft: untouched, title: readTitle } = readEventTitle(
    initialDraft,
    reading?.parse.task ?? null,
    appTimeZone,
    reading?.parse.status === "done" ? typedTitle : undefined
  );
  const draft = withEndAfterStart({ ...untouched, ...edits });
  const savedTitle = readTitle ?? typedTitle;

  function updateDraft(updater: (previous: EventDraft) => EventDraft) {
    setEdits((current) => {
      const shown = withEndAfterStart({ ...untouched, ...current });
      // Only what this change touched becomes the user's own.
      return {
        ...current,
        ...changedFields(shown, withEndAfterStart(updater(shown))),
      };
    });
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
    .map((entry) => ({
      accessRole: entry.calendar.accessRole ?? null,
      accountId: entry.accountId,
      calendarId: entry.calendar.id,
      color: entry.calendar.backgroundColor ?? null,
      label: entry.calendar.summary ?? "Calendar",
    }));
  // Where the event can go, for a Calendar menu: the calendars the user can
  // write to, each in the colour its events are drawn in.
  const calendarMenu = {
    onChange: (key: string) => {
      const picked = calendarOptions.find(
        (option) => calendarKey(option) === key
      );
      if (picked) {
        updateDraft((current) => ({
          ...current,
          calendar: {
            accountId: picked.accountId,
            calendarId: picked.calendarId,
          },
        }));
      }
    },
    options: calendarOptions
      .filter((option) => canWriteCalendar(option.accessRole))
      .map((option) => ({
        color: pastelizeColor(option.color),
        label: option.label,
        value: calendarKey(option),
      })),
    value: calendarKey(draft.calendar),
  };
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

  /** `from` as Google takes it, titled `summary`. */
  function payloadOf(from: EventDraft, summary: string) {
    const times = draftTimes(from, appTimeZone, seriesTimeZone, sourceEvent);
    return {
      attendees: from.attendees,
      colorId: from.colorId ?? undefined,
      conferenceData: from.conferenceData ?? undefined,
      description: from.description.trim() || undefined,
      end: times.end,
      location: from.location.trim() || undefined,
      recurrence: recurrenceToSend(from, seriesRecurrence),
      reminders: from.reminders,
      start: times.start,
      summary,
    };
  }

  function commitUpdate(
    current: EditEventDraft,
    scope: RecurrenceScope,
    sendUpdates: SendUpdates | undefined
  ) {
    const { accountId, calendarId } = current.sourceCalendar;
    const payload = payloadOf(current, current.summary.trim());
    // For the series, only what the user changed: a rescheduled
    // occurrence's own title or guests don't spread to it.
    const event =
      scope === "this"
        ? { ...current.sourceEvent, ...payload }
        : {
            id: current.eventId,
            ...seriesEditFields({
              edited: payload,
              occurrence: current.sourceEvent,
            }),
            attendees: guestsChanged(
              current.sourceEvent.attendees,
              current.attendees
            )
              ? current.attendees
              : undefined,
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
        sendUpdates,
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

  /** What a save changes, for the scopes it can apply to. */
  function saveChanges(current: EditEventDraft): EventSaveChanges {
    const occurrence = current.sourceEvent;
    let originalDay: Temporal.PlainDate | undefined;
    if (occurrence.start.date) {
      originalDay = Temporal.PlainDate.from(occurrence.start.date);
    } else if (occurrence.start.dateTime) {
      originalDay = Temporal.Instant.from(occurrence.start.dateTime)
        .toZonedDateTimeISO(appTimeZone)
        .toPlainDate();
    }
    return {
      calendarMoved:
        current.calendar.calendarId !== current.sourceCalendar.calendarId,
      dateMoved: !originalDay?.equals(current.startDate),
      patternChanged: sentRecurrence !== undefined,
      seriesRuleFailed: series.ruleFailed,
      seriesRuleLoaded: Boolean(
        occurrence.recurrence?.length || series.ruleReady
      ),
    };
  }

  /** Whether `current` is part of a series, as saved. */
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
  // With nothing changed there is nothing to write, and no scope to ask for.
  const canSave = savedTitle.length > 0 && endsInOrder && hasChanges;

  function save() {
    if (!canSave) {
      return;
    }
    // Changed guests are emailed, or not, as the user says.
    askGuestInvitations(
      guestsChanged(initialDraft.attendees, draft.attendees),
      commit
    );
  }

  function commit(sendUpdates: SendUpdates | undefined) {
    if (draft.mode === "create") {
      const create = (finalRead: ParsedTask | null) => {
        const final = readEventTitle(
          initialDraft,
          finalRead,
          appTimeZone,
          typedTitle
        );
        const event = withEndAfterStart({ ...final.draft, ...edits });
        const title = final.title ?? typedTitle;
        createEvent.mutate({
          accountId: event.calendar.accountId,
          calendarId: event.calendar.calendarId,
          event: payloadOf(event, title),
          failureMessage: CREATE_FAILED,
          sendUpdates,
        });
        onCreate?.(event, title);
      };
      onClose();
      if (reading && reading.parse.status !== "done") {
        // ✓ can beat the model's first load; wait for its reading of the title.
        reading.resolve().then(create);
      } else {
        create(reading?.parse.task ?? null);
      }
      return;
    }
    if (!repeats(draft)) {
      commitUpdate(draft, "this", sendUpdates);
      return;
    }
    askEventSaveScope(
      saveChanges(draft),
      (scope) => commitUpdate(draft, scope, sendUpdates),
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
    // No undo: confirm first.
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

  return {
    calendarMenu,
    calendarOptions,
    canSave,
    draft,
    hasChanges,
    /** Why the event can't be changed here, when it can't. */
    readOnlyReason: sourceEvent
      ? calendarEventEditBlockReason(
          sourceEvent,
          sourceCalendarOption?.accessRole
        )
      : null,
    repeat: {
      day: repeatDay,
      /** The series' rule didn't load: its repeat can't be edited. */
      failed: series.ruleFailed,
      pattern: repeatPattern,
      /** The repeat is what was read in a new event's title. */
      read:
        untouched.recurrence !== initialDraft.recurrence && !edits.recurrence,
      retry: series.retry,
      rule: repeatRule,
      setRule: setRepeatRule,
      /** What the Repeat row says, while the series loads too. */
      shown: occurrenceRepeatShown({
        edited: Boolean(draft.recurrenceEdited),
        recurrence,
        seriesRecurrence,
        unusable: series.ruleUnavailable,
      }),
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
    },
    requestDelete,
    save,
    /** The title a save gives the event: a new one's without what was read. */
    savedTitle,
    updateDraft,
  };
}

export type EventRepeat = ReturnType<typeof useEventEditor>["repeat"];
