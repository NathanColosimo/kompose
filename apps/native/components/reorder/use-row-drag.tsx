import * as Haptics from "expo-haptics";
import type { ReactNode } from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { LayoutChangeEvent, ViewStyle } from "react-native";
import { useWindowDimensions } from "react-native";
import {
  GestureStateManager,
  usePanGesture,
} from "react-native-gesture-handler";
import type {
  AnimatedRef,
  AnimatedStyle,
  SharedValue,
} from "react-native-reanimated";
import Animated, {
  Easing,
  measure,
  scrollTo,
  useAnimatedRef,
  useAnimatedStyle,
  useFrameCallback,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { edgeScrollSpeed, isHeadedTo } from "@/components/calendar/block-drag";
import { LIFTED_RIM_DARK } from "@/components/calendar/calendar-blocks";
import { useColorScheme } from "@/lib/color-scheme-context";
import { cn } from "@/lib/utils";
import type { Slots } from "./row-slots";
import { movedTo, slotAt, slotsAmong } from "./row-slots";

/**
 * A finger that holds a row may drift this far before it has held it. Less
 * than the 10 points a scroll view waits for, so a scroll starts on time.
 */
const HOLD_STILL_PT = 8;
/** Past the hold, the row is picked up once the finger has moved this far. */
const PICK_UP_PT = 4;
const LIFT_MS = 120;
/**
 * How long a dropped row takes to settle. Longer than the other rows take
 * to make room, so its place is still by the time it lands in it.
 */
const DROP_MS = 220;
const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);

/**
 * The scroll view a list of rows is in, and how far it is scrolled. It has
 * `scrollToOverflowEnabled`: without it a scroll made for a held row stops
 * short of where a finger can scroll, by the height of the bar at the
 * page's foot, and the row's copy goes on without the list.
 */
export interface RowScroll {
  /**
   * How many points of the screen the page's bars cover at its head and
   * its foot. Rows scroll under them, so a held row scrolls the list from
   * near their edges and not the screen's.
   */
  bars: { bottom: number; top: number };
  offset: SharedValue<number>;
  ref: AnimatedRef<Animated.ScrollView>;
}

/** A row taken to another place among the rows it can move among. */
export interface RowMove {
  from: number;
  id: string;
  /** Its place among them now, counting the rows without it. */
  to: number;
}

interface Drag {
  /**
   * Null while a finger has the row. Once it is dropped, the rows the list
   * had then: the list has taken the move when they change.
   */
  droppedOn: string | null;
  id: string;
  /** The rows it moves among, in the order they had when it was picked up. */
  run: string[];
  to: number;
}

/** What the UI thread needs to follow a held row. */
interface Held extends Slots {
  from: number;
  height: number;
}

/**
 * Lets the rows of a list be put in another order by dragging. One gesture
 * on the list's container serves every row, so a row can be moved in the
 * list (a view that is moved loses its touch) and rows cost nothing more to
 * draw.
 *
 * The held row is drawn a second time, over the list, and that copy follows
 * the finger on the UI thread. The row itself is hidden and takes its new
 * place each time the finger passes another row, which the list's own
 * layout animation shows as the rows parting. Dropped, the copy settles
 * onto the hidden row and is swapped for it, so nothing jumps.
 *
 * A row is picked up by a finger that rests on it for `holdMs` and then
 * moves. The gesture takes the touch only at that move, so a tap and the
 * system's long-press menu work as before, and it gives the touch up as
 * soon as it is a scroll or a swipe: a scroll view waits for a gesture
 * that hasn't decided. A gesture that takes the touch after a hold alone
 * (`activateAfterLongPress`) keeps the system's menu from ever opening.
 */
export function useRowDrag({
  enabled,
  grip = null,
  holdMs,
  onMove,
  run,
  scroll,
}: {
  /** Whether a row can be picked up now. */
  enabled: boolean;
  /**
   * How wide a strip at the rows' trailing edge picks a row up, for rows
   * with a handle there. Null when a touch anywhere on a row does.
   */
  grip?: number | null;
  holdMs: number;
  onMove: (move: RowMove) => void;
  /** The rows that can be moved among each other, by ID, in order. */
  run: string[];
  scroll: RowScroll;
}) {
  const { height: screenHeight } = useWindowDimensions();
  const viewTop = scroll.bars.top;
  const viewBottom = screenHeight - scroll.bars.bottom;

  const containerRef = useAnimatedRef<Animated.View>();
  const layouts = useRef(new Map<string, { height: number; y: number }>());
  /** Where the rows start, as it was when a row was picked up. */
  const runTop = useRef(0);
  const [drag, setDrag] = useState<Drag | null>(null);

  // The list has taken a dropped row's move once its rows have changed.
  const runKey = drag ? run.join() : null;
  if (drag?.droppedOn != null && drag.droppedOn !== runKey) {
    setDrag(null);
  }

  /** A finger has a row, or its copy is still settling where it was dropped. */
  const isHeld = drag !== null && drag.droppedOn === null;

  /** The part of the container the movable rows fill. */
  const span = useSharedValue<{ bottom: number; top: number } | null>(null);
  /** `span` as it was last set: reading it back here would wait on the UI thread. */
  const spanSet = useRef<{ bottom: number; top: number } | null>(null);
  /** The touch that may pick a row up: where it is and when it began. */
  const touch = useSharedValue({
    at: -1,
    localY: 0,
    restX: 0,
    restY: 0,
  });
  /** The finger, in window points. */
  const finger = useSharedValue(0);
  const start = useSharedValue({
    containerTop: 0,
    fingerY: 0,
    scroll: 0,
    scrollerTop: 0,
  });
  const held = useSharedValue<Held | null>(null);
  const ended = useSharedValue<"canceled" | "dropped" | null>(null);
  /**
   * How far the list is scrolled, as this drag scrolls it. `scroll.offset`
   * hears of a scroll a frame late, which would hold the row a step behind.
   */
  const scrolled = useSharedValue(0);
  const slot = useSharedValue(0);
  const copyTop = useSharedValue(0);
  const lift = useSharedValue(0);

  /** What the drag in progress does on the JS thread. */
  const listener = useRef<{
    onDrop: (to: number) => void;
    onPass: (to: number) => void;
  } | null>(null);
  const session = useMemo(
    () => ({
      drop: (to: number) => listener.current?.onDrop(to),
      pass: (to: number) => listener.current?.onPass(to),
    }),
    []
  );

  function syncSpan() {
    const first = layouts.current.get(run[0] ?? "");
    const last = layouts.current.get(run.at(-1) ?? "");
    const next =
      enabled && first && last
        ? {
            bottom: Math.max(first.y + first.height, last.y + last.height),
            top: Math.min(first.y, last.y),
          }
        : null;
    const current = spanSet.current;
    // Not `next?.top !== current?.top`: React Compiler can't build that
    // test, and leaves the whole hook uncompiled.
    const isSame =
      next === null || current === null
        ? next === current
        : next.top === current.top && next.bottom === current.bottom;
    if (!isSame) {
      spanSet.current = next;
      span.set(next);
    }
  }
  // A row that leaves moves no other row of its list, so no layout tells of it.
  useEffect(syncSpan);

  /** Tells the UI thread where `id` can go among `rows`. */
  function hold(id: string, rows: string[]) {
    const from = rows.indexOf(id);
    const heights = rows.map((each) => layouts.current.get(each)?.height ?? 0);
    held.set({
      ...slotsAmong(
        heights.filter((_, index) => index !== from),
        runTop.current
      ),
      from,
      height: heights[from] ?? 0,
    });
  }

  function grab(localY: number) {
    const id = run.find((each) => {
      const row = layouts.current.get(each);
      return row && localY >= row.y && localY < row.y + row.height;
    });
    // A row still settling from the last drag is dropped before the next.
    if (!id || isHeld) {
      return;
    }
    const from = run.indexOf(id);
    runTop.current = Math.min(
      ...run.map((each) => layouts.current.get(each)?.y ?? Number.MAX_VALUE)
    );
    listener.current = {
      onDrop: (to) => {
        if (to === from) {
          setDrag(null);
          return;
        }
        setDrag(
          (current) => current && { ...current, droppedOn: current.run.join() }
        );
        onMove({ from, id, to });
      },
      onPass: (to) => {
        Haptics.selectionAsync().catch(() => undefined);
        setDrag((current) => current && { ...current, to });
      },
    };
    hold(id, run);
    slot.set(from);
    copyTop.set(layouts.current.get(id)?.y ?? 0);
    lift.set(withTiming(1, { duration: LIFT_MS, easing: EASE_OUT }));
    setDrag({ droppedOn: null, id, run, to: from });
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(
      () => undefined
    );
  }

  const gesture = usePanGesture({
    enabled,
    manualActivation: true,
    maxPointers: 1,
    onActivate: () => {
      "worklet";
      const down = touch.get();
      scrolled.set(scroll.offset.get());
      finger.set(down.restY);
      ended.set(null);
      start.set({
        containerTop: measure(containerRef)?.pageY ?? 0,
        fingerY: down.restY,
        scroll: scroll.offset.get(),
        scrollerTop: measure(scroll.ref)?.pageY ?? 0,
      });
      scheduleOnRN(grab, down.localY);
    },
    onDeactivate: (event) => {
      "worklet";
      ended.set(event.canceled ? "canceled" : "dropped");
    },
    onTouchesDown: (event) => {
      "worklet";
      const point = event.allTouches[0];
      const rows = span.get();
      const width = grip === null ? 0 : (measure(containerRef)?.width ?? 0);
      if (
        !(point && rows) ||
        point.y < rows.top ||
        point.y >= rows.bottom ||
        (grip !== null && point.x < width - grip)
      ) {
        GestureStateManager.fail(event.handlerTag);
        return;
      }
      touch.set({
        at: performance.now(),
        localY: point.y,
        restX: point.absoluteX,
        restY: point.absoluteY,
      });
    },
    onTouchesMove: (event) => {
      "worklet";
      const point = event.allTouches[0];
      const down = touch.get();
      if (!point || down.at < 0) {
        return;
      }
      const across = Math.abs(point.absoluteX - down.restX);
      const along = Math.abs(point.absoluteY - down.restY);
      const hasHeld = performance.now() - down.at >= holdMs;
      if (hasHeld && along > PICK_UP_PT && along > across) {
        touch.set({ ...down, at: -1 });
        GestureStateManager.activate(event.handlerTag);
      } else if (
        hasHeld
          ? across > PICK_UP_PT
          : Math.hypot(across, along) > HOLD_STILL_PT
      ) {
        // A scroll or a swipe, which wait for this gesture to give the
        // touch up.
        touch.set({ ...down, at: -1 });
        GestureStateManager.fail(event.handlerTag);
      }
    },
    onUpdate: (event) => {
      "worklet";
      finger.set(event.absoluteY);
    },
  });

  /** Settles the copy in the place its row was dropped, or was taken from. */
  function settle(row: Held, to: number) {
    "worklet";
    if (to !== slot.get()) {
      scheduleOnRN(session.pass, to);
    }
    const timing = { duration: DROP_MS, easing: EASE_OUT };
    lift.set(withTiming(0, timing));
    copyTop.set(
      withTiming(row.tops[to] ?? 0, timing, () => {
        scheduleOnRN(session.drop, to);
      })
    );
  }

  /**
   * Scrolls the list under a finger at `y`, near its top or bottom edge
   * and headed for it: no further than brings the rows' own end into view,
   * and never past the top of the page.
   */
  function scrollAtEdge(row: Held, y: number, ms: number) {
    "worklet";
    const from = start.get();
    const pull = edgeScrollSpeed({ bottom: viewBottom, top: viewTop, y });
    if (!isHeadedTo(pull, y - from.fingerY)) {
      return;
    }
    const rowsTop = from.containerTop + (row.tops[0] ?? 0);
    const rowsBottom = from.containerTop + (row.tops.at(-1) ?? 0) + row.height;
    const least = Math.max(
      from.scroll + Math.min(0, rowsTop - viewTop),
      from.scrollerTop - viewTop
    );
    const most = from.scroll + Math.max(0, rowsBottom - viewBottom);
    const now = scrolled.get();
    const next = Math.min(
      Math.max(now + (pull * ms) / 1000, Math.min(least, now)),
      Math.max(most, now)
    );
    if (next !== now) {
      scrolled.set(next);
      scrollTo(scroll.ref, 0, next, false);
    }
  }

  // While a row is held: keeps its copy under the finger and tells of each
  // row it passes.
  const frame = useFrameCallback(({ timeSincePreviousFrame }) => {
    "worklet";
    const row = held.get();
    if (!row) {
      return;
    }
    const end = ended.get();
    if (end) {
      held.set(null);
      ended.set(null);
      settle(row, end === "canceled" ? row.from : slot.get());
      return;
    }
    const from = start.get();
    const y = finger.get();
    scrollAtEdge(row, y, timeSincePreviousFrame ?? 0);
    const top = Math.min(
      Math.max(
        (row.tops[row.from] ?? 0) +
          (y - from.fingerY) +
          (scrolled.get() - from.scroll),
        row.tops[0] ?? 0
      ),
      row.tops.at(-1) ?? 0
    );
    copyTop.set(top);
    const to = slotAt(row.middles, top);
    if (to !== slot.get()) {
      slot.set(to);
      scheduleOnRN(session.pass, to);
    }
  }, false);
  useEffect(() => {
    frame.setActive(isHeld);
  }, [frame, isHeld]);

  const copyStyle = useAnimatedStyle(() => ({
    shadowOpacity: 0.22 * lift.get(),
    transform: [
      { translateY: copyTop.get() },
      { scale: 1 + 0.02 * lift.get() },
    ],
  }));
  const rimStyle = useAnimatedStyle(() => ({ opacity: lift.get() }));

  return {
    containerRef,
    /** For `RowCopy`, which draws the held row over the list. */
    copy: { copyStyle, rimStyle },
    gesture,
    /** The row a finger has, which the list hides: its copy shows instead. */
    heldId: isHeld ? drag.id : null,
    /** For each movable row's `onLayout`. */
    onRowLayout: (id: string, event: LayoutChangeEvent) => {
      const { height, y } = event.nativeEvent.layout;
      layouts.current.set(id, { height, y });
      syncSpan();
      // A row drawn while another is held, as the list scrolls: the held
      // row can be taken past it too.
      if (isHeld && run.some((each) => !drag.run.includes(each))) {
        const grown = [
          ...drag.run,
          ...run.filter((each) => !drag.run.includes(each)),
        ];
        if (grown.every((each) => layouts.current.has(each))) {
          hold(drag.id, grown);
          setDrag({ ...drag, run: grown });
        }
      }
    },
    /**
     * The order the drag has put the movable rows in, by ID, until the list
     * itself has them so. Null when nothing is being moved.
     */
    order: drag ? movedTo(drag.run, drag.run.indexOf(drag.id), drag.to) : null,
  };
}

/**
 * The held row as it is drawn over its list: the same row, a touch larger,
 * with a soft shadow. A black shadow can't be seen on the dark page, so
 * there it also has a light rim, as a lifted block of the calendar does.
 * It is the last child of the list's container, which it is placed in.
 */
export function RowCopy({
  children,
  className,
  copy,
}: {
  children: ReactNode;
  /** The colour of what the rows are on: a row has none of its own. */
  className: string;
  copy: {
    copyStyle: AnimatedStyle<ViewStyle>;
    rimStyle: AnimatedStyle<ViewStyle>;
  };
}) {
  const { isDarkColorScheme } = useColorScheme();
  return (
    <Animated.View
      accessibilityElementsHidden
      className={cn("absolute inset-x-0 top-0", className)}
      pointerEvents="none"
      style={[
        {
          shadowColor: "#000",
          shadowOffset: { height: 4, width: 0 },
          shadowRadius: 8,
        },
        copy.copyStyle,
      ]}
    >
      {children}
      {isDarkColorScheme ? (
        <Animated.View
          className="absolute inset-0 border"
          style={[{ borderColor: LIFTED_RIM_DARK }, copy.rimStyle]}
        />
      ) : null}
    </Animated.View>
  );
}
