import type { Task } from "@kompose/api/routers/task/contract";
import { eventReply } from "@kompose/google-cal/event-guests";
import { eventTitle } from "@kompose/google-cal/event-title";
import type { AgendaRow } from "@kompose/state/agenda-rows";
import {
  AGENDA_PAGE_DAYS,
  agendaRows,
  itemKey,
} from "@kompose/state/agenda-rows";
import {
  monthWindows,
  nowZonedDateTimeAtom,
  todayPlainDateAtom,
} from "@kompose/state/atoms/current-date";
import { subtaskFactsAtomFamily } from "@kompose/state/atoms/tasks";
import type {
  DayItem,
  GoogleEventSource,
  ItemsByDay,
  PositionedWorkout,
  TaskSegment,
} from "@kompose/state/day-items";
import { useTasksQuery } from "@kompose/state/hooks/use-tasks";
import { blockDetail } from "@kompose/state/task-blocks";
import {
  formatDayLabel,
  formatDue,
  formatLongDay,
} from "@kompose/state/temporal-utils";
import { useAtomValue } from "jotai";
import type { LucideIcon } from "lucide-react-native";
import type { ComponentProps, ReactElement, ReactNode } from "react";
import {
  cloneElement,
  createContext,
  startTransition,
  use,
  useCallback,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useState,
} from "react";
import type {
  FlatListProps,
  LayoutChangeEvent,
  RefreshControlProps,
} from "react-native";
import {
  ActivityIndicator,
  FlatList,
  PanResponder,
  Pressable,
  StyleSheet,
  View,
} from "react-native";
import type { AnimatedRef, SharedValue } from "react-native-reanimated";
import Animated, {
  useAnimatedStyle,
  useScrollOffset,
  useSharedValue,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Temporal } from "temporal-polyfill";
import { TabTitle } from "@/components/tab-title";
import { taskStepDetail, WorkedButton } from "@/components/tasks/task-row";
import { BottomFade } from "@/components/ui/bottom-fade";
import { Checkbox } from "@/components/ui/checkbox";
import { Icon } from "@/components/ui/icon";
import { MatchText } from "@/components/ui/match-text";
import { Text } from "@/components/ui/text";
import { useHeldPress } from "@/hooks/use-held-press";
import { useColorScheme } from "@/lib/color-scheme-context";
import { useWorkspaceRole } from "@/lib/layout";
import { formatPlainTime, formatShortDate } from "@/lib/time-format";
import type { BlockDetail } from "./calendar-blocks";
import {
  describeBlock,
  eventDetails,
  useEventSurface,
  useTaskMarkColor,
} from "./calendar-blocks";
import {
  BLOCK_STATE_ICONS,
  useGoogleEventColors,
  WORKOUT_COLOR,
  workoutDetails,
} from "./day-column";
import { visibleMonthsTitle } from "./visible-months";

/**
 * Room for "10:00 AM" at the largest text size the time takes. A longer one
 * ("10:00 p.m.") moves its row's title over.
 */
const TIME_WIDTH_PT = 68;
const MAX_TIME_TEXT_SCALE = 1.2;
/** The colour bar's column, as wide as a task's done circle. */
const MARK_WIDTH_PT = 26;
const ROW_MARGIN_PT = 16;
const ROW_GAP_PT = 10;

/** A fact under a row's title. */
interface RowDetail {
  danger?: boolean;
  icon?: LucideIcon;
  label: string;
  /** Makes "Worked 1h?" a button. */
  onWorked?: () => void;
  /** What VoiceOver says for it, where `label` is too terse ("2/5"). */
  spoken?: string;
}

export function useAgendaDays(start: Temporal.PlainDate, timeZone: string) {
  const from = start.toString();
  const fresh = { earlier: 0, from, later: AGENDA_PAGE_DAYS };
  const [loaded, setLoaded] = useState(fresh);
  const days = loaded.from === from ? loaded : fresh;
  const firstMonth = start
    .subtract({ days: days.earlier })
    .toPlainYearMonth()
    .toString();
  // Read a page ahead, so the days added to the list come with their events.
  const lastMonth = start
    .add({ days: days.later + AGENDA_PAGE_DAYS - 1 })
    .toPlainYearMonth()
    .toString();
  // The same list while the days stay within the same months, so the
  // events aren't read again for each 30 days.
  const windows = useMemo(
    () =>
      monthWindows(
        Temporal.PlainYearMonth.from(firstMonth).toPlainDate({ day: 1 }),
        Temporal.PlainYearMonth.from(lastMonth).toPlainDate({ day: 1 }),
        timeZone
      ),
    [firstMonth, lastMonth, timeZone]
  );
  return {
    earlier: days.earlier,
    later: days.later,
    loadEarlier: () =>
      setLoaded({ ...days, earlier: days.earlier + AGENDA_PAGE_DAYS }),
    // In a transition, so the months are read by the render that adds the days.
    loadLater: () =>
      startTransition(() =>
        setLoaded({ ...days, later: days.later + AGENDA_PAGE_DAYS })
      ),
    startOver: () => setLoaded(fresh),
    windows,
  };
}

export function DayHeadingDate({ day }: { day: Temporal.PlainDate }) {
  return (
    <Text className="text-muted-foreground text-[13px]">
      {day.toLocaleString(undefined, {
        day: "numeric",
        month: "short",
        weekday: "short",
      })}
    </Text>
  );
}

/** With `last`, the heading of a run of days with nothing on them. */
export function DayHeading({
  day,
  isEmpty,
  last = day,
  today,
}: {
  day: Temporal.PlainDate;
  isEmpty: boolean;
  last?: Temporal.PlainDate;
  today: Temporal.PlainDate;
}) {
  const daysAway = today.until(day).days;
  const isRun = !last.equals(day);
  const isNamed = !isRun && Math.abs(daysAway) <= 1;
  return (
    <View
      accessibilityLabel={[
        isNamed ? formatDayLabel(day, today) : null,
        isRun
          ? `${formatLongDay(day)} to ${formatLongDay(last)}`
          : formatLongDay(day),
        isEmpty ? "nothing planned" : null,
      ]
        .filter(Boolean)
        .join(", ")}
      accessibilityRole="header"
      accessible
      // The line marks the edge when an Agenda heading sticks above its items.
      className="border-border bg-background flex-row flex-wrap items-baseline gap-1.5 px-4 pt-4 pb-1.5"
      style={{ borderBottomWidth: isEmpty ? 0 : StyleSheet.hairlineWidth }}
    >
      <Text
        className={`font-sans-medium text-[15px] ${daysAway === 0 ? "text-foreground" : "text-muted-foreground"}`}
      >
        {isRun
          ? `${formatShortDate(day)} – ${last.toLocaleString(undefined, {
              day: "numeric",
              month: "short",
              year: last.year === today.year ? undefined : "numeric",
            })}`
          : formatDayLabel(day, today)}
      </Text>
      {isNamed ? <DayHeadingDate day={day} /> : null}
      {isEmpty ? (
        <Text className="text-muted-foreground ml-auto text-[13px]">
          Nothing planned
        </Text>
      ) : null}
    </View>
  );
}

/**
 * Ends the press of a finger that moves sideways. React Native ends it only
 * once the finger is off the row, which is as wide as the screen.
 */
const { panHandlers: SWIPE_IS_NO_PRESS } = PanResponder.create({
  onMoveShouldSetPanResponderCapture: (_, { dx }) => Math.abs(dx) > 10,
});

function ItemRow({
  accessibilityLabel,
  color,
  details,
  mark,
  onPress,
  search = "",
  start,
  struck = false,
  title,
}: {
  accessibilityLabel: string;
  /** The bar's colour; none for a row with a `mark`. */
  color?: string;
  details: RowDetail[];
  mark?: ReactNode;
  onPress: () => void;
  /** The search the row was found by, whose words are tinted in it. */
  search?: string;
  start?: Temporal.ZonedDateTime;
  struck?: boolean;
  title: string;
}) {
  const surface = useEventSurface(color);
  const held = useHeldPress();
  const onWorked = details.find((detail) => detail.onWorked)?.onWorked;
  return (
    <View className="bg-background" {...SWIPE_IS_NO_PRESS}>
      <Pressable
        accessibilityActions={
          onWorked && [{ label: "Mark worked", name: "worked" }]
        }
        accessibilityLabel={accessibilityLabel}
        accessibilityRole="button"
        className={`flex-row py-2 ${held.isHeld ? "opacity-60" : "active:opacity-60"}`}
        onAccessibilityAction={onWorked}
        onPress={() => {
          held.hold();
          onPress();
        }}
        style={{ gap: ROW_GAP_PT, paddingHorizontal: ROW_MARGIN_PT }}
      >
        <View className="items-center" style={{ width: MARK_WIDTH_PT }}>
          {mark ? null : (
            <View
              className="w-1 flex-1 rounded-full"
              style={{ backgroundColor: surface.bar }}
            />
          )}
        </View>
        {start ? (
          <Text
            className="text-muted-foreground text-[13px] leading-[22px]"
            maxFontSizeMultiplier={MAX_TIME_TEXT_SCALE}
            numberOfLines={1}
            style={{ minWidth: TIME_WIDTH_PT }}
          >
            {formatPlainTime(start.toPlainTime())}
          </Text>
        ) : null}
        <View className="min-w-0 flex-1">
          <Text
            className={`text-[17px] leading-[22px] ${struck ? "text-muted-foreground line-through" : ""}`}
            numberOfLines={2}
          >
            <MatchText search={search} text={title} />
          </Text>
          {details.length > 0 ? (
            <View className="flex-row flex-wrap items-center gap-x-3 gap-y-0.5">
              {details.map((detail) => {
                const tint = detail.danger
                  ? "text-destructive"
                  : "text-muted-foreground";
                return detail.onWorked ? (
                  <WorkedButton
                    key={detail.label}
                    label={detail.label}
                    onPress={detail.onWorked}
                  />
                ) : (
                  <View
                    className="max-w-full flex-row items-center gap-1"
                    key={detail.label}
                  >
                    {detail.icon ? (
                      <Icon as={detail.icon} className={tint} size={13} />
                    ) : null}
                    <Text
                      className={`shrink text-[13px] leading-5 ${tint}`}
                      numberOfLines={1}
                    >
                      <MatchText search={search} text={detail.label} />
                    </Text>
                  </View>
                );
              })}
            </View>
          ) : null}
        </View>
      </Pressable>
      {mark}
    </View>
  );
}

export function EventRow({
  details: found,
  onOpen,
  row,
  search,
}: {
  /** In place of the event's usual details: what a search found it by. */
  details?: BlockDetail[];
  onOpen: (source: GoogleEventSource) => void;
  row: Extract<DayItem, { type: "allDay" | "event" }>;
  search?: string;
}) {
  const { source } = row.item;
  const { background } = useGoogleEventColors(source);
  const title = eventTitle(source.event);
  const details = found ?? eventDetails(source.event);
  return (
    <ItemRow
      accessibilityLabel={
        row.type === "event"
          ? describeBlock(title, row.item.start, row.item.end, details)
          : [title, "all day", ...details.map((detail) => detail.label)].join(
              ", "
            )
      }
      color={background}
      details={details}
      onPress={() => onOpen(source)}
      search={search}
      start={row.type === "event" ? row.item.segmentStart : undefined}
      struck={eventReply(source.event) === "declined"}
      title={title}
    />
  );
}

export function TaskRow({
  onOpenTask,
  onToggleTask,
  task,
  times,
}: {
  onOpenTask: (task: Task) => void;
  onToggleTask: (task: Task, block: TaskSegment["block"]) => void;
  task: Task;
  times: TaskSegment | null;
}) {
  const today = useAtomValue(todayPlainDateAtom);
  const now = useAtomValue(nowZonedDateTimeAtom);
  const subtasks = useAtomValue(subtaskFactsAtomFamily(task.id));
  const isDone = task.status === "done";
  const color = useTaskMarkColor(task);
  const block = times?.block ?? null;
  const info = blockDetail(block, now, BLOCK_STATE_ICONS);
  const details: RowDetail[] = info.details;
  if (info.unmarked && details[0]) {
    details[0].onWorked = () => onToggleTask(task, block);
  }
  if (task.dueDate) {
    details.push({
      danger: !isDone && Temporal.PlainDate.compare(task.dueDate, today) < 0,
      label: formatDue(task.dueDate, today),
    });
  }
  const steps = taskStepDetail(task, subtasks);
  if (steps) {
    details.push(steps);
  }
  return (
    <ItemRow
      accessibilityLabel={
        times
          ? `${describeBlock(task.title, times.start, times.end, details)}${block && isDone ? ", done" : ""}`
          : [
              task.title,
              task.startDate ? "task, no time set" : null,
              ...details.map(({ label, spoken }) => spoken ?? label),
            ]
              .filter(Boolean)
              .join(", ")
      }
      details={details}
      // Over the row, not inside it, so the row and the circle are
      // each one thing to VoiceOver.
      mark={
        <Checkbox
          accessibilityLabel={`${block ? "Worked" : "Done"}: ${task.title}`}
          // Finishing a parent with open subtasks asks first.
          asks={
            !(block || isDone) &&
            subtasks !== undefined &&
            subtasks.done < subtasks.total
          }
          checked={block ? block.done : isDone}
          color={color}
          // 26 by 34pt. The slop makes the target 44pt.
          hitSlop={{ bottom: 5, left: 9, right: 9, top: 5 }}
          onCheckedChange={() => onToggleTask(task, block)}
          style={{
            left: ROW_MARGIN_PT,
            position: "absolute",
            top: 2,
          }}
        />
      }
      onPress={() => onOpenTask(task)}
      start={times?.segmentStart}
      struck={isDone}
      title={task.title}
    />
  );
}

export function DayItemRow({
  onOpenEvent,
  onOpenTask,
  onOpenWorkout,
  onToggleTask,
  row,
}: {
  onOpenEvent: (source: GoogleEventSource) => void;
  onOpenTask: (task: Task) => void;
  onOpenWorkout: (workout: PositionedWorkout) => void;
  onToggleTask: (task: Task, block: TaskSegment["block"]) => void;
  row: DayItem;
}) {
  const { isDarkColorScheme } = useColorScheme();
  if (row.type === "task" || row.type === "allDayTask") {
    return (
      <TaskRow
        onOpenTask={onOpenTask}
        onToggleTask={onToggleTask}
        task={row.item.task}
        times={row.type === "task" ? row.item : null}
      />
    );
  }
  if (row.type === "workout") {
    const details = workoutDetails(row.item.details);
    const title = row.item.title || "Workout";
    return (
      <ItemRow
        accessibilityLabel={describeBlock(
          title,
          row.item.start,
          row.item.end,
          details
        )}
        color={isDarkColorScheme ? WORKOUT_COLOR.dark : WORKOUT_COLOR.light}
        details={details}
        onPress={() => onOpenWorkout(row.item)}
        start={row.item.segmentStart}
        title={title}
      />
    );
  }
  return <EventRow onOpen={onOpenEvent} row={row} />;
}

const AgendaScrollContext = createContext<SharedValue<number> | null>(null);

/**
 * In place of React Native's own sticky header, which can leave a heading
 * drawn where it was before rows were added above it, until the next scroll.
 */
function StickyHeading({
  children,
  nextHeaderLayoutY,
  onLayout,
  ref,
}: ComponentProps<
  NonNullable<FlatListProps<AgendaRow>["StickyHeaderComponent"]>
>) {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- typed as any node, but the list puts its own cell here, one per heading
  const cell = children as ReactElement<{
    cellKey: string;
    index: number;
    onCellLayout?: (
      event: LayoutChangeEvent,
      cellKey: string,
      index: number
    ) => void;
  }>;
  const scrollOffset = use(AgendaScrollContext);
  const top = useSharedValue(0);
  const height = useSharedValue(0);
  const nextTop = useSharedValue(nextHeaderLayoutY ?? null);
  useImperativeHandle(ref, () => ({
    setNextHeaderY: (y: number) => nextTop.set(y),
  }));
  const style = useAnimatedStyle(() => {
    const next = nextTop.get();
    const scrolledPast = (scrollOffset?.get() ?? 0) - top.get();
    // No further than where the next heading's top meets its bottom.
    const room = next === null ? scrolledPast : next - height.get() - top.get();
    return {
      transform: [{ translateY: Math.max(Math.min(scrolledPast, room), 0) }],
    };
  });
  return (
    <Animated.View
      className="z-10"
      onLayout={(event) => {
        top.set(event.nativeEvent.layout.y);
        height.set(event.nativeEvent.layout.height);
        onLayout(event);
        // In place of the cell, which would report its place in this view: 0
        // for every heading. The list was then too tall by thousands of points
        // for a moment, and a fast flick past its real end froze the app.
        cell.props.onCellLayout?.(event, cell.props.cellKey, cell.props.index);
      }}
      style={style}
    >
      {/* oxlint-disable-next-line react/no-clone-element -- The list made the cell */}
      {cloneElement(cell, { onCellLayout: undefined })}
    </Animated.View>
  );
}

interface AgendaProps {
  /** How many days before `start` are listed. */
  earlier: number;
  /** Something couldn't load, so a day with nothing on it may not be free. */
  hasFailed: boolean;
  /** Events of the days listed, or of the 30 after them, are on their way. */
  isLoading: boolean;
  items: ItemsByDay;
  /** How many days from `start` on are listed. */
  later: number;
  listRef: AnimatedRef<FlatList>;
  onLoadLater: () => void;
  onOpenEvent: (source: GoogleEventSource) => void;
  onOpenTask: (task: Task) => void;
  onOpenWorkout: (workout: PositionedWorkout) => void;
  onShownDays: (first: Temporal.PlainDate, last: Temporal.PlainDate) => void;
  onToggleTask: (task: Task, block: TaskSegment["block"]) => void;
  refreshControl: ReactElement<RefreshControlProps>;
  start: Temporal.PlainDate;
  today: Temporal.PlainDate;
}

/**
 * Another `start` shows its days in this same list: pull-to-refresh stops
 * firing on a list that takes another's place (React Native 0.88).
 */
export function Agenda({
  earlier,
  hasFailed,
  isLoading,
  items,
  later,
  listRef,
  onLoadLater,
  onOpenEvent,
  onOpenTask,
  onOpenWorkout,
  onShownDays,
  onToggleTask,
  refreshControl,
  start,
  today,
}: AgendaProps) {
  const { bottom: bottomInset } = useSafeAreaInsets();
  const rows = useMemo(
    () => agendaRows({ earlier, items, later, start, today }),
    [earlier, items, later, start, today]
  );
  const headings = useMemo(
    () =>
      rows.flatMap((row, index) =>
        row.type === "day" && !row.isEmpty ? [index] : []
      ),
    [rows]
  );
  // The month of the first row on screen (YYYY-MM).
  const [topMonth, setTopMonth] = useState(() =>
    start.toPlainYearMonth().toString()
  );
  const followTop = useCallback(
    ({ viewableItems }: { viewableItems: { item: AgendaRow }[] }) => {
      const top = viewableItems[0]?.item;
      const bottom = viewableItems.at(-1)?.item;
      if (top && bottom) {
        setTopMonth(top.day.toPlainYearMonth().toString());
        onShownDays(top.day, bottom.type === "gap" ? bottom.last : bottom.day);
      }
    },
    [onShownDays]
  );

  // In a layout effect, so no frame shows the new rows anywhere else.
  const topDay = earlier === 0 ? start.toString() : null;
  useLayoutEffect(() => {
    if (topDay) {
      listRef.current?.scrollToOffset({ animated: false, offset: 0 });
    }
  }, [listRef, topDay]);

  const scrollOffset = useScrollOffset(listRef);
  // The workspace's bar has the calendar's sidebar button and Today in the
  // title's place (`SidebarToggle`). A bar shows one set of left items, the
  // one set last, so a resize that set the title again replaced them.
  const hasTitle = useWorkspaceRole() !== "main";
  // Until the tasks are in, a day without rows isn't known to be free.
  const { isPending } = useTasksQuery();

  const renderRow = ({ item: row }: { item: AgendaRow }) => {
    if (row.type === "day") {
      return (
        <DayHeading
          day={row.day}
          isEmpty={row.isEmpty && !(hasFailed || isPending)}
          today={today}
        />
      );
    }
    if (row.type === "gap") {
      return (
        <DayHeading
          day={row.day}
          isEmpty={!(hasFailed || isPending)}
          last={row.last}
          today={today}
        />
      );
    }
    return (
      <DayItemRow
        key={itemKey(row)}
        onOpenEvent={onOpenEvent}
        onOpenTask={onOpenTask}
        onOpenWorkout={onOpenWorkout}
        onToggleTask={onToggleTask}
        row={row}
      />
    );
  };

  return (
    <AgendaScrollContext value={scrollOffset}>
      {hasTitle ? (
        <TabTitle>
          {visibleMonthsTitle(
            Temporal.PlainYearMonth.from(topMonth).toPlainDate({ day: 1 }),
            1
          )}
        </TabTitle>
      ) : null}
      <FlatList
        contentContainerStyle={{ paddingBottom: 24 }}
        contentInsetAdjustmentBehavior="automatic"
        data={rows}
        keyboardShouldPersistTaps="handled"
        keyExtractor={(row) => row.key}
        // The end is reached once for each height the list has, and days
        // with nothing on them add none: this lists the days after them.
        ListFooterComponent={
          isLoading ? (
            <ActivityIndicator
              accessibilityLabel="Loading later days"
              className="py-4"
            />
          ) : (
            <Pressable
              accessibilityRole="button"
              className="items-center py-4 active:opacity-60"
              onPress={onLoadLater}
            >
              <Text className="text-muted-foreground text-[15px]">
                Show later days
              </Text>
            </Pressable>
          )
        }
        maintainVisibleContentPosition={{ minIndexForVisible: 0 }}
        // Days listed without their events were scrolled past by the month,
        // and as they filled up the list was thrown back.
        onEndReached={isLoading || hasFailed ? undefined : onLoadLater}
        onEndReachedThreshold={1}
        onViewableItemsChanged={followTop}
        ref={listRef}
        refreshControl={refreshControl}
        renderItem={renderRow}
        StickyHeaderComponent={StickyHeading}
        stickyHeaderIndices={headings}
      />
      {/* The tab bar is as tall as the bottom inset. */}
      <BottomFade solid={bottomInset} />
    </AgendaScrollContext>
  );
}
