import { pastelizeColor } from "@kompose/google-cal/colors";
import { isOthersMeeting } from "@kompose/google-cal/event-guests";
import type {
  Event as GoogleEvent,
  RecurrenceScope,
} from "@kompose/google-cal/schema";
import { monthWindows, timezoneAtom } from "@kompose/state/atoms/current-date";
import type { CalendarWithSource } from "@kompose/state/atoms/google-data";
import {
  googleAccountsDataAtom,
  googleCalendarsDataAtom,
  googleCalendarsFailedAtom,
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
  eventNeedsScope,
  eventTimeZone,
  getPrimaryRecurrenceRule,
  occurrenceRepeatShown,
  parseGoogleEventRecurrenceRule,
  repeatChanged,
  setPrimaryRecurrenceRule,
} from "@kompose/state/google-event-recurrence";
import {
  eventSaveBlockedReason,
  eventStartDay,
  withEditedTime,
} from "@kompose/state/google-event-times";
import type { UpdateGoogleEventVariables } from "@kompose/state/hooks/use-google-event-mutations";
import { useGoogleEventMutations } from "@kompose/state/hooks/use-google-event-mutations";
import { useGoogleEvents } from "@kompose/state/hooks/use-google-events";
import { useMoveGoogleEventMutation } from "@kompose/state/hooks/use-move-google-event-mutation";
import { useRecurringEventMaster } from "@kompose/state/hooks/use-recurring-event-master";
import type { EventSaveChanges } from "@kompose/state/recurrence-scope-options";
import {
  savedSeriesRecurrence,
  seriesEditFields,
} from "@kompose/state/series-edit";
import type { ParsedTask } from "@kompose/task-parser/parser";
import { useMutationState } from "@tanstack/react-query";
import { router } from "expo-router";
import { atom, useAtomValue, useSetAtom } from "jotai";
import type { Dispatch, SetStateAction } from "react";
import { Alert } from "react-native";
import { Temporal } from "temporal-polyfill";
import type {
  CalendarOption,
  CreateEventDraft,
  EditEventDraft,
  EventDraft,
  EventEdits,
} from "@/components/calendar/calendar-editor-types";
import {
  DEFAULT_END_TIME,
  DEFAULT_START_TIME,
  draftTimes,
  NEW_EVENT_MINUTES,
  wholeDays,
  withEventEdits,
} from "@/components/calendar/event-times";
import type { TitleReading } from "@/hooks/use-task-editor";
import { changedFields } from "@/hooks/use-task-editor";
import { askDeleteEvent, askEventSaveScope } from "@/lib/scope-alert";
import { slotTime } from "@/lib/time-format";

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
 * land somewhere hidden.
 */
export function useNewEventCalendar() {
  const googleCalendars = useAtomValue(googleCalendarsDataAtom);
  const visibleCalendarIds = useAtomValue(resolvedVisibleCalendarIdsAtom);
  const hasGoogleAccount = useAtomValue(googleAccountsDataAtom).length > 0;
  const loading = useAtomValue(googleCalendarsLoadingAtom);
  const hasFailed = useAtomValue(googleCalendarsFailedAtom);
  const shown = googleCalendars.find(
    (entry) =>
      canWriteCalendar(entry.calendar.accessRole) &&
      isCalendarVisible(visibleCalendarIds, entry.accountId, entry.calendar.id)
  );
  if (!shown) {
    return {
      blockedReason: hasFailed
        ? "Couldn't load your calendars."
        : eventCreationBlockedReason({ hasGoogleAccount, loading }),
      calendar: undefined,
    };
  }
  return {
    blockedReason: null,
    calendar: { accountId: shown.accountId, calendarId: shown.calendar.id },
  };
}

/** A new event starting `minutes` after midnight on `day`. */
export function newEventDraft(
  calendar: CalendarIdentifier,
  day: Temporal.PlainDate,
  minutes: number
): CreateEventDraft {
  const startTime = slotTime(minutes);
  // Onto the next day from 11:45 PM.
  const end = day
    .toPlainDateTime(startTime)
    .add({ minutes: NEW_EVENT_MINUTES });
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

const startOf = ({ start }: Pick<GoogleEvent, "start">) =>
  Date.parse(start.dateTime ?? start.date ?? "");

interface SavedUpdate {
  saved: GoogleEvent;
  sent: UpdateGoogleEventVariables;
}

/** Only an update has a `recurrenceScope`. */
const isUpdate = (sent: unknown): sent is UpdateGoogleEventVariables =>
  sent instanceof Object &&
  "recurrenceScope" in sent &&
  Boolean(sent.recurrenceScope);

/** `draft` as its event is now: it can change while its page is open. */
export function useLatestDraft(draft: EventDraft | null) {
  const timeZone = useAtomValue(timezoneAtom);
  const opened = draft?.mode === "edit" ? draft : null;
  const { events } = useGoogleEvents({
    visibleCalendars: opened ? [opened.sourceCalendar] : [],
    // It can move over a month's end, so the week on each side too.
    windows: opened
      ? monthWindows(
          opened.startDate.subtract({ days: 7 }),
          opened.startDate.add({ days: 7 }),
          timeZone
        )
      : [],
  });
  const drag = useMutationState({
    filters: {
      predicate: ({ state }) =>
        isUpdate(state.variables) &&
        state.variables.eventId === opened?.eventId,
      status: "success",
    },
    select: ({ state }) =>
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- all it gets are updates, by the filter
      ({ saved: state.data, sent: state.variables }) as SavedUpdate,
  }).at(-1);
  const latest =
    events.find(({ event }) => event.id === opened?.eventId) ??
    // A series that's moved gives its events new ids, so by where it was
    // dropped. "This and following" makes a new series, also `saved`.
    (drag &&
      events.find(
        ({ event }) =>
          event.recurringEventId === drag.saved.id &&
          startOf(event) === startOf(drag.sent.event)
      ));
  return latest && latest.event !== opened?.sourceEvent
    ? draftFromEvent(latest, timeZone)
    : draft;
}

export type EventTitleReading = Pick<TitleReading, "parse" | "resolve">;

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

/**
 * An occurrence carries no rule of its own: until the user changes the
 * repeat, the form's is its series', which can load after the page opens.
 */
function recurrenceToShow(
  draft: EventDraft,
  seriesRecurrence: string[],
  ruleUnavailable: boolean
): string[] {
  const followsSeries =
    draft.mode === "edit" &&
    draft.sourceEvent.recurringEventId &&
    !ruleUnavailable &&
    !draft.recurrenceEdited;
  return followsSeries ? seriesRecurrence : draft.recurrence;
}

/** What the user may do with an event. A new one is on no calendar yet. */
function accessTo(draft: EventDraft, calendars: CalendarOption[]) {
  if (draft.mode === "create") {
    return { ownCalendar: false, readOnlyReason: null };
  }
  const source = calendars.find(
    (option) => option.calendarId === draft.sourceCalendar.calendarId
  );
  return {
    /** The calendar the event is on, whatever is picked in the menu. */
    ownCalendar: source?.accessRole === "owner",
    readOnlyReason: calendarEventEditBlockReason(
      draft.sourceEvent,
      source?.accessRole
    ),
  };
}

/** Switching to timed and back leaves the default clocks on an all-day draft. */
function withoutDefaultClocks(draft: EventDraft): EventDraft {
  return draft.mode === "edit" &&
    draft.allDay &&
    draft.startTime?.equals(DEFAULT_START_TIME) &&
    draft.endTime?.equals(DEFAULT_END_TIME)
    ? { ...draft, startTime: null, endTime: null }
    : draft;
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
  reading: EventTitleReading | null;
}) {
  const appTimeZone = useAtomValue(timezoneAtom);
  const googleCalendars = useAtomValue(googleCalendarsDataAtom);
  const setEventEditorDraft = useSetAtom(eventEditorDraftAtom);
  const { createEvent, updateEvent, deleteEvent } = useGoogleEventMutations();
  const moveEvent = useMoveGoogleEventMutation();

  const read = reading?.parse.task ?? null;
  const typedTitle = (edits.summary ?? initialDraft.summary).trim();
  const { draft: untouched, title: readTitle } = readEventTitle(
    initialDraft,
    read,
    appTimeZone
  );
  const draft = withEventEdits(untouched, edits, appTimeZone);
  const savedTitle = readTitle ?? typedTitle;

  function updateDraft(updater: (previous: EventDraft) => EventDraft) {
    setEdits((current) => {
      // Read again: with `untouched` this function, and so the whole form,
      // would be a new one for every letter.
      const start = readEventTitle(initialDraft, read, appTimeZone).draft;
      const shown = withEventEdits(start, current, appTimeZone);
      const next = withEventEdits(updater(shown), {}, appTimeZone);
      if (shown.mode === "edit") {
        // Against the event, so a field that's put back follows it again.
        return changedFields(start, next);
      }
      const changed = changedFields(shown, next);
      const startMoved = changed.startDate || changed.startTime;
      if (!(startMoved || changed.endDate || changed.endTime)) {
        return { ...current, ...changed };
      }
      const { endDays, ...merged } = mergeEventEdits<EventEdits>(
        current,
        changed
      );
      const endDayPicked =
        (changed.endDate && !startMoved) || (current.endDate && !endDays);
      if (endDayPicked || !(merged.startTime && merged.endTime)) {
        return merged;
      }
      return {
        ...merged,
        endDays: {
          days: next.startDate.until(next.endDate).days,
          titleDays: wholeDays(start),
        },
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
  const recurrence = recurrenceToShow(
    draft,
    seriesRecurrence,
    series.ruleUnavailable
  );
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
  const { ownCalendar, readOnlyReason } = accessTo(draft, calendarOptions);

  // An existing event keeps its own zone (Google repeats a series in its
  // start's zone); a new one takes the app's.
  const seriesTimeZone = eventTimeZone(sourceEvent, appTimeZone);
  function timesOf(from: EventDraft) {
    return draftTimes(from, appTimeZone, seriesTimeZone, sourceEvent);
  }

  const sentRecurrence = recurrenceToSend(draft, seriesRecurrence);
  const calendarMoved =
    draft.mode === "edit" &&
    draft.calendar.calendarId !== draft.sourceCalendar.calendarId;

  function payloadOf(from: EventDraft, summary?: string) {
    return {
      colorId: from.colorId ?? undefined,
      conferenceData: from.conferenceData ?? undefined,
      description: from.description.trim() || undefined,
      location: from.location.trim() || undefined,
      recurrence: recurrenceToSend(from, seriesRecurrence),
      ...timesOf(from),
      // As a default value it would keep React Compiler from taking the hook.
      summary: summary ?? from.summary.trim(),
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
        JSON.stringify(payloadOf(withEventEdits(initialDraft, {}, appTimeZone)))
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
      othersMeeting: isOthersMeeting(current.sourceEvent),
      patternChanged: sentRecurrence !== undefined,
      seriesRuleFailed: series.ruleFailed,
      seriesRuleLoaded: Boolean(
        current.sourceEvent.recurrence?.length || series.ruleReady
      ),
    };
  }

  const needsScope = sourceEvent !== undefined && eventNeedsScope(sourceEvent);

  // A start put back leaves an `endMoment`: what counts is the end it sends.
  const shownAndSent = (from: EventDraft) =>
    JSON.stringify([{ ...from, endMoment: undefined }, timesOf(from)]);
  const hasChanges =
    shownAndSent(withoutDefaultClocks(draft)) !== shownAndSent(initialDraft);
  const sent = payloadOf(draft);
  const blockedReason = eventSaveBlockedReason(sent, seriesTimeZone);
  const canSave = savedTitle.length > 0 && !blockedReason && hasChanges;

  // Add and Return share this callback. Reopening the composer gets a new one.
  let reportedBlocked = false;
  function save() {
    if (!canSave) {
      return;
    }
    if (draft.mode === "create") {
      const create = (finalRead: ParsedTask | null) => {
        const final = readEventTitle(initialDraft, finalRead, appTimeZone);
        const event = withEventEdits(final.draft, edits, appTimeZone);
        const title = final.title ?? typedTitle;
        const payload = payloadOf(event, title);
        const reason = eventSaveBlockedReason(payload, seriesTimeZone);
        if (reason) {
          if (!reportedBlocked) {
            reportedBlocked = true;
            // Closed by now: the event goes on in a page of its own.
            const keepEditing = () => {
              setEventEditorDraft({ ...event, summary: "" });
              router.push({ params: { title }, pathname: "/event" });
            };
            Alert.alert(`Couldn't create “${title}”.`, reason, [
              { onPress: keepEditing, text: "Keep editing" },
              { style: "destructive", text: "Discard" },
            ]);
          }
          return;
        }
        const created = createEvent
          .mutateAsync({
            accountId: event.calendar.accountId,
            calendarId: event.calendar.calendarId,
            event: payload,
            failureMessage: CREATE_FAILED,
          })
          .catch(() => null);
        onCreate?.(event, title, created);
      };
      onClose();
      if (reading && reading.parse.status !== "done") {
        // ✓ can beat the model's first load; wait for its reading of the title.
        void reading.resolve().then(create);
      } else {
        create(reading?.parse.task ?? null);
      }
      return;
    }
    if (!needsScope) {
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
    askDeleteEvent(needsScope, deleteIn);
  }

  // The day the repeat's unstated days count from: the start, in the
  // series' zone.
  const repeatDay =
    eventStartDay(sent.start, seriesTimeZone) ?? draft.startDate;
  const repeatShown = occurrenceRepeatShown({
    edited: Boolean(draft.recurrenceEdited),
    recurrence,
    seriesRecurrence,
    unusable: series.ruleUnavailable,
  });
  // Only details can say “Repeats” without a rule. The editor uses an empty
  // label to distinguish a failed first load from a failed refresh.
  const readOnlyEvent = readOnlyReason ? sourceEvent : undefined;

  return {
    /** Why Save is off, unless it has no title or no changes. */
    blockedReason,
    calendarMenu,
    calendarOptions,
    canSave,
    draft,
    hasChanges,
    ownCalendar,
    readOnlyReason,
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
        eventType: readOnlyEvent?.eventType,
        recurringEventId: readOnlyEvent?.recurringEventId,
        rules: repeatShown,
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
