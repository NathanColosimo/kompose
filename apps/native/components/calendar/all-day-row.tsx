import { taskTagSwatch } from "@kompose/api/routers/tag/colors";
import type { Task } from "@kompose/api/routers/task/contract";
import { eventReply } from "@kompose/google-cal/event-guests";
import { eventTitle } from "@kompose/google-cal/event-title";
import type { AllDayLayout } from "@kompose/state/all-day-bars";
import { MAX_ALL_DAY_LANES } from "@kompose/state/all-day-bars";
import { subtaskFactsAtom } from "@kompose/state/atoms/tasks";
import type {
  AllDayGoogleEvent,
  AllDayItem,
  AllDayTask,
  ByDay,
  GoogleEventSource,
} from "@kompose/state/day-items";
import { allDayKey, taskMinutes } from "@kompose/state/day-items";
import { calendarEventEditBlockReason } from "@kompose/state/google-event-editability";
import { useAtomValue } from "jotai";
import type { ComponentProps, ReactElement } from "react";
import { memo } from "react";
import { View } from "react-native";
import { GestureDetector } from "react-native-gesture-handler";
import Animated from "react-native-reanimated";
import type { Temporal } from "temporal-polyfill";
import { Text } from "@/components/ui/text";
import { formatLongDay } from "@/lib/time-format";
import { ALL_DAY_BAR_PT, ALL_DAY_MORE_PT, allDayBarTop } from "./all-day-bars";
import type { BlockChange } from "./block-drag";
import { EVENT_FROM_ROW_MINUTES } from "./block-drag";
import type { BlockMenuOf, BlockMenuSpec } from "./block-menu";
import {
  AllDayBlock,
  AllDayTaskBlock,
  CardMenu,
  MAX_CALENDAR_TEXT_SCALE,
  minDrawnMinutes,
  useCalendarTextScale,
  useCardMenu,
} from "./calendar-blocks";
import type { Carry } from "./carry";
import { carriedOverRowAtom, useCarryGesture } from "./carry";
import {
  createGutterPt,
  MoreEventRow,
  useGoogleEventColors,
} from "./day-column";
import type { DayPager } from "./day-strip";
import { DayStripRow } from "./day-strip";
import { MoreMenu, MoreTaskRow } from "./more-blocks";

const AllDayEventBar = memo(function AllDayEventBarInner({
  continuesAfter,
  continuesBefore,
  item,
  onOpen,
  width,
}: {
  continuesAfter: boolean;
  continuesBefore: boolean;
  item: AllDayGoogleEvent;
  onOpen: (source: GoogleEventSource) => void;
  width: number;
}) {
  const { background } = useGoogleEventColors(item.source);
  return (
    <AllDayBlock
      color={background}
      continuesAfter={continuesAfter}
      continuesBefore={continuesBefore}
      onPress={() => onOpen(item.source)}
      reply={eventReply(item.source.event)}
      title={eventTitle(item.source.event)}
      width={width}
    />
  );
});

/** How much of a bar shows while something carried is over the row. */
const BEHIND_HELD_OPACITY = 0.35;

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
  /** Something carried is over the row. */
  behindHeld: boolean;
  children: ReactElement;
  count: number;
  dayWidth: number;
  /** How many days it covers on its page. */
  days: number;
  drag:
    | {
        carry: Omit<Carry, "hours">;
        menu?: BlockMenuSpec;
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
  const menu = useCardMenu(drag?.menu);
  const { carried, pan } = useCarryGesture({
    carry: drag && { ...drag.carry, hours },
    onEnd: (change, putBack, rowDay) => {
      drag?.onEnd(change, putBack, rowDay);
      if (!change) {
        menu.open();
      }
    },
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
        <CardMenu menu={menu}>{children}</CardMenu>
      </Animated.View>
    </GestureDetector>
  );
}

function MoreAllDay({
  count,
  day,
  isShort,
  items,
  onOpen,
  onOpenTask,
  style,
}: {
  /** How many of the day's items have no bar. */
  count: number;
  day: Temporal.PlainDate;
  /** "+2" alone, in a week's narrow day. */
  isShort: boolean;
  items: AllDayItem[];
  onOpen: (source: GoogleEventSource) => void;
  onOpenTask: (task: Task) => void;
  style: ComponentProps<typeof MoreMenu>["style"];
}) {
  const hasTasks = items.some((item) => "task" in item);
  const noun = hasTasks ? "item" : "all-day event";
  return (
    <MoreMenu
      badge={
        <View className="h-full justify-center px-1">
          <Text
            className="text-muted-foreground text-[10px]"
            maxFontSizeMultiplier={MAX_CALENDAR_TEXT_SCALE}
          >
            {isShort ? `+${count}` : `+${count} more`}
          </Text>
        </View>
      }
      heading={formatLongDay(day)}
      hint={
        hasTasks
          ? "Lists all-day events and tasks without a time"
          : "Lists all-day events"
      }
      label={`${count} more ${noun}${count === 1 ? "" : "s"}`}
      style={style}
    >
      {items.map((item) =>
        "task" in item ? (
          <MoreTaskRow
            key={allDayKey(item)}
            onPress={() => onOpenTask(item.task)}
            task={item.task}
          />
        ) : (
          <MoreEventRow
            key={allDayKey(item)}
            onPress={() => onOpen(item.source)}
            source={item.source}
            time="All day"
            title={eventTitle(item.source.event)}
          />
        )
      )}
    </MoreMenu>
  );
}

export function AllDayRow({
  hourHeight,
  items,
  layout,
  menuOf,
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
  /** In the workspace, the menu of a bar that can be picked up. */
  menuOf?: BlockMenuOf;
  /** The bar's first day on its page, its key, and an event's source. */
  onBarHeld: (
    day: Temporal.PlainDate,
    id: string,
    event?: GoogleEventSource
  ) => void;
  onBarLetGo: (lifted: boolean) => void;
  /**
   * `item` is as of the day the finger took its bar by; `putBack` undraws
   * a change that isn't saved.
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
  onOpenTask: (task: Task) => void;
  onToggleTask: (task: Task) => void;
  pager: Pick<DayPager, "count" | "days" | "dayWidth" | "stripStyle">;
}) {
  const scale = useCalendarTextScale();
  const isOverRow = useAtomValue(carriedOverRowAtom);
  const subtaskFacts = useAtomValue(subtaskFactsAtom);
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
        const width = bar.days * dayWidth - left - right;
        const { item } = bar;
        // An event's own date is its first day, which can be a page back.
        const firstDay =
          days.find((day) => day.slot === bar.slot)?.date ?? item.date;
        const id = allDayKey(item);
        const what =
          "task" in item ? { task: item.task } : { source: item.source };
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
          const date = firstDay.add({ days: rowDay });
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
                      from: { day: firstDay, length: minutes },
                      id,
                      what,
                    },
                    menu: menuOf?.(what),
                    minutes,
                    onEnd,
                    onHold: () =>
                      onBarHeld(
                        firstDay,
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
            // keep the drag's shift. Not by slot: a jump changes that, and
            // would take a held bar from under the finger.
            key={`${id}-${firstDay}-${"task" in item ? item.task.startDate : item.source.event.start.date}`}
            style={{
              height: ALL_DAY_BAR_PT * scale,
              left: bar.slot * dayWidth + left,
              top: allDayBarTop(bar.lane, scale),
              width,
            }}
          >
            {"task" in item ? (
              <AllDayTaskBlock
                color={taskTagSwatch(item.task.tags)}
                done={item.task.status === "done"}
                onPress={() => onOpenTask(item.task)}
                onToggleDone={() => onToggleTask(item.task)}
                subtasks={subtaskFacts.get(item.task.id)}
                title={item.task.title}
                width={width}
              />
            ) : (
              <AllDayEventBar
                continuesAfter={bar.continuesAfter}
                continuesBefore={bar.continuesBefore}
                item={item}
                onOpen={onOpen}
                width={width}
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
            <MoreAllDay
              count={layout.hidden[day.slot] ?? 0}
              day={day.date}
              isShort={count === 7}
              items={items.get(day.key) ?? []}
              onOpen={onOpen}
              onOpenTask={onOpenTask}
              style={{
                height: ALL_DAY_MORE_PT * scale,
                left: inset.left,
                top: allDayBarTop(MAX_ALL_DAY_LANES, scale),
                // The day's width, less its border and the bars' edges.
                width: dayWidth - 1 - inset.left - inset.right,
              }}
            />
          ) : null}
        </View>
      )}
    </DayStripRow>
  );
}
