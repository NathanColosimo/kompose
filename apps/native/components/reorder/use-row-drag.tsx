import { edgeScrollSpeed, isHeadedTo } from "@kompose/state/edge-scroll";
import Menu from "lucide-react-native/icons/menu";
import type { ReactNode } from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { LayoutChangeEvent, ViewStyle } from "react-native";
import { Keyboard, Platform, TextInput, View } from "react-native";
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
  measure,
  scrollTo,
  useAnimatedRef,
  useAnimatedStyle,
  useFrameCallback,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { LIFTED_RIM_DARK } from "@/components/calendar/calendar-blocks";
import { Icon } from "@/components/ui/icon";
import { useColorScheme } from "@/lib/color-scheme-context";
import { EASE_OUT } from "@/lib/easing";
import { impactHaptic, selectionHaptic } from "@/lib/haptics";
import type { Slots } from "./row-slots";
import { movedTo, slotAt, slotsAmong } from "./row-slots";

/** Smaller than the task editor's own 26pt circle. */
export const ITEM_CIRCLE = 22;
export const HELD_ROW = { opacity: 0 };
/** The gesture picks up a row anywhere in the strip occupied by its handle. */
const HANDLE_WIDTH = 44;

export function ReorderHandle({
  label,
  height,
}: {
  label: string;
  height?: number;
}) {
  return (
    <View
      accessibilityLabel={`Reorder ${label}`}
      accessible
      className="items-center justify-center self-stretch"
      style={{ height, width: HANDLE_WIDTH }}
    >
      <Icon as={Menu} className="text-muted-foreground/60" size={18} />
    </View>
  );
}

const PICK_UP_PT = 4;
/**
 * A handle held still this long picks its row up, so the row lifts before
 * it moves. `GestureStateManager.activate` from a timer or the next frame
 * was tried: the gesture only became active with the finger's next move.
 */
const PICK_UP_HOLD_MS = 150;
const LIFT_MS = 120;
// Longer than the other rows take to make room, so the dropped row's place
// is still when it lands in it.
const DROP_MS = 220;

export interface RowScroll {
  /** Points of the page its bars cover, at its top and bottom. */
  bars: { bottom: number; top: number };
  offset: SharedValue<number>;
  ref: AnimatedRef<Animated.ScrollView>;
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

export function useRowDrag({
  enabled,
  onMove,
  run,
  scroll,
}: {
  enabled: boolean;
  /** `order` is the `run` the row was picked up from, with `id` where it was dropped. */
  onMove: (order: string[], id: string) => void;
  /** The rows that can be moved among each other, by ID, in order. */
  run: string[];
  scroll: RowScroll;
}) {
  const containerRef = useAnimatedRef<Animated.View>();
  const layouts = useRef(new Map<string, { height: number; y: number }>());
  /** Where the rows start, as it was when a row was picked up. */
  const runTop = useRef(0);
  const [drag, setDrag] = useState<Drag | null>(null);

  // The list has taken a dropped row's move once its rows have changed.
  const runKey = drag ? run.join(",") : null;
  if (drag?.droppedOn != null && drag.droppedOn !== runKey) {
    setDrag(null);
  }

  /** A finger has a row, or its copy is still settling where it was dropped. */
  const isHeld = drag !== null && drag.droppedOn === null;

  /** The part of the container the movable rows fill. */
  const span = useSharedValue<{ bottom: number; top: number } | null>(null);
  /** `span` as it was last set: reading it back here would wait on the UI thread. */
  const spanSet = useRef<{ bottom: number; top: number } | null>(null);
  const touch = useSharedValue({
    isDown: false,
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
    scrollerHeight: 0,
    scrollerTop: 0,
  });
  const held = useSharedValue<Held | null>(null);
  const ended = useSharedValue<"canceled" | "dropped" | null>(null);
  // The list's scroll as this drag sets it: `scroll.offset` hears of a scroll
  // a frame late, which would hold the row a step behind.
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
  /** The latest one: the list can change between a pick-up and its drop. */
  const move = useRef(onMove);
  useEffect(() => {
    move.current = onMove;
    // Removing the last row can leave every remaining layout unchanged.
    syncSpan();
  });

  /** Tells the UI thread where the row at `from` can go among `rows`. */
  function hold(from: number, rows: string[]) {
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
    const from = run.findIndex((each) => {
      const row = layouts.current.get(each);
      return row && localY >= row.y && localY < row.y + row.height;
    });
    const id = run[from];
    // A row still settling from the last drag is dropped before the next.
    if (id === undefined || isHeld) {
      return;
    }
    const layout = layouts.current.get(id);
    if (!layout) {
      return;
    }
    runTop.current = Math.min(
      ...run.map((each) => layouts.current.get(each)?.y ?? Number.MAX_VALUE)
    );
    const typedIn = TextInput.State.currentlyFocusedInput();
    listener.current = {
      onDrop: (to) => {
        // React Native reorders rows by taking some out of the page. Android
        // then gives a field's focus to the first one in view.
        if (
          Platform.OS === "android" &&
          TextInput.State.currentlyFocusedInput() !== typedIn
        ) {
          // An empty checklist item was removed as it lost the focus.
          if (typedIn?.isConnected) {
            typedIn.focus();
          } else {
            Keyboard.dismiss();
          }
        }
        if (to === from) {
          setDrag(null);
          return;
        }
        setDrag(
          (current) =>
            current && { ...current, droppedOn: current.run.join(",") }
        );
        move.current(movedTo(run, from, to), id);
      },
      onPass: (to) => {
        selectionHaptic();
        setDrag((current) => current && { ...current, to });
      },
    };
    hold(from, run);
    slot.set(from);
    copyTop.set(layout.y);
    lift.set(withTiming(1, { duration: LIFT_MS, easing: EASE_OUT }));
    setDrag({ droppedOn: null, id, run, to: from });
    impactHaptic("Medium");
  }

  const gesture = usePanGesture({
    activateAfterLongPress: PICK_UP_HOLD_MS,
    enabled,
    manualActivation: true,
    maxPointers: 1,
    onActivate: () => {
      "worklet";
      const down = touch.get();
      // Picked up by a hold, a finger's first move is the drag's, whichever
      // way it goes.
      touch.set({ ...down, isDown: false });
      const offset = scroll.offset.get();
      const scroller = measure(scroll.ref);
      scrolled.set(offset);
      finger.set(down.restY);
      ended.set(null);
      start.set({
        containerTop: measure(containerRef)?.pageY ?? 0,
        fingerY: down.restY,
        scroll: offset,
        scrollerHeight: scroller?.height ?? 0,
        scrollerTop: scroller?.pageY ?? 0,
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
      if (
        !(point && rows) ||
        point.y < rows.top ||
        point.y >= rows.bottom ||
        point.x < (measure(containerRef)?.width ?? 0) - HANDLE_WIDTH
      ) {
        GestureStateManager.fail(event.handlerTag);
        return;
      }
      touch.set({
        isDown: true,
        localY: point.y,
        restX: point.absoluteX,
        restY: point.absoluteY,
      });
    },
    onTouchesMove: (event) => {
      "worklet";
      const point = event.allTouches[0];
      const down = touch.get();
      if (!(point && down.isDown)) {
        return;
      }
      const across = Math.abs(point.absoluteX - down.restX);
      const along = Math.abs(point.absoluteY - down.restY);
      if (along > PICK_UP_PT && along > across) {
        touch.set({ ...down, isDown: false });
        GestureStateManager.activate(event.handlerTag);
      } else if (across > PICK_UP_PT) {
        // A swipe, which waits for this gesture to give the touch up.
        touch.set({ ...down, isDown: false });
        GestureStateManager.fail(event.handlerTag);
      }
    },
    onUpdate: (event) => {
      "worklet";
      finger.set(event.absoluteY);
    },
  });

  function settle(row: Held, to: number) {
    "worklet";
    if (to !== slot.get()) {
      scheduleOnRN(session.pass, to);
    }
    const timing = { duration: DROP_MS, easing: EASE_OUT };
    lift.set(withTiming(0, timing));
    copyTop.set(
      withTiming(row.tops[to] ?? row.tops[0], timing, () => {
        scheduleOnRN(session.drop, to);
      })
    );
  }

  // No further than brings the rows' own end into view, and never past the
  // top of the page.
  function scrollAtEdge(row: Held, y: number, ms: number) {
    "worklet";
    const from = start.get();
    // In window points, as the finger: a pane can start below the window's top.
    const viewTop = from.scrollerTop + scroll.bars.top;
    const viewBottom =
      from.scrollerTop + from.scrollerHeight - scroll.bars.bottom;
    const pull = edgeScrollSpeed({ bottom: viewBottom, top: viewTop, y });
    if (!isHeadedTo(pull, y - from.fingerY)) {
      return;
    }
    const rowsTop = from.containerTop + row.tops[0];
    const rowsBottom =
      from.containerTop + (row.tops.at(-1) ?? row.tops[0]) + row.height;
    const least = Math.max(
      from.scroll + Math.min(0, rowsTop - viewTop),
      -scroll.bars.top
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
    const place = row.tops[row.from] ?? row.tops[0];
    const top = Math.min(
      Math.max(
        place +
          // A finger over the page's bar leaves the row below it, in sight.
          Math.max(
            y - from.fingerY,
            Math.min(
              0,
              from.scrollerTop + scroll.bars.top - from.containerTop - place
            )
          ) +
          (scrolled.get() - from.scroll),
        row.tops[0]
      ),
      row.tops.at(-1) ?? row.tops[0]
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
    copy: { copyStyle, rimStyle },
    gesture,
    /** The row a finger has, which the list hides: its copy shows instead. */
    heldId: isHeld ? drag.id : null,
    /** For each movable row's `onLayout`. */
    onRowLayout: (id: string, event: LayoutChangeEvent) => {
      const { height, y } = event.nativeEvent.layout;
      layouts.current.set(id, { height, y });
      syncSpan();
      // New rows extend the preview. A drop still reorders only the rows
      // that were present at pickup.
      if (isHeld && run.some((each) => !drag.run.includes(each))) {
        const grown = [
          ...drag.run,
          ...run.filter((each) => !drag.run.includes(each)),
        ];
        if (grown.every((each) => layouts.current.has(each))) {
          hold(grown.indexOf(drag.id), grown);
          setDrag({ ...drag, run: grown });
        }
      }
    },
    /** The drag's order of the movable rows, by ID. Null with nothing moving. */
    order: drag ? movedTo(drag.run, drag.run.indexOf(drag.id), drag.to) : null,
  };
}

/**
 * The last child of the list's container, which it is placed in. A black
 * shadow can't be seen on the dark page, so there it has a light rim too.
 */
export function RowCopy({
  children,
  copy,
}: {
  children: ReactNode;
  copy: {
    copyStyle: AnimatedStyle<ViewStyle>;
    rimStyle: AnimatedStyle<ViewStyle>;
  };
}) {
  const { isDarkColorScheme } = useColorScheme();
  return (
    <Animated.View
      accessibilityElementsHidden
      className="bg-card absolute inset-x-0 top-0"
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
