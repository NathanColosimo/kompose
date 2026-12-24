import { taskTagSwatch } from "@kompose/api/routers/tag/colors";
import type { Task } from "@kompose/api/routers/task/contract";
import { resolveGoogleEventColors } from "@kompose/google-cal/colors";
import { eventReply } from "@kompose/google-cal/event-guests";
import { eventTitle } from "@kompose/google-cal/event-title";
import { nowZonedDateTimeAtom } from "@kompose/state/atoms/current-date";
import type {
  DayMetrics,
  WorkoutActivity,
} from "@kompose/state/atoms/day-data";
import {
  describeDayMetrics,
  shortCalories,
} from "@kompose/state/atoms/day-data";
import { normalizedGoogleColorsAtomFamily } from "@kompose/state/atoms/google-colors";
import type { SubtaskFacts } from "@kompose/state/atoms/tasks";
import { subtaskFactsAtom } from "@kompose/state/atoms/tasks";
import { checklistProgress } from "@kompose/state/checklist";
import { calculateCollisionLayout } from "@kompose/state/collision-utils";
import type {
  DaySegment,
  GoogleEventSource,
  PositionedGoogleEvent,
  PositionedWorkout,
  SleepSegment,
  TaskSegment,
} from "@kompose/state/day-items";
import {
  eventKey,
  minutesFromMidnight,
  segmentEndMinutes,
} from "@kompose/state/day-items";
import { calendarEventEditBlockReason } from "@kompose/state/google-event-editability";
import { blockState, blockStateLabel } from "@kompose/state/task-blocks";
import {
  formatClockTime,
  formatDuration,
  formatTimeRange,
} from "@kompose/state/temporal-utils";
import type { WorkoutStatKey } from "@kompose/state/workout-stats";
import { workoutBlockStats } from "@kompose/state/workout-stats";
import { useAtomValue } from "jotai";
import type { LucideIcon } from "lucide-react-native";
import {
  Activity,
  CalendarDays,
  ChevronLeft,
  CircleCheck,
  CircleDashed,
  CornerDownRight,
  Flame,
  Heart,
  HeartPulse,
  ListChecks,
  ListTree,
  Moon,
  Mountain,
  Route,
  Utensils,
} from "lucide-react-native";
import type { ComponentProps } from "react";
import { memo, useEffect, useState } from "react";
import { Pressable, View } from "react-native";
import { Temporal } from "temporal-polyfill";
import { tagIconMap } from "@/components/tags/tag-icon-map";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { useColorScheme } from "@/lib/color-scheme-context";
import { endPagePress, prefetchPage } from "@/lib/page-prefetch";
import { formatLongDay, formatShortDate } from "@/lib/time-format";
import { ALL_DAY_BAR_PT, allDayBarTop } from "./all-day-bars";
import type { BlockChange } from "./block-drag";
import { allDayDates } from "./block-drag";
import {
  badgeTop,
  laneCount,
  laneTitleFits,
  MORE_BADGE_PT,
  minBlockHeight,
  RAIL_MINUTES,
  RAIL_PT,
  textAboveBadge,
} from "./block-fit";
import type { BlockMenuOf } from "./block-menu";
import { touchSlops } from "./block-touch";
import type { BlockDetail, BlockDrag } from "./calendar-blocks";
import {
  EventBlock,
  eventDetails,
  LIFTED_Z_INDEX,
  MAX_CALENDAR_TEXT_SCALE,
  minDrawnMinutes,
  RailBlock,
  TaskBlock,
  useCalendarTextScale,
} from "./calendar-blocks";
import { MoreBlocks, MoreRow, MoreTaskRow } from "./more-blocks";

const HOURS = Array.from({ length: 24 }, (_, hour) => hour);
const EVENT_BLOCK_INSET_PX = 1;
/** From this width a day header has room for two calorie counts in full. */
const WIDE_DAY_HEADER_PT = 150;

/** Workouts use one teal, matching the web's --workout. */
export const WORKOUT_COLOR = {
  dark: "hsl(176, 45%, 50%)",
  light: "hsl(178, 45%, 38%)",
};

/** Sleep uses one violet, matching the web's --sleep and --sleep-foreground. */
const SLEEP_COLOR = {
  dark: { band: "hsla(245, 40%, 65%, 0.15)", text: "hsl(245, 40%, 72%)" },
  light: { band: "hsla(245, 40%, 62%, 0.08)", text: "hsl(245, 45%, 50%)" },
};
/** From this width a sleep's label has room for its times too. */
const WIDE_SLEEP_LABEL_PT = 208;

/** From this height a block keeps its title in view while its top is scrolled away. */
const PINNED_TITLE_BLOCK_PT = 80;

/** Free strip on the right of each day for tapping to create; wider when there's room. */
export function createGutterPt(visibleDays: number): number {
  if (visibleDays >= 7) {
    return 4;
  }
  return visibleDays >= 3 ? 10 : 16;
}

function segmentMinutes({ segmentEnd, segmentStart }: DaySegment): number {
  return Math.round(segmentEnd.since(segmentStart).total({ unit: "minutes" }));
}

function blockTop(segment: DaySegment, hourHeight: number): number {
  return (
    (minutesFromMidnight(segment.segmentStart) / 60) * hourHeight +
    EVENT_BLOCK_INSET_PX / 2
  );
}

export function blockFrame(
  segment: Pick<TaskSegment, "start" | "end" | "segmentStart" | "segmentEnd">,
  hourHeight: number
) {
  const minutes = segmentMinutes(segment);
  return {
    cutTop: !segment.segmentStart.equals(segment.start),
    end: segment.end,
    height: blockHeight(minutes, hourHeight),
    hourHeight,
    minutes,
    start: segment.start,
    top: blockTop(segment, hourHeight),
  };
}

function blockHeight(minutes: number, hourHeight: number): number {
  const drawn = Math.max(minutes, minDrawnMinutes(hourHeight));
  return (drawn / 60) * hourHeight - EVENT_BLOCK_INSET_PX;
}

function nowToTheMinute(timeZone: string): Temporal.ZonedDateTime {
  return Temporal.Now.zonedDateTimeISO(timeZone).round({
    roundingMode: "floor",
    smallestUnit: "minute",
  });
}

/** The now line moves within this of a minute turning. */
const NOW_CHECK_MS = 10_000;

function useNow(timeZone: string): Temporal.ZonedDateTime {
  const [now, setNow] = useState(() => nowToTheMinute(timeZone));
  useEffect(() => {
    const check = () =>
      setNow((shown) => {
        const next = nowToTheMinute(timeZone);
        return next.equals(shown) ? shown : next;
      });
    check();
    const interval = setInterval(check, NOW_CHECK_MS);
    return () => clearInterval(interval);
  }, [timeZone]);
  return now;
}

function timeTop(time: Temporal.ZonedDateTime, hourHeight: number): number {
  return (time.hour + time.minute / 60) * hourHeight;
}

const NOW_LINE_PT = 1.5;

function NowLine({
  hourHeight,
  timeZone,
}: {
  hourHeight: number;
  timeZone: string;
}) {
  const now = useNow(timeZone);
  return (
    <View
      className="absolute right-0 left-0 bg-red-500"
      pointerEvents="none"
      style={{
        height: NOW_LINE_PT,
        top: timeTop(now, hourHeight) - NOW_LINE_PT / 2,
        // The blocks' wrapper is flattened, so they stack with this line:
        // over them and their badges, under a lifted one.
        zIndex: LIFTED_Z_INDEX - 1,
      }}
    />
  );
}

/** At the default text size; its text is 11pt. */
const NOW_PILL_PT = 18;

function formatHourLabel(hour: number): string {
  return new Temporal.PlainTime(hour, 0).toLocaleString(undefined, {
    hour: "numeric",
  });
}

/** The faint now line across the days beside today's. */
const NOW_GUIDE_PT = 1;

export const HourGutter = memo(function HourGutterInner({
  daysWidth,
  hourHeight,
  showsNow,
  timeZone,
  width,
}: {
  daysWidth: number;
  hourHeight: number;
  showsNow: boolean;
  timeZone: string;
  width: number;
}) {
  const textScale = useCalendarTextScale();
  const now = useNow(timeZone);
  const nowTop = timeTop(now, hourHeight);
  // An hour's label is about as tall as the pill.
  const pill = NOW_PILL_PT * textScale;
  const isUnderPill = (hour: number) =>
    showsNow && Math.abs(hour * hourHeight - nowTop) < pill;
  return (
    <View className="border-border border-r" style={{ width }}>
      {HOURS.map((hour) => (
        <View
          className="justify-center pr-1"
          key={hour}
          style={{ height: hourHeight }}
        >
          {hour === 0 || isUnderPill(hour) ? null : (
            <Text
              adjustsFontSizeToFit
              className="text-muted-foreground dark:text-foreground/70 text-right text-[11px]"
              maxFontSizeMultiplier={MAX_CALENDAR_TEXT_SCALE}
              numberOfLines={1}
              style={{ transform: [{ translateY: -hourHeight / 2 }] }}
            >
              {formatHourLabel(hour)}
            </Text>
          )}
        </View>
      ))}
      {showsNow ? (
        <View
          className="absolute bg-red-500/35 dark:bg-red-500/50"
          pointerEvents="none"
          style={{
            height: NOW_GUIDE_PT,
            left: width,
            top: nowTop - NOW_GUIDE_PT / 2,
            width: daysWidth,
          }}
        />
      ) : null}
      {showsNow ? (
        <View
          className="absolute right-1 items-center justify-center rounded-full bg-red-500 px-1.5"
          pointerEvents="none"
          style={{ height: pill, top: nowTop - pill / 2 }}
        >
          <Text
            className="font-sans-medium text-[11px] text-white"
            maxFontSizeMultiplier={MAX_CALENDAR_TEXT_SCALE}
            numberOfLines={1}
          >
            {formatClockTime(now)}
          </Text>
        </View>
      ) : null}
    </View>
  );
});

export function useGoogleEventColors(source: GoogleEventSource) {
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

function TimedGoogleEventBlock({
  source,
  ...block
}: Omit<
  ComponentProps<typeof EventBlock>,
  "color" | "details" | "reply" | "title"
> & {
  source: GoogleEventSource;
}) {
  const { background } = useGoogleEventColors(source);
  return (
    <EventBlock
      {...block}
      color={background}
      details={eventDetails(source.event)}
      reply={eventReply(source.event)}
      title={eventTitle(source.event)}
    />
  );
}

function EventRail({
  source,
  ...rail
}: Omit<ComponentProps<typeof RailBlock>, "color"> & {
  source: GoogleEventSource;
}) {
  const { background } = useGoogleEventColors(source);
  return <RailBlock color={background} {...rail} />;
}

export function MoreEventRow({
  source,
  ...row
}: Omit<ComponentProps<typeof MoreRow>, "color"> & {
  source: GoogleEventSource;
}) {
  const { background } = useGoogleEventColors(source);
  return <MoreRow color={background} {...row} />;
}

/** A task's block on the grid; a split task's says whether it was worked. */
function TaskSegmentBlock({
  block,
  ...rest
}: Omit<ComponentProps<typeof TaskBlock>, "needsConfirming"> & {
  block: TaskSegment["block"];
}) {
  const now = useAtomValue(nowZonedDateTimeAtom);
  return (
    <TaskBlock
      {...rest}
      details={[...blockDetail(block, now), ...(rest.details ?? [])]}
      needsConfirming={
        block !== null && blockState(block, now) === "needsConfirming"
      }
    />
  );
}

type DayBlock =
  | { id: string; segment: PositionedGoogleEvent; type: "google-event" }
  | { id: string; segment: TaskSegment; type: "task" }
  | { id: string; segment: PositionedWorkout; type: "workout" };

function blockTitle(block: DayBlock): string {
  if (block.type === "google-event") {
    return eventTitle(block.segment.source.event);
  }
  if (block.type === "task") {
    return block.segment.task.title;
  }
  return block.segment.title || "Workout";
}

function hoursOf(blocks: DayBlock[]): string {
  const start = blocks
    .map(({ segment }) => segment.segmentStart)
    .sort(Temporal.ZonedDateTime.compare)
    .at(0);
  const end = blocks
    .map(({ segment }) => segment.segmentEnd)
    .sort(Temporal.ZonedDateTime.compare)
    .at(-1);
  return start && end ? formatTimeRange(start, end) : "";
}

/** "3 more events", "2 more tasks", or "4 more" of both. */
function moreLabel(hidden: DayBlock[]): string {
  const tasks = hidden.filter((block) => block.type === "task").length;
  if (tasks > 0 && tasks < hidden.length) {
    return `${hidden.length} more`;
  }
  const noun = tasks > 0 ? "task" : "event";
  return `${hidden.length} more ${noun}${hidden.length === 1 ? "" : "s"}`;
}

/** The label is on the longer part of a night's sleep only, and on every nap. */
function SleepBand({
  hourHeight,
  sleep,
  width,
}: {
  hourHeight: number;
  sleep: SleepSegment;
  width: number;
}) {
  const { isDarkColorScheme } = useColorScheme();
  const color = isDarkColorScheme ? SLEEP_COLOR.dark : SLEEP_COLOR.light;
  const inBedMinutes = Math.round(
    sleep.end.since(sleep.start).total({ unit: "minutes" })
  );
  const minutes = segmentMinutes(sleep);
  const duration = formatDuration(sleep.asleepMinutes ?? inBedMinutes);
  const kind = sleep.isNap ? "nap" : "asleep";
  const times = formatTimeRange(sleep.start, sleep.end);
  return (
    <View
      className="absolute right-0 left-0 items-center justify-center overflow-hidden rounded-sm p-1"
      pointerEvents="none"
      style={{
        backgroundColor: color.band,
        height: (minutes / 60) * hourHeight,
        top: (minutesFromMidnight(sleep.segmentStart) / 60) * hourHeight,
      }}
    >
      {sleep.isNap || minutes >= inBedMinutes / 2 ? (
        <View
          accessibilityLabel={`${duration} ${kind}, ${times}`}
          accessible
          className="bg-background/75 max-w-full flex-row items-center gap-1 rounded-md px-1.5 py-1"
        >
          <Icon as={Moon} color={color.text} size={12} />
          <Text
            className="shrink text-[11px] leading-[14px]"
            maxFontSizeMultiplier={MAX_CALENDAR_TEXT_SCALE}
            numberOfLines={1}
            style={{ color: color.text }}
          >
            <Text
              className="font-sans-medium text-[11px] leading-[14px]"
              style={{ color: color.text }}
            >
              {duration}
            </Text>
            {` ${kind}`}
            {width >= WIDE_SLEEP_LABEL_PT ? ` · ${times}` : ""}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

/**
 * "Worked 2h" or "Needs confirming" on a block; a planned one, like a task
 * with no blocks, says nothing.
 */
export function blockDetail(
  block: TaskSegment["block"],
  now: Temporal.ZonedDateTime
): BlockDetail[] {
  const state = block && blockState(block, now);
  if (!(block && state) || state === "planned") {
    return [];
  }
  return [
    {
      icon: state === "worked" ? CircleCheck : CircleDashed,
      label: blockStateLabel(block, state),
      needsLabel: true,
    },
  ];
}

/**
 * A subtask's parent, the task's first tag, its due date, checklist and
 * subtasks. Given `today`, a due date before it on a task not done is
 * `danger`.
 */
export function taskDetails(
  task: Task,
  subtasks: SubtaskFacts | undefined,
  today?: Temporal.PlainDate
): BlockDetail[] {
  const details: BlockDetail[] = [];
  if (subtasks?.parentTitle !== undefined) {
    const parent = subtasks.parentTitle || "(No title)";
    details.push({
      icon: CornerDownRight,
      label: parent,
      spoken: `Subtask of ${parent}`,
    });
  }
  const [first, ...rest] = task.tags;
  if (first) {
    details.push({
      icon: tagIconMap[first.icon],
      label: rest.length > 0 ? `${first.name} +${rest.length}` : first.name,
    });
  }
  if (task.dueDate) {
    details.push({
      danger:
        today !== undefined &&
        task.status !== "done" &&
        Temporal.PlainDate.compare(task.dueDate, today) < 0,
      icon: CalendarDays,
      label: `Due ${formatShortDate(task.dueDate)}`,
      needsLabel: true,
    });
  }
  const checklist = checklistProgress(task.description);
  if (checklist) {
    details.push({
      icon: ListChecks,
      label: `${checklist.done}/${checklist.total}`,
      needsLabel: true,
      spoken: `${checklist.done} of ${checklist.total} checklist items done`,
    });
  }
  if (subtasks?.total) {
    const { done, total } = subtasks;
    details.push({
      icon: ListTree,
      label: `${done}/${total}`,
      needsLabel: true,
      spoken: `${done} of ${total} subtasks done`,
    });
  }
  return details;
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

export function workoutDetails(
  details: WorkoutActivity["details"]
): BlockDetail[] {
  return workoutBlockStats(details).map((stat) => ({
    icon: WORKOUT_STAT_ICONS[stat.key],
    label: stat.blockLabel,
    short: stat.short,
  }));
}

/** The web's bands. */
export function recoveryColor(score: number): string {
  if (score >= 67) {
    return "bg-emerald-500";
  }
  return score >= 34 ? "bg-amber-400" : "bg-red-500";
}

function dayHeaderLabel(
  day: Temporal.PlainDate,
  metrics: DayMetrics | undefined,
  isToday: boolean
): string {
  return [
    isToday ? "Today" : null,
    formatLongDay(day),
    ...(metrics ? describeDayMetrics(metrics) : []),
  ]
    .filter(Boolean)
    .join(", ");
}

export function hasDayStats(metrics: DayMetrics | undefined): boolean {
  return (
    metrics?.recovery_score !== undefined ||
    metrics?.strain !== undefined ||
    metrics?.sleep_performance !== undefined
  );
}

const DAY_HEADER_PAD_PT = 8;
const DAY_HEADER_DATE_PT = 24;
const DAY_HEADER_GAP_PT = 2;
const DAY_HEADER_STATS_PT = 14;

/** With its top and bottom borders (the 2); `scale` is the text scale. */
export function dayHeaderRowHeight(hasStats: boolean, scale: number): number {
  const stats = hasStats ? DAY_HEADER_GAP_PT + DAY_HEADER_STATS_PT * scale : 0;
  return 2 + 2 * DAY_HEADER_PAD_PT + DAY_HEADER_DATE_PT * scale + stats;
}

function DayStats({ metrics }: { metrics: DayMetrics }) {
  const scale = useCalendarTextScale();
  // The day header reads these out; see dayHeaderLabel. An item that
  // doesn't fit the column wraps out of sight.
  return (
    <View
      className="flex-row flex-wrap items-center justify-center gap-x-2 overflow-hidden"
      style={{ height: DAY_HEADER_STATS_PT * scale }}
    >
      {metrics.recovery_score === undefined ? null : (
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
      {metrics.strain === undefined ? null : (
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
      {metrics.sleep_performance === undefined ? null : (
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

function DayNumber({ day, isToday }: { day: number; isToday: boolean }) {
  const size = DAY_HEADER_DATE_PT * useCalendarTextScale();
  return (
    <View
      className={`items-center justify-center rounded-full px-1 ${isToday ? "bg-primary" : ""}`}
      style={{ height: size, minWidth: size }}
    >
      <Text
        className={`font-sans-medium text-sm ${isToday ? "text-primary-foreground" : "text-foreground"}`}
        maxFontSizeMultiplier={MAX_CALENDAR_TEXT_SCALE}
      >
        {day}
      </Text>
    </View>
  );
}

function WeekDayHeader({
  day,
  isToday,
  onOpenDay,
}: {
  day: Temporal.PlainDate;
  isToday: boolean;
  onOpenDay: (day: Temporal.PlainDate) => void;
}) {
  const textScale = useCalendarTextScale();
  return (
    <Pressable
      accessibilityHint="Opens this day"
      accessibilityLabel={dayHeaderLabel(day, undefined, isToday)}
      accessibilityRole="button"
      accessible
      className={`border-border active:bg-foreground/10 flex-1 flex-row items-start justify-center gap-1 border-r ${isToday ? "bg-foreground/[0.03]" : ""}`}
      onPress={() => onOpenDay(day)}
      style={{ paddingTop: DAY_HEADER_PAD_PT }}
    >
      <Text
        className={`text-[12px] ${isToday ? "font-sans-medium text-foreground" : "text-muted-foreground"}`}
        maxFontSizeMultiplier={MAX_CALENDAR_TEXT_SCALE}
        style={{ lineHeight: DAY_HEADER_DATE_PT * textScale }}
      >
        {day.toLocaleString(undefined, { weekday: "narrow" })}
      </Text>
      <DayNumber day={day.day} isToday={isToday} />
    </Pressable>
  );
}

function BackToWeek({ onPress }: { onPress: () => void }) {
  return (
    <Pressable
      className="absolute left-1.5 flex-row items-center rounded-full pr-2 pl-1 active:opacity-50"
      hitSlop={8}
      onPress={onPress}
      style={{
        height: DAY_HEADER_DATE_PT * useCalendarTextScale(),
        top: DAY_HEADER_PAD_PT,
      }}
    >
      <Icon as={ChevronLeft} className="text-primary" size={18} />
      <Text
        className="text-primary text-sm"
        maxFontSizeMultiplier={MAX_CALENDAR_TEXT_SCALE}
      >
        Week
      </Text>
    </Pressable>
  );
}

/**
 * The date is at the top, so it stays put while the row grows for the line
 * of numbers; the screen sets the row's height (`dayHeaderRowHeight`).
 */
export const DayHeader = memo(function DayHeaderInner({
  dayKey,
  dayWidth,
  inWeek,
  isToday,
  metrics,
  onBackToWeek,
  onOpenDay,
  onOpenNumbers,
}: {
  /** YYYY-MM-DD. */
  dayKey: string;
  dayWidth: number;
  inWeek: boolean;
  isToday: boolean;
  metrics: DayMetrics | undefined;
  /** On a day opened from the week, goes back to that week. */
  onBackToWeek?: () => void;
  onOpenDay: (day: Temporal.PlainDate) => void;
  onOpenNumbers: (dayKey: string) => void;
}) {
  const day = Temporal.PlainDate.from(dayKey);
  if (inWeek) {
    return <WeekDayHeader day={day} isToday={isToday} onOpenDay={onOpenDay} />;
  }
  return (
    <Pressable
      accessibilityHint={metrics ? "Opens this day's numbers" : undefined}
      accessibilityLabel={dayHeaderLabel(day, metrics, isToday)}
      accessibilityRole="button"
      accessible
      className={`border-border flex-1 items-center border-r px-0.5 ${isToday ? "bg-foreground/[0.03]" : ""} ${metrics ? "active:bg-foreground/10" : ""}`}
      onPress={metrics ? () => onOpenNumbers(dayKey) : undefined}
      style={{ gap: DAY_HEADER_GAP_PT, paddingTop: DAY_HEADER_PAD_PT }}
    >
      {onBackToWeek ? <BackToWeek onPress={onBackToWeek} /> : null}
      <View className="max-w-full flex-row items-center gap-1.5">
        <Text
          className={`text-sm ${isToday ? "font-sans-medium text-foreground" : "text-muted-foreground"}`}
          maxFontSizeMultiplier={MAX_CALENDAR_TEXT_SCALE}
        >
          {day.toLocaleString(undefined, { weekday: "short" })}
        </Text>
        <DayNumber day={day.day} isToday={isToday} />
        <DayCalories metrics={metrics} short={dayWidth < WIDE_DAY_HEADER_PT} />
      </View>
      {metrics && hasDayStats(metrics) ? <DayStats metrics={metrics} /> : null}
    </Pressable>
  );
});

/**
 * Drawn once behind the strip of days. Drawn by each day they were 360 views
 * with the pages either side, and a view switch drew 10 to 30 ms later.
 */
export const HourLines = memo(function HourLinesInner({
  hourHeight,
  left,
}: {
  hourHeight: number;
  left: number;
}) {
  return (
    <View
      className="absolute top-0 right-0 bottom-0"
      pointerEvents="none"
      style={{ left }}
    >
      {HOURS.map((hour) => (
        <View
          className="border-border absolute right-0 left-0 border-t"
          key={hour}
          style={{ top: hour * hourHeight }}
        />
      ))}
    </View>
  );
});

/**
 * The same props, with a day's lists compared item by item: they are new
 * arrays whenever any day's items change.
 */
function sameDayProps<Props extends object>(
  previous: Props,
  next: Props
): boolean {
  return (Object.keys({ ...previous, ...next }) as (keyof Props)[]).every(
    (key) => {
      const was = previous[key];
      const is = next[key];
      return (
        was === is ||
        (Array.isArray(was) &&
          Array.isArray(is) &&
          was.length === is.length &&
          was.every((item, index) => item === is[index]))
      );
    }
  );
}

/** Memoized: its props must stay the same while the calendar pages. */
export const DayColumn = memo(function DayColumnInner({
  dayKey,
  dayWidth,
  events,
  hourHeight,
  isToday,
  liftedId,
  menuOf,
  onBlockHeld,
  onBlockLetGo,
  onCreateAt,
  onDragEvent,
  onDragTask,
  onOpenEvent,
  onOpenTask,
  onOpenWorkout,
  onPrepareEvent,
  onToggleTask,
  sleeps,
  tasks,
  timeZone,
  visibleDays,
  workouts,
}: {
  /** YYYY-MM-DD. */
  dayKey: string;
  dayWidth: number;
  events: PositionedGoogleEvent[];
  hourHeight: number;
  isToday: boolean;
  /** A task's id or an event's key. */
  liftedId: string | null;
  /** In the workspace, the menu of a block that can be picked up. */
  menuOf?: BlockMenuOf;
  /** With the event, whose series then loads. */
  onBlockHeld: (
    day: Temporal.PlainDate,
    id: string,
    event?: GoogleEventSource
  ) => void;
  /** `lifted`: the drag changed nothing, so the block stays lifted. */
  onBlockLetGo: (lifted: boolean) => void;
  onCreateAt: (day: Temporal.PlainDate, minutes: number) => void;
  /** `putBack` undraws a change that isn't saved. */
  onDragEvent: (
    event: PositionedGoogleEvent,
    change: BlockChange,
    putBack: () => void
  ) => void;
  onDragTask: (
    task: TaskSegment,
    change: BlockChange,
    putBack: () => void
  ) => void;
  onOpenEvent: (source: GoogleEventSource) => void;
  onOpenTask: (task: Task) => void;
  onOpenWorkout: (workout: PositionedWorkout) => void;
  /** A finger came down on an event: its page is built (`prefetchPage`). */
  onPrepareEvent: (source: GoogleEventSource) => void;
  sleeps: SleepSegment[];
  onToggleTask: (task: Task) => void;
  tasks: TaskSegment[];
  timeZone: string;
  visibleDays: number;
  workouts: PositionedWorkout[];
}) {
  const { isDarkColorScheme } = useColorScheme();
  const textScale = useCalendarTextScale();
  const subtaskFacts = useAtomValue(subtaskFactsAtom);
  const workoutColor = isDarkColorScheme
    ? WORKOUT_COLOR.dark
    : WORKOUT_COLOR.light;
  const day = Temporal.PlainDate.from(dayKey);
  const createGutter = createGutterPt(visibleDays);
  // Its border and the create strip aren't for blocks.
  const areaWidth = dayWidth - 1 - createGutter;
  // A split task's blocks are each their own block, keyed by the block.
  const taskBlocks = tasks.map((segment) => ({
    id: segment.block?.id ?? segment.task.id,
    segment,
    type: "task" as const,
  }));
  const eventBlocks = events.map((segment) => ({
    id: eventKey(segment.source),
    segment,
    type: "google-event" as const,
  }));
  const workoutBlocks = workouts.map((segment) => ({
    id: `workout-${segment.id}`,
    segment,
    type: "workout" as const,
  }));
  const blocks: DayBlock[] = [...taskBlocks, ...eventBlocks, ...workoutBlocks];
  /** In points from midnight, before a short block grows. */
  const spanOf = (segment: DayBlock["segment"]) => {
    const top = blockTop(segment, hourHeight);
    return {
      bottom: top + blockHeight(segmentMinutes(segment), hourHeight),
      top,
    };
  };
  const titles = new Map(blocks.map((block) => [block.id, blockTitle(block)]));
  const layouts = calculateCollisionLayout(
    blocks.map(({ id, segment, type }) => ({
      endMinutes: segmentEndMinutes(segment),
      id,
      startMinutes: minutesFromMidnight(segment.segmentStart),
      type,
    })),
    {
      laneFits: (id, lanes, rails) =>
        laneTitleFits(
          titles.get(id) ?? "",
          (areaWidth - rails * RAIL_PT) / lanes,
          textScale
        ),
      maxColumns: laneCount(areaWidth, textScale),
      minDrawnMinutes: minDrawnMinutes(hourHeight),
      railMinutes: RAIL_MINUTES,
      stacks: false,
    }
  );
  const hiddenBy = (id: string) => layouts.get(id)?.hiddenBy ?? null;
  const railOf = (id: string) => layouts.get(id)?.rail ?? null;
  // Not drawn in a lane: hidden with no rest drawn later, or a rail.
  const isHidden = (id: string) =>
    (hiddenBy(id) !== null && layouts.get(id)?.continuesFrom === null) ||
    railOf(id) !== null;
  // From where a lane freed, for a block hidden at its start; else all of it.
  const shownPart = <Segment extends DaySegment>(
    id: string,
    segment: Segment
  ): Segment => {
    const from = layouts.get(id)?.continuesFrom ?? null;
    return from === null
      ? segment
      : {
          ...segment,
          segmentStart: segment.segmentStart.add({
            minutes: from - minutesFromMidnight(segment.segmentStart),
          }),
        };
  };
  const drawn = blocks
    .filter(({ id }) => !isHidden(id))
    .map(({ id, segment }) => ({ id, segment: shownPart(id, segment) }));
  const tops = drawn.map(({ segment }) => blockTop(segment, hourHeight));
  const frames = new Map(
    drawn.map(({ id, segment }) => {
      const { bottom, top } = spanOf(segment);
      const minHeight = minBlockHeight({
        gap: EVENT_BLOCK_INSET_PX,
        top,
        tops,
      });
      return [
        id,
        { bottom: Math.max(bottom, top + minHeight), id, minHeight, top },
      ];
    })
  );
  const badges = blocks.flatMap((host) => {
    const frame = frames.get(host.id);
    const hidden = blocks.filter(({ id }) => hiddenBy(id) === host.id);
    if (!frame || hidden.length === 0) {
      return [];
    }
    const rows = [host, ...hidden].sort((a, b) =>
      Temporal.ZonedDateTime.compare(a.segment.start, b.segment.start)
    );
    return [
      {
        heading: hoursOf(rows),
        hidden,
        host: host.id,
        rows,
        top: badgeTop(
          frame,
          Math.min(...hidden.map(({ segment }) => spanOf(segment).top))
        ),
      },
    ];
  });
  const badgeOn = (id: string) => badges.find(({ host }) => host === id);
  const badgeZIndex =
    Math.max(0, ...[...layouts.values()].map(({ zIndex }) => zIndex)) + 1;
  const slops = touchSlops([...frames.values()]);
  // In points from the block's top. Its badge is the one thing drawn over
  // a block.
  const clearSpansOf = (id: string) => {
    const frame = frames.get(id);
    if (!frame || frame.bottom - frame.top < PINNED_TITLE_BLOCK_PT) {
      return;
    }
    const height = frame.bottom - frame.top;
    const badge = badgeOn(id);
    if (!badge) {
      return [{ bottom: height, top: 0 }];
    }
    const above = badge.top - frame.top;
    return [
      { bottom: above, top: 0 },
      { bottom: height, top: above + MORE_BADGE_PT.height },
    ];
  };
  const placeOf = (id: string, segment: DayBlock["segment"]) => {
    const frame = frames.get(id);
    const badge = badgeOn(id);
    const room = frame && badge ? textAboveBadge(frame, badge.top) : undefined;
    const layout = layouts.get(id);
    return {
      ...blockFrame(segment, hourHeight),
      areaWidth,
      clearSpans: clearSpansOf(id),
      columnIndex: layout?.columnIndex,
      columnSpan: layout?.columnSpan,
      hitSlop: slops.get(id),
      inset: (layout?.rails ?? 0) * RAIL_PT,
      minHeight: frame?.minHeight,
      totalColumns: layout?.totalColumns,
      uncoveredMinutes:
        room === undefined ? undefined : (room * 60) / hourHeight,
      zIndex: layout?.zIndex,
    };
  };
  // Same edges as the all-day row's bars, inside their 1pt ring.
  const barInset = { left: 1, right: createGutter + 2 };
  // In the all-day row an event is a bar over the days it covers, and a
  // task a bar on the day it is carried to.
  const dragOf = (
    id: string,
    segment: DayBlock["segment"],
    onDrop: (change: BlockChange, putBack: () => void) => void,
    what: BlockDrag["carry"]["what"]
  ): BlockDrag => {
    const allDay =
      "source" in what ? allDayDates(segment.start, segment.end) : null;
    const days = allDay ? allDay.start.until(allDay.end).days : 1;
    // An overnight item's start is dragged on the day it starts, and its
    // end on the day it ends.
    const edges = [
      ...(segment.segmentStart.equals(segment.start) ? ["start" as const] : []),
      ...(segment.segmentEnd.equals(segment.end) ? ["end" as const] : []),
    ];
    return {
      carry: { from: segment, id, what },
      edges,
      endMinutes: segmentEndMinutes(segment),
      lifted: liftedId === id,
      menu: menuOf?.(what, edges.length > 0 ? { day: dayKey, id } : undefined),
      onEnd: (change, putBack) => {
        onBlockLetGo(change === null);
        if (change) {
          onDrop(change, putBack);
        }
      },
      onHold: () =>
        onBlockHeld(day, id, "source" in what ? what.source : undefined),
      row: {
        row: {
          height: ALL_DAY_BAR_PT * textScale,
          left: barInset.left,
          top: allDayBarTop(0, textScale),
          width: days * dayWidth - barInset.left - barInset.right,
        },
        // The day of its bar the finger has: an overnight event's second
        // day is its bar's second.
        rowDay: allDay ? allDay.start.until(day).days : 0,
      },
      startMinutes: minutesFromMidnight(segment.segmentStart),
    };
  };

  const pressOf = (block: DayBlock) => {
    if (block.type === "google-event") {
      const { source } = block.segment;
      return {
        onPress: () => onOpenEvent(source),
        onPressIn: () => onPrepareEvent(source),
        onPressOut: endPagePress,
      };
    }
    if (block.type === "task") {
      const { task } = block.segment;
      return {
        onPress: () => onOpenTask(task),
        onPressIn: () => prefetchPage(`/task/${task.id}`),
        onPressOut: endPagePress,
      };
    }
    return { onPress: () => onOpenWorkout(block.segment) };
  };

  return (
    <Pressable
      // Not one accessibility element, so VoiceOver reaches each block's
      // own controls inside the column.
      accessible={false}
      className="border-border relative border-r"
      onPress={(event) =>
        onCreateAt(day, (event.nativeEvent.locationY / hourHeight) * 60)
      }
      style={{ height: 24 * hourHeight }}
    >
      {sleeps.map((sleep) => (
        <SleepBand
          hourHeight={hourHeight}
          key={sleep.id}
          sleep={sleep}
          width={dayWidth}
        />
      ))}

      <View
        pointerEvents="box-none"
        style={{
          bottom: 0,
          left: 0,
          position: "absolute",
          right: createGutter,
          top: 0,
        }}
      >
        {eventBlocks.map((block) => {
          if (isHidden(block.id)) {
            return null;
          }
          const event = shownPart(block.id, block.segment);
          const { source } = event;
          return (
            <TimedGoogleEventBlock
              drag={
                calendarEventEditBlockReason(
                  source.event,
                  source.accessRole
                ) === null
                  ? dragOf(
                      block.id,
                      event,
                      (change, putBack) => onDragEvent(event, change, putBack),
                      { source }
                    )
                  : undefined
              }
              // With its times, so a dragged event is a new block; see
              // `BlockDrag.onEnd`.
              key={`${block.id}-${event.start.epochMilliseconds}-${event.end.epochMilliseconds}`}
              onPress={() => onOpenEvent(source)}
              onPressIn={() => onPrepareEvent(source)}
              onPressOut={endPagePress}
              source={source}
              {...placeOf(block.id, event)}
            />
          );
        })}

        {workoutBlocks.map((block) => {
          if (isHidden(block.id)) {
            return null;
          }
          const workout = shownPart(block.id, block.segment);
          return (
            <EventBlock
              color={workoutColor}
              details={workoutDetails(workout.details)}
              key={workout.id}
              onPress={() => onOpenWorkout(workout)}
              title={blockTitle(block)}
              {...placeOf(block.id, workout)}
            />
          );
        })}

        {taskBlocks.map((block) => {
          if (isHidden(block.id)) {
            return null;
          }
          const segment = shownPart(block.id, block.segment);
          const { end, start, task } = segment;
          return (
            <TaskSegmentBlock
              block={segment.block}
              color={taskTagSwatch(task.tags)}
              description={task.description}
              details={taskDetails(task, subtaskFacts.get(task.id))}
              done={task.status === "done"}
              drag={dragOf(
                block.id,
                segment,
                (change, putBack) => onDragTask(segment, change, putBack),
                { isBlock: segment.block !== null, task }
              )}
              key={`${block.id}-${start.epochMilliseconds}-${end.epochMilliseconds}`}
              onPress={() => onOpenTask(task)}
              onPressIn={() => prefetchPage(`/task/${task.id}`)}
              onPressOut={endPagePress}
              onToggleDone={() => onToggleTask(task)}
              title={task.title}
              {...placeOf(block.id, segment)}
            />
          );
        })}

        {blocks.map((block) => {
          const rail = railOf(block.id);
          if (rail === null) {
            return null;
          }
          const { segment } = block;
          const { bottom, top } = spanOf(segment);
          const rest = {
            end: segment.end,
            height: bottom - top,
            left: rail * RAIL_PT + 1,
            start: segment.start,
            title: blockTitle(block),
            top,
            ...pressOf(block),
          };
          if (block.type === "google-event") {
            return (
              <EventRail
                key={block.id}
                source={block.segment.source}
                {...rest}
              />
            );
          }
          return (
            <RailBlock
              color={
                block.type === "task"
                  ? taskTagSwatch(block.segment.task.tags)
                  : workoutColor
              }
              key={block.id}
              {...rest}
            />
          );
        })}

        {badges.map((badge) => (
          <MoreBlocks
            count={badge.hidden.length}
            heading={badge.heading}
            key={badge.host}
            label={`${moreLabel(badge.hidden)}, ${badge.heading}`}
            left={areaWidth - MORE_BADGE_PT.width}
            top={badge.top}
            zIndex={badgeZIndex}
          >
            {badge.rows.map((block) => {
              const row = {
                onPress: pressOf(block).onPress,
                time: formatTimeRange(block.segment.start, block.segment.end),
              };
              if (block.type === "task") {
                return (
                  <MoreTaskRow
                    key={block.id}
                    task={block.segment.task}
                    {...row}
                  />
                );
              }
              const titled = { ...row, title: blockTitle(block) };
              if (block.type === "google-event") {
                return (
                  <MoreEventRow
                    key={block.id}
                    source={block.segment.source}
                    {...titled}
                  />
                );
              }
              return (
                <MoreRow color={workoutColor} key={block.id} {...titled} />
              );
            })}
          </MoreBlocks>
        ))}
      </View>

      {isToday ? <NowLine hourHeight={hourHeight} timeZone={timeZone} /> : null}
    </Pressable>
  );
}, sameDayProps);
