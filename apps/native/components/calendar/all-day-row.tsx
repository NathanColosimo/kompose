import { MenuView } from "@expo/ui/community/menu";
import { calendarEventEditBlockReason } from "@kompose/state/google-event-editability";
import { eventReply } from "@kompose/state/google-event-guests";
import * as Haptics from "expo-haptics";
import type { ReactNode } from "react";
import { memo, useEffect, useRef, useState } from "react";
import type { ViewStyle } from "react-native";
import { View } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import type { Temporal } from "temporal-polyfill";
import { Text } from "@/components/ui/text";
import type { AllDayBar, AllDayLayout } from "./all-day-bars";
import {
  ALL_DAY_BAR_PT,
  ALL_DAY_GAP_PT,
  ALL_DAY_MORE_PT,
  MAX_ALL_DAY_LANES,
} from "./all-day-bars";
import type { BlockChange } from "./block-drag";
import { columnUnder } from "./block-drag";
import {
  AllDayBlock,
  DRAG_HOLD_MS,
  LiftedCard,
  MAX_CALENDAR_TEXT_SCALE,
  useCalendarTextScale,
} from "./calendar-blocks";
import { createGutterPt, useGoogleEventColors } from "./day-column";
import type { AllDayGoogleEvent, ByDay, GoogleEventSource } from "./day-items";
import { eventKey } from "./day-items";
import type { DayPager } from "./day-strip";
import { DayStripRow, TIME_GUTTER_WIDTH_PT } from "./day-strip";
import { useGridDrag } from "./drag-session";

/** An all-day event's bar on a page, coloured like its timed events. */
const AllDayEventBar = memo(function AllDayEventBarInner({
  continuesAfter,
  continuesBefore,
  item,
  onOpen,
}: Pick<AllDayBar, "continuesAfter" | "continuesBefore" | "item"> & {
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

/** What a hold and drag on an all-day bar does. */
interface BarDrag {
  /** The finger let go `days` days on from where it took the bar; null for none. */
  onEnd: (days: number | null, putBack: () => void) => void;
  onHold: () => void;
}

/** How much of a bar shows while another bar of its row is held. */
const BEHIND_HELD_OPACITY = 0.35;

/**
 * An all-day bar's place in the row. A hold picks the bar up, and a drag
 * moves it by whole days, on the calendar's drag session: held at the left
 * or right edge it pages, as a timed block does. Without `drag` it stays
 * put.
 */
function BarPlace({
  behindHeld,
  children,
  count,
  dayWidth,
  drag,
  hidden,
  style,
}: {
  /**
   * Another bar of the row is held. This one fades back: the held bar is
   * carried along the row's lanes, over the bars in them, and at full
   * strength the end of a longer bar under it read as part of it.
   */
  behindHeld: boolean;
  children: ReactNode;
  count: number;
  dayWidth: number;
  drag: BarDrag | undefined;
  /** Off screen, on a page drawn ahead: VoiceOver skips it. */
  hidden: boolean;
  style: ViewStyle & { height: number };
}) {
  const session = useGridDrag();
  const [held, setHeld] = useState(false);
  // From a drop until its save draws the bar on its new days.
  const [dropped, setDropped] = useState(false);
  const tick = () => {
    Haptics.selectionAsync().catch(() => undefined);
  };
  // The drop is told to the latest `onEnd`: a repeating event's series
  // loads while its bar is held, and the drop's question needs it.
  const latestDrag = useRef(drag);
  useEffect(() => {
    latestDrag.current = drag;
  });
  const letGo = ({ days }: BlockChange, canceled: boolean) => {
    const moved = !canceled && days !== 0;
    setHeld(false);
    setDropped(moved);
    latestDrag.current?.onEnd(moved ? days : null, () =>
      session.undo(() => setDropped(false))
    );
  };
  const hold = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(
      () => undefined
    );
    session.listen({ onDrop: letGo, onStep: tick });
    setHeld(true);
    drag?.onHold();
  };
  const { height } = style;
  const pan = usePanGesture({
    activateAfterLongPress: DRAG_HOLD_MS,
    enabled: drag !== undefined,
    // Two fingers are a pinch, which zooms the grid.
    maxPointers: 1,
    onActivate: (event) => {
      "worklet";
      const at = { x: event.absoluteX, y: event.absoluteY };
      // A bar over several days moves by the day the finger is on.
      const column = columnUnder(at.x - TIME_GUTTER_WIDTH_PT, dayWidth, count);
      const taken = session.grab(
        { endMinutes: 0, height, minHeight: 0, part: "days", startMinutes: 0 },
        at,
        TIME_GUTTER_WIDTH_PT + column * dayWidth
      );
      if (taken !== null) {
        scheduleOnRN(hold);
      }
    },
    onDeactivate: (event) => {
      "worklet";
      session.release("days", event.canceled);
    },
    onUpdate: (event) => {
      "worklet";
      session.move("days", { x: event.absoluteX, y: event.absoluteY });
    },
  });
  return (
    <GestureDetector gesture={pan}>
      <Animated.View
        accessibilityElementsHidden={hidden}
        style={[
          style,
          {
            opacity: behindHeld ? BEHIND_HELD_OPACITY : 1,
            transitionDuration: 120,
            transitionProperty: "opacity",
          },
          held || dropped ? [{ zIndex: 1 }, session.style] : null,
        ]}
      >
        <LiftedCard lifted={held}>{children}</LiftedCard>
      </Animated.View>
    </GestureDetector>
  );
}

/**
 * "+N more" under a day's bars, which opens a native menu of every all-day
 * event that day; picking one opens it.
 */
function MoreAllDay({
  count,
  date,
  items,
  onOpen,
}: {
  /** How many of the day's events have no bar. */
  count: number;
  date: Temporal.PlainDate;
  items: AllDayGoogleEvent[];
  onOpen: (source: GoogleEventSource) => void;
}) {
  return (
    <MenuView
      actions={items.map((item) => ({
        id: eventKey(item.source),
        title: item.source.event.summary || "(No title)",
      }))}
      onPressAction={({ nativeEvent }) => {
        const picked = items.find(
          (item) => eventKey(item.source) === nativeEvent.event
        );
        if (picked) {
          onOpen(picked.source);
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
        accessibilityHint="Lists every all-day event this day"
        accessibilityLabel={`${count} more all-day ${count === 1 ? "event" : "events"}`}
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
 * The all-day row's part of the day strip. An event is one bar across the
 * days it covers on a page (`allDayLayout`), in the first rows; a day with
 * more events than rows has "+N more" under them. A bar of an event that
 * can be edited can be held and dragged to other days.
 */
export function AllDayRow({
  items,
  layout,
  onBarHeld,
  onBarLetGo,
  onDragEvent,
  onOpen,
  pager,
}: {
  items: ByDay<AllDayGoogleEvent>;
  layout: AllDayLayout;
  /** A finger picked up a bar: its first day there, its event's key and source. */
  onBarHeld: (
    day: Temporal.PlainDate,
    id: string,
    event: GoogleEventSource
  ) => void;
  onBarLetGo: (lifted: boolean) => void;
  /** Saves a dragged event; `putBack` undraws a change that isn't saved. */
  onDragEvent: (
    item: AllDayGoogleEvent,
    change: BlockChange,
    putBack: () => void
  ) => void;
  onOpen: (source: GoogleEventSource) => void;
  pager: Pick<DayPager, "count" | "days" | "dayWidth" | "stripStyle">;
}) {
  const scale = useCalendarTextScale();
  // The key of the event whose bar is held.
  const [held, setHeld] = useState<string | null>(null);
  const { count, days, dayWidth } = pager;
  const inView = new Set(
    days.filter((day) => day.inView).map((day) => day.slot)
  );
  // Same edges as the timed cards below, inside their 1pt ring.
  const inset = { left: 1, right: createGutterPt(count) + 2 };
  const rowTop = (lane: number) =>
    ALL_DAY_GAP_PT + lane * (ALL_DAY_BAR_PT * scale + ALL_DAY_GAP_PT);
  return (
    <DayStripRow
      over={layout.bars.map((bar) => {
        if (bar.lane >= MAX_ALL_DAY_LANES) {
          return null;
        }
        // A bar that goes on past its page runs to the page's edge.
        const left = bar.continuesBefore ? 0 : inset.left;
        const right = bar.continuesAfter ? 0 : inset.right;
        const { source } = bar.item;
        return (
          <BarPlace
            behindHeld={held !== null && held !== eventKey(source)}
            count={count}
            dayWidth={dayWidth}
            drag={
              calendarEventEditBlockReason(source.event, source.accessRole) ===
              null
                ? {
                    onEnd: (moved, putBack) => {
                      setHeld(null);
                      onBarLetGo(false);
                      if (moved !== null) {
                        onDragEvent(
                          bar.item,
                          { days: moved, lengthen: 0, minutes: 0 },
                          putBack
                        );
                      }
                    },
                    onHold: () => {
                      setHeld(eventKey(source));
                      onBarHeld(bar.item.date, eventKey(source), source);
                    },
                  }
                : undefined
            }
            hidden={!inView.has(bar.slot)}
            // A new place once its days are saved, so a dropped bar doesn't
            // keep the drag's shift.
            key={`${eventKey(source)}-${bar.slot}-${source.event.start.date}`}
            style={{
              height: ALL_DAY_BAR_PT * scale,
              left: bar.slot * dayWidth + left,
              position: "absolute",
              top: rowTop(bar.lane),
              width: bar.days * dayWidth - left - right,
            }}
          >
            <AllDayEventBar
              continuesAfter={bar.continuesAfter}
              continuesBefore={bar.continuesBefore}
              item={bar.item}
              onOpen={onOpen}
            />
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
                top: rowTop(MAX_ALL_DAY_LANES),
              }}
            >
              <MoreAllDay
                count={layout.hidden[day.slot] ?? 0}
                date={day.date}
                items={items.get(day.key) ?? []}
                onOpen={onOpen}
              />
            </View>
          ) : null}
        </View>
      )}
    </DayStripRow>
  );
}
