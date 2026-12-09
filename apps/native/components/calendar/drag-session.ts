import * as Haptics from "expo-haptics";
import { atom } from "jotai";
import { createContext, use, useEffect, useMemo, useRef } from "react";
import type Animated from "react-native-reanimated";
import type { AnimatedRef, SharedValue } from "react-native-reanimated";
import {
  Easing,
  measure,
  scrollTo,
  useAnimatedStyle,
  useFrameCallback,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnRN, scheduleOnUI } from "react-native-worklets";
import type { SidebarDrop } from "../workspace/task-drag";
import type { BlockChange, BlockEdge } from "./block-drag";
import {
  carriedChange,
  columnUnder,
  edgePageDirection,
  edgeScrollSpeed,
  isHeadedTo,
  isOverAllDayRow,
  snapBlockResize,
} from "./block-drag";
import type { DayPager } from "./day-strip";
import { LANDED_PT, TIME_GUTTER_WIDTH_PT } from "./day-strip";
import { furthestScrollTop } from "./time-grid";

function selectionHaptic() {
  Haptics.selectionAsync().catch(() => undefined);
}

/**
 * Whether a finger is dragging a block of the calendar's grid, one of its
 * handles, or a bar of its all-day row: for what gets out of a drag's way.
 */
export const blockDraggingAtom = atom(false);

/** A block held at a side edge pages after this long, and again after this long. */
const FIRST_PAGE_MS = 500;
const NEXT_PAGE_MS = 900;

/** This much of a dragged block stays above the tab bar. */
const KEPT_IN_VIEW_PT = 30;

/** A block's top is this far under its start: half the gap between blocks. */
const BLOCK_GAP_PT = 0.5;

/** How long a carried block takes to change shape between the hours and the row. */
const RESHAPE_MS = 150;
/** The app's ease-out for something that changes on its own. */
const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);

interface Point {
  x: number;
  y: number;
}

/** Where a carried block is drawn, and its size. */
export interface Frame {
  height: number;
  left: number;
  top: number;
  width: number;
}

/** The block a finger took, as it is drawn, and the part of it taken. */
export interface Grab {
  /** Minutes from midnight to the block's bottom on its day. */
  endMinutes: number;
  /** Whether it was taken from the all-day row: a bar, with days and no time. */
  fromRow: boolean;
  /** The block's height, and the least it is drawn tall. */
  height: number;
  /**
   * How it is drawn while it is carried over the hours: `left` from the
   * left edge of the day under the finger.
   */
  hours: Pick<Frame, "height" | "left" | "width">;
  minHeight: number;
  /** Its body, which carries it, or the edge a handle drags. */
  part: "body" | BlockEdge;
  /**
   * How it is drawn while it is carried in the all-day row: `top` from the
   * row's top, and `left` from the left edge of its first day.
   */
  row: Frame;
  /** Which of its days in the row the finger has, counted from the first. */
  rowDay: number;
  /** Minutes from midnight to the block's top on its day. */
  startMinutes: number;
  /** A task's block, which can be let go on the sidebar to unschedule it. */
  unschedulable?: boolean;
}

interface Held extends Grab {
  /** Where the finger took it, and how far the grid was scrolled then. */
  fingerX: number;
  fingerY: number;
  scrollTop: number;
  /** The slot, in the day strip, of the day the finger took it on. */
  slot: number;
}

/** Where the calendar's parts are on screen, in window points. */
interface Bounds {
  /** The hours' part on screen: from under the all-day row to the tab bar. */
  gridBottom: number;
  /** Its sides: beside a sidebar, the grid doesn't start at the window's left. */
  gridLeft: number;
  gridRight: number;
  gridTop: number;
  /** The top of the all-day row, where the carry layer starts. */
  rowTop: number;
}

/** A block's change before a drag has moved it. */
function unchanged(block: Pick<Grab, "fromRow">): BlockChange {
  "worklet";
  return { allDay: block.fromRow, days: 0, lengthen: 0, minutes: 0 };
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
  hourHeight: number,
  { gridBottom, gridTop }: Bounds
): number {
  "worklet";
  const edgePt =
    ((block.part === "end" ? block.endMinutes : block.startMinutes) *
      hourHeight) /
    60;
  const room =
    gridBottom - gridTop - (block.part === "end" ? 0 : KEPT_IN_VIEW_PT);
  return Math.min(
    Math.max(
      fingerY - block.fingerY + scrolledTo - block.scrollTop,
      scrolledTo - edgePt
    ),
    scrolledTo + room - edgePt
  );
}

/**
 * What a held block does at the edges with the finger at `to`: how fast it
 * scrolls the grid, in points a second, and which way it turns the page
 * (-1, 0 or 1). A handle turns no page, and nothing in the all-day row,
 * which is above the grid, scrolls it. The finger has to have come 12pt
 * toward an edge from the furthest it has been from it (`reach`), so
 * something taken near an edge, or carried down out of the row past the
 * grid's top, doesn't scroll or page at once.
 */
function edgePull({
  block,
  bounds: { gridBottom, gridLeft, gridRight, gridTop },
  inRow,
  reach,
  to,
}: {
  block: Held;
  bounds: Bounds;
  inRow: boolean;
  reach: { bottom: number; top: number };
  to: Point;
}) {
  "worklet";
  const toward = inRow
    ? 0
    : edgeScrollSpeed({ bottom: gridBottom, top: gridTop, y: to.y });
  const side =
    block.part === "body"
      ? edgePageDirection({
          left: gridLeft + TIME_GUTTER_WIDTH_PT,
          right: gridRight,
          x: to.x,
        })
      : 0;
  return {
    direction: isHeadedTo(side, to.x - block.fingerX) ? side : 0,
    speed: isHeadedTo(toward, to.y - (toward < 0 ? reach.bottom : reach.top))
      ? toward
      : 0,
  };
}

/** What a held block's gesture is told as the drag goes on. */
interface DragListener {
  /**
   * The finger let go, or the system took the touch away (`canceled`).
   * `onSidebar`: it let go of a task's block over the sidebar.
   */
  onDrop: (change: BlockChange, canceled: boolean, onSidebar: boolean) => void;
  /** What is dragged moved a step, with the grid scrolled `scrollTop` points. */
  onStep: (change: BlockChange, scrollTop: number) => void;
}

/**
 * One drag on the calendar, followed on the UI thread: of a block of the
 * grid or a bar of the all-day row by its body, which carries it to another
 * time, another day, or from the hours into the row and back, or of a
 * block's handle, which moves one edge. It works out the 15-minute and day
 * steps, scrolls the grid while the finger is near its top or bottom edge,
 * and turns the page while it is at a side. Only one thing is dragged at a
 * time, so the calendar has one session: a carried block is drawn by the
 * one carry layer (`carriedStyle`), and a block whose handle is dragged
 * takes `style`.
 */
export function useDragSession({
  active,
  hourHeight,
  layerRef,
  pager: { count, dayWidth, position, rest, slide },
  scrollRef,
  scrollTop,
  sidebar,
  viewportHeight,
}: {
  /** Whether a block is being dragged, as the screen knows it. */
  active: boolean;
  hourHeight: number;
  /**
   * The layer that draws a carried block, over the all-day row and the
   * hours, from the row's top.
   */
  layerRef: AnimatedRef<Animated.View>;
  pager: Pick<DayPager, "count" | "dayWidth" | "position" | "rest" | "slide">;
  scrollRef: AnimatedRef<Animated.ScrollView>;
  /** How far the grid is scrolled, in points from midnight. */
  scrollTop: SharedValue<number>;
  /** The workspace's sidebar, where a task's block can be let go; null on a phone. */
  sidebar: Pick<SidebarDrop, "edge" | "finger" | "over"> | null;
  /** The height of the grid's part on screen, tab bar included. */
  viewportHeight: SharedValue<number>;
}) {
  // The grid runs under the tab bar, which the bottom inset is as tall as.
  const { bottom: tabBarHeight } = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  const held = useSharedValue<Held | null>(null);
  const noSidebarEdge = useSharedValue(0);
  const noSidebarOver = useSharedValue(false);
  const sidebarEdge = sidebar?.edge ?? noSidebarEdge;
  const overSidebar = sidebar?.over ?? noSidebarOver;
  /** The block last taken, as it was taken; kept after the drop. */
  const taken = useSharedValue<Held | null>(null);
  // In the workspace, the sidebar's card under the finger reads it too.
  const ownFinger = useSharedValue<Point>({ x: 0, y: 0 });
  const finger = sidebar?.finger ?? ownFinger;
  /** The highest and lowest the finger has been since it took the block. */
  const reach = useSharedValue({ bottom: 0, top: 0 });
  const change = useSharedValue<BlockChange>(unchanged({ fromRow: false }));
  const bounds = useSharedValue<Bounds>({
    gridBottom: 0,
    gridLeft: 0,
    gridRight: 0,
    gridTop: 0,
    rowTop: 0,
  });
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
  /**
   * A carried block changing shape between the hours and the row: the
   * frame it had when it crossed, and how far it is from that to its new
   * one, 0 to 1.
   */
  const reshapedFrom = useSharedValue<Frame>({
    height: 0,
    left: 0,
    top: 0,
    width: 0,
  });
  const reshaped = useSharedValue(1);
  const listener = useRef<DragListener | null>(null);

  const session = useMemo(() => {
    const onStep = (next: BlockChange, at: number) =>
      listener.current?.onStep(next, at);
    const onDrop = (next: BlockChange, canceled: boolean, onSidebar = false) =>
      listener.current?.onDrop(next, canceled, onSidebar);
    /** Whether a task's block in hand is over the sidebar, at `x`. */
    const noteSidebar = (block: Held, x: number) => {
      "worklet";
      const isOver =
        block.part === "body" &&
        block.unschedulable === true &&
        x < sidebarEdge.get();
      if (isOver !== overSidebar.get()) {
        overSidebar.set(isOver);
        if (isOver) {
          scheduleOnRN(selectionHaptic);
        }
      }
    };
    const isLanded = () => {
      "worklet";
      return Math.abs(position.get() - rest.get()) * dayWidth < LANDED_PT;
    };
    /** Reads where the grid and the all-day row are now. */
    const findBounds = () => {
      "worklet";
      const grid = measure(scrollRef);
      const gridTop = grid?.pageY ?? 0;
      const gridLeft = grid?.pageX ?? 0;
      bounds.set({
        gridBottom: gridTop + (grid?.height ?? 0) - tabBarHeight,
        gridLeft,
        gridRight: gridLeft + (grid?.width ?? 0),
        gridTop,
        rowTop: measure(layerRef)?.pageY ?? 0,
      });
    };
    /**
     * Where the carry layer draws `block` after `to`, in the layer's own
     * points: in its slot of the hours, or as a bar in the all-day row's
     * first lane.
     */
    const placeOf = (block: Held, to: BlockChange): Frame => {
      "worklet";
      const { gridTop, rowTop } = bounds.get();
      // Kept in the finger's column while the days turn under it.
      const dayLeft = (block.slot + to.days - rest.get()) * dayWidth;
      if (to.allDay) {
        return {
          height: block.row.height,
          left: dayLeft - block.rowDay * dayWidth + block.row.left,
          top: block.row.top,
          width: block.row.width,
        };
      }
      const startMinutes =
        (block.fromRow ? 0 : block.startMinutes) + to.minutes;
      // After the drop the grid is the user's to scroll again.
      const scrolledTo = held.get() ? scrolled.get() : scrollTop.get();
      return {
        height: block.hours.height,
        left: dayLeft + block.hours.left,
        top:
          gridTop -
          rowTop +
          (startMinutes * hourHeight) / 60 +
          BLOCK_GAP_PT -
          scrolledTo,
        width: block.hours.width,
      };
    };
    /** `placeOf`, on its way there from the shape it had in the other area. */
    const frameOf = (block: Held, to: BlockChange): Frame => {
      "worklet";
      const place = placeOf(block, to);
      const done = reshaped.get();
      if (done >= 1) {
        return place;
      }
      const from = reshapedFrom.get();
      const between = (a: number, b: number) => a + (b - a) * done;
      return {
        height: between(from.height, place.height),
        left: between(from.left, place.left),
        top: between(from.top, place.top),
        width: between(from.width, place.width),
      };
    };

    return {
      /** Tells the block's gesture where the block was dropped. */
      drop: (canceled: boolean) => {
        "worklet";
        scheduleOnRN(onDrop, change.get(), canceled);
      },
      findBounds,
      /** Moves the block to where the finger, the scroll and the page put it. */
      follow: () => {
        "worklet";
        const block = held.get();
        if (!block) {
          return;
        }
        const { x, y } = finger.get();
        noteSidebar(block, x);
        const last = change.get();
        const area = bounds.get();
        let next: BlockChange;
        if (block.part === "body") {
          next = carriedChange({
            // The day under the finger on the page shown, or the page
            // being turned to.
            days:
              rest.get() +
              columnUnder(
                x - area.gridLeft - TIME_GUTTER_WIDTH_PT,
                dayWidth,
                count
              ) -
              block.slot,
            // A bar's new block keeps its top above the tab bar.
            fingerMinutes:
              ((Math.min(y, area.gridBottom - KEPT_IN_VIEW_PT) -
                area.gridTop +
                scrolled.get()) *
                60) /
              hourHeight,
            fromRow: block.fromRow,
            overRow: isOverAllDayRow(y, area.gridTop, last.allDay),
            startMinutes: block.startMinutes,
            travelMinutes:
              (travelInView(block, y, scrolled.get(), hourHeight, area) * 60) /
              hourHeight,
          });
        } else {
          next = snapBlockResize({
            edge: block.part,
            endMinutes: block.endMinutes,
            startMinutes: block.startMinutes,
            travelMinutes:
              (travelInView(block, y, scrolled.get(), hourHeight, area) * 60) /
              hourHeight,
          });
        }
        // Over the sidebar it is going off the calendar, not to a time:
        // it waits, veiled, at its own.
        if (overSidebar.get()) {
          next = unchanged(block);
        }
        if (
          next.allDay === last.allDay &&
          next.days === last.days &&
          next.minutes === last.minutes &&
          next.lengthen === last.lengthen
        ) {
          return;
        }
        if (next.allDay !== last.allDay) {
          reshapedFrom.set(frameOf(block, last));
          reshaped.set(0);
          reshaped.set(
            withTiming(1, {
              duration: reducedMotion ? 0 : RESHAPE_MS,
              easing: EASE_OUT,
            })
          );
        }
        change.set(next);
        scheduleOnRN(onStep, next, scrolled.get());
      },
      frameOf,
      /**
       * A finger took a block at `at`, in window points. `columnLeft` is
       * the left edge there of the day it took the block on, also in window
       * points, for a block that can move to another day. Returns how far
       * the grid is scrolled, or null when the finger already has another
       * part: a touch on a handle is on the block's body too, and the handle
       * has it first.
       */
      grab: (block: Grab, at: Point, columnLeft = 0): number | null => {
        "worklet";
        if (held.get()) {
          return null;
        }
        findBounds();
        scrolled.set(scrollTop.get());
        finger.set(at);
        reach.set({ bottom: at.y, top: at.y });
        change.set(unchanged(block));
        reshaped.set(1);
        dropping.set(null);
        turn.set({ direction: 0, heldMs: 0, waitMs: FIRST_PAGE_MS });
        const taking = {
          ...block,
          fingerX: at.x,
          fingerY: at.y,
          scrollTop: scrollTop.get(),
          slot: Math.round(
            position.get() +
              (columnLeft - bounds.get().gridLeft - TIME_GUTTER_WIDTH_PT) /
                dayWidth
          ),
        };
        held.set(taking);
        taken.set(taking);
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
        const block = held.get();
        if (block?.part !== part) {
          return;
        }
        held.set(null);
        if (canceled) {
          change.set(unchanged(block));
        }
        if (overSidebar.get()) {
          overSidebar.set(false);
          scheduleOnRN(onDrop, change.get(), canceled, !canceled);
          return;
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
          const block = taken.get();
          if (block) {
            change.set(unchanged(block));
          }
          scheduleOnRN(then);
        });
      },
    };
  }, [
    bounds,
    change,
    count,
    dayWidth,
    dropping,
    finger,
    held,
    hourHeight,
    layerRef,
    overSidebar,
    position,
    reach,
    reducedMotion,
    reshaped,
    reshapedFrom,
    rest,
    scrollRef,
    scrollTop,
    scrolled,
    sidebarEdge,
    tabBarHeight,
    taken,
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
    // The rows above the grid change height while a page turns.
    session.findBounds();
    const elapsedMs = timeSincePreviousFrame ?? 0;
    const pull = edgePull({
      block,
      bounds: bounds.get(),
      inRow: change.get().allDay,
      reach: reach.get(),
      to: finger.get(),
    });
    // Over the sidebar, it is on its way out of the calendar: it neither
    // scrolls the grid nor turns the page.
    const outward = overSidebar.get();
    const speed = outward ? 0 : pull.speed;
    const direction = outward ? 0 : pull.direction;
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

  /** How a block whose handle is dragged is drawn: its edge moved by its steps. */
  const style = useAnimatedStyle(() => {
    const { lengthen, minutes } = change.get();
    const block = taken.get();
    return {
      height: Math.max(
        (block?.height ?? 0) + (lengthen * hourHeight) / 60,
        block?.minHeight ?? 0
      ),
      transform: [{ translateY: (minutes * hourHeight) / 60 }],
    };
  });

  /** Where the carry layer draws the block a finger has by its body. */
  const carriedStyle = useAnimatedStyle(() => {
    const block = taken.get();
    return block
      ? session.frameOf(block, change.get())
      : { height: 0, left: 0, top: 0, width: 0 };
  });

  return useMemo(
    () => ({
      carriedStyle,
      /** What the drag has changed so far, on the UI thread. */
      change,
      grab: session.grab,
      listen: session.listen,
      /** The finger that has `part` moved to `at`, in window points. */
      move: (part: Grab["part"], at: Point) => {
        "worklet";
        if (held.get()?.part !== part) {
          return;
        }
        finger.set(at);
        const { bottom, top } = reach.get();
        reach.set({ bottom: Math.max(bottom, at.y), top: Math.min(top, at.y) });
        session.follow();
      },
      /** Whether the block in hand is over the sidebar. */
      overSidebar,
      release: session.release,
      style,
      undo: session.undo,
    }),
    [carriedStyle, change, finger, held, overSidebar, reach, session, style]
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
