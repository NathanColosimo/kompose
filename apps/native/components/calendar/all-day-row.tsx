import { MenuView } from "@expo/ui/community/menu";
import type { TaskSelectDecoded } from "@kompose/api/routers/task/contract";
import { calendarEventEditBlockReason } from "@kompose/state/google-event-editability";
import { eventReply } from "@kompose/state/google-event-guests";
import { taskTagSwatch } from "@kompose/state/tag-colors";
import { useAtomValue } from "jotai";
import type { ReactNode } from "react";
import { memo } from "react";
import { View } from "react-native";
import { GestureDetector } from "react-native-gesture-handler";
import Animated from "react-native-reanimated";
import type { Temporal } from "temporal-polyfill";
import { Text } from "@/components/ui/text";
import type { AllDayLayout } from "./all-day-bars";
import {
  ALL_DAY_BAR_PT,
  ALL_DAY_MORE_PT,
  allDayBarTop,
  MAX_ALL_DAY_LANES,
} from "./all-day-bars";
import type { BlockChange } from "./block-drag";
import { EVENT_FROM_ROW_MINUTES } from "./block-drag";
import {
  AllDayBlock,
  AllDayTaskBlock,
  MAX_CALENDAR_TEXT_SCALE,
  minDrawnMinutes,
  useCalendarTextScale,
} from "./calendar-blocks";
import type { Carry } from "./carry";
import { carriedOverRowAtom, useCarryGesture } from "./carry";
import { createGutterPt, useGoogleEventColors } from "./day-column";
import type {
  AllDayGoogleEvent,
  AllDayItem,
  AllDayTask,
  ByDay,
  GoogleEventSource,
} from "./day-items";
import { allDayKey, taskMinutes } from "./day-items";
import type { DayPager } from "./day-strip";
import { DayStripRow } from "./day-strip";

/** An all-day event's bar on a page, coloured like its timed events. */
const AllDayEventBar = memo(function AllDayEventBarInner({
  continuesAfter,
  continuesBefore,
  item,
  onOpen,
}: {
  continuesAfter: boolean;
  continuesBefore: boolean;
  item: AllDayGoogleEvent;
  onOpen: (source: GoogleEventSource) => void;
}) {
  const { background } = useGoogleEventColors(item.source);
  return (
    <AllDayBlock
      color={background}
      continuesAfter={continuesAfter}
      continuesBefore={continuesBefore}
      onPress={() => onOpen(item.source)}
      reply={eventReply(item.source.event)}
      title={item.source.event.summary || "(No title)"}
    />
  );
});

/** How much of a bar shows while something carried is over the row. */
const BEHIND_HELD_OPACITY = 0.35;

/**
 * An all-day bar's place in the row. A hold picks the bar up and a drag
 * carries it (`useCarryGesture`): along the row by whole days, or down into
 * the hours, where it is a block of `minutes`. Without `drag` it stays put.
 */
function BarPlace({
  behindHeld,
  children,
  count,
  dayWidth,
  days,
  drag,
  hidden,
  hourHeight,
  inset,
  style,
}: {
  /**
   * Something carried is over the row. This bar fades back: the carried
   * bar is drawn over the row's lanes, and at full strength the end of a
   * longer bar under it read as part of it.
   */
  behindHeld: boolean;
  children: ReactNode;
  count: number;
  dayWidth: number;
  /** How many days it covers on its page. */
  days: number;
  drag:
    | {
        carry: Omit<Carry, "hours">;
        /** Its length in the hours. */
        minutes: number;
        onEnd: (
          change: BlockChange | null,
          putBack: () => void,
          rowDay: number
        ) => void;
        onHold: () => void;
      }
    | undefined;
  /** Off screen, on a page drawn ahead: VoiceOver skips it. */
  hidden: boolean;
  hourHeight: number;
  /** How far in from its first day's left edge it starts. */
  inset: number;
  style: { height: number; left: number; top: number; width: number };
}) {
  // Its size in the hours, as a block of its own day.
  const minutes = drag?.minutes ?? 0;
  const hours = {
    height:
      (Math.max(minutes, minDrawnMinutes(hourHeight)) / 60) * hourHeight - 1,
    width: dayWidth - 1 - createGutterPt(count),
  };
  const { carried, pan } = useCarryGesture({
    carry: drag && { ...drag.carry, hours },
    onEnd: (change, putBack, rowDay) => drag?.onEnd(change, putBack, rowDay),
    onHold: () => drag?.onHold(),
    take: (event) => {
      "worklet";
      // A bar over several days is carried by the day the finger is on.
      const rowDay = Math.min(
        Math.max(Math.floor((event.x + inset) / dayWidth), 0),
        days - 1
      );
      return {
        block: {
          endMinutes: minutes,
          fromRow: true,
          height: hours.height,
          hours: { ...hours, left: 0 },
          minHeight: 0,
          row: { ...style, left: inset },
          rowDay,
          startMinutes: 0,
        },
        dayLeft: event.absoluteX - event.x - inset + rowDay * dayWidth,
      };
    },
  });
  // The carry layer draws it while it is carried.
  let opacity = behindHeld ? BEHIND_HELD_OPACITY : 1;
  if (carried) {
    opacity = 0;
  }
  return (
    <GestureDetector gesture={pan}>
      <Animated.View
        accessibilityElementsHidden={hidden}
        style={[
          style,
          {
            position: "absolute",
            opacity,
            // Out at once when the layer takes it.
            transitionDuration: carried ? 0 : 120,
            transitionProperty: "opacity",
          },
        ]}
      >
        {children}
      </Animated.View>
    </GestureDetector>
  );
}

/** An all-day item's title, as its bar and the "+N more" menu show it. */
function itemTitle(item: AllDayItem): string {
  return "task" in item
    ? item.task.title
    : item.source.event.summary || "(No title)";
}

/**
 * "+N more" under a day's bars, which opens a native menu of every all-day
 * event and task that day; picking one opens it.
 */
function MoreAllDay({
  count,
  date,
  items,
  onOpen,
  onOpenTask,
}: {
  /** How many of the day's items have no bar. */
  count: number;
  date: Temporal.PlainDate;
  items: AllDayItem[];
  onOpen: (source: GoogleEventSource) => void;
  onOpenTask: (task: TaskSelectDecoded) => void;
}) {
  const noun = items.some((item) => "task" in item) ? "item" : "event";
  return (
    <MenuView
      actions={items.map((item) => ({
        id: allDayKey(item),
        title: itemTitle(item),
      }))}
      onPressAction={({ nativeEvent }) => {
        const picked = items.find(
          (item) => allDayKey(item) === nativeEvent.event
        );
        if (picked) {
          if ("task" in picked) {
            onOpenTask(picked.task);
          } else {
            onOpen(picked.source);
          }
        }
      }}
      // The menu's host has no size of its own.
      style={{ height: "100%" }}
      title={date.toLocaleString(undefined, {
        day: "numeric",
        month: "long",
        weekday: "long",
      })}
    >
      <View
        accessibilityHint={`Lists every all-day ${noun} this day`}
        accessibilityLabel={`${count} more all-day ${count === 1 ? noun : `${noun}s`}`}
        accessibilityRole="button"
        accessible
        className="h-full justify-center rounded px-1"
      >
        <Text
          className="text-muted-foreground text-[10px]"
          maxFontSizeMultiplier={MAX_CALENDAR_TEXT_SCALE}
        >
          +{count} more
        </Text>
      </View>
    </MenuView>
  );
}

/**
 * The all-day row's part of the day strip: the all-day events, and the
 * tasks with a day and no time. An event is one bar across the days it
 * covers on a page (`allDayLayout`), in the first rows; a day with more
 * items than rows has "+N more" under them. A bar of a task, or of an
 * event that can be edited, can be held and carried to other days or into
 * the hours.
 */
export function AllDayRow({
  hourHeight,
  items,
  layout,
  onBarHeld,
  onBarLetGo,
  onDragEvent,
  onDragTask,
  onOpen,
  onOpenTask,
  onToggleTask,
  pager,
}: {
  hourHeight: number;
  items: ByDay<AllDayItem>;
  layout: AllDayLayout;
  /**
   * A finger picked up a bar: its first day there, its key, and an
   * event's source.
   */
  onBarHeld: (
    day: Temporal.PlainDate,
    id: string,
    event?: GoogleEventSource
  ) => void;
  onBarLetGo: (lifted: boolean) => void;
  /**
   * Saves a carried event or task, `item` as of the day the finger took
   * its bar by; `putBack` undraws a change that isn't saved.
   */
  onDragEvent: (
    item: AllDayGoogleEvent,
    change: BlockChange,
    putBack: () => void
  ) => void;
  onDragTask: (
    item: AllDayTask,
    change: BlockChange,
    putBack: () => void
  ) => void;
  onOpen: (source: GoogleEventSource) => void;
  onOpenTask: (task: TaskSelectDecoded) => void;
  onToggleTask: (task: TaskSelectDecoded) => void;
  pager: Pick<DayPager, "count" | "days" | "dayWidth" | "stripStyle">;
}) {
  const scale = useCalendarTextScale();
  const isOverRow = useAtomValue(carriedOverRowAtom);
  const { count, days, dayWidth } = pager;
  const inView = new Set(
    days.filter((day) => day.inView).map((day) => day.slot)
  );
  // Same edges as the timed cards below, inside their 1pt ring.
  const inset = { left: 1, right: createGutterPt(count) + 2 };
  return (
    <DayStripRow
      over={layout.bars.map((bar) => {
        if (bar.lane >= MAX_ALL_DAY_LANES) {
          return null;
        }
        // A bar that goes on past its page runs to the page's edge.
        const left = bar.continuesBefore ? 0 : inset.left;
        const right = bar.continuesAfter ? 0 : inset.right;
        const { item } = bar;
        const id = allDayKey(item);
        const canMove =
          "task" in item ||
          calendarEventEditBlockReason(
            item.source.event,
            item.source.accessRole
          ) === null;
        const minutes =
          "task" in item ? taskMinutes(item.task) : EVENT_FROM_ROW_MINUTES;
        const onEnd = (
          change: BlockChange | null,
          putBack: () => void,
          rowDay: number
        ) => {
          onBarLetGo(false);
          if (!change) {
            return;
          }
          // As of the day the finger took it by, which a time is given on.
          const date = item.date.add({ days: rowDay });
          if ("task" in item) {
            onDragTask({ ...item, date }, change, putBack);
          } else {
            onDragEvent({ ...item, date }, change, putBack);
          }
        };
        return (
          <BarPlace
            behindHeld={isOverRow}
            count={count}
            days={bar.days}
            dayWidth={dayWidth}
            drag={
              canMove
                ? {
                    carry: {
                      from: { day: item.date, length: minutes },
                      id,
                      what:
                        "task" in item
                          ? { task: item.task }
                          : { source: item.source },
                    },
                    minutes,
                    onEnd,
                    onHold: () =>
                      onBarHeld(
                        item.date,
                        id,
                        "source" in item ? item.source : undefined
                      ),
                  }
                : undefined
            }
            hidden={!inView.has(bar.slot)}
            hourHeight={hourHeight}
            inset={left}
            // A new place once its days are saved, so a dropped bar doesn't
            // keep the drag's shift.
            key={`${id}-${bar.slot}-${"task" in item ? item.task.startDate : item.source.event.start.date}`}
            style={{
              height: ALL_DAY_BAR_PT * scale,
              left: bar.slot * dayWidth + left,
              top: allDayBarTop(bar.lane, scale),
              width: bar.days * dayWidth - left - right,
            }}
          >
            {"task" in item ? (
              <AllDayTaskBlock
                color={taskTagSwatch(item.task.tags)}
                done={item.task.status === "done"}
                onPress={() => onOpenTask(item.task)}
                onToggleDone={() => onToggleTask(item.task)}
                title={item.task.title}
              />
            ) : (
              <AllDayEventBar
                continuesAfter={bar.continuesAfter}
                continuesBefore={bar.continuesBefore}
                item={item}
                onOpen={onOpen}
              />
            )}
          </BarPlace>
        );
      })}
      pager={pager}
    >
      {(day) => (
        <View className="border-border h-full border-r">
          {layout.hidden[day.slot] ? (
            <View
              style={{
                height: ALL_DAY_MORE_PT * scale,
                left: inset.left,
                position: "absolute",
                right: inset.right,
                top: allDayBarTop(MAX_ALL_DAY_LANES, scale),
              }}
            >
              <MoreAllDay
                count={layout.hidden[day.slot] ?? 0}
                date={day.date}
                items={items.get(day.key) ?? []}
                onOpen={onOpen}
                onOpenTask={onOpenTask}
              />
            </View>
          ) : null}
        </View>
      )}
    </DayStripRow>
  );
}
