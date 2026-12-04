import type {
  TaskSelectDecoded,
  UpdateScope,
} from "@kompose/api/routers/task/contract";
import type {
  Event as GoogleEvent,
  RecurrenceScope,
} from "@kompose/google-cal/schema";
import { pluginName } from "@kompose/plugins";
import {
  currentDateAtom,
  eventWindowsAtom,
  mobileVisibleDaysAtom,
  mobileVisibleDaysCountAtom,
  timezoneAtom,
} from "@kompose/state/atoms/current-date";
import type {
  DayMetrics,
  WorkoutActivity,
} from "@kompose/state/atoms/day-data";
import {
  DAY_DATA_QUERY_KEY,
  dayMetricsByDayAtom,
  describeDayMetrics,
  hasDayDataAtom,
  shortCalories,
  workoutsAtom,
} from "@kompose/state/atoms/day-data";
import {
  normalizedGoogleColorsAtomFamily,
  resolveGoogleEventColors,
} from "@kompose/state/atoms/google-colors";
import {
  googleAccountsDataAtom,
  googleCalendarsDataAtom,
  googleCalendarsLoadingAtom,
  resolvedVisibleCalendarIdsAtom,
} from "@kompose/state/atoms/google-data";
import { PLUGIN_CONNECTIONS_QUERY_KEY } from "@kompose/state/atoms/plugin-connections";
import { isCalendarVisible } from "@kompose/state/atoms/visible-calendars";
import type {
  ItemLayout,
  PositionedItem,
} from "@kompose/state/collision-utils";
import { calculateCollisionLayout } from "@kompose/state/collision-utils";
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
} from "@kompose/state/recurrence-scope-options";
import {
  savedSeriesRecurrence,
  seriesEditFields,
} from "@kompose/state/series-edit";
import { taskTagSwatch } from "@kompose/state/tag-colors";
import {
  formatTimeRange,
  nearestSlotMinutes,
  todayPlainDate,
} from "@kompose/state/temporal-utils";
import type { WorkoutStatKey } from "@kompose/state/workout-stats";
import {
  heartRateZones,
  workoutBlockStats,
  workoutStats,
} from "@kompose/state/workout-stats";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Stack } from "expo-router/stack";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import type { LucideIcon } from "lucide-react-native";
import {
  Activity,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Eye,
  Flame,
  Heart,
  HeartPulse,
  Moon,
  Mountain,
  Route,
  Utensils,
} from "lucide-react-native";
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
  useWindowDimensions,
  View,
} from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import { Temporal } from "temporal-polyfill";
import type { BlockDetail } from "@/components/calendar/calendar-blocks";
import {
  AllDayBlock,
  EventBlock,
  eventDetails,
  MAX_CALENDAR_TEXT_SCALE,
  MIN_DRAWN_MINUTES,
  TaskBlock,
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
import { draftTimes } from "@/components/calendar/event-times";
import type { TaskMove } from "@/components/calendar/task-drag";
import { moveTime } from "@/components/calendar/task-drag";
import { tagIconMap } from "@/components/tags/tag-icon-map";
import type { TaskDraft } from "@/components/tasks/task-editor-sheet";
import { TaskEditorSheet } from "@/components/tasks/task-editor-sheet";
import {
  TaskSaveScopeDialog,
  TaskScopeDialogs,
} from "@/components/tasks/task-scope-dialogs";
import { AlertDialog } from "@/components/ui/alert-dialog";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { RadioGroup } from "@/components/ui/radio";
import { Text } from "@/components/ui/text";
import { useTaskEditorFlow } from "@/hooks/use-task-editor-flow";
import { useColorScheme } from "@/lib/color-scheme-context";
import { formatShortDate } from "@/lib/time-format";

const PIXELS_PER_HOUR = 60;
const MINUTES_STEP = 15;
const DEFAULT_SCROLL_HOUR = 7;
/** All-day chips shown per day before "+N more". */
const MAX_ALL_DAY_CHIPS = 2;
const HOUR_LABEL_CLEARANCE_PX = 10;
const HOURS = Array.from({ length: 24 }, (_, hour) => hour);
// Swipe thresholds for horizontal navigation without interfering with vertical scroll.
const SWIPE_ACTIVATION_DISTANCE = 16;
const SWIPE_TRIGGER_DISTANCE = 60;
const SWIPE_VERTICAL_TOLERANCE = 12;
const EVENT_BLOCK_INSET_PX = 1;
const TIME_GUTTER_WIDTH_PX = 56;
/** Free strip on the right of each day for tapping to create; wider when there's room. */
function createGutterPt(visibleDays: number): number {
  return visibleDays >= 3 ? 10 : 16;
}
const TIME_GUTTER_LABEL_OFFSET_PX = PIXELS_PER_HOUR / 2;

// --- Temporal helpers ---

function minutesFromMidnight(zdt: Temporal.ZonedDateTime): number {
  return zdt.hour * 60 + zdt.minute;
}

function isToday(date: Temporal.PlainDate, timeZone: string): boolean {
  const today = Temporal.Now.zonedDateTimeISO(timeZone).toPlainDate();
  return Temporal.PlainDate.compare(date, today) === 0;
}

function formatDayHeader(date: Temporal.PlainDate): {
  weekday: string;
  dayNumber: number;
} {
  const weekday = date.toLocaleString(undefined, { weekday: "short" });
  return { dayNumber: date.day, weekday };
}

function calculateTimePosition(timeZone: string): number {
  const now = Temporal.Now.zonedDateTimeISO(timeZone);
  return (now.hour + now.minute / 60) * PIXELS_PER_HOUR;
}

/**
 * The now line runs under the blocks so it never strikes through a title;
 * its dot is drawn on top at the column's edge.
 */
function CurrentTimeIndicator({
  part,
  timeZone,
}: {
  part: "dot" | "line";
  timeZone: string;
}) {
  const [topPosition, setTopPosition] = useState(() =>
    calculateTimePosition(timeZone)
  );

  useEffect(() => {
    setTopPosition(calculateTimePosition(timeZone));
    const interval = setInterval(() => {
      setTopPosition(calculateTimePosition(timeZone));
    }, 60_000);
    return () => clearInterval(interval);
  }, [timeZone]);

  return (
    <View
      className="pointer-events-none absolute right-0 left-0 flex-row items-center"
      // Centered on the time: the dot is 8pt tall, the line 2pt.
      style={{
        top: topPosition,
        transform: [{ translateY: part === "dot" ? -4 : -1 }],
      }}
    >
      {part === "dot" ? (
        <View className="size-2 rounded-full bg-red-500" />
      ) : (
        <View className="h-0.5 flex-1 bg-red-500" />
      )}
    </View>
  );
}

function formatHourLabel(hour: number): string {
  const time = new Temporal.PlainTime(hour, 0);
  return time.toLocaleString(undefined, { hour: "numeric" });
}

function isoStringToZonedDateTime(str: string, timeZone: string) {
  const instant = Temporal.Instant.from(str);
  return instant.toZonedDateTimeISO(timeZone);
}

function calendarLookupKey(accountId: string, calendarId: string): string {
  return `${accountId}:${calendarId}`;
}

type EventDialog = "save" | "delete" | "simple-delete" | null;

interface GoogleEventSource {
  accountId: string;
  calendarBackgroundColor: string | null;
  calendarColorId: string | null;
  calendarForegroundColor: string | null;
  calendarId: string;
  event: GoogleEvent;
}

/** The part of a timed item on one day, for layout. */
interface DaySegment {
  segmentEnd: Temporal.ZonedDateTime;
  segmentStart: Temporal.ZonedDateTime;
}

/**
 * The part of [start, end) on `day`, or null when it doesn't touch that day,
 * so an overnight item shows on both days. A zero-length item (Google allows
 * one) is a point on its start's day, midnight included.
 */
function daySegment(
  start: Temporal.ZonedDateTime,
  end: Temporal.ZonedDateTime,
  day: Temporal.PlainDate,
  timeZone: string
): DaySegment | null {
  const { compare } = Temporal.ZonedDateTime;
  const dayStart = day.toZonedDateTime({ timeZone });
  const dayEnd = dayStart.add({ days: 1 });
  const point = compare(start, end) === 0;
  const endsBefore = point
    ? compare(start, dayStart) < 0
    : compare(end, dayStart) <= 0;
  if (endsBefore || compare(start, dayEnd) >= 0) {
    return null;
  }
  return {
    segmentEnd: compare(end, dayEnd) > 0 ? dayEnd : end,
    segmentStart: compare(start, dayStart) < 0 ? dayStart : start,
  };
}

/** A segment's end in minutes from its day's midnight; 1440 at midnight. */
function segmentEndMinutes({ segmentEnd, segmentStart }: DaySegment): number {
  return segmentEnd.toPlainDate().equals(segmentStart.toPlainDate())
    ? minutesFromMidnight(segmentEnd)
    : 24 * 60;
}

/** Real start and end (for text and editing) plus the part on one day. */
interface PositionedGoogleEvent extends DaySegment {
  end: Temporal.ZonedDateTime;
  source: GoogleEventSource;
  start: Temporal.ZonedDateTime;
}

interface TaskSegment extends DaySegment {
  end: Temporal.ZonedDateTime;
  start: Temporal.ZonedDateTime;
  task: TaskSelectDecoded;
}

interface AllDayGoogleEvent {
  date: Temporal.PlainDate;
  source: GoogleEventSource;
}

function useGoogleEventColors(
  source: GoogleEventSource
): ReturnType<typeof resolveGoogleEventColors> {
  const palette = useAtomValue(
    normalizedGoogleColorsAtomFamily(source.accountId)
  );
  const calendarPaletteColor =
    source.calendarColorId && palette?.calendar
      ? palette.calendar[source.calendarColorId]
      : undefined;
  return resolveGoogleEventColors({
    calendarBackgroundColor:
      source.calendarBackgroundColor ?? calendarPaletteColor?.background,
    calendarForegroundColor:
      source.calendarForegroundColor ?? calendarPaletteColor?.foreground,
    colorId: source.event.colorId,
    palette: palette?.event,
  });
}

function buildCreateTaskDraftFromSlot(
  day: Temporal.PlainDate,
  minutes: number
): TaskDraft {
  const snapped = nearestSlotMinutes(minutes);

  return {
    description: "",
    dueDate: null,
    durationMinutes: 30,
    linkInput: "",
    links: [],
    recurrence: null,
    startDate: day,
    startTime: Temporal.PlainTime.from({
      hour: Math.floor(snapped / 60),
      minute: snapped % 60,
      second: 0,
    }),
    status: "todo",
    tagIds: [],
    title: "",
  };
}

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

/** A block's height: at least its drawn minutes, less the gap between blocks. */
function blockHeight(minutes: number): number {
  const drawn = Math.max(minutes, MIN_DRAWN_MINUTES);
  return (drawn / 60) * PIXELS_PER_HOUR - EVENT_BLOCK_INSET_PX;
}

/** Workouts use one teal, matching the web's --workout. */
const WORKOUT_COLOR = {
  dark: "hsl(176, 45%, 50%)",
  light: "hsl(178, 45%, 38%)",
};

interface PositionedWorkout extends DaySegment {
  details: WorkoutActivity["details"];
  /** The whole workout's end, for its time text. */
  end: Temporal.ZonedDateTime;
  id: string;
  /** The name of the plugin that recorded it, such as "WHOOP". */
  source: string;
  start: Temporal.ZonedDateTime;
  /** The provider's name for it, such as its sport. */
  title: string | null;
}

/** Each workout's part on `day`, keeping its real start and end for text. */
function workoutSegmentsForDay(
  day: Temporal.PlainDate,
  workouts: WorkoutActivity[],
  timeZone: string
): PositionedWorkout[] {
  return workouts.flatMap((workout) => {
    const start = isoStringToZonedDateTime(workout.startAt, timeZone);
    const end = isoStringToZonedDateTime(workout.endAt, timeZone);
    const segment = daySegment(start, end, day, timeZone);
    return segment
      ? [
          {
            ...segment,
            details: workout.details,
            end,
            id: workout.id,
            source: pluginName(workout.pluginId),
            start,
            title: workout.title,
          },
        ]
      : [];
  });
}

/** Recovery green (67–100), yellow (34–66) or red (0–33), as on web. */
function recoveryColor(score: number): string {
  if (score >= 67) {
    return "bg-emerald-500";
  }
  return score >= 34 ? "bg-amber-400" : "bg-red-500";
}

/** From this width a day header has room for two calorie counts in full. */
const WIDE_DAY_HEADER_PT = 150;

/** The date and the day's numbers, as VoiceOver reads a day header. */
function dayHeaderLabel(
  day: Temporal.PlainDate,
  metrics: DayMetrics | undefined,
  isTodayDay: boolean
): string {
  return [
    isTodayDay ? "Today" : null,
    day.toLocaleString(undefined, {
      day: "numeric",
      month: "long",
      weekday: "long",
    }),
    ...(metrics ? describeDayMetrics(metrics) : []),
  ]
    .filter(Boolean)
    .join(", ");
}

/** Recovery, strain and the sleep score under a day's date. */
function DayStats({ metrics }: { metrics: DayMetrics | undefined }) {
  const scale = useCalendarTextScale();
  // The day header reads these out; see dayHeaderLabel. The row keeps its
  // height when empty, so every header is the same height, and an item that
  // doesn't fit the column wraps out of sight.
  return (
    <View
      className="flex-row flex-wrap items-center justify-center gap-x-2 overflow-hidden"
      style={{ height: 14 * scale }}
    >
      {metrics?.recovery_score === undefined ? null : (
        <View className="flex-row items-center gap-1">
          <View
            className={`size-1.5 rounded-full ${recoveryColor(metrics.recovery_score)}`}
          />
          <Text
            className="text-muted-foreground text-[10px]"
            maxFontSizeMultiplier={MAX_CALENDAR_TEXT_SCALE}
          >
            {metrics.recovery_score}%
          </Text>
        </View>
      )}
      {metrics?.strain === undefined ? null : (
        <View className="flex-row items-center gap-0.5">
          <Icon as={Activity} className="text-muted-foreground" size={10} />
          <Text
            className="text-muted-foreground text-[10px]"
            maxFontSizeMultiplier={MAX_CALENDAR_TEXT_SCALE}
          >
            {metrics.strain.toFixed(1)}
          </Text>
        </View>
      )}
      {metrics?.sleep_performance === undefined ? null : (
        <View className="flex-row items-center gap-0.5">
          <Icon as={Moon} className="text-muted-foreground" size={10} />
          <Text
            className="text-muted-foreground text-[10px]"
            maxFontSizeMultiplier={MAX_CALENDAR_TEXT_SCALE}
          >
            {Math.round(metrics.sleep_performance)}%
          </Text>
        </View>
      )}
    </View>
  );
}

/**
 * Calories burned, then eaten, beside a day's date. `short` shows thousands
 * ("2.3k") where the column is narrow, and one that still doesn't fit wraps
 * out of sight.
 */
function DayCalories({
  metrics,
  short,
}: {
  metrics: DayMetrics | undefined;
  short: boolean;
}) {
  const scale = useCalendarTextScale();
  const items = [
    { icon: Flame, key: "burned", value: metrics?.energy_burned_kcal },
    { icon: Utensils, key: "eaten", value: metrics?.energy_eaten_kcal },
  ].filter((item) => item.value !== undefined);
  // An empty view would still take the row's gap and push the date off center.
  if (items.length === 0) {
    return null;
  }
  return (
    <View
      className="shrink flex-row flex-wrap items-center gap-x-1 overflow-hidden"
      style={{ height: 14 * scale }}
    >
      {items.map(({ icon, key, value }) =>
        value === undefined ? null : (
          <View className="flex-row items-center gap-px" key={key}>
            <Icon as={icon} className="text-muted-foreground" size={10} />
            <Text
              className="text-muted-foreground text-[10px]"
              maxFontSizeMultiplier={MAX_CALENDAR_TEXT_SCALE}
            >
              {short ? shortCalories(value) : Math.round(value)}
            </Text>
          </View>
        )
      )}
    </View>
  );
}

/** An all-day event chip, colored like its timed events. */
function AllDayEventChip({
  item,
  onPress,
}: {
  item: AllDayGoogleEvent;
  onPress: () => void;
}) {
  const { background } = useGoogleEventColors(item.source);
  return (
    <AllDayBlock
      color={background}
      onPress={onPress}
      title={item.source.event.summary || "(No title)"}
    />
  );
}

/** A timed Google event on the grid, tinted with its calendar color. */
function TimedGoogleEventBlock({
  item,
  onPress,
  ...position
}: {
  areaWidth: number;
  columnIndex?: number;
  columnSpan?: number;
  height: number;
  item: PositionedGoogleEvent;
  onLongPressAt?: (offsetY: number) => void;
  onPress: () => void;
  stackDepth?: number;
  uncoveredMinutes?: number;
  top: number;
  totalColumns?: number;
  zIndex?: number;
}) {
  const { background } = useGoogleEventColors(item.source);
  const details = useMemo(
    () => eventDetails(item.source.event),
    [item.source.event]
  );
  return (
    <EventBlock
      {...position}
      color={background}
      details={details}
      end={item.end}
      minutes={Math.round(
        item.segmentEnd.since(item.segmentStart).total({ unit: "minutes" })
      )}
      onPress={onPress}
      start={item.start}
      title={item.source.event.summary || "(No title)"}
    />
  );
}

/** The task's first tag, plus a count of the rest, then its due date. */
function taskDetails(task: TaskSelectDecoded): BlockDetail[] {
  const details: BlockDetail[] = [];
  const [first, ...rest] = task.tags;
  if (first) {
    details.push({
      icon: tagIconMap[first.icon],
      label: rest.length > 0 ? `${first.name} +${rest.length}` : first.name,
    });
  }
  if (task.dueDate) {
    details.push({
      icon: CalendarDays,
      label: `Due ${formatShortDate(task.dueDate)}`,
      needsLabel: true,
    });
  }
  return details;
}

/** A day's first all-day chips, then "+N more" for the rest. */
function AllDayCellItems({
  items,
  onMore,
  onOpen,
}: {
  items: AllDayGoogleEvent[];
  onMore: () => void;
  onOpen: (item: AllDayGoogleEvent) => void;
}) {
  return (
    <>
      {items.slice(0, MAX_ALL_DAY_CHIPS).map((item) => (
        <AllDayEventChip
          item={item}
          key={`${item.source.accountId}-${item.source.calendarId}-${item.source.event.id}`}
          onPress={() => onOpen(item)}
        />
      ))}
      {items.length > MAX_ALL_DAY_CHIPS ? (
        <Pressable
          accessibilityRole="button"
          className="active:bg-muted rounded px-1"
          hitSlop={6}
          onPress={onMore}
        >
          <Text
            className="text-muted-foreground text-[10px]"
            maxFontSizeMultiplier={MAX_CALENDAR_TEXT_SCALE}
          >
            +{items.length - MAX_ALL_DAY_CHIPS} more
          </Text>
        </Pressable>
      ) : null}
    </>
  );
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

/** Each workout number's icon, matching the web's. */
const WORKOUT_STAT_ICONS: Record<WorkoutStatKey, LucideIcon> = {
  averageHeartRate: Heart,
  distance: Route,
  elevationGain: Mountain,
  energyBurned: Flame,
  maxHeartRate: HeartPulse,
  strain: Activity,
};

/** A workout's numbers as block details: "13.8 strain", "792 cal.". */
function workoutDetails(details: WorkoutActivity["details"]): BlockDetail[] {
  return workoutBlockStats(details).map((stat) => ({
    icon: WORKOUT_STAT_ICONS[stat.key],
    label: stat.blockLabel,
    short: stat.short,
  }));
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
          {/* Zone 5 first, as WHOOP lists them. */}
          {[...(heartRateZones(workout.details) ?? [])]
            .reverse()
            .map(({ time, zone }) => (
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
  const textScale = useCalendarTextScale();
  const queryClient = useQueryClient();
  const { createEvent, updateEvent, deleteEvent } = useGoogleEventMutations();
  const moveEvent = useMoveGoogleEventMutation();

  // Shared atoms for calendar state (mobile variants clamp to 1-3 days).
  const timeZone = useAtomValue(timezoneAtom);
  const setCurrentDate = useSetAtom(currentDateAtom);
  const [visibleDaysCount, setVisibleDaysCount] = useAtom(
    mobileVisibleDaysCountAtom
  );
  const visibleDays = useAtomValue(mobileVisibleDaysAtom);
  const windows = useAtomValue(eventWindowsAtom);

  // Tasks: use the same query source as mutations to avoid stale editor state.
  const { tasksQuery, updateTask } = useTasks();
  const tasks = tasksQuery.data ?? [];

  const scheduledTasks = useMemo(
    () => tasks.filter((t) => t.startDate !== null && t.startTime !== null),
    [tasks]
  );

  const googleCalendars = useAtomValue(googleCalendarsDataAtom);
  const googleAccounts = useAtomValue(googleAccountsDataAtom);
  const isLoadingCalendars = useAtomValue(googleCalendarsLoadingAtom);
  const calendarMetadataByKey = useMemo(() => {
    const metadata = new Map<
      string,
      {
        colorId: string | null;
        backgroundColor: string | null;
        foregroundColor: string | null;
      }
    >();

    for (const entry of googleCalendars) {
      metadata.set(calendarLookupKey(entry.accountId, entry.calendar.id), {
        backgroundColor: entry.calendar.backgroundColor ?? null,
        colorId: entry.calendar.colorId ?? null,
        foregroundColor: entry.calendar.foregroundColor ?? null,
      });
    }

    return metadata;
  }, [googleCalendars]);

  const visibleCalendarIds = useAtomValue(resolvedVisibleCalendarIdsAtom);
  const { events: googleEvents } = useGoogleEvents({
    visibleCalendars: visibleCalendarIds,
    windows,
  });

  const [isPickerOpen, setIsPickerOpen] = useState(false);

  const metricsByDay = useAtomValue(dayMetricsByDayAtom);
  const workouts = useAtomValue(workoutsAtom);
  // "Nov", or "Oct–Nov" when the visible days cross a month.
  const firstMonth = visibleDays[0]?.toLocaleString(undefined, {
    month: "short",
  });
  const lastMonth = visibleDays.at(-1)?.toLocaleString(undefined, {
    month: "short",
  });
  const gutterMonths =
    firstMonth === lastMonth ? firstMonth : `${firstMonth}–${lastMonth}`;
  // Kept while a plugin that records day data is linked, so the grid doesn't
  // move when paging to days without data.
  const showStatsRow = useAtomValue(hasDayDataAtom);
  // Each day's column beside the time gutter, and its block area, less the
  // border and create strip.
  const { width: windowWidth } = useWindowDimensions();
  const dayWidth =
    (windowWidth - TIME_GUTTER_WIDTH_PX) / Math.max(visibleDays.length, 1);
  const blockAreaWidth = dayWidth - 1 - createGutterPt(visibleDays.length);
  // Each workout's part on every visible day it touches, so an overnight
  // workout shows on both days with its real times.
  const workoutsByDay = useMemo(
    () =>
      new Map(
        visibleDays.map((day) => [
          day.toString(),
          workoutSegmentsForDay(day, workouts, timeZone),
        ])
      ),
    [visibleDays, workouts, timeZone]
  );

  // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: MVP grouping logic kept inline for now.
  const { timedEventsByDay, allDayEventsByDay } = useMemo(() => {
    const timed = new Map<string, PositionedGoogleEvent[]>();
    const allDay = new Map<string, AllDayGoogleEvent[]>();

    for (const day of visibleDays) {
      const key = day.toString();
      timed.set(key, []);
      allDay.set(key, []);
    }

    for (const item of googleEvents) {
      const calendarMetadata = calendarMetadataByKey.get(
        calendarLookupKey(item.accountId, item.calendarId)
      );
      const source = {
        accountId: item.accountId,
        calendarBackgroundColor: calendarMetadata?.backgroundColor ?? null,
        calendarColorId: calendarMetadata?.colorId ?? null,
        calendarForegroundColor: calendarMetadata?.foregroundColor ?? null,
        calendarId: item.calendarId,
        event: item.event,
      };
      const startDate = item.event.start.date;
      const startDateTime = item.event.start.dateTime;
      const endDateTime = item.event.end.dateTime;

      if (startDate && !startDateTime && !endDateTime) {
        // End dates are exclusive: a trip from the 11th to the 13th shows
        // on the 11th and 12th.
        const date = Temporal.PlainDate.from(startDate);
        const endDate = item.event.end.date
          ? Temporal.PlainDate.from(item.event.end.date)
          : date.add({ days: 1 });
        for (const day of visibleDays) {
          if (
            Temporal.PlainDate.compare(day, date) >= 0 &&
            Temporal.PlainDate.compare(day, endDate) < 0
          ) {
            allDay.get(day.toString())?.push({ date, source });
          }
        }
        continue;
      }

      const startStr = item.event.start.dateTime ?? item.event.start.date;
      const endStr = item.event.end.dateTime ?? item.event.end.date;
      if (!(startStr && endStr)) {
        continue;
      }
      if (!(startStr.includes("T") && endStr.includes("T"))) {
        continue;
      }

      try {
        const start = isoStringToZonedDateTime(startStr, timeZone);
        const end = isoStringToZonedDateTime(endStr, timeZone);
        for (const day of visibleDays) {
          const segment = daySegment(start, end, day, timeZone);
          if (segment) {
            timed.get(day.toString())?.push({ ...segment, end, source, start });
          }
        }
      } catch {
        // Skip unparseable events.
      }
    }

    return { allDayEventsByDay: allDay, timedEventsByDay: timed };
  }, [calendarMetadataByKey, googleEvents, timeZone, visibleDays]);

  // Each scheduled task's part on every visible day it touches.
  const taskSegmentsByDay = useMemo(() => {
    const map = new Map<string, TaskSegment[]>();
    for (const day of visibleDays) {
      map.set(day.toString(), []);
    }
    for (const task of scheduledTasks) {
      if (!(task.startDate && task.startTime)) {
        continue;
      }
      const start = task.startDate.toZonedDateTime({
        plainTime: task.startTime,
        timeZone,
      });
      const end = start.add({
        minutes: Math.max(MINUTES_STEP, task.durationMinutes),
      });
      for (const day of visibleDays) {
        const segment = daySegment(start, end, day, timeZone);
        if (segment) {
          map.get(day.toString())?.push({ ...segment, end, start, task });
        }
      }
    }
    return map;
  }, [scheduledTasks, timeZone, visibleDays]);

  // Calculate collision layouts for all visible days (tasks + google events combined).
  const collisionLayoutsByDay = useMemo(() => {
    const layoutsByDay = new Map<string, Map<string, ItemLayout>>();

    for (const day of visibleDays) {
      const dayKey = day.toString();
      const taskItems: PositionedItem[] = (
        taskSegmentsByDay.get(dayKey) ?? []
      ).map((segment) => ({
        endMinutes: segmentEndMinutes(segment),
        id: segment.task.id,
        startMinutes: minutesFromMidnight(segment.segmentStart),
        type: "task" as const,
      }));

      const googleItems: PositionedItem[] = (
        timedEventsByDay.get(dayKey) ?? []
      ).map((ge) => ({
        endMinutes: segmentEndMinutes(ge),
        id: `${ge.source.accountId}-${ge.source.calendarId}-${ge.source.event.id}`,
        startMinutes: minutesFromMidnight(ge.segmentStart),
        type: "google-event" as const,
      }));

      const workoutItems: PositionedItem[] = (
        workoutsByDay.get(dayKey) ?? []
      ).map((workout) => ({
        endMinutes: segmentEndMinutes(workout),
        id: `workout-${workout.id}`,
        startMinutes: minutesFromMidnight(workout.segmentStart),
        type: "workout" as const,
      }));

      const allItems = [...taskItems, ...googleItems, ...workoutItems];
      // Cover is measured against each block's drawn length (blockHeight).
      const layout = calculateCollisionLayout(allItems, {
        minDrawnMinutes: MIN_DRAWN_MINUTES,
      });
      layoutsByDay.set(dayKey, layout);
    }

    return layoutsByDay;
  }, [visibleDays, taskSegmentsByDay, timedEventsByDay, workoutsByDay]);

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

  const taskFlow = useTaskEditorFlow();
  const openCreateTask = taskFlow.openCreate;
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
  const goToPrevious = useCallback(() => {
    setCurrentDate((d) => d.subtract({ days: visibleDaysCount }));
  }, [setCurrentDate, visibleDaysCount]);

  const goToNext = useCallback(() => {
    setCurrentDate((d) => d.add({ days: visibleDaysCount }));
  }, [setCurrentDate, visibleDaysCount]);

  const goToToday = useCallback(() => {
    setCurrentDate(todayPlainDate(timeZone));
  }, [setCurrentDate, timeZone]);

  // Horizontal swipe gesture for navigating between day sets.
  // .runOnJS(true) runs handlers on JS thread for state updates.
  const swipeGesture = useMemo(
    () =>
      Gesture.Pan()
        .runOnJS(true)
        .activeOffsetX([-SWIPE_ACTIVATION_DISTANCE, SWIPE_ACTIVATION_DISTANCE])
        .failOffsetY([-SWIPE_VERTICAL_TOLERANCE, SWIPE_VERTICAL_TOLERANCE])
        .onEnd((event) => {
          if (event.translationX <= -SWIPE_TRIGGER_DISTANCE) {
            goToNext();
          } else if (event.translationX >= SWIPE_TRIGGER_DISTANCE) {
            goToPrevious();
          }
        }),
    [goToNext, goToPrevious]
  );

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
      openCreateTask(buildCreateTaskDraftFromSlot(day, minutes));
    },
    [openCreateTask]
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
      updateTask.mutate({
        id: task.id,
        scope: "this",
        task: { status: task.status === "done" ? "todo" : "done" },
      }),
    [updateTask]
  );

  // The day a task is being dragged from, and where the grid was scrolled;
  // the grid holds still meanwhile.
  const [taskDrag, setTaskDrag] = useState<{
    day: string;
    scrollTop: number;
  } | null>(null);
  // A recurring task's drop waits for its scope, as the editor's save does.
  const [pendingTaskMove, setPendingTaskMove] = useState<
    Parameters<typeof updateTask.mutate>[0] | null
  >(null);
  const [taskMoveScope, setTaskMoveScope] = useState<UpdateScope>("this");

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
      if (task.seriesMasterId) {
        setTaskMoveScope("this");
        setPendingTaskMove(update);
        return;
      }
      updateTask.mutate(update);
    },
    [updateTask]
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
      const originalDay =
        occurrence.start.date ??
        (occurrence.start.dateTime
          ? Temporal.Instant.from(occurrence.start.dateTime)
              .toZonedDateTimeISO(timeZone)
              .toPlainDate()
              .toString()
          : undefined);
      const dateMoved = draft.startDate.toString() !== originalDay;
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

  const totalHeight = 24 * PIXELS_PER_HOUR;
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
                    visibleDaysCount === n ? "bg-foreground/15" : ""
                  }`}
                  key={n}
                  onPress={() => setVisibleDaysCount(n)}
                >
                  <Text
                    className={
                      visibleDaysCount === n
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
                onPress={goToPrevious}
              >
                <Icon as={ChevronLeft} size={18} />
              </Pressable>
              <Pressable
                accessibilityLabel="Next days"
                className="rounded-lg p-1.5 active:opacity-70"
                onPress={goToNext}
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

      <GestureDetector gesture={swipeGesture}>
        <View className="flex-1">
          {/* Day headers */}
          <View className="border-border flex-row border-t border-b">
            <View
              className="border-border items-end justify-center border-r pr-2"
              style={{ width: TIME_GUTTER_WIDTH_PX }}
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
            <View className="flex-1 flex-row">
              {visibleDays.map((day) => {
                const isTodayHighlight = isToday(day, timeZone);
                const { weekday, dayNumber } = formatDayHeader(day);

                const metrics = metricsByDay.get(day.toString());

                return (
                  <View
                    accessibilityActions={[
                      { label: "New event or task", name: "activate" },
                    ]}
                    accessibilityHint="Creates an event or task on this day"
                    accessibilityLabel={dayHeaderLabel(
                      day,
                      metrics,
                      isTodayHighlight
                    )}
                    accessibilityRole="button"
                    accessible
                    className={`border-border flex-1 items-center justify-center gap-0.5 border-r px-0.5 py-2 ${isTodayHighlight ? "bg-foreground/[0.03]" : ""}`}
                    key={day.toString()}
                    // Fabric sends a VoiceOver double-tap to
                    // onAccessibilityTap; the named action covers the
                    // actions rotor.
                    onAccessibilityAction={(event) => {
                      if (event.nativeEvent.actionName === "activate") {
                        openCreateChooserForDay(day);
                      }
                    }}
                    onAccessibilityTap={() => openCreateChooserForDay(day)}
                  >
                    <View className="max-w-full flex-row items-center gap-1.5">
                      <Text
                        className={`text-sm ${isTodayHighlight ? "font-sans-medium text-foreground" : "text-muted-foreground"}`}
                        maxFontSizeMultiplier={MAX_CALENDAR_TEXT_SCALE}
                      >
                        {weekday}
                      </Text>
                      <View
                        className={`items-center justify-center rounded-full px-1 ${isTodayHighlight ? "bg-primary" : ""}`}
                        // The circle grows with its number.
                        style={{
                          height: 24 * textScale,
                          minWidth: 24 * textScale,
                        }}
                      >
                        <Text
                          className={`font-sans-medium text-sm ${isTodayHighlight ? "text-primary-foreground" : "text-foreground"}`}
                          maxFontSizeMultiplier={MAX_CALENDAR_TEXT_SCALE}
                        >
                          {dayNumber}
                        </Text>
                      </View>
                      <DayCalories
                        metrics={metrics}
                        short={dayWidth < WIDE_DAY_HEADER_PT}
                      />
                    </View>
                    {showStatsRow ? <DayStats metrics={metrics} /> : null}
                  </View>
                );
              })}
            </View>
          </View>

          {/* All-day events row; it always shows, so paging doesn't move the grid. */}
          <View className="border-border flex-row border-b">
            <View
              className="border-border items-end border-r pt-1.5 pr-2"
              style={{ width: TIME_GUTTER_WIDTH_PX }}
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
            <View className="flex-1 flex-row">
              {visibleDays.map((day) => {
                const items = allDayEventsByDay.get(day.toString()) ?? [];
                return (
                  <View
                    className="border-border min-h-7 flex-1 gap-1 border-r py-1 pl-px"
                    key={`${day.toString()}-allday`}
                    // Same edges as the timed cards below, inside their 1pt ring.
                    style={{
                      paddingRight: createGutterPt(visibleDays.length) + 1,
                    }}
                  >
                    <AllDayCellItems
                      items={items}
                      onMore={() => {
                        setPendingAllDayEdit(null);
                        setAllDayListDay(day);
                      }}
                      onOpen={openEditAllDayEvent}
                    />
                  </View>
                );
              })}
            </View>
          </View>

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
              {/* Time gutter */}
              <View
                className="border-border border-r"
                style={{ width: TIME_GUTTER_WIDTH_PX }}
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

              {/* Day columns */}
              <View className="flex-1 flex-row">
                {visibleDays.map((day, dayIndex) => {
                  const dayKey = day.toString();
                  const dayEvents = timedEventsByDay.get(dayKey) ?? [];
                  const dayTasks = taskSegmentsByDay.get(dayKey) ?? [];
                  const isTodayColumn = isToday(day, timeZone);
                  const dayLayouts = collisionLayoutsByDay.get(dayKey);

                  return (
                    <Pressable
                      // Not one accessibility element, so VoiceOver reaches
                      // each block's own controls inside the column.
                      accessible={false}
                      className="border-border relative flex-1 border-r"
                      key={dayKey}
                      onPress={(e) => {
                        const y = e.nativeEvent.locationY;
                        const minutes = (y / PIXELS_PER_HOUR) * 60;
                        openCreateChooserAt(day, minutes);
                      }}
                      // A task dragged out of its day stays over the others.
                      style={{
                        height: totalHeight,
                        zIndex: taskDrag?.day === dayKey ? 1 : 0,
                      }}
                    >
                      {/* Hour lines */}
                      {HOURS.map((hour) => (
                        <View
                          className="border-border absolute right-0 left-0 border-t"
                          key={`${dayKey}-line-${hour}`}
                          style={{ top: hour * PIXELS_PER_HOUR }}
                        />
                      ))}

                      {isTodayColumn ? (
                        <CurrentTimeIndicator part="line" timeZone={timeZone} />
                      ) : null}

                      {/* Blocks stop short of the right edge, so a slot
                          is always free to tap for a new event. */}
                      <View
                        pointerEvents="box-none"
                        style={{
                          bottom: 0,
                          left: 0,
                          position: "absolute",
                          right: createGutterPt(visibleDays.length),
                          top: 0,
                        }}
                      >
                        {/* Google events */}
                        {dayEvents.map((evt) => {
                          const eventId = `${evt.source.accountId}-${evt.source.calendarId}-${evt.source.event.id}`;
                          const layout = dayLayouts?.get(eventId);
                          const startMinutes = minutesFromMidnight(
                            evt.segmentStart
                          );
                          const durationMinutes = Math.max(
                            MINUTES_STEP,
                            Math.round(
                              evt.segmentEnd
                                .since(evt.segmentStart)
                                .total({ unit: "minutes" })
                            )
                          );
                          const top = (startMinutes / 60) * PIXELS_PER_HOUR;
                          const adjustedTop = top + EVENT_BLOCK_INSET_PX / 2;
                          const adjustedHeight = blockHeight(durationMinutes);

                          return (
                            <TimedGoogleEventBlock
                              areaWidth={blockAreaWidth}
                              columnIndex={layout?.columnIndex}
                              columnSpan={layout?.columnSpan}
                              height={adjustedHeight}
                              item={evt}
                              key={`${eventId}-${evt.segmentStart.toString()}`}
                              onPress={() => openEditTimedEvent(evt)}
                              stackDepth={layout?.stackDepth}
                              top={adjustedTop}
                              totalColumns={layout?.totalColumns}
                              uncoveredMinutes={layout?.uncoveredMinutes}
                              zIndex={layout?.zIndex}
                            />
                          );
                        })}

                        {/* Workouts */}
                        {(workoutsByDay.get(dayKey) ?? []).map((workout) => {
                          const layout = dayLayouts?.get(
                            `workout-${workout.id}`
                          );
                          const minutes = Math.round(
                            workout.segmentEnd
                              .since(workout.segmentStart)
                              .total({ unit: "minutes" })
                          );
                          return (
                            <EventBlock
                              areaWidth={blockAreaWidth}
                              color={
                                isDarkColorScheme
                                  ? WORKOUT_COLOR.dark
                                  : WORKOUT_COLOR.light
                              }
                              columnIndex={layout?.columnIndex}
                              columnSpan={layout?.columnSpan}
                              details={workoutDetails(workout.details)}
                              end={workout.end}
                              height={blockHeight(minutes)}
                              key={workout.id}
                              minutes={minutes}
                              onPress={() => setOpenWorkout(workout)}
                              stackDepth={layout?.stackDepth}
                              start={workout.start}
                              title={workout.title || "Workout"}
                              top={
                                (minutesFromMidnight(workout.segmentStart) /
                                  60) *
                                  PIXELS_PER_HOUR +
                                EVENT_BLOCK_INSET_PX / 2
                              }
                              totalColumns={layout?.totalColumns}
                              uncoveredMinutes={layout?.uncoveredMinutes}
                              zIndex={layout?.zIndex}
                            />
                          );
                        })}

                        {/* Scheduled tasks */}
                        {dayTasks.map((segment) => {
                          const { end, start, task } = segment;
                          const layout = dayLayouts?.get(task.id);
                          const durationMinutes = Math.round(
                            segment.segmentEnd
                              .since(segment.segmentStart)
                              .total({ unit: "minutes" })
                          );
                          const top =
                            (minutesFromMidnight(segment.segmentStart) / 60) *
                            PIXELS_PER_HOUR;
                          const adjustedTop = top + EVENT_BLOCK_INSET_PX / 2;
                          const adjustedHeight = blockHeight(durationMinutes);

                          return (
                            <TaskBlock
                              areaWidth={blockAreaWidth}
                              color={taskTagSwatch(task.tags)}
                              columnIndex={layout?.columnIndex}
                              columnSpan={layout?.columnSpan}
                              description={task.description}
                              details={taskDetails(task)}
                              done={task.status === "done"}
                              drag={{
                                dayWidth,
                                daysAfter: visibleDays.length - 1 - dayIndex,
                                daysBefore: dayIndex,
                                onEnd: (move) => {
                                  setTaskDrag(null);
                                  if (move) {
                                    moveTask(task, start, move);
                                  }
                                },
                                onStart: () =>
                                  setTaskDrag({
                                    day: dayKey,
                                    scrollTop: scrollOffsetRef.current,
                                  }),
                                scrollTop: taskDrag?.scrollTop ?? 0,
                                startMinutes: minutesFromMidnight(
                                  segment.segmentStart
                                ),
                              }}
                              end={end}
                              height={adjustedHeight}
                              key={`${task.id}-${segment.segmentStart.toString()}`}
                              minutes={durationMinutes}
                              onPress={() => taskFlow.openEdit(task)}
                              onToggleDone={() => toggleTaskDone(task)}
                              stackDepth={layout?.stackDepth}
                              start={start}
                              title={task.title}
                              top={adjustedTop}
                              totalColumns={layout?.totalColumns}
                              uncoveredMinutes={layout?.uncoveredMinutes}
                              zIndex={layout?.zIndex}
                            />
                          );
                        })}
                      </View>

                      {isTodayColumn ? (
                        <CurrentTimeIndicator part="dot" timeZone={timeZone} />
                      ) : null}
                    </Pressable>
                  );
                })}
              </View>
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

      <TaskEditorSheet
        canSave={taskFlow.canSave}
        // Drop the content as soon as it closes rather than animating it out.
        draft={taskFlow.isEditorOpen ? taskFlow.draft : null}
        isVisible={taskFlow.isEditorOpen}
        mode={taskFlow.editingTask ? "edit" : "create"}
        onClose={taskFlow.close}
        onDelete={taskFlow.editingTask ? taskFlow.requestDelete : undefined}
        onSave={taskFlow.save}
        onToggleDone={taskFlow.editingTask ? taskFlow.toggleDone : undefined}
        overlay={<TaskScopeDialogs flow={taskFlow} />}
        setDraft={taskFlow.updateDraft}
        timeZone={timeZone}
      />

      <TaskSaveScopeDialog
        isVisible={pendingTaskMove !== null}
        onCancel={() => setPendingTaskMove(null)}
        onConfirm={() => {
          if (pendingTaskMove) {
            updateTask.mutate({ ...pendingTaskMove, scope: taskMoveScope });
          }
          setPendingTaskMove(null);
        }}
        onScopeChange={setTaskMoveScope}
        scope={taskMoveScope}
      />
    </View>
  );
}
