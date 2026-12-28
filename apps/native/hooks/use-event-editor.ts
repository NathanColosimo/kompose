import { pastelizeColor } from "@kompose/google-cal/colors";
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
import { useGoogleEventMutations } from "@kompose/state/hooks/use-google-event-mutations";
import { useMoveGoogleEventMutation } from "@kompose/state/hooks/use-move-google-event-mutation";
import { useRecurringEventMaster } from "@kompose/state/hooks/use-recurring-event-master";
import type { EventSaveChanges } from "@kompose/state/recurrence-scope-options";
import {
  savedSeriesRecurrence,
  seriesEditFields,
} from "@kompose/state/series-edit";
import type { ParsedTask } from "@kompose/task-parser/parser";
import { atom, useAtomValue } from "jotai";
import type { Dispatch, SetStateAction } from "react";
import { useLayoutEffect, useRef, useState } from "react";
import { Alert } from "react-native";
import { Temporal } from "temporal-polyfill";
import type {
  CalendarOption,
  CreateEventDraft,
  EditEventDraft,
  EventDraft,
  EventEdits,
} from "@/components/calendar/calendar-editor-types";
import type { DraftTimes } from "@/components/calendar/event-times";
import {
  DEFAULT_END_TIME,
  DEFAULT_START_TIME,
  draftTimes,
  withEventEdits,
} from "@/components/calendar/event-times";
import type { TitleReading } from "@/hooks/use-task-editor";
import { changedFields } from "@/hooks/use-task-editor";
import { askDeleteEvent, askEventSaveScope } from "@/lib/scope-alert";

/** An event has no address of its own, so whoever opens `/event` sets this first. */
export const eventEditorDraftAtom = atom<EventDraft | null>(null);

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

export type EventTitleReading = Pick<TitleReading, "parse" | "resolve">;

// Across a DST change, wall times can be in order while their instants aren't.
function endsInOrder(times: DraftTimes) {
  return times.allDay
    ? Temporal.PlainDate.compare(times.end.date, times.start.date) > 0
    : Temporal.Instant.compare(times.end.dateTime, times.start.dateTime) >= 0;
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
const MOVE_FAILED = "Couldn't move the event to the other calendar.";
export const DELETE_FAILED = "Couldn't delete the event.";
const SAVED_NOT_MOVED =
  "Saved your changes, but couldn't move the event to the other calendar.";

export function useEventEditor({
  editsState: [edits, setEdits],
  initialDraft,
  onClose,
  onCreate,
  pageFocused,
  reading,
}: {
  editsState: [EventEdits, Dispatch<SetStateAction<EventEdits>>];
  initialDraft: EventDraft;
  onClose: () => void;
  /**
   * Called after `onClose`, once the title is read. `created` is Google's
   * copy of the event, or null when the create failed.
   */
  onCreate?: (
    event: EventDraft,
    title: string,
    created: Promise<GoogleEvent | null>
  ) => void;
  /** Only the full page can keep a manual schedule open for correction. */
  pageFocused?: boolean;
  reading: EventTitleReading | null;
}) {
  const appTimeZone = useAtomValue(timezoneAtom);
  const googleCalendars = useAtomValue(googleCalendarsDataAtom);
  const { createEvent, updateEvent, deleteEvent } = useGoogleEventMutations();
  const moveEvent = useMoveGoogleEventMutation();

  const typedTitle = (edits.summary ?? initialDraft.summary).trim();
  const { draft: untouched, title: readTitle } = readEventTitle(
    initialDraft,
    reading?.parse.task ?? null,
    appTimeZone
  );
  const draft = withEventEdits(untouched, edits);
  const savedTitle = readTitle ?? typedTitle;

  // A preview refresh replaces the toolbar callback, but an already started
  // reading still belongs to the same page until an edit or dismissal.
  const [prompt, setPrompt] = useState({ open: false });
  const page = useRef<{
    save?: () => void;
    pending?: CreateEventDraft;
  } | null>(null);
  useLayoutEffect(() => {
    if (
      pageFocused &&
      appTimeZone &&
      !prompt.open &&
      initialDraft.mode === "create"
    ) {
      page.current = {};
      return () => {
        page.current = null;
      };
    }
  }, [appTimeZone, initialDraft, pageFocused, prompt]);

  function beforeDiscard() {
    // The page stays focused through the question. Keep editing
    // must rearm Save even if React batches both prompt updates.
    page.current = null;
    setPrompt({ open: true });
    return () => setPrompt({ open: false });
  }

  function updateDraft(
    updater: (previous: EventDraft) => EventDraft,
    samePick?: (fields: EventEdits) => boolean | undefined
  ) {
    // A matching preview alone can still be the first manual choice.
    const pending = page.current?.pending;
    if (pending && samePick?.(edits) && samePick(pending)) {
      return;
    }
    if (page.current) {
      page.current = {};
    }
    setEdits((current) => {
      const shown = withEventEdits(untouched, current);
      const changed = changedFields(shown, withEventEdits(updater(shown)));
      // Keep a repeat the user confirmed even if it matches the title.
      if (shown.mode === "create" && changed.recurrenceEdited) {
        changed.recurrence ??= shown.recurrence;
      }
      return shown.mode === "create"
        ? mergeEventEdits(current, changed)
        : { ...current, ...changed };
    });
  }

  function applyField<
    K extends "colorId" | "description" | "location" | "summary",
  >(field: K, value: EventDraft[K]) {
    // A delayed control can still refer to an earlier render.
    const pending = page.current?.pending;
    if (pending && value === pending[field]) {
      return;
    }
    updateDraft((current) => ({ ...current, [field]: value }));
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

  function submittedRepeat() {
    const pending = page.current?.pending;
    return pending?.recurrenceEdited ? pending.recurrence : undefined;
  }

  /** Sets the series' rule (null: doesn't repeat), keeping its other lines. */
  function setRepeatRule(rule: string | null) {
    const submitted = submittedRepeat();
    if (submitted && rule === (getPrimaryRecurrenceRule(submitted) ?? null)) {
      return;
    }
    updateDraft((current) => ({
      ...current,
      recurrence: setPrimaryRecurrenceRule(submitted ?? recurrence, rule),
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
      const pending = page.current?.pending;
      if (pending && key === calendarKey(pending.calendar)) {
        return;
      }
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
  function timesOf(from: EventDraft) {
    return draftTimes(from, appTimeZone, seriesTimeZone, sourceEvent);
  }
  const sentTimes = timesOf(draft);

  const sentRecurrence = recurrenceToSend(draft, seriesRecurrence);
  const calendarMoved =
    draft.mode === "edit" &&
    draft.calendar.calendarId !== draft.sourceCalendar.calendarId;

  function payloadOf(
    from: EventDraft,
    summary = from.summary.trim(),
    times = timesOf(from)
  ) {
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
      .then(calendarMoved ? move : undefined)
      // Each write reports its own failure.
      .catch(() => null);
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

  // Switching to timed and back leaves the default clocks on an all-day draft.
  const draftForComparison =
    initialDraft.mode === "edit" &&
    draft.allDay &&
    draft.startTime?.equals(DEFAULT_START_TIME) &&
    draft.endTime?.equals(DEFAULT_END_TIME)
      ? { ...draft, startTime: null, endTime: null }
      : draft;
  const hasChanges =
    JSON.stringify(draftForComparison) !== JSON.stringify(initialDraft);
  const canSave =
    !prompt.open &&
    savedTitle.length > 0 &&
    endsInOrder(sentTimes) &&
    hasChanges;

  const pendingReading = reading && reading.parse.status !== "done";
  const manualSchedule =
    edits.allDay !== undefined ||
    edits.startDate !== undefined ||
    edits.startTime !== undefined ||
    edits.endDate !== undefined ||
    edits.endTime !== undefined;

  function canSubmit(owner: typeof page.current) {
    return (
      pageFocused === undefined || (owner?.save === save && !owner.pending)
    );
  }

  function accept() {
    page.current = null;
    onClose();
  }

  // Add and Return share this callback. Reopening the composer gets a new one.
  let reportedInvalidTime = false;
  function save() {
    if (!canSave) {
      return;
    }
    if (draft.mode === "create") {
      const owner = page.current;
      if (!canSubmit(owner)) {
        return;
      }
      const wait = owner && manualSchedule && pendingReading;
      if (wait) {
        owner.pending = draft;
      } else {
        accept();
      }

      const create = (finalRead: ParsedTask | null) => {
        const final = readEventTitle(initialDraft, finalRead, appTimeZone);
        const event = withEventEdits(final.draft, edits);
        const title = final.title ?? typedTitle;
        const times = timesOf(event);
        if (!endsInOrder(times)) {
          if (wait || !reportedInvalidTime) {
            reportedInvalidTime = true;
            Alert.alert(
              CREATE_FAILED,
              `“${title}” would end before it starts. Try again with a different time.`
            );
          }
          return;
        }
        if (wait) {
          accept();
        }
        const created = createEvent
          .mutateAsync({
            accountId: event.calendar.accountId,
            calendarId: event.calendar.calendarId,
            event: payloadOf(event, title, times),
            failureMessage: CREATE_FAILED,
          })
          .catch(() => null);
        onCreate?.(event, title, created);
      };
      if (pendingReading) {
        // An unavailable model returns null and keeps the typed title.
        const finish = (result: ParsedTask | null | undefined) => {
          if (wait) {
            if (page.current !== owner) {
              return;
            }
            owner.pending = undefined;
          }
          if (result === undefined) {
            Alert.alert(CREATE_FAILED, "Couldn't read the title. Try again.");
            return;
          }
          create(result);
        };
        reading
          .resolve()
          .then(finish, owner ? () => finish(undefined) : undefined);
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

  useLayoutEffect(() => {
    if (page.current) {
      page.current.save = save;
    }
  });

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
    applyField,
    beforeDiscard: draft.mode === "create" ? beforeDiscard : undefined,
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
      update: (patch: Partial<EventRecurrencePattern>) => {
        // A wheel can return after the user changed another part of the rule.
        const rule = getPrimaryRecurrenceRule(submittedRepeat() ?? recurrence);
        const pattern =
          rule === repeatRule
            ? repeatPattern
            : parseGoogleEventRecurrenceRule(rule);
        setRepeatRule(
          buildGoogleEventRecurrenceRule({ ...pattern, ...patch }, rule)
        );
      },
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
export type UpdateEventDraft = ReturnType<typeof useEventEditor>["updateDraft"];
