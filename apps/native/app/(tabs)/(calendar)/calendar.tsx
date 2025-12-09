import type { TaskSelectDecoded } from "@kompose/api/routers/task/contract";
import type { RecurrenceScope } from "@kompose/google-cal/schema";
import {
  currentDateAtom,
  eventWindowsAtom,
  mobileVisibleDaysCountAtom,
  timezoneAtom,
  todayPlainDateAtom,
} from "@kompose/state/atoms/current-date";
import {
  DAY_DATA_QUERY_KEY,
  dayMetricsByDayAtom,
  hasDayDataAtom,
  workoutsAtom,
} from "@kompose/state/atoms/day-data";
import {
  googleAccountsDataAtom,
  googleCalendarsDataAtom,
  googleCalendarsLoadingAtom,
  resolvedVisibleCalendarIdsAtom,
} from "@kompose/state/atoms/google-data";
import { PLUGIN_CONNECTIONS_QUERY_KEY } from "@kompose/state/atoms/plugin-connections";
import { isCalendarVisible } from "@kompose/state/atoms/visible-calendars";
import { eventCreationBlockedReason } from "@kompose/state/event-creation";
import {
  GOOGLE_CALENDARS_QUERY_KEY,
  getGoogleEventsByCalendarQueryKey,
} from "@kompose/state/google-calendar-query-keys";
import { canWriteCalendar } from "@kompose/state/google-event-editability";
import {
  eventTimeZone,
  getDefaultRecurrenceScopeForEvent,
  isRecurringGoogleEvent,
  repeatChanged,
} from "@kompose/state/google-event-recurrence";
import { withEditedTime } from "@kompose/state/google-event-times";
import {
  EVENT_CREATE_FAILURE_MESSAGE,
  SAVE_FAILURE_MESSAGE,
} from "@kompose/state/held-save";
import { useGoogleEventMutations } from "@kompose/state/hooks/use-google-event-mutations";
import { useGoogleEvents } from "@kompose/state/hooks/use-google-events";
import { useMoveGoogleEventMutation } from "@kompose/state/hooks/use-move-google-event-mutation";
import { useRecurringEventMaster } from "@kompose/state/hooks/use-recurring-event-master";
import { useTasks } from "@kompose/state/hooks/use-tasks";
import type { EventSaveChanges } from "@kompose/state/recurrence-scope-options";
import {
  chosenScope,
  eventSaveDescription,
  eventSaveDisabledScopes,
  RECURRENCE_SCOPE_OPTIONS,
  SCOPE_DIALOG_COPY,
  TASK_UPDATE_SCOPE_OPTIONS,
} from "@kompose/state/recurrence-scope-options";
import {
  savedSeriesRecurrence,
  seriesEditFields,
} from "@kompose/state/series-edit";
import {
  formatTimeRange,
  nearestSlotMinutes,
} from "@kompose/state/temporal-utils";
import { heartRateZones, workoutStats } from "@kompose/state/workout-stats";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { Stack } from "expo-router/stack";
import { useAtomValue, useSetAtom, useStore } from "jotai";
import { ChevronLeft, ChevronRight, Eye } from "lucide-react-native";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  NativeScrollEvent,
  NativeSyntheticEvent,
  ScrollViewInstance,
} from "react-native";
import {
  Keyboard,
  Pressable,
  RefreshControl,
  ScrollView,
  View,
} from "react-native";
import { GestureDetector } from "react-native-gesture-handler";
import Animated, { useAnimatedStyle } from "react-native-reanimated";
import { Temporal } from "temporal-polyfill";
import {
  MAX_CALENDAR_TEXT_SCALE,
  useCalendarTextScale,
} from "@/components/calendar/calendar-blocks";
import type {
  CalendarOption,
  CreateEventDraft,
  EditEventDraft,
  EventDraft,
} from "@/components/calendar/calendar-editor-types";
import { isEditEventDraft } from "@/components/calendar/calendar-editor-types";
import { EventEditorSheet } from "@/components/calendar/calendar-event-editor-sheet";
import { CalendarPickerModal } from "@/components/calendar/calendar-picker-modal";
import {
  AllDayCell,
  AllDayEventChip,
  allDayRowHeight,
  DayColumn,
  DayHeader,
  HOURS,
  HourLines,
  PIXELS_PER_HOUR,
} from "@/components/calendar/day-column";
import type {
  AllDayGoogleEvent,
  PositionedGoogleEvent,
  PositionedWorkout,
} from "@/components/calendar/day-items";
import {
  googleEventsByDay,
  taskSegmentsByDay,
  workoutSegmentsByDay,
} from "@/components/calendar/day-items";
import {
  DayStripRow,
  TIME_GUTTER_WIDTH_PT,
  useDayPager,
} from "@/components/calendar/day-strip";
import { draftTimes } from "@/components/calendar/event-times";
import type { TaskMove } from "@/components/calendar/task-drag";
import { moveTime } from "@/components/calendar/task-drag";
import { AlertDialog } from "@/components/ui/alert-dialog";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { RadioGroup } from "@/components/ui/radio";
import { Text } from "@/components/ui/text";
import { useColorScheme } from "@/lib/color-scheme-context";
import { askScope } from "@/lib/scope-alert";

/** A day with nothing on it, the same list each time so its column isn't drawn again. */
const NO_ITEMS: never[] = [];
const DEFAULT_SCROLL_HOUR = 7;
const HOUR_LABEL_CLEARANCE_PX = 10;
const TIME_GUTTER_LABEL_OFFSET_PX = PIXELS_PER_HOUR / 2;

function formatHourLabel(hour: number): string {
  const time = new Temporal.PlainTime(hour, 0);
  return time.toLocaleString(undefined, { hour: "numeric" });
}

type EventDialog = "save" | "delete" | "simple-delete" | null;

/** The create chooser's line, naming its slot ("… for Sat, Nov 7 at 11:30 AM."). */
function createChooserCopy(
  slot: { day: Temporal.PlainDate; minutes: number } | null,
  timeZone: string
): string | null {
  if (!slot) {
    return null;
  }
  return `Create an event or a scheduled task for ${formatSlot(slot.day, slot.minutes, timeZone)}.`;
}

/** A slot such as "Sat, Nov 7 at 11:30 AM" (the locale's wording). */
function formatSlot(
  day: Temporal.PlainDate,
  minutes: number,
  timeZone: string
): string {
  return day
    .toZonedDateTime({
      plainTime: Temporal.PlainTime.from({
        hour: Math.floor(minutes / 60),
        minute: minutes % 60,
      }),
      timeZone,
    })
    .toLocaleString(undefined, {
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
      month: "short",
      weekday: "short",
    });
}

/** Every all-day event on one day, from its "+N more". */
function AllDayListSheet({
  day,
  itemsByDay,
  onClose,
  onDismissed,
  onOpen,
}: {
  day: Temporal.PlainDate | null;
  itemsByDay: Map<string, AllDayGoogleEvent[]>;
  onClose: () => void;
  onDismissed: () => void;
  onOpen: (item: AllDayGoogleEvent) => void;
}) {
  return (
    <BottomSheet
      isVisible={day !== null}
      onClose={onClose}
      onDismissed={onDismissed}
      snapPoints={[0.4, 0.7]}
      title={
        day?.toLocaleString(undefined, {
          day: "numeric",
          month: "long",
          weekday: "long",
        }) ?? "All day"
      }
    >
      <View className="gap-2">
        {(day ? (itemsByDay.get(day.toString()) ?? []) : []).map((item) => (
          <AllDayEventChip
            item={item}
            key={`${item.source.accountId}-${item.source.calendarId}-${item.source.event.id}`}
            onPress={() => onOpen(item)}
          />
        ))}
      </View>
    </BottomSheet>
  );
}

/** A workout's details; workouts are read-only in Kompose. */
function WorkoutSheet({
  onClose,
  workout,
}: {
  onClose: () => void;
  workout: PositionedWorkout | null;
}) {
  return (
    <BottomSheet
      isVisible={workout !== null}
      onClose={onClose}
      snapPoints={[0.5, 0.8]}
      title={workout?.title || "Workout"}
    >
      {workout ? (
        <View className="gap-1.5">
          <Text className="text-foreground">
            {formatTimeRange(workout.start, workout.end)}
          </Text>
          {workoutStats(workout.details).map(({ key, name, value }) => (
            <Text className="text-foreground" key={key}>
              {name}: {value}
            </Text>
          ))}
          {heartRateZones(workout.details)?.map(({ time, zone }) => (
            <Text className="text-muted-foreground" key={zone}>
              Heart rate zone {zone}: {time}
            </Text>
          ))}
          <Text className="text-muted-foreground text-sm">
            From {workout.source}. Edit workouts in the {workout.source} app.
          </Text>
        </View>
      ) : null}
    </BottomSheet>
  );
}

/**
 * The repeat to send with an event save: only when it changed, so an empty
 * list means "Repeat: None" and leaving it out keeps the series' pattern
 * (also while the master's pattern is still loading).
 */
function recurrenceToSend(
  draft: EventDraft,
  masterRecurrence: string[]
): string[] | undefined {
  if (draft.mode === "create") {
    return draft.recurrence.length > 0 ? draft.recurrence : undefined;
  }
  const changed = repeatChanged({
    edited: Boolean(draft.recurrenceEdited),
    recurrence: draft.recurrence,
    source: savedSeriesRecurrence(draft.sourceEvent, masterRecurrence),
  });
  return changed ? draft.recurrence : undefined;
}

/** The error toast for a failed delete, as on web. */
const DELETE_FAILURE_MESSAGE = "Couldn't delete it. Try again.";

/** For a calendar move that failed after its edits saved, as on web. */
const SAVED_NOT_MOVED_MESSAGE =
  "Saved your changes, but couldn't move the event to the other calendar. Save to try again.";

/**
 * Delete confirmations for an event, over its editor: Cancel goes back to the
 * editor with its edits, and Delete holds "Deleting…" until it's done. A
 * failed delete keeps its dialog open for another try.
 */
function EventDeleteDialogs({
  dialog,
  onCancel,
  onConfirm,
  onScopeChange,
  pending,
  scope,
}: {
  dialog: EventDialog;
  onCancel: () => void;
  onConfirm: (scope: RecurrenceScope) => void;
  onScopeChange: (scope: RecurrenceScope) => void;
  pending: boolean;
  scope: RecurrenceScope;
}) {
  return (
    <>
      <AlertDialog
        closeOnConfirm={false}
        confirmText="Delete"
        description={SCOPE_DIALOG_COPY.deleteEvent.description}
        isVisible={dialog === "delete"}
        onCancel={onCancel}
        onConfirm={() => onConfirm(scope)}
        pending={pending}
        pendingText="Deleting…"
        title={SCOPE_DIALOG_COPY.deleteEvent.title}
      >
        <View className="mt-2">
          <RadioGroup
            // The choice the delete took stays shown while it runs.
            disabled={pending}
            onValueChange={(value) => onScopeChange(value as RecurrenceScope)}
            options={RECURRENCE_SCOPE_OPTIONS}
            value={scope}
          />
        </View>
      </AlertDialog>
      <AlertDialog
        closeOnConfirm={false}
        confirmText="Delete"
        description="This action cannot be undone."
        isVisible={dialog === "simple-delete"}
        onCancel={onCancel}
        onConfirm={() => onConfirm("this")}
        pending={pending}
        pendingText="Deleting…"
        title="Delete event"
      />
    </>
  );
}

/**
 * Scope for saving a recurring event. It opens over the editor (iOS presents
 * it from the sheet's modal): Cancel goes back to the editor with the edits,
 * and Save holds "Saving…" until the save ends.
 */
function EventSaveScopeDialog({
  changes,
  isVisible,
  onCancel,
  onConfirm,
  onPick,
  pending,
  pick,
  preferred,
}: {
  /** What the save changes, for the scopes it can use. */
  changes: EventSaveChanges | null;
  isVisible: boolean;
  onCancel: () => void;
  onConfirm: (scope: RecurrenceScope) => void;
  onPick: (scope: RecurrenceScope) => void;
  pending: boolean;
  /** The user's own pick; null until they pick. */
  pick: RecurrenceScope | null;
  /** The scope the save suggests, shown once it's available. */
  preferred: RecurrenceScope;
}) {
  const disabled = changes ? eventSaveDisabledScopes(changes) : {};
  // Explain choices disabled by the edit or a pending series load.
  const description = changes
    ? eventSaveDescription(changes)
    : SCOPE_DIALOG_COPY.saveEvent.description;
  // Worked out each time: a preferred scope off for a moment (the series
  // loading) comes back once it's on, unless the user chose another.
  const scope = chosenScope(pick, preferred, disabled);
  return (
    <AlertDialog
      closeOnConfirm={false}
      // The chosen scope can turn off once the series loads.
      confirmDisabled={Boolean(disabled[scope])}
      confirmText="Save"
      description={description}
      isVisible={isVisible}
      onCancel={onCancel}
      onConfirm={() => onConfirm(scope)}
      pending={pending}
      title={SCOPE_DIALOG_COPY.saveEvent.title}
    >
      <View className="mt-2">
        <RadioGroup
          // The choice the save took stays shown while it runs.
          disabled={pending}
          onValueChange={(value) => onPick(value as RecurrenceScope)}
          options={RECURRENCE_SCOPE_OPTIONS.map((option) => ({
            disabled: Boolean(disabled[option.value]),
            label: option.label,
            value: option.value,
          }))}
          value={scope}
        />
      </View>
    </AlertDialog>
  );
}

export default function CalendarTab() {
  const { isDarkColorScheme } = useColorScheme();
  const queryClient = useQueryClient();
  const { createEvent, updateEvent, deleteEvent } = useGoogleEventMutations();
  const moveEvent = useMoveGoogleEventMutation();

  const timeZone = useAtomValue(timezoneAtom);
  const setCurrentDate = useSetAtom(currentDateAtom);
  const setVisibleDaysCount = useSetAtom(mobileVisibleDaysCountAtom);
  const windows = useAtomValue(eventWindowsAtom);
  const store = useStore();

  // Tasks: use the same query source as mutations to avoid stale editor state.
  // The mutation object is new on every render and `mutate` is not; the day
  // columns are redrawn when a handler they take changes.
  const {
    tasksQuery,
    updateTask: { mutate: mutateTask },
  } = useTasks();

  const googleCalendars = useAtomValue(googleCalendarsDataAtom);
  const googleAccounts = useAtomValue(googleAccountsDataAtom);
  const isLoadingCalendars = useAtomValue(googleCalendarsLoadingAtom);

  const visibleCalendarIds = useAtomValue(resolvedVisibleCalendarIdsAtom);
  const { events: googleEvents } = useGoogleEvents({
    visibleCalendars: visibleCalendarIds,
    windows,
  });

  const [isPickerOpen, setIsPickerOpen] = useState(false);

  const metricsByDay = useAtomValue(dayMetricsByDayAtom);
  const workouts = useAtomValue(workoutsAtom);
  // Kept while a plugin that records day data is linked, so the grid doesn't
  // move when paging to days without data.
  const showStatsRow = useAtomValue(hasDayDataAtom);

  // Everything loaded, by day, so paging to a day only looks it up.
  const { allDay: allDayEventsByDay, timed: timedEventsByDay } = useMemo(
    () => googleEventsByDay(googleEvents, googleCalendars, timeZone),
    [googleCalendars, googleEvents, timeZone]
  );
  const taskSegments = useMemo(
    () => taskSegmentsByDay(tasksQuery.data ?? [], timeZone),
    [tasksQuery.data, timeZone]
  );
  const workoutSegments = useMemo(
    () => workoutSegmentsByDay(workouts, timeZone),
    [workouts, timeZone]
  );

  const [eventDraft, setEventDraft] = useState<EventDraft | null>(null);
  const editingEventDraft =
    eventDraft && isEditEventDraft(eventDraft) ? eventDraft : null;
  const recurringMasterEvent = useRecurringEventMaster({
    accountId: editingEventDraft?.sourceCalendar.accountId ?? "",
    calendarId: editingEventDraft?.sourceCalendar.calendarId ?? "",
    enabled: Boolean(editingEventDraft),
    event: editingEventDraft?.sourceEvent ?? null,
  });
  const masterRecurrence = recurringMasterEvent.data?.recurrence ?? [];
  const [eventSavePick, setEventSavePick] = useState<RecurrenceScope | null>(
    null
  );
  const [eventSavePreferred, setEventSavePreferred] =
    useState<RecurrenceScope>("this");
  const [eventDeleteScope, setEventDeleteScope] =
    useState<RecurrenceScope>("this");
  const [eventDialog, setEventDialog] = useState<EventDialog>(null);
  const [pendingEventSaveDraft, setPendingEventSaveDraft] =
    useState<EditEventDraft | null>(null);

  const showEventEditor = useCallback((draft: EventDraft | null) => {
    setEventDialog(null);

    setPendingEventSaveDraft(null);
    setEventDraft(draft);
  }, []);

  const closeEventModal = useCallback(() => {
    showEventEditor(null);
  }, [showEventEditor]);

  const router = useRouter();
  // The event picked from that list, opened once the list has closed.
  const [pendingAllDayEdit, setPendingAllDayEdit] =
    useState<AllDayGoogleEvent | null>(null);
  // The day whose full all-day list is open, from "+N more".
  const [allDayListDay, setAllDayListDay] = useState<Temporal.PlainDate | null>(
    null
  );
  // The workout whose details are open; workouts are read-only.
  const [openWorkout, setOpenWorkout] = useState<PositionedWorkout | null>(
    null
  );
  const [createSlotSelection, setCreateSlotSelection] = useState<{
    day: Temporal.PlainDate;
    minutes: number;
  } | null>(null);
  // The chooser sheet animates out after the slot clears; its line keeps
  // the last slot so it doesn't vanish mid-exit.
  const [lastCreateSlot, setLastCreateSlot] =
    useState<typeof createSlotSelection>(null);
  const shownCreateSlot = createSlotSelection ?? lastCreateSlot;
  const [pendingCreateAction, setPendingCreateAction] = useState<{
    kind: "event" | "task";
    day: Temporal.PlainDate;
    minutes: number;
  } | null>(null);

  const allCalendarOptions = useMemo<CalendarOption[]>(
    () =>
      googleCalendars.map((calendar) => ({
        accessRole: calendar.calendar.accessRole ?? null,
        accountId: calendar.accountId,
        calendarId: calendar.calendar.id,
        color: calendar.calendar.backgroundColor ?? null,
        label: calendar.calendar.summary ?? "Calendar",
      })),
    [googleCalendars]
  );
  const visibleCalendarOptions = useMemo(
    () =>
      allCalendarOptions.filter((option) =>
        isCalendarVisible(
          visibleCalendarIds,
          option.accountId,
          option.calendarId
        )
      ),
    [allCalendarOptions, visibleCalendarIds]
  );

  // New events go to a shown calendar the user can write to, so they don't
  // land somewhere hidden (as on web).
  const defaultCalendar = visibleCalendarOptions.find((option) =>
    canWriteCalendar(option.accessRole)
  );
  // Editing keeps the event within its account; creating can use any calendar.
  const eventCalendarOptions = useMemo(() => {
    if (!editingEventDraft) {
      return allCalendarOptions;
    }
    return allCalendarOptions.filter(
      (option) =>
        option.accountId === editingEventDraft.sourceCalendar.accountId
    );
  }, [allCalendarOptions, editingEventDraft]);
  const openCreateEventAt = useCallback(
    (day: Temporal.PlainDate, minutes: number) => {
      if (!defaultCalendar) {
        return;
      }
      const snapped = nearestSlotMinutes(minutes);
      const startTime = Temporal.PlainTime.from({
        hour: Math.floor(snapped / 60),
        minute: snapped % 60,
        second: 0,
      });
      // 30 minutes, onto the next day from 11:45 PM.
      const end = day.toPlainDateTime(startTime).add({ minutes: 30 });
      const createDraft: CreateEventDraft = {
        allDay: false,
        calendar: {
          accountId: defaultCalendar.accountId,
          calendarId: defaultCalendar.calendarId,
        },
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
      showEventEditor(createDraft);
    },
    [defaultCalendar, showEventEditor]
  );

  const openCreateTaskAt = useCallback(
    (day: Temporal.PlainDate, minutes: number) => {
      const snapped = nearestSlotMinutes(minutes);
      router.push({
        params: {
          startDate: day.toString(),
          startTime: Temporal.PlainTime.from({
            hour: Math.floor(snapped / 60),
            minute: snapped % 60,
          }).toString(),
        },
        pathname: "/task/new",
      });
    },
    [router]
  );

  const openCreateChooserAt = useCallback(
    (day: Temporal.PlainDate, minutes: number) => {
      const slot = { day, minutes: nearestSlotMinutes(minutes) };
      // A fresh chooser drops any action left from one iOS never dismissed.
      setPendingCreateAction(null);
      setCreateSlotSelection(slot);
      setLastCreateSlot(slot);
    },
    []
  );

  // VoiceOver can't tap an empty slot, so each day header offers the create
  // chooser: today at the next half hour, other days at 9 AM.
  const openCreateChooserForDay = useCallback(
    (day: Temporal.PlainDate) => {
      const now = Temporal.Now.zonedDateTimeISO(timeZone);
      if (day.equals(now.toPlainDate())) {
        // Late at night this clamps to 11:30 PM, the last slot of the day.
        const nextHalfHour = Math.ceil((now.hour * 60 + now.minute) / 30) * 30;
        openCreateChooserAt(day, Math.min(nextHalfHour, 23 * 60 + 30));
      } else {
        openCreateChooserAt(day, 9 * 60);
      }
    },
    [openCreateChooserAt, timeZone]
  );

  const toggleTaskDone = useCallback(
    (task: TaskSelectDecoded) =>
      mutateTask({
        id: task.id,
        scope: "this",
        task: { status: task.status === "done" ? "todo" : "done" },
      }),
    [mutateTask]
  );

  // The day a task is being dragged from, and where the grid was scrolled;
  // the grid holds still meanwhile.
  const [taskDrag, setTaskDrag] = useState<{
    day: string;
    scrollTop: number;
  } | null>(null);
  const pager = useDayPager({ enabled: taskDrag === null });
  // Only the start changes, so a "This and following" move keeps each
  // later occurrence's own length.
  const moveTask = useCallback(
    (
      task: TaskSelectDecoded,
      start: Temporal.ZonedDateTime,
      move: TaskMove
    ) => {
      const target = moveTime(start, move);
      const update = {
        id: task.id,
        scope: "this" as const,
        task: {
          startDate: target.toPlainDate(),
          startTime: target.toPlainTime(),
        },
      };
      // A recurring task's drop waits for its scope, as the editor's save does.
      if (task.seriesMasterId) {
        askScope({
          message: SCOPE_DIALOG_COPY.saveTask.description,
          onPick: (scope) => mutateTask({ ...update, scope }),
          options: TASK_UPDATE_SCOPE_OPTIONS,
          title: SCOPE_DIALOG_COPY.saveTask.title,
        });
        return;
      }
      mutateTask(update);
    },
    [mutateTask]
  );

  const closeCreateChooser = useCallback(() => {
    setCreateSlotSelection(null);
  }, []);

  // Runs the chosen create action once the chooser's modal is gone; a modal
  // presented while another dismisses is swallowed on iOS.
  const runPendingCreateAction = useCallback(() => {
    if (pendingCreateAction === null) {
      return;
    }
    if (pendingCreateAction.kind === "event") {
      openCreateEventAt(pendingCreateAction.day, pendingCreateAction.minutes);
    } else {
      openCreateTaskAt(pendingCreateAction.day, pendingCreateAction.minutes);
    }
    setPendingCreateAction(null);
  }, [openCreateEventAt, openCreateTaskAt, pendingCreateAction]);

  const openEditTimedEvent = useCallback(
    (item: PositionedGoogleEvent) => {
      const editDraft: EditEventDraft = {
        allDay: false,
        calendar: {
          accountId: item.source.accountId,
          calendarId: item.source.calendarId,
        },
        colorId: item.source.event.colorId ?? null,
        conferenceData: item.source.event.conferenceData ?? null,
        description: item.source.event.description ?? "",
        endDate: item.end.toPlainDate(),
        endTime: item.end.toPlainTime(),
        eventId: item.source.event.id,
        location: item.source.event.location ?? "",
        mode: "edit",
        recurrence: item.source.event.recurrence ?? [],
        sourceCalendar: {
          accountId: item.source.accountId,
          calendarId: item.source.calendarId,
        },
        sourceEvent: item.source.event,
        startDate: item.start.toPlainDate(),
        startTime: item.start.toPlainTime(),
        summary: item.source.event.summary ?? "",
      };
      showEventEditor(editDraft);
    },
    [showEventEditor]
  );

  const openEditAllDayEvent = useCallback(
    (item: AllDayGoogleEvent) => {
      const startDate = item.source.event.start.date
        ? Temporal.PlainDate.from(item.source.event.start.date)
        : item.date;
      // Google all-day events use exclusive end dates.
      const endDateExclusive = item.source.event.end.date;
      const rawEndDate = endDateExclusive
        ? Temporal.PlainDate.from(endDateExclusive).subtract({ days: 1 })
        : startDate;
      const endDate =
        Temporal.PlainDate.compare(rawEndDate, startDate) < 0
          ? startDate
          : rawEndDate;

      const editDraft: EditEventDraft = {
        allDay: true,
        calendar: {
          accountId: item.source.accountId,
          calendarId: item.source.calendarId,
        },
        colorId: item.source.event.colorId ?? null,
        conferenceData: item.source.event.conferenceData ?? null,
        description: item.source.event.description ?? "",
        endDate,
        endTime: null,
        eventId: item.source.event.id,
        location: item.source.event.location ?? "",
        mode: "edit",
        recurrence: item.source.event.recurrence ?? [],
        sourceCalendar: {
          accountId: item.source.accountId,
          calendarId: item.source.calendarId,
        },
        sourceEvent: item.source.event,
        startDate,
        startTime: null,
        summary: item.source.event.summary ?? "",
      };
      showEventEditor(editDraft);
    },
    [showEventEditor]
  );

  const buildEventPayload = useCallback(
    (currentDraft: EventDraft) => {
      // An existing event keeps its own zone (Google repeats a series in
      // its start's zone); a new one takes the app's.
      const zone = eventTimeZone(
        currentDraft.mode === "edit" ? currentDraft.sourceEvent : undefined,
        timeZone
      );
      const { end: endPayload, start: startPayload } = draftTimes(
        currentDraft,
        timeZone,
        zone,
        currentDraft.mode === "edit" ? currentDraft.sourceEvent : undefined
      );

      return {
        colorId: currentDraft.colorId ?? undefined,
        conferenceData: currentDraft.conferenceData ?? undefined,
        description: currentDraft.description.trim() || undefined,
        end: endPayload,
        location: currentDraft.location.trim() || undefined,
        recurrence: recurrenceToSend(currentDraft, masterRecurrence),
        start: startPayload,
        summary: currentDraft.summary.trim(),
      };
    },
    [masterRecurrence, timeZone]
  );

  const commitEventUpdate = useCallback(
    async (draft: EditEventDraft, scope: RecurrenceScope) => {
      const sourceCalendar = draft.sourceCalendar;
      const destinationCalendarId =
        draft.calendar.calendarId === sourceCalendar.calendarId
          ? null
          : draft.calendar.calendarId;
      const formPayload = buildEventPayload(draft);
      // For the series, only what the user changed (a field left alone is
      // left out): a rescheduled occurrence's own title doesn't spread to
      // it, and a field changed elsewhere since the editor opened isn't
      // written back from this copy.
      const eventPayload =
        scope === "this"
          ? formPayload
          : {
              ...seriesEditFields({
                edited: formPayload,
                occurrence: draft.sourceEvent,
              }),
              recurrence: formPayload.recurrence,
            };
      const updatedEvent = await updateEvent.mutateAsync({
        accountId: sourceCalendar.accountId,
        calendarId: sourceCalendar.calendarId,
        // The editor holds on the save; the cache changes once it's in.
        optimistic: false,
        failureMessage: SAVE_FAILURE_MESSAGE,

        event: {
          // One occurrence keeps its other fields; a save for the series
          // sends only its changes, so a field the editor never showed
          // (guests, say) can't carry an old copy onto the series.
          ...(scope === "this" ? draft.sourceEvent : { id: draft.eventId }),
          ...eventPayload,
          end: withEditedTime(draft.sourceEvent.end, eventPayload.end),
          start: withEditedTime(draft.sourceEvent.start, eventPayload.start),
        },
        eventId: draft.eventId,
        recurrenceScope: scope,
      });

      if (destinationCalendarId) {
        await moveEvent.mutateAsync({
          accountId: sourceCalendar.accountId,
          calendarId: sourceCalendar.calendarId,
          destinationCalendarId,
          eventId: updatedEvent.id,
          // The edits are in by now: a failed move mustn't say they aren't.
          failureMessage: SAVED_NOT_MOVED_MESSAGE,

          scope,
        });
      }

      closeEventModal();
    },
    [buildEventPayload, closeEventModal, moveEvent, updateEvent]
  );

  /** What a save changes, for the scopes its dialog offers. */
  const eventSaveChanges = useCallback(
    (draft: EditEventDraft): EventSaveChanges => {
      const occurrence = draft.sourceEvent;
      const recurrence = recurrenceToSend(draft, masterRecurrence);
      let originalDay: Temporal.PlainDate | undefined;
      if (occurrence.start.date) {
        originalDay = Temporal.PlainDate.from(occurrence.start.date);
      } else if (occurrence.start.dateTime) {
        originalDay = Temporal.Instant.from(occurrence.start.dateTime)
          .toZonedDateTimeISO(timeZone)
          .toPlainDate();
      }
      const dateMoved = !originalDay?.equals(draft.startDate);
      return {
        calendarMoved:
          draft.calendar.calendarId !== draft.sourceCalendar.calendarId,
        dateMoved,
        patternChanged: recurrence !== undefined,
        seriesRuleFailed: recurringMasterEvent.ruleFailed,
        seriesRuleLoaded: Boolean(
          occurrence.recurrence?.length || recurringMasterEvent.ruleReady
        ),
      };
    },
    [
      masterRecurrence,
      recurringMasterEvent.ruleFailed,
      recurringMasterEvent.ruleReady,
      timeZone,
    ]
  );

  const isSavingEvent = [createEvent, updateEvent, moveEvent].some(
    (mutation) => mutation.isPending
  );
  const saveEvent = useCallback(
    async (draft: EventDraft) => {
      if (!draft.summary.trim()) {
        return;
      }

      if (draft.mode === "create") {
        await createEvent.mutateAsync({
          accountId: draft.calendar.accountId,
          calendarId: draft.calendar.calendarId,
          failureMessage: EVENT_CREATE_FAILURE_MESSAGE,

          event: buildEventPayload(draft),
        });
        closeEventModal();
        return;
      }

      const masterSeriesRecurrence = savedSeriesRecurrence(
        draft.sourceEvent,
        masterRecurrence
      );
      const recurring =
        isRecurringGoogleEvent({
          event: draft.sourceEvent,
          masterRecurrence: masterSeriesRecurrence,
        }) || Boolean(draft.sourceEvent.originalStartTime);

      if (recurring) {
        const changes = eventSaveChanges(draft);
        const suggested = getDefaultRecurrenceScopeForEvent({
          event: draft.sourceEvent,
          masterRecurrence: masterSeriesRecurrence,
        });
        // The scope dialog opens over the editor, which stays open; it
        // shows the nearest available to this until it's on.
        setPendingEventSaveDraft(draft);

        setEventSavePreferred(
          suggested === "this" && changes.patternChanged
            ? "following"
            : suggested
        );
        setEventSavePick(null);
        setEventDialog("save");
        return;
      }

      await commitEventUpdate(draft, "this");
    },
    [
      buildEventPayload,
      closeEventModal,
      commitEventUpdate,
      createEvent,
      eventSaveChanges,
      masterRecurrence,
    ]
  );

  const confirmScopedEventSave = useCallback(
    async (scope: RecurrenceScope) => {
      if (!pendingEventSaveDraft) {
        return;
      }
      Keyboard.dismiss();

      try {
        // Closes the editor (and this dialog) when it saves.
        await commitEventUpdate(pendingEventSaveDraft, scope);
      } catch {
        // Return to the sheet, keeping its draft and failure message.
        setEventDialog(null);
        setPendingEventSaveDraft(null);
      }
    },
    [commitEventUpdate, pendingEventSaveDraft]
  );

  const requestDeleteEvent = useCallback(
    (draft: EditEventDraft) => {
      const recurringMasterRecurrence = savedSeriesRecurrence(
        draft.sourceEvent,
        masterRecurrence
      );
      const recurring =
        isRecurringGoogleEvent({
          event: draft.sourceEvent,
          masterRecurrence: recurringMasterRecurrence,
        }) || Boolean(draft.sourceEvent.originalStartTime);

      // The dialog opens over the editor, which stays open: Cancel goes back
      // to it with the edits.

      if (recurring) {
        setEventDeleteScope(
          getDefaultRecurrenceScopeForEvent({
            event: draft.sourceEvent,
            masterRecurrence: recurringMasterRecurrence,
          })
        );
        setEventDialog("delete");
        return;
      }

      setEventDialog("simple-delete");
    },
    [masterRecurrence]
  );

  const isDeletingEvent = deleteEvent.isPending;
  const confirmEventDelete = useCallback(
    async (scope: RecurrenceScope) => {
      if (!editingEventDraft) {
        return;
      }

      try {
        await deleteEvent.mutateAsync({
          accountId: editingEventDraft.sourceCalendar.accountId,
          calendarId: editingEventDraft.sourceCalendar.calendarId,
          eventId: editingEventDraft.eventId,
          failureMessage: DELETE_FAILURE_MESSAGE,

          scope,
        });
        closeEventModal();
      } catch {
        // The mutation reports the error toast; keep the dialog open to retry.
      }
    },
    [closeEventModal, deleteEvent, editingEventDraft]
  );

  const scrollRef = useRef<ScrollViewInstance>(null);

  // Track scroll position so we can restore it after a pull-to-refresh.
  // Stop a little above the hour so its whole gutter label shows.
  const scrollOffsetRef = useRef(
    DEFAULT_SCROLL_HOUR * PIXELS_PER_HOUR - HOUR_LABEL_CLEARANCE_PX
  );

  const handleScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      scrollOffsetRef.current = event.nativeEvent.contentOffset.y;
    },
    []
  );

  const refresh = useMutation({
    mutationFn: () =>
      Promise.allSettled([
        tasksQuery.refetch(),
        queryClient.invalidateQueries({
          queryKey: PLUGIN_CONNECTIONS_QUERY_KEY,
        }),
        queryClient.invalidateQueries({ queryKey: GOOGLE_CALENDARS_QUERY_KEY }),
        queryClient.invalidateQueries({ queryKey: DAY_DATA_QUERY_KEY }),
        ...visibleCalendarIds.map((calendar) =>
          queryClient.invalidateQueries({
            queryKey: getGoogleEventsByCalendarQueryKey(calendar),
          })
        ),
      ]),
    onSettled: () => {
      scrollRef.current?.scrollTo({
        animated: false,
        y: scrollOffsetRef.current,
      });
    },
  });

  // Defer the initial 7 AM scroll until the time grid has laid out.
  useEffect(() => {
    requestAnimationFrame(() => {
      scrollRef.current?.scrollTo({
        animated: false,
        y: scrollOffsetRef.current,
      });
    });
  }, []);

  const startOrEndTaskDrag = useCallback(
    (day: Temporal.PlainDate | null) =>
      setTaskDrag(
        day && { day: day.toString(), scrollTop: scrollOffsetRef.current }
      ),
    []
  );
  // Read when a drag moves, so a day already drawn isn't drawn again each
  // time the days in view change.
  const taskDragSpan = useCallback(
    (day: Temporal.PlainDate) => {
      const daysBefore = store.get(currentDateAtom).until(day).days;
      return {
        daysAfter: store.get(mobileVisibleDaysCountAtom) - 1 - daysBefore,
        daysBefore,
      };
    },
    [store]
  );
  const openTask = useCallback(
    (task: TaskSelectDecoded) => router.push(`/task/${task.id}`),
    [router]
  );
  const openAllDayList = useCallback((day: Temporal.PlainDate) => {
    setPendingAllDayEdit(null);
    setAllDayListDay(day);
  }, []);

  const textScale = useCalendarTextScale();
  // "Nov", or "Oct–Nov" when the days in view cross a month.
  const firstMonth = pager.date.toLocaleString(undefined, { month: "short" });
  const lastMonth = pager.date
    .add({ days: pager.count - 1 })
    .toLocaleString(undefined, { month: "short" });
  const gutterMonths =
    firstMonth === lastMonth ? firstMonth : `${firstMonth}–${lastMonth}`;
  const today = useAtomValue(todayPlainDateAtom);
  const todayKey = today.toString();
  // The all-day row is as tall as the days on screen need. It follows a
  // swipe on the UI thread: with the strip between two slots, it is
  // between the heights of the days in view from each, so the grid under
  // it glides to its place with the page and nothing moves after it lands.
  const allDayCounts: Record<number, number> = {};
  for (const day of pager.days) {
    allDayCounts[day.slot] = allDayEventsByDay.get(day.key)?.length ?? 0;
  }
  const { count: daysInView, position: stripPosition } = pager;
  const allDayStyle = useAnimatedStyle(() => {
    const heightFrom = (slot: number) => {
      let most = 0;
      for (let day = slot; day < slot + daysInView; day += 1) {
        most = Math.max(most, allDayCounts[day] ?? 0);
      }
      return allDayRowHeight(most, textScale);
    };
    const at = stripPosition.get();
    const from = heightFrom(Math.floor(at));
    const to = heightFrom(Math.floor(at) + 1);
    return { height: from + (to - from) * (at - Math.floor(at)) };
  });
  const goToToday = () => {
    const days = pager.date.until(today).days;
    // The page beside this one is already drawn: slide to it.
    if (Math.abs(days) === pager.count) {
      pager.page(days > 0 ? 1 : -1);
    } else {
      setCurrentDate(today);
    }
  };

  function dismissEventSaveDialog() {
    setEventDialog(null);

    setPendingEventSaveDraft(null);
  }

  return (
    <View className="bg-background flex-1">
      <Stack.Screen
        options={{
          headerLeft: () => (
            <View className="flex-row items-center gap-1.5 pl-2">
              <Pressable
                accessibilityLabel="Select visible calendars"
                className="rounded-lg px-3 py-1.5 active:opacity-70"
                onPress={() => setIsPickerOpen(true)}
              >
                <Icon as={Eye} size={18} />
              </Pressable>
              {[1, 2, 3].map((n) => (
                <Pressable
                  accessibilityLabel={`Show ${n} day${n > 1 ? "s" : ""}`}
                  className={`h-8 min-w-8 items-center justify-center rounded-full px-2.5 active:opacity-70 ${
                    pager.count === n ? "bg-foreground/15" : ""
                  }`}
                  key={n}
                  onPress={() => setVisibleDaysCount(n)}
                >
                  <Text
                    className={
                      pager.count === n
                        ? "font-sans-medium text-foreground"
                        : "text-foreground"
                    }
                  >
                    {n}d
                  </Text>
                </Pressable>
              ))}
            </View>
          ),
          headerRight: () => (
            <View className="flex-row items-center gap-1.5 pr-2">
              <Pressable
                accessibilityLabel="Go to today"
                className="rounded-lg px-3 py-1.5 active:opacity-70"
                onPress={goToToday}
              >
                <Text className="text-foreground font-medium">Today</Text>
              </Pressable>
              <Pressable
                accessibilityLabel="Previous days"
                className="rounded-lg p-1.5 active:opacity-70"
                onPress={() => pager.page(-1)}
              >
                <Icon as={ChevronLeft} size={18} />
              </Pressable>
              <Pressable
                accessibilityLabel="Next days"
                className="rounded-lg p-1.5 active:opacity-70"
                onPress={() => pager.page(1)}
              >
                <Icon as={ChevronRight} size={18} />
              </Pressable>
            </View>
          ),
          // The tab already names the screen, and a phone's bar has no
          // room for a title beside the view and paging controls.
          headerTitle: "",
          title: "Calendar",
        }}
      />

      <GestureDetector gesture={pager.gesture}>
        <View className="flex-1">
          {/* Day headers */}
          <View className="border-border flex-row border-t border-b">
            <View
              className="border-border items-end justify-center border-r pr-2"
              style={{ width: TIME_GUTTER_WIDTH_PT }}
            >
              <Text
                adjustsFontSizeToFit
                className="text-muted-foreground text-[11px]"
                maxFontSizeMultiplier={MAX_CALENDAR_TEXT_SCALE}
                numberOfLines={1}
              >
                {gutterMonths}
              </Text>
            </View>
            <DayStripRow pager={pager}>
              {({ key }) => (
                <DayHeader
                  dayKey={key}
                  dayWidth={pager.dayWidth}
                  isToday={key === todayKey}
                  metrics={metricsByDay.get(key)}
                  onCreate={openCreateChooserForDay}
                  onPage={pager.page}
                  showStats={showStatsRow}
                />
              )}
            </DayStripRow>
          </View>

          {/* All-day events row; it always shows. */}
          <Animated.View
            className="border-border flex-row border-b"
            style={allDayStyle}
          >
            <View
              className="border-border items-end border-r pt-1.5 pr-2"
              style={{ width: TIME_GUTTER_WIDTH_PT }}
            >
              <Text
                adjustsFontSizeToFit
                className="text-muted-foreground text-[10px]"
                maxFontSizeMultiplier={MAX_CALENDAR_TEXT_SCALE}
                numberOfLines={1}
              >
                All day
              </Text>
            </View>
            <DayStripRow pager={pager}>
              {({ key }) => (
                <AllDayCell
                  dayKey={key}
                  items={allDayEventsByDay.get(key) ?? NO_ITEMS}
                  onMore={openAllDayList}
                  onOpen={openEditAllDayEvent}
                  visibleDays={pager.count}
                />
              )}
            </DayStripRow>
          </Animated.View>

          {/* Scrollable time grid */}
          <ScrollView
            className="flex-1"
            onScroll={handleScroll}
            ref={scrollRef}
            refreshControl={
              <RefreshControl
                onRefresh={() => {
                  if (!refresh.isPending) {
                    refresh.mutate();
                  }
                }}
                refreshing={refresh.isPending}
                tintColor={isDarkColorScheme ? "#fafafa" : "#0a0a0a"}
              />
            }
            scrollEnabled={taskDrag === null}
            scrollEventThrottle={16}
            // iOS scrolls to the top on taps in the navigation bar, which
            // here would jump the day to midnight whenever a header control
            // is used.
            scrollsToTop={false}
          >
            <View className="flex-row">
              <HourLines
                hourHeight={PIXELS_PER_HOUR}
                left={TIME_GUTTER_WIDTH_PT}
              />
              {/* Time gutter */}
              <View
                className="border-border border-r"
                style={{ width: TIME_GUTTER_WIDTH_PT }}
              >
                {HOURS.map((hour) => (
                  <View
                    className="justify-center pr-1"
                    key={`gutter-${hour}`}
                    style={{ height: PIXELS_PER_HOUR }}
                  >
                    {hour === 0 ? null : (
                      <Text
                        adjustsFontSizeToFit
                        className="text-muted-foreground text-right text-[10px]"
                        maxFontSizeMultiplier={MAX_CALENDAR_TEXT_SCALE}
                        numberOfLines={1}
                        style={{
                          transform: [
                            { translateY: -TIME_GUTTER_LABEL_OFFSET_PX },
                          ],
                        }}
                      >
                        {formatHourLabel(hour)}
                      </Text>
                    )}
                  </View>
                ))}
              </View>

              {/* A task dragged out of its day stays over the others. */}
              <DayStripRow pager={pager} raisedDay={taskDrag?.day}>
                {({ key }) => (
                  <DayColumn
                    dayKey={key}
                    dayWidth={pager.dayWidth}
                    dragScrollTop={
                      taskDrag?.day === key ? taskDrag.scrollTop : null
                    }
                    events={timedEventsByDay.get(key) ?? NO_ITEMS}
                    isToday={key === todayKey}
                    onCreateAt={openCreateChooserAt}
                    onMoveTask={moveTask}
                    onOpenEvent={openEditTimedEvent}
                    onOpenTask={openTask}
                    onOpenWorkout={setOpenWorkout}
                    onTaskDrag={startOrEndTaskDrag}
                    onToggleTask={toggleTaskDone}
                    taskDragSpan={taskDragSpan}
                    tasks={taskSegments.get(key) ?? NO_ITEMS}
                    timeZone={timeZone}
                    visibleDays={pager.count}
                    workouts={workoutSegments.get(key) ?? NO_ITEMS}
                  />
                )}
              </DayStripRow>
            </View>
          </ScrollView>
        </View>
      </GestureDetector>

      <CalendarPickerModal
        onClose={() => setIsPickerOpen(false)}
        open={isPickerOpen}
      />

      {eventDraft ? (
        <EventEditorSheet
          calendarOptions={eventCalendarOptions}
          draft={eventDraft}
          isSaving={isSavingEvent || isDeletingEvent}
          masterFailed={recurringMasterEvent.ruleFailed}
          masterLoading={recurringMasterEvent.ruleUnavailable}
          masterRecurrence={masterRecurrence}
          onClose={closeEventModal}
          onDelete={requestDeleteEvent}
          onRetryMaster={recurringMasterEvent.retry}
          onSubmit={(draft) => {
            // The sheet holds ("Saving…") until the save ends; a failure
            // leaves it open with the draft.
            // Typing after this point wouldn't be saved: close the keyboard.
            Keyboard.dismiss();

            saveEvent(draft).catch(() => null);
          }}
          overlay={
            <>
              <EventDeleteDialogs
                dialog={eventDialog}
                onCancel={() => setEventDialog(null)}
                onConfirm={(scope) => {
                  confirmEventDelete(scope).catch(() => null);
                }}
                onScopeChange={setEventDeleteScope}
                pending={isDeletingEvent}
                scope={eventDeleteScope}
              />
              <EventSaveScopeDialog
                changes={
                  pendingEventSaveDraft
                    ? eventSaveChanges(pendingEventSaveDraft)
                    : null
                }
                isVisible={eventDialog === "save"}
                onCancel={dismissEventSaveDialog}
                onConfirm={(scope) => {
                  confirmScopedEventSave(scope).catch(() => null);
                }}
                onPick={setEventSavePick}
                pending={isSavingEvent}
                pick={eventSavePick}
                preferred={eventSavePreferred}
              />
            </>
          }
        />
      ) : null}

      <AllDayListSheet
        day={allDayListDay}
        itemsByDay={allDayEventsByDay}
        onClose={() => setAllDayListDay(null)}
        onDismissed={() => {
          // Open the chosen event only once the list's modal is gone; a modal
          // presented while another dismisses is swallowed on iOS.
          if (pendingAllDayEdit) {
            openEditAllDayEvent(pendingAllDayEdit);
            setPendingAllDayEdit(null);
          }
        }}
        onOpen={(e) => {
          setPendingAllDayEdit(e);
          setAllDayListDay(null);
        }}
      />

      <WorkoutSheet
        onClose={() => setOpenWorkout(null)}
        workout={openWorkout}
      />

      <BottomSheet
        isVisible={createSlotSelection !== null}
        onClose={closeCreateChooser}
        onDismissed={runPendingCreateAction}
        snapPoints={[0.34, 0.42]}
        title="Create"
      >
        <Text className="text-muted-foreground mb-3 text-sm">
          {createChooserCopy(shownCreateSlot, timeZone)}
        </Text>
        <View className="gap-3">
          <Button
            disabled={!defaultCalendar}
            onPress={() => {
              if (!createSlotSelection) {
                return;
              }
              setPendingCreateAction({
                day: createSlotSelection.day,
                kind: "event",
                minutes: createSlotSelection.minutes,
              });
              closeCreateChooser();
            }}
            variant="outline"
          >
            New event
          </Button>
          <Button
            onPress={() => {
              if (!createSlotSelection) {
                return;
              }
              setPendingCreateAction({
                day: createSlotSelection.day,
                kind: "task",
                minutes: createSlotSelection.minutes,
              });
              closeCreateChooser();
            }}
            variant="outline"
          >
            New task
          </Button>
          {defaultCalendar ? null : (
            <Text className="text-muted-foreground text-xs">
              {eventCreationBlockedReason({
                hasGoogleAccount: googleAccounts.length > 0,
                loading: isLoadingCalendars,
              })}
            </Text>
          )}
        </View>
      </BottomSheet>
    </View>
  );
}
