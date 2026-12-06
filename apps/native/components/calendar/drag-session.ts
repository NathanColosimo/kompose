import { atom } from "jotai";
import { createContext, use, useEffect, useMemo, useRef } from "react";
import { useWindowDimensions } from "react-native";
import type Animated from "react-native-reanimated";
import type { AnimatedRef, SharedValue } from "react-native-reanimated";
import {
  measure,
  scrollTo,
  useAnimatedStyle,
  useFrameCallback,
  useSharedValue,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnRN, scheduleOnUI } from "react-native-worklets";
import type { BlockChange, BlockEdge } from "./block-drag";
import {
  columnUnder,
  edgePageDirection,
  edgeScrollSpeed,
  isHeadedTo,
  snapBlockMove,
  snapBlockResize,
} from "./block-drag";
import type { DayPager } from "./day-strip";
import { LANDED_PT, TIME_GUTTER_WIDTH_PT } from "./day-strip";
import { furthestScrollTop } from "./time-grid";

/**
 * Whether a finger is dragging a block of the calendar's grid, or one of
 * its handles: for what gets out of a drag's way.
 */
export const blockDraggingAtom = atom(false);

/** A block held at a side edge pages after this long, and again after this long. */
const FIRST_PAGE_MS = 500;
const NEXT_PAGE_MS = 900;

/** This much of a dragged block stays above the tab bar. */
const KEPT_IN_VIEW_PT = 30;

const NO_CHANGE: BlockChange = { days: 0, lengthen: 0, minutes: 0 };

interface Point {
  x: number;
  y: number;
}

/** The block a finger took, as it is drawn, and the part of it taken. */
interface Grab {
  /** Minutes from midnight to the block's bottom on its day. */
  endMinutes: number;
  /** The block's height, and the least it is drawn tall. */
  height: number;
  minHeight: number;
  /**
   * Its body, which moves it, the edge a handle drags, or `days` for an
   * all-day bar, which moves by whole days only.
   */
  part: "body" | "days" | BlockEdge;
  /** Minutes from midnight to the block's top on its day. */
  startMinutes: number;
}

interface Held extends Grab {
  /** Where the finger took it, and how far the grid was scrolled then. */
  fingerX: number;
  fingerY: number;
  /** The grid's part on screen, down to the tab bar, in window points. */
  gridBottom: number;
  gridTop: number;
  scrollTop: number;
  /** The slot of the block's day in the day strip. */
  slot: number;
}

/**
 * How far down the grid the finger has carried what it holds, in points,
 * with the grid scrolled `scrolledTo`. What it moves stays on screen however
 * far past the grid's edge the finger is: a block's top, or the edge it
 * drags.
 */
function travelInView(
  block: Held,
  fingerY: number,
  scrolledTo: number,
  hourHeight: number
): number {
  "worklet";
  const edgePt =
    ((block.part === "end" ? block.endMinutes : block.startMinutes) *
      hourHeight) /
    60;
  const room =
    block.gridBottom -
    block.gridTop -
    (block.part === "end" ? 0 : KEPT_IN_VIEW_PT);
  return Math.min(
    Math.max(
      fingerY - block.fingerY + scrolledTo - block.scrollTop,
      scrolledTo - edgePt
    ),
    scrolledTo + room - edgePt
  );
}

/**
 * What a held block does at the edges with the finger at `at`: how fast it
 * scrolls the grid, in points a second, and which way it turns the page
 * (-1, 0 or 1). A handle turns no page, and an all-day bar, which is above
 * the grid, doesn't scroll it.
 */
function edgePull(block: Held, at: Point, screenWidth: number) {
  "worklet";
  const speed =
    block.part === "days"
      ? 0
      : edgeScrollSpeed({
          bottom: block.gridBottom,
          top: block.gridTop,
          y: at.y,
        });
  const side =
    block.part === "body" || block.part === "days"
      ? edgePageDirection({
          left: TIME_GUTTER_WIDTH_PT,
          right: screenWidth,
          x: at.x,
        })
      : 0;
  return {
    direction: isHeadedTo(side, at.x - block.fingerX) ? side : 0,
    speed: isHeadedTo(speed, at.y - block.fingerY) ? speed : 0,
  };
}

/** What a held block's gesture is told as the drag goes on. */
interface DragListener {
  /** The finger let go, or the system took the touch away (`canceled`). */
  onDrop: (change: BlockChange, canceled: boolean) => void;
  /** The block moved a step, with the grid scrolled `scrollTop` points. */
  onStep: (change: BlockChange, scrollTop: number) => void;
}

/**
 * One drag of a block on the calendar's grid, or of a bar in its all-day
 * row, followed on the UI thread:
 * the block's 15-minute and day steps, the grid's scroll while it is held
 * near the top or bottom edge, and the page turn while it is held at a
 * side. Only one block is dragged at a time, so the grid has one session
 * and the block being dragged takes its `style`.
 */
export function useDragSession({
  active,
  hourHeight,
  pager: { count, dayWidth, position, rest, slide },
  scrollRef,
  scrollTop,
  viewportHeight,
}: {
  /** Whether a block is being dragged, as the screen knows it. */
  active: boolean;
  hourHeight: number;
  pager: Pick<DayPager, "count" | "dayWidth" | "position" | "rest" | "slide">;
  scrollRef: AnimatedRef<Animated.ScrollView>;
  /** How far the grid is scrolled, in points from midnight. */
  scrollTop: SharedValue<number>;
  /** The height of the grid's part on screen, tab bar included. */
  viewportHeight: SharedValue<number>;
}) {
  const { width: screenWidth } = useWindowDimensions();
  // The grid runs under the tab bar, which the bottom inset is as tall as.
  const { bottom: tabBarHeight } = useSafeAreaInsets();
  const held = useSharedValue<Held | null>(null);
  const finger = useSharedValue<Point>({ x: 0, y: 0 });
  const change = useSharedValue(NO_CHANGE);
  /** The dragged block's height as it was taken; kept after the drop. */
  const drawn = useSharedValue({ height: 0, minHeight: 0 });
  /**
   * How far the grid is scrolled, as this session scrolls it. `scrollTop`
   * hears of a scroll a frame late, which would hold the block a step
   * behind.
   */
  const scrolled = useSharedValue(0);
  /** How long the finger has been at a side edge, and how long turns a page. */
  const turn = useSharedValue({
    direction: 0,
    heldMs: 0,
    waitMs: FIRST_PAGE_MS,
  });
  /** The finger has let go, and the drop waits for a page turn to land. */
  const dropping = useSharedValue<"canceled" | "dropped" | null>(null);
  const listener = useRef<DragListener | null>(null);

  const session = useMemo(() => {
    const onStep = (next: BlockChange, at: number) =>
      listener.current?.onStep(next, at);
    const onDrop = (next: BlockChange, canceled: boolean) =>
      listener.current?.onDrop(next, canceled);
    const isLanded = () => {
      "worklet";
      return Math.abs(position.get() - rest.get()) * dayWidth < LANDED_PT;
    };

    return {
      /** Tells the block's gesture where the block was dropped. */
      drop: (canceled: boolean) => {
        "worklet";
        scheduleOnRN(onDrop, change.get(), canceled);
      },
      /** Moves the block to where the finger, the scroll and the page put it. */
      follow: () => {
        "worklet";
        const block = held.get();
        if (!block) {
          return;
        }
        const { x, y } = finger.get();
        // The day under the finger on the page shown, or the page being
        // turned to.
        const days =
          rest.get() +
          columnUnder(x - TIME_GUTTER_WIDTH_PT, dayWidth, count) -
          block.slot;
        const travelMinutes =
          (travelInView(block, y, scrolled.get(), hourHeight) * 60) /
          hourHeight;
        const next =
          block.part === "start" || block.part === "end"
            ? snapBlockResize({
                edge: block.part,
                endMinutes: block.endMinutes,
                startMinutes: block.startMinutes,
                travelMinutes,
              })
            : {
                days,
                lengthen: 0,
                // An all-day bar moves by whole days only.
                minutes:
                  block.part === "days"
                    ? 0
                    : snapBlockMove({
                        startMinutes: block.startMinutes,
                        travelMinutes,
                      }),
              };
        const last = change.get();
        if (
          next.days !== last.days ||
          next.minutes !== last.minutes ||
          next.lengthen !== last.lengthen
        ) {
          change.set(next);
          scheduleOnRN(onStep, next, scrolled.get());
        }
      },
      /**
       * A finger took a block at `at`, in window points. `columnLeft` is
       * the left edge of the block's day there, for a block that can move
       * to another day. Returns how far the grid is scrolled, or null when
       * the finger already has another part: a touch on a handle is on the
       * block's body too, and the handle has it first.
       */
      grab: (block: Grab, at: Point, columnLeft = 0): number | null => {
        "worklet";
        if (held.get()) {
          return null;
        }
        const grid = measure(scrollRef);
        const gridTop = grid?.pageY ?? 0;
        scrolled.set(scrollTop.get());
        finger.set(at);
        change.set(NO_CHANGE);
        drawn.set({ height: block.height, minHeight: block.minHeight });
        dropping.set(null);
        turn.set({ direction: 0, heldMs: 0, waitMs: FIRST_PAGE_MS });
        held.set({
          ...block,
          fingerX: at.x,
          fingerY: at.y,
          gridBottom: gridTop + (grid?.height ?? 0) - tabBarHeight,
          gridTop,
          scrollTop: scrollTop.get(),
          slot: Math.round(
            position.get() + (columnLeft - TIME_GUTTER_WIDTH_PT) / dayWidth
          ),
        });
        return scrollTop.get();
      },
      isLanded,
      /** The block's gesture, on the JS thread, hears of this drag. */
      listen: (next: DragListener) => {
        listener.current = next;
      },
      /**
       * The finger let go of `part`. The drop is told once the days have
       * stopped turning, so the block lands on a day that is where it shows.
       */
      release: (part: Grab["part"], canceled: boolean) => {
        "worklet";
        if (held.get()?.part !== part) {
          return;
        }
        held.set(null);
        if (canceled) {
          change.set(NO_CHANGE);
        }
        if (isLanded()) {
          scheduleOnRN(onDrop, change.get(), canceled);
        } else {
          dropping.set(canceled ? "canceled" : "dropped");
        }
      },
      /**
       * Draws the block where it was before the drag, then calls `then`:
       * for a change that isn't saved after all.
       */
      undo: (then: () => void) => {
        scheduleOnUI(() => {
          "worklet";
          change.set(NO_CHANGE);
          scheduleOnRN(then);
        });
      },
    };
  }, [
    change,
    count,
    dayWidth,
    drawn,
    dropping,
    finger,
    held,
    hourHeight,
    position,
    rest,
    scrollRef,
    scrollTop,
    scrolled,
    tabBarHeight,
    turn,
  ]);

  // While a block is held: scrolls the grid under a finger near its top or
  // bottom edge, and turns the page under one held at a side.
  const frame = useFrameCallback(({ timeSincePreviousFrame }) => {
    "worklet";
    const drop = dropping.get();
    if (drop && session.isLanded()) {
      dropping.set(null);
      session.drop(drop === "canceled");
    }
    const block = held.get();
    if (!block) {
      return;
    }
    const elapsedMs = timeSincePreviousFrame ?? 0;
    const { direction, speed } = edgePull(block, finger.get(), screenWidth);
    const next = Math.min(
      Math.max(scrolled.get() + (speed * elapsedMs) / 1000, 0),
      furthestScrollTop(hourHeight, viewportHeight.get(), tabBarHeight)
    );
    if (next !== scrolled.get()) {
      scrolled.set(next);
      scrollTo(scrollRef, 0, next, false);
    }
    const waited = turn.get();
    if (direction === 0 || direction !== waited.direction) {
      turn.set({ direction, heldMs: 0, waitMs: FIRST_PAGE_MS });
    } else if (waited.heldMs + elapsedMs < waited.waitMs) {
      turn.set({ ...waited, heldMs: waited.heldMs + elapsedMs });
    } else if (session.isLanded()) {
      slide(direction, 0);
      turn.set({ direction, heldMs: 0, waitMs: NEXT_PAGE_MS });
    }
    session.follow();
  }, false);
  useEffect(() => {
    frame.setActive(active);
  }, [active, frame]);

  /**
   * How the block being dragged is drawn: moved by its steps, and kept in
   * the finger's column while the days turn under it.
   */
  const style = useAnimatedStyle(() => {
    const { days, lengthen, minutes } = change.get();
    const { height, minHeight } = drawn.get();
    return {
      height: Math.max(height + (lengthen * hourHeight) / 60, minHeight),
      transform: [
        { translateX: (position.get() - rest.get() + days) * dayWidth },
        { translateY: (minutes * hourHeight) / 60 },
      ],
    };
  });

  return useMemo(
    () => ({
      grab: session.grab,
      listen: session.listen,
      /** The finger that has `part` moved to `at`, in window points. */
      move: (part: Grab["part"], at: Point) => {
        "worklet";
        if (held.get()?.part !== part) {
          return;
        }
        finger.set(at);
        session.follow();
      },
      release: session.release,
      style,
      undo: session.undo,
    }),
    [finger, held, session, style]
  );
}

export type DragSession = ReturnType<typeof useDragSession>;

export const DragSessionContext = createContext<DragSession | null>(null);

/** The calendar's drag session, for a block or an all-day bar on it. */
export function useGridDrag(): DragSession {
  const session = use(DragSessionContext);
  if (!session) {
    throw new Error("A calendar block needs the grid's drag session");
  }
  return session;
}
