import type { TaskSelectDecoded } from "@kompose/api/routers/task/contract";
import type {
  DayMetrics,
  WorkoutActivity,
} from "@kompose/state/atoms/day-data";
import {
  describeDayMetrics,
  shortCalories,
} from "@kompose/state/atoms/day-data";
import {
  normalizedGoogleColorsAtomFamily,
  resolveGoogleEventColors,
} from "@kompose/state/atoms/google-colors";
import type { PositionedItem } from "@kompose/state/collision-utils";
import { calculateCollisionLayout } from "@kompose/state/collision-utils";
import { calendarEventEditBlockReason } from "@kompose/state/google-event-editability";
import { eventReply } from "@kompose/state/google-event-guests";
import { taskTagSwatch } from "@kompose/state/tag-colors";
import { formatDuration, formatTimeRange } from "@kompose/state/temporal-utils";
import type { WorkoutStatKey } from "@kompose/state/workout-stats";
import { workoutBlockStats } from "@kompose/state/workout-stats";
import { useAtomValue } from "jotai";
import type { LucideIcon } from "lucide-react-native";
import {
  Activity,
  CalendarDays,
  Flame,
  Heart,
  HeartPulse,
  Moon,
  Mountain,
  Route,
  Utensils,
} from "lucide-react-native";
import { memo, useEffect, useState } from "react";
import { Pressable, View } from "react-native";
import { Temporal } from "temporal-polyfill";
import { tagIconMap } from "@/components/tags/tag-icon-map";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { useColorScheme } from "@/lib/color-scheme-context";
import { formatShortDate } from "@/lib/time-format";
import { ALL_DAY_BAR_PT, allDayBarTop } from "./all-day-bars";
import type { BlockChange } from "./block-drag";
import { allDayDates } from "./block-drag";
import { MORE_TILE_PT, minBlockHeight, shownColumns } from "./block-fit";
import { touchSlops } from "./block-touch";
import type { BlockDetail, BlockDrag } from "./calendar-blocks";
import {
  EventBlock,
  eventDetails,
  MAX_CALENDAR_TEXT_SCALE,
  minDrawnMinutes,
  stackIndent,
  TaskBlock,
  useCalendarTextScale,
} from "./calendar-blocks";
import type {
  DaySegment,
  GoogleEventSource,
  PositionedGoogleEvent,
  PositionedWorkout,
  SleepSegment,
  TaskSegment,
} from "./day-items";
import { eventKey, minutesFromMidnight, segmentEndMinutes } from "./day-items";
import { MoreBlocks, MoreBlocksRow } from "./more-blocks";
import type { Span } from "./title-pin";
import { clearSpans } from "./title-pin";

export const HOURS = Array.from({ length: 24 }, (_, hour) => hour);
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
  return visibleDays >= 3 ? 10 : 16;
}

function segmentMinutes({ segmentEnd, segmentStart }: DaySegment): number {
  return Math.round(segmentEnd.since(segmentStart).total({ unit: "minutes" }));
}

/** A block's top: its start, below the gap that separates it from the block above. */
function blockTop(segment: DaySegment, hourHeight: number): number {
  return (
    (minutesFromMidnight(segment.segmentStart) / 60) * hourHeight +
    EVENT_BLOCK_INSET_PX / 2
  );
}

/** A block's height: at least its drawn minutes, less the gap between blocks. */
function blockHeight(minutes: number, hourHeight: number): number {
  const drawn = Math.max(minutes, minDrawnMinutes(hourHeight));
  return (drawn / 60) * hourHeight - EVENT_BLOCK_INSET_PX;
}

/** How far through the day it is, as a percentage of the column's height. */
function calculateTimePosition(timeZone: string): number {
  const now = Temporal.Now.zonedDateTimeISO(timeZone);
  return ((now.hour * 60 + now.minute) / (24 * 60)) * 100;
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
        top: `${topPosition}%`,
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

export function useGoogleEventColors(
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

/** A timed Google event on the grid, tinted with its calendar color. */
function TimedGoogleEventBlock({
  drag,
  item,
  onPress,
  ...position
}: {
  areaWidth: number;
  clearSpans?: Span[];
  columnIndex?: number;
  columnSpan?: number;
  drag?: BlockDrag;
  hitSlop?: { bottom: number; top: number };
  hourHeight: number;
  item: PositionedGoogleEvent;
  minHeight?: number;
  onPress: () => void;
  stackDepth?: number;
  uncoveredMinutes?: number;
  totalColumns?: number;
  zIndex?: number;
}) {
  const { background } = useGoogleEventColors(item.source);
  const minutes = segmentMinutes(item);
  return (
    <EventBlock
      {...position}
      color={background}
      details={eventDetails(item.source.event)}
      drag={drag}
      end={item.end}
      height={blockHeight(minutes, position.hourHeight)}
      minutes={minutes}
      onPress={onPress}
      reply={eventReply(item.source.event)}
      start={item.start}
      title={item.source.event.summary || "(No title)"}
      top={blockTop(item, position.hourHeight)}
    />
  );
}

/** A timed block of a day: a task, an event or a workout. */
type DayBlock =
  | { id: string; segment: PositionedGoogleEvent; type: "google-event" }
  | { id: string; segment: TaskSegment; type: "task" }
  | { id: string; segment: PositionedWorkout; type: "workout" };

/** An event's row in a "+N" tile's list, with its calendar's colour. */
function MoreEventRow({
  item,
  onPress,
}: {
  item: PositionedGoogleEvent;
  onPress: () => void;
}) {
  const { background } = useGoogleEventColors(item.source);
  return (
    <MoreBlocksRow
      color={background}
      onPress={onPress}
      time={formatTimeRange(item.start, item.end)}
      title={item.source.event.summary || "(No title)"}
    />
  );
}

/** The hours `blocks` cover on their day, first start to last end. */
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

/**
 * A sleep's part of the day, as a band behind the day's blocks; it takes no
 * touches. The label is on the longer part of a night's sleep only, and on
 * every nap.
 */
function SleepBand({
  hourHeight,
  sleep,
  width,
}: {
  hourHeight: number;
  sleep: SleepSegment;
  /** The day column's width. */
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

/** The task's first tag, plus a count of the rest, then its due date. */
export function taskDetails(task: TaskSelectDecoded): BlockDetail[] {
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
export function workoutDetails(
  details: WorkoutActivity["details"]
): BlockDetail[] {
  return workoutBlockStats(details).map((stat) => ({
    icon: WORKOUT_STAT_ICONS[stat.key],
    label: stat.blockLabel,
    short: stat.short,
  }));
}

/** Recovery green (67–100), yellow (34–66) or red (0–33), as on web. */
export function recoveryColor(score: number): string {
  if (score >= 67) {
    return "bg-emerald-500";
  }
  return score >= 34 ? "bg-amber-400" : "bg-red-500";
}

/** The date and the day's numbers, as VoiceOver reads a day header. */
function dayHeaderLabel(
  day: Temporal.PlainDate,
  metrics: DayMetrics | undefined,
  isToday: boolean
): string {
  return [
    isToday ? "Today" : null,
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

/** Whether a day has a number for the line under its date; see `DayStats`. */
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

/**
 * The day header row's height, with its top and bottom borders: the date,
 * and the line of numbers under it when a day in view has one (`scale` is
 * the text scale).
 */
export function dayHeaderRowHeight(hasStats: boolean, scale: number): number {
  const stats = hasStats ? DAY_HEADER_GAP_PT + DAY_HEADER_STATS_PT * scale : 0;
  return 2 + 2 * DAY_HEADER_PAD_PT + DAY_HEADER_DATE_PT * scale + stats;
}

/** Recovery, strain and the sleep score under a day's date. */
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

/**
 * A day's weekday, date and numbers, above its column. A tap on a day with
 * numbers opens all of them. VoiceOver can't tap an empty slot or swipe the
 * grid, so the header offers both: creating on this day, and paging; its
 * label reads every number. The date is at the top, so it stays where it is
 * while the row grows for a day that has the line of numbers under it; the
 * screen sets the row's height (`dayHeaderRowHeight`).
 */
export const DayHeader = memo(function DayHeaderInner({
  dayKey,
  dayWidth,
  isToday,
  metrics,
  onCreate,
  onOpenNumbers,
  onPage,
}: {
  /** YYYY-MM-DD. */
  dayKey: string;
  dayWidth: number;
  isToday: boolean;
  metrics: DayMetrics | undefined;
  onCreate: (day: Temporal.PlainDate) => void;
  /** Opens every number of the day; see `day-numbers.tsx`. */
  onOpenNumbers: (dayKey: string) => void;
  onPage: (pages: 1 | -1) => void;
}) {
  const textScale = useCalendarTextScale();
  const day = Temporal.PlainDate.from(dayKey);
  return (
    <Pressable
      accessibilityActions={[
        { label: "New event or task", name: "activate" },
        { label: "Next days", name: "increment" },
        { label: "Previous days", name: "decrement" },
      ]}
      accessibilityHint="Creates an event or task on this day"
      accessibilityLabel={dayHeaderLabel(day, metrics, isToday)}
      accessibilityRole="button"
      accessible
      className={`border-border flex-1 items-center border-r px-0.5 ${isToday ? "bg-foreground/[0.03]" : ""} ${metrics ? "active:bg-foreground/10" : ""}`}
      // Fabric sends a VoiceOver double-tap to onAccessibilityTap; the
      // named actions cover the actions rotor.
      onAccessibilityAction={({ nativeEvent: { actionName } }) => {
        if (actionName === "activate") {
          onCreate(day);
        } else if (actionName === "increment") {
          onPage(1);
        } else if (actionName === "decrement") {
          onPage(-1);
        }
      }}
      onAccessibilityTap={() => onCreate(day)}
      onPress={metrics ? () => onOpenNumbers(dayKey) : undefined}
      style={{ gap: DAY_HEADER_GAP_PT, paddingTop: DAY_HEADER_PAD_PT }}
    >
      <View className="max-w-full flex-row items-center gap-1.5">
        <Text
          className={`text-sm ${isToday ? "font-sans-medium text-foreground" : "text-muted-foreground"}`}
          maxFontSizeMultiplier={MAX_CALENDAR_TEXT_SCALE}
        >
          {day.toLocaleString(undefined, { weekday: "short" })}
        </Text>
        <View
          className={`items-center justify-center rounded-full px-1 ${isToday ? "bg-primary" : ""}`}
          // The circle grows with its number.
          style={{
            height: DAY_HEADER_DATE_PT * textScale,
            minWidth: DAY_HEADER_DATE_PT * textScale,
          }}
        >
          <Text
            className={`font-sans-medium text-sm ${isToday ? "text-primary-foreground" : "text-foreground"}`}
            maxFontSizeMultiplier={MAX_CALENDAR_TEXT_SCALE}
          >
            {day.day}
          </Text>
        </View>
        <DayCalories metrics={metrics} short={dayWidth < WIDE_DAY_HEADER_PT} />
      </View>
      {metrics && hasDayStats(metrics) ? <DayStats metrics={metrics} /> : null}
    </Pressable>
  );
});

/**
 * One day of the time grid: its hour lines and its event, workout and task
 * blocks. Its props stay the same while the calendar pages, so a day that
 * is already drawn isn't drawn again.
 */
export const DayColumn = memo(function DayColumnInner({
  dayKey,
  dayWidth,
  events,
  hourHeight,
  isToday,
  liftedId,
  onBlockHeld,
  onBlockLetGo,
  onCreateAt,
  onDragEvent,
  onDragTask,
  onOpenEvent,
  onOpenTask,
  onOpenWorkout,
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
  /** An hour's height in points. */
  hourHeight: number;
  isToday: boolean;
  /** The block of this day that is lifted: a task's id or an event's key. */
  liftedId: string | null;
  /**
   * A finger picked up a task or event of this day (with the event, whose
   * series then loads).
   */
  onBlockHeld: (
    day: Temporal.PlainDate,
    id: string,
    event?: GoogleEventSource
  ) => void;
  /** The finger let go; the block stays lifted when the drag changed nothing. */
  onBlockLetGo: (lifted: boolean) => void;
  onCreateAt: (day: Temporal.PlainDate, minutes: number) => void;
  /** Saves a dragged event; `putBack` undraws a change that isn't saved. */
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
  onOpenTask: (task: TaskSelectDecoded) => void;
  onOpenWorkout: (workout: PositionedWorkout) => void;
  sleeps: SleepSegment[];
  onToggleTask: (task: TaskSelectDecoded) => void;
  tasks: TaskSegment[];
  timeZone: string;
  visibleDays: number;
  workouts: PositionedWorkout[];
}) {
  const { isDarkColorScheme } = useColorScheme();
  const textScale = useCalendarTextScale();
  const workoutColor = isDarkColorScheme
    ? WORKOUT_COLOR.dark
    : WORKOUT_COLOR.light;
  const day = Temporal.PlainDate.from(dayKey);
  const createGutter = createGutterPt(visibleDays);
  // Its border and the create strip aren't for blocks.
  const areaWidth = dayWidth - 1 - createGutter;
  const collisionItem = (
    segment: DaySegment,
    id: string,
    type: PositionedItem["type"]
  ): PositionedItem => ({
    endMinutes: segmentEndMinutes(segment),
    id,
    startMinutes: minutesFromMidnight(segment.segmentStart),
    type,
  });
  const blocks: DayBlock[] = [
    ...tasks.map((segment) => ({
      id: segment.task.id,
      segment,
      type: "task" as const,
    })),
    ...events.map((segment) => ({
      id: eventKey(segment.source),
      segment,
      type: "google-event" as const,
    })),
    ...workouts.map((segment) => ({
      id: `workout-${segment.id}`,
      segment,
      type: "workout" as const,
    })),
  ];
  // Cover is measured against each block's drawn length (blockHeight).
  const layouts = calculateCollisionLayout(
    blocks.map(({ id, segment, type }) => collisionItem(segment, id, type)),
    { minDrawnMinutes: minDrawnMinutes(hourHeight) }
  );
  // How many of its columns each group draws. A group with more than fit
  // at a width a title can be read in draws those that do, and a "+N" tile.
  const shownOf = new Map<number, number>();
  for (const { group, stackDepth, totalColumns } of layouts.values()) {
    if (!shownOf.has(group)) {
      shownOf.set(
        group,
        shownColumns({
          columns: totalColumns,
          scale: textScale,
          width: areaWidth - stackIndent(stackDepth),
        })
      );
    }
  }
  /** Whether a block has no column: it is in its group's "+N" tile. */
  const isLeftOut = (id: string) => {
    const layout = layouts.get(id);
    return (
      layout !== undefined &&
      layout.columnIndex >= (shownOf.get(layout.group) ?? layout.totalColumns)
    );
  };
  /** Where a block is drawn: its columns, among those its group draws. */
  const placeOf = (id: string) => {
    const layout = layouts.get(id);
    const shown = layout && shownOf.get(layout.group);
    if (!(layout && shown) || shown === layout.totalColumns) {
      return { areaWidth, ...layout };
    }
    return {
      ...layout,
      areaWidth: areaWidth - MORE_TILE_PT,
      columnSpan: Math.min(layout.columnSpan, shown - layout.columnIndex),
      totalColumns: shown,
    };
  };
  const drawn = blocks.filter(({ id }) => !isLeftOut(id));
  const moreTiles = [...shownOf.keys()].flatMap((group) => {
    const members = blocks
      .filter(({ id }) => layouts.get(id)?.group === group)
      .sort((a, b) =>
        Temporal.ZonedDateTime.compare(a.segment.start, b.segment.start)
      );
    const hidden = members.filter(({ id }) => isLeftOut(id));
    if (hidden.length === 0) {
      return [];
    }
    const top = Math.min(
      ...hidden.map(({ segment }) => blockTop(segment, hourHeight))
    );
    const bottom = Math.max(
      ...hidden.map(
        ({ segment }) =>
          blockTop(segment, hourHeight) +
          blockHeight(segmentMinutes(segment), hourHeight)
      )
    );
    return [
      {
        group,
        height: bottom - top,
        hidden,
        label: `${moreLabel(hidden)}, ${hoursOf(hidden)}`,
        members,
        title: hoursOf(members),
        top,
        zIndex: Math.max(
          ...hidden.map(({ id }) => layouts.get(id)?.zIndex ?? 1)
        ),
      },
    ];
  });
  const tops = drawn.map(({ segment }) => blockTop(segment, hourHeight));
  // Each block's drawn top and bottom, in points from midnight. A short
  // block is drawn taller than its time where it has the room.
  const frames = new Map(
    drawn.map(({ id, segment }) => {
      const top = blockTop(segment, hourHeight);
      const minHeight = minBlockHeight({
        gap: EVENT_BLOCK_INSET_PX,
        top,
        tops,
      });
      const height = blockHeight(segmentMinutes(segment), hourHeight);
      return [
        id,
        { bottom: top + Math.max(height, minHeight), id, minHeight, top },
      ];
    })
  );
  // A 15-minute block is 14pt tall: short blocks take touches a little
  // past their edges.
  const slops = touchSlops([...frames.values()]);
  /**
   * A long block's stretches that no deeper block is drawn over, for its
   * pinned title; undefined for a block too short to pin one in.
   */
  const clearSpansOf = (id: string) => {
    const frame = frames.get(id);
    const depth = layouts.get(id)?.stackDepth ?? 0;
    if (!frame || frame.bottom - frame.top < PINNED_TITLE_BLOCK_PT) {
      return;
    }
    return clearSpans(
      frame.bottom - frame.top,
      [...frames.values()]
        .filter(
          (over) =>
            (layouts.get(over.id)?.stackDepth ?? 0) > depth &&
            over.top < frame.bottom &&
            over.bottom > frame.top
        )
        .map((over) => ({
          bottom: over.bottom - frame.top,
          top: over.top - frame.top,
        }))
    );
  };
  // Same edges as the all-day row's bars, inside their 1pt ring.
  const barInset = { left: 1, right: createGutter + 2 };
  /**
   * What a hold and drag on `segment`'s block does; `onDrop` saves the
   * change. In the all-day row an event is a bar over the days it covers,
   * and a task a bar on the day it is carried to.
   */
  const dragOf = (
    id: string,
    segment: DaySegment & {
      end: Temporal.ZonedDateTime;
      start: Temporal.ZonedDateTime;
    },
    onDrop: (change: BlockChange, putBack: () => void) => void,
    what: BlockDrag["carry"]["what"]
  ): BlockDrag => {
    const allDay =
      "source" in what ? allDayDates(segment.start, segment.end) : null;
    const days = allDay ? allDay.start.until(allDay.end).days : 1;
    return {
      carry: {
        from: {
          end: segment.end,
          start: segment.start,
          top: minutesFromMidnight(segment.segmentStart),
        },
        id,
        what,
      },
      // An overnight item's start is dragged on the day it starts, and its
      // end on the day it ends.
      edges: [
        ...(segment.segmentStart.equals(segment.start)
          ? ["start" as const]
          : []),
        ...(segment.segmentEnd.equals(segment.end) ? ["end" as const] : []),
      ],
      endMinutes: segmentEndMinutes(segment),
      lifted: liftedId === id,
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
      {HOURS.map((hour) => (
        <View
          className="border-border absolute right-0 left-0 border-t"
          key={hour}
          style={{ top: hour * hourHeight }}
        />
      ))}

      {sleeps.map((sleep) => (
        <SleepBand
          hourHeight={hourHeight}
          key={sleep.id}
          sleep={sleep}
          width={dayWidth}
        />
      ))}

      {isToday ? (
        <CurrentTimeIndicator part="line" timeZone={timeZone} />
      ) : null}

      {/* Blocks stop short of the right edge, so a slot is always free to
          tap for a new event. */}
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
        {events.map((event) =>
          isLeftOut(eventKey(event.source)) ? null : (
            <TimedGoogleEventBlock
              clearSpans={clearSpansOf(eventKey(event.source))}
              // An event that can't be edited (a birthday, a calendar the
              // user can only view) can't be picked up either.
              drag={
                calendarEventEditBlockReason(
                  event.source.event,
                  event.source.accessRole
                ) === null
                  ? dragOf(
                      eventKey(event.source),
                      event,
                      (change, putBack) => onDragEvent(event, change, putBack),
                      { source: event.source }
                    )
                  : undefined
              }
              hitSlop={slops.get(eventKey(event.source))}
              hourHeight={hourHeight}
              item={event}
              // With its times, so a dragged event is a new block; see
              // `BlockDrag.onEnd`.
              key={`${eventKey(event.source)}-${event.start.epochMilliseconds}-${event.end.epochMilliseconds}`}
              minHeight={frames.get(eventKey(event.source))?.minHeight}
              onPress={() => onOpenEvent(event.source)}
              {...placeOf(eventKey(event.source))}
            />
          )
        )}

        {workouts.map((workout) => {
          if (isLeftOut(`workout-${workout.id}`)) {
            return null;
          }
          const minutes = segmentMinutes(workout);
          return (
            <EventBlock
              clearSpans={clearSpansOf(`workout-${workout.id}`)}
              color={workoutColor}
              details={workoutDetails(workout.details)}
              end={workout.end}
              height={blockHeight(minutes, hourHeight)}
              hitSlop={slops.get(`workout-${workout.id}`)}
              hourHeight={hourHeight}
              key={workout.id}
              minHeight={frames.get(`workout-${workout.id}`)?.minHeight}
              minutes={minutes}
              onPress={() => onOpenWorkout(workout)}
              start={workout.start}
              title={workout.title || "Workout"}
              top={blockTop(workout, hourHeight)}
              {...placeOf(`workout-${workout.id}`)}
            />
          );
        })}

        {tasks.map((segment) => {
          const { end, start, task } = segment;
          if (isLeftOut(task.id)) {
            return null;
          }
          const minutes = segmentMinutes(segment);
          return (
            <TaskBlock
              clearSpans={clearSpansOf(task.id)}
              color={taskTagSwatch(task.tags)}
              description={task.description}
              details={taskDetails(task)}
              done={task.status === "done"}
              drag={dragOf(
                task.id,
                segment,
                (change, putBack) => onDragTask(segment, change, putBack),
                { task }
              )}
              end={end}
              height={blockHeight(minutes, hourHeight)}
              hitSlop={slops.get(task.id)}
              hourHeight={hourHeight}
              key={`${task.id}-${start.epochMilliseconds}-${end.epochMilliseconds}`}
              minHeight={frames.get(task.id)?.minHeight}
              minutes={minutes}
              onPress={() => onOpenTask(task)}
              onToggleDone={() => onToggleTask(task)}
              start={start}
              title={task.title}
              top={blockTop(segment, hourHeight)}
              {...placeOf(task.id)}
            />
          );
        })}

        {moreTiles.map((tile) => (
          <MoreBlocks
            count={tile.hidden.length}
            height={tile.height}
            key={tile.group}
            label={tile.label}
            left={areaWidth - MORE_TILE_PT}
            title={tile.title}
            top={tile.top}
            zIndex={tile.zIndex}
          >
            {tile.members.map((block) => {
              if (block.type === "google-event") {
                return (
                  <MoreEventRow
                    item={block.segment}
                    key={block.id}
                    onPress={() => onOpenEvent(block.segment.source)}
                  />
                );
              }
              const { end, start } = block.segment;
              return block.type === "task" ? (
                <MoreBlocksRow
                  color={taskTagSwatch(block.segment.task.tags)}
                  done={block.segment.task.status === "done"}
                  key={block.id}
                  onPress={() => onOpenTask(block.segment.task)}
                  time={formatTimeRange(start, end)}
                  title={block.segment.task.title}
                />
              ) : (
                <MoreBlocksRow
                  color={workoutColor}
                  key={block.id}
                  onPress={() => onOpenWorkout(block.segment)}
                  time={formatTimeRange(start, end)}
                  title={block.segment.title || "Workout"}
                />
              );
            })}
          </MoreBlocks>
        ))}
      </View>

      {isToday ? <CurrentTimeIndicator part="dot" timeZone={timeZone} /> : null}
    </Pressable>
  );
});
