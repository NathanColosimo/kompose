import { pastelizeColor } from "@kompose/google-cal/colors";
import { eventTitle } from "@kompose/google-cal/event-title";
import type {
  Event as GoogleEvent,
  RecurrenceScope,
} from "@kompose/google-cal/schema";
import { timezoneAtom } from "@kompose/state/atoms/current-date";
import type { CalendarWithSource } from "@kompose/state/atoms/google-data";
import {
  googleAccountsDataAtom,
  googleCalendarsDataAtom,
  googleCalendarsLoadingAtom,
  resolvedVisibleCalendarIdsAtom,
} from "@kompose/state/atoms/google-data";
import type { CalendarIdentifier } from "@kompose/state/atoms/visible-calendars";
import { isCalendarVisible } from "@kompose/state/atoms/visible-calendars";
import { eventCreationBlockedReason } from "@kompose/state/event-creation";
import { mergeEventEdits, readEventTitle } from "@kompose/state/event-reading";
import { describeEventRecurrence } from "@kompose/state/event-recurrence-words";
import { getGoogleEventWindowsQueryKey } from "@kompose/state/google-calendar-query-keys";
import {
  calendarEventEditBlockReason,
  canWriteCalendar,
} from "@kompose/state/google-event-editability";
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
import {
  NeverCreatedError,
  useIsNeverCreated,
} from "@kompose/state/google-event-writes";
import type { CreateGoogleEventVariables } from "@kompose/state/hooks/use-google-event-mutations";
import {
  newGoogleEventId,
  useGoogleEventMutations,
} from "@kompose/state/hooks/use-google-event-mutations";
import { useMoveGoogleEventMutation } from "@kompose/state/hooks/use-move-google-event-mutation";
import { useRecurringEventMaster } from "@kompose/state/hooks/use-recurring-event-master";
import type { EventSaveChanges } from "@kompose/state/recurrence-scope-options";
import {
  savedSeriesRecurrence,
  seriesEditFields,
} from "@kompose/state/series-edit";
import type { ParsedTask } from "@kompose/task-parser/parser";
import { useQueryClient } from "@tanstack/react-query";
import { atom, useAtomValue } from "jotai";
import type { Dispatch, SetStateAction } from "react";
import { Temporal } from "temporal-polyfill";
import type {
  CalendarOption,
  CreateEventDraft,
  EditEventDraft,
  EventDraft,
  EventEdits,
} from "@/components/calendar/calendar-editor-types";
import { draftTimes, withEventEdits } from "@/components/calendar/event-times";
import type { TitleReading } from "@/hooks/use-task-editor";
import { changedFields } from "@/hooks/use-task-editor";
import { readAgain, useAskFailedSave } from "@/lib/failed-save";
import { askDeleteEvent, askEventSaveScope } from "@/lib/scope-alert";

/** An event has no address of its own, so whoever opens `/event` sets this first. */
export const eventEditorDraftAtom = atom<EventDraft | null>(null);

/** The page of the event in `eventEditorDraftAtom`. `askFailedSave` finds it by ID. */
export function eventPage({ id }: Pick<GoogleEvent, "id">) {
  return { params: { id }, pathname: "/event" as const };
}

export function calendarKey({ accountId, calendarId }: CalendarIdentifier) {
  return `${accountId}::${calendarId}`;
}

function calendarOption(entry: CalendarWithSource): CalendarOption {
  return {
    accessRole: entry.calendar.accessRole ?? null,
    accountId: entry.accountId,
    calendarId: entry.calendar.id,
    color: entry.calendar.backgroundColor ?? null,
    label: entry.calendar.summary ?? "Calendar",
  };
}

/**
 * The first shown calendar the user can write to, so a new event doesn't
 * land somewhere hidden (as on web).
 */
export function useNewEventCalendar() {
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
  return { blockedReason: null, calendar: calendarOption(shown) };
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

export type EventTitleReading = Omit<TitleReading, "linkMeta">;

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
const MOVE_FAILED = "Couldn't move the event to the other calendar.";
export const DELETE_FAILED = "Couldn't delete the event.";
const SAVED_NOT_MOVED =
  "Saved your changes, but couldn't move the event to the other calendar.";

/**
 * Says a new event wasn't added, with what was changed in it since. `typed`
 * is for one that wasn't: what was typed, with the title still as written.
 */
export function useAskFailedEvent() {
  const { createEvent } = useGoogleEventMutations();
  const askFailedSave = useAskFailedSave();
  const timeZone = useAtomValue(timezoneAtom);
  return (
    error: Error,
    newest: CreateGoogleEventVariables,
    isChanged: boolean,
    typed?:
      | false
      | null
      | ({ edits: EventEdits; initialDraft: EventDraft } & Pick<
          TitleReading,
          "without"
        >)
  ) => {
    const failedId = newest.event.id;
    askFailedSave({
      error,
      // An open page holds what's typed in it, not what was saved from it:
      // that goes from it if only the answer was lost.
      id: isChanged ? undefined : failedId,
      onRetry: () => createEvent.mutate(newest),
      title: eventTitle(newest.event),
      typed: () =>
        typed
          ? { ...typed, failedId, kind: "event" }
          : {
              edits: {},
              failedId,
              initialDraft: draftFromEvent(newest, timeZone),
              kind: "event edit",
            },
    });
  };
}

export function useEventEditor({
  editsState: [edits, setEdits],
  failedId,
  initialDraft,
  onClose,
  onCreate,
  reading,
}: {
  editsState: [EventEdits, Dispatch<SetStateAction<EventEdits>>];
  /**
   * The add that failed, for a new event opened again. It's sent under the
   * same ID: when only its answer was lost, another would make two.
   */
  failedId?: string;
  initialDraft: EventDraft;
  onClose: () => void;
  /**
   * Called after `onClose`, once the title is read. `created` is Google's
   * copy of the event, or null when the create failed. After `takeBack`, a
   * failure is no news.
   */
  onCreate?: (
    event: EventDraft,
    title: string,
    created: Promise<GoogleEvent | null>,
    takeBack: () => void
  ) => void;
  reading: EventTitleReading | null;
}) {
  const appTimeZone = useAtomValue(timezoneAtom);
  const googleCalendars = useAtomValue(googleCalendarsDataAtom);
  const { createEvent, updateEvent, deleteEvent } = useGoogleEventMutations();
  const moveEvent = useMoveGoogleEventMutation();
  const askFailedEvent = useAskFailedEvent();
  const askFailedSave = useAskFailedSave();
  const queryClient = useQueryClient();

  const typedTitle = (edits.summary ?? initialDraft.summary).trim();
  const { draft: untouched, title: readTitle } = readEventTitle(
    initialDraft,
    reading?.parse.task ?? null,
    appTimeZone
  );
  const draft = withEventEdits(untouched, edits);
  const savedTitle = readTitle ?? typedTitle;

  function updateDraft(updater: (previous: EventDraft) => EventDraft) {
    setEdits((current) => {
      const shown = withEventEdits(untouched, current);
      const changed = changedFields(shown, withEventEdits(updater(shown)));
      return shown.mode === "create"
        ? mergeEventEdits(current, changed)
        : { ...current, ...changed };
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
    .map(calendarOption);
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
  const calendarMoved =
    draft.mode === "edit" &&
    draft.calendar.calendarId !== draft.sourceCalendar.calendarId;

  function payloadOf(from: EventDraft, summary = from.summary.trim()) {
    const times = draftTimes(from, appTimeZone, seriesTimeZone, sourceEvent);
    return {
      colorId: from.colorId ?? undefined,
      conferenceData: from.conferenceData ?? undefined,
      description: from.description.trim() || undefined,
      end: times.end,
      location: from.location.trim() || undefined,
      recurrence: recurrenceToSend(from, seriesRecurrence),
      start: times.start,
      summary,
    };
  }

  function commitUpdate(current: EditEventDraft, scope: RecurrenceScope) {
    const { accountId, calendarId } = current.sourceCalendar;
    const payload = payloadOf(current);

    function move(saved?: GoogleEvent) {
      moveEvent.mutate({
        accountId,
        calendarId,
        destinationCalendarId: current.calendar.calendarId,
        eventId: saved?.id ?? current.eventId,
        failureMessage: saved ? SAVED_NOT_MOVED : MOVE_FAILED,
        scope,
      });
    }

    // Compare what the form would send with and without edits. Even an
    // unchanged update copies a rescheduled occurrence's times to its series.
    if (
      calendarMoved &&
      JSON.stringify(payload) ===
        JSON.stringify(payloadOf(withEventEdits(initialDraft)))
    ) {
      move();
      onClose();
      return;
    }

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
    const queryKey = getGoogleEventWindowsQueryKey(current.sourceCalendar);
    // Dragged, say, while the save was on its way.
    const newest = () =>
      queryClient
        .getQueriesData<GoogleEvent[]>({ queryKey })
        .flatMap(([, events]) => events ?? [])
        .find(({ id }) => id === current.eventId);
    const send = () =>
      updateEvent
        .mutateAsync({
          accountId,
          calendarId,
          destinationCalendarId: calendarMoved
            ? current.calendar.calendarId
            : undefined,
          event: {
            ...event,
            end: withEditedTime(current.sourceEvent.end, payload.end),
            start: withEditedTime(current.sourceEvent.start, payload.start),
          },
          eventId: current.eventId,
          failureMessage: null,
          recurrenceScope: scope,
        })
        // A failed move says so itself.
        .then(calendarMoved ? move : undefined, (error) => {
          if (error instanceof NeverCreatedError) {
            return;
          }
          askFailedSave({
            error,
            hasChanged: async () => {
              await readAgain(queryClient, queryKey);
              const now = newest();
              // A copy from before Google had it always differs from Google's.
              // Gone counts too: this save can have split its series.
              return current.sourceEvent.htmlLink
                ? JSON.stringify(now) !== JSON.stringify(current.sourceEvent)
                : !now;
            },
            onRetry: send,
            title: savedTitle,
            typed: () => ({
              edits,
              initialDraft: draftFromEvent(
                {
                  ...current.sourceCalendar,
                  event: newest() ?? current.sourceEvent,
                },
                appTimeZone
              ),
              kind: "event edit",
            }),
          });
        });
    send();
    onClose();
  }

  function saveChanges(current: EditEventDraft): EventSaveChanges {
    return {
      calendarMoved,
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

  // Its page stays open when it couldn't be added, and ✓ adds it again.
  const isLost = useIsNeverCreated(sourceEvent?.id) || failedId !== undefined;
  const hasChanges =
    isLost || JSON.stringify(draft) !== JSON.stringify(initialDraft);
  const canSave = savedTitle.length > 0 && endsInOrder && hasChanges;

  function save() {
    if (!canSave) {
      return;
    }
    if (draft.mode === "create" || isLost) {
      const create = (finalRead: ParsedTask | null) => {
        const final = readEventTitle(initialDraft, finalRead, appTimeZone);
        const event = withEventEdits(final.draft, edits);
        const title = final.title ?? typedTitle;
        const sent = {
          // All of a lost one's repeat is new to Google.
          ...payloadOf({ ...event, mode: "create" }, title),
          id: failedId ?? sourceEvent?.id ?? newGoogleEventId(),
        };
        let isTakenBack = false;
        const created = createEvent
          .mutateAsync({
            accountId: event.calendar.accountId,
            calendarId: event.calendar.calendarId,
            event: sent,
            onFail: (error, newest, isChanged) => {
              if (!isTakenBack) {
                // Try again sends what was changed since, and can fail too.
                const typed = reading &&
                  newest.event === sent && {
                    edits,
                    initialDraft,
                    without: reading.without,
                  };
                askFailedEvent(error, newest, isChanged, typed);
              }
            },
          })
          .catch(() => null);
        onCreate?.(event, title, created, () => {
          isTakenBack = true;
        });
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
    askDeleteEvent(repeats(draft), deleteIn);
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
    calendarMenu,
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
      /** The repeat is what was read in a new event's title. */
      read:
        untouched.recurrence !== initialDraft.recurrence && !edits.recurrence,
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
    /** The title a save gives the event: a new one's without what was read. */
    savedTitle,
    updateDraft,
  };
}

export type EventRepeat = ReturnType<typeof useEventEditor>["repeat"];
