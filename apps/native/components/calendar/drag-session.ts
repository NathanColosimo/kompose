import { edgeScrollSpeed, isHeadedTo } from "@kompose/state/edge-scroll";
import { atom } from "jotai";
import { createContext, use, useEffect, useMemo, useRef } from "react";
import type Animated from "react-native-reanimated";
import type { AnimatedRef, SharedValue } from "react-native-reanimated";
import {
  measure,
  scrollTo,
  useAnimatedStyle,
  useDerivedValue,
  useFrameCallback,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnRN, scheduleOnUI } from "react-native-worklets";
import { EASE_OUT } from "@/lib/easing";
import type { BlockChange, BlockEdge } from "./block-drag";
import {
  BLOCK_GAP_PT,
  carriedChange,
  columnUnder,
  edgePageDirection,
  INTO_TRAY,
  isOtherArea,
  isOverAllDayRow,
  isOverTray,
  isOverTrayButtonCorner,
  isSameChange,
  resizedHeight,
  snapBlockResize,
  timeTagTop,
  unmoved,
} from "./block-drag";
import { hasLanded } from "./day-paging";
import type { DayPager } from "./day-strip";
import { TIME_GUTTER_WIDTH_PT } from "./day-strip";
import { furthestScrollTop } from "./time-grid";
import { useBesideTabBar } from "./today-button";

/** A block, one of its handles, or an all-day bar is being dragged. */
export const blockDraggingAtom = atom(false);

/**
 * The workspace's sidebar, which is the tray there: its right edge in
 * window points while it is shown, else 0. Null on a phone.
 */
export const SidebarRightContext = createContext<SharedValue<number> | null>(
  null
);

/** A block held at a side edge pages after this long, and again after this long. */
const FIRST_PAGE_MS = 500;
const NEXT_PAGE_MS = 900;

/**
 * Until a finger is this far from where it took a block, it rests, and
 * nothing moves, scrolls or saves, whatever the page does under it. Less
 * than a quarter hour at any zoom, so the block's first step stays one slot.
 */
const RESTING_PT = 8;

/** This much of a dragged block stays above the tab bar. */
const KEPT_IN_VIEW_PT = 30;

/** A finger this near the tray's button, past its right side, is on it. */
const TRAY_BUTTON_SLOP_PT = 8;

/** How long a carried block takes to change shape between the hours and the row. */
const RESHAPE_MS = 150;

interface Point {
  x: number;
  y: number;
}

interface Frame {
  height: number;
  left: number;
  top: number;
  width: number;
}

export interface Grab {
  /** The gesture that takes it, by its `useId`: as it unmounts, it lets go. */
  by: string;
  /** Minutes from midnight to the block's bottom on its day. */
  endMinutes: number;
  /** Whether it was taken from the all-day row: a bar, with days and no time. */
  fromRow: boolean;
  /** Taken from the tray: carried as a bar out of the row is, and it starts in the tray. */
  fromTray?: boolean;
  /** The block's height, and the least it is drawn tall. */
  height: number;
  /** As drawn while carried over the hours: `left` is from the day's left edge. */
  hours: Pick<Frame, "height" | "left" | "width">;
  minHeight: number;
  /** Its body, which carries it, or the edge a handle drags. */
  part: "body" | BlockEdge;
  /**
   * As drawn while carried in the all-day row: `top` is from the row's top,
   * `left` from its first day's left edge.
   */
  row: Frame;
  /** Which of its days in the row the finger has, counted from the first. */
  rowDay: number;
  /** Minutes from midnight to the block's top, zero for a bar or a tray task. */
  startMinutes: number;
  /** A task, which the tray takes. */
  toTray?: boolean;
}

const NO_FRAME: Frame = { height: 0, left: 0, top: 0, width: 0 };

interface Held extends Grab {
  /** The day the finger took it on, counted as the pager's `originDay` is. */
  day: number;
  /** Where the finger took it, how tall the rows were and how far the grid was scrolled then. */
  fingerX: number;
  fingerY: number;
  rowsHeight: number;
  scrollTop: number;
}

/** Where the calendar's parts are on screen, in window points. */
interface Bounds {
  /** The hours' part on screen ends at the tab bar, or at the tray over it. */
  gridBottom: number;
  /** Its sides: beside the workspace's sidebar it isn't the window's. */
  gridLeft: number;
  gridRight: number;
  gridTop: number;
  /** The first of the hours on screen: the rows lie over the grid's top. */
  hoursTop: number;
  /** The top of the all-day row, where the carry layer starts. */
  rowTop: number;
}

interface DragListener {
  /** The finger let go, or the system took the touch away (`canceled`). */
  onDrop: (change: BlockChange, canceled: boolean) => void;
  onStep: (change: BlockChange) => void;
}

/**
 * The calendar's one drag, followed on the UI thread. A carried block is
 * drawn by the carry layer (`carriedStyle`), and a block whose handle is
 * dragged takes `style`.
 */
export function useDragSession({
  active,
  hourHeight,
  layerRef,
  pager: { count, dayWidth, originDay, position, rest, slide },
  rowsHeight,
  scrollRef,
  scrollTop,
  trayHeight,
  viewportHeight,
}: {
  /** Whether a block is being dragged, as the screen knows it. */
  active: boolean;
  hourHeight: number;
  /** The carry layer, which starts at the all-day row's top. */
  layerRef: AnimatedRef<Animated.View>;
  pager: Pick<
    DayPager,
    "count" | "dayWidth" | "originDay" | "position" | "rest" | "slide"
  >;
  /** How much of the grid's top the days' header and all-day row cover. */
  rowsHeight: SharedValue<number>;
  scrollRef: AnimatedRef<Animated.ScrollView>;
  /** How far the grid is scrolled, in points from midnight. */
  scrollTop: SharedValue<number>;
  /** The height of the grid's part on screen, tab bar included. */
  viewportHeight: SharedValue<number>;
  /** How much of the grid's bottom, over the tab bar, the tray covers. */
  trayHeight: SharedValue<number>;
}) {
  const trayButton = useBesideTabBar();
  const trayButtonRight =
    trayButton.side + trayButton.size + TRAY_BUTTON_SLOP_PT;
  const sidebarRight = use(SidebarRightContext);
  // The grid runs under the tab bar, which the bottom inset is as tall as.
  const { bottom: tabBarHeight } = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  const held = useSharedValue<Held | null>(null);
  /** The block last taken, as it was taken; kept after the drop. */
  const taken = useSharedValue<Held | null>(null);
  const finger = useSharedValue<Point>({ x: 0, y: 0 });
  /**
   * The highest and lowest the finger has been since it took the block;
   * null while it rests.
   */
  const reach = useSharedValue<{ bottom: number; top: number } | null>(null);
  const change = useSharedValue<BlockChange>(unmoved({ fromRow: false }));
  const bounds = useSharedValue<Bounds>({
    gridBottom: 0,
    gridLeft: 0,
    gridRight: 0,
    gridTop: 0,
    hoursTop: 0,
    rowTop: 0,
  });
  /**
   * How far this session has scrolled the grid. `scrollTop` hears of a
   * scroll a frame late, which would hold the block a step behind.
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
   * frame it had when it crossed, and how far along it is, 0 to 1.
   */
  const reshapedFrom = useSharedValue(NO_FRAME);
  const reshaped = useSharedValue(1);
  const listener = useRef<DragListener | null>(null);

  const session = useMemo(() => {
    const onStep = (next: BlockChange) => listener.current?.onStep(next);
    const onDrop = (next: BlockChange, canceled: boolean) =>
      listener.current?.onDrop(next, canceled);
    const isLanded = () => {
      "worklet";
      return hasLanded(position.get(), rest.get(), dayWidth);
    };
    const findBounds = () => {
      "worklet";
      const grid = measure(scrollRef);
      const gridTop = grid?.pageY ?? 0;
      const gridLeft = grid?.pageX ?? 0;
      bounds.set({
        gridBottom:
          gridTop + (grid?.height ?? 0) - tabBarHeight - trayHeight.get(),
        gridLeft,
        gridRight: gridLeft + (grid?.width ?? 0),
        gridTop,
        hoursTop: gridTop + rowsHeight.get(),
        rowTop: measure(layerRef)?.pageY ?? 0,
      });
    };
    /**
     * In the carry layer's own points. Over the tray, where the layer
     * doesn't draw it, it is its block around the finger, which it grows
     * out of on the way to the hours.
     */
    const placeOf = (block: Held, to: BlockChange): Frame => {
      "worklet";
      const { gridTop, rowTop } = bounds.get();
      if (to.tray) {
        const at = finger.get();
        return {
          height: block.hours.height,
          left:
            at.x -
            bounds.get().gridLeft -
            TIME_GUTTER_WIDTH_PT -
            block.hours.width / 2,
          top: at.y - rowTop - block.hours.height / 2,
          width: block.hours.width,
        };
      }
      // Kept in the finger's column while the days turn under it.
      const dayLeft =
        (block.day + to.days - originDay.get() - rest.get()) * dayWidth;
      if (to.allDay) {
        return {
          height: block.row.height,
          left: dayLeft - block.rowDay * dayWidth + block.row.left,
          top: block.row.top,
          width: block.row.width,
        };
      }
      const startMinutes = block.startMinutes + to.minutes;
      // After the drop the grid is the user's to scroll again.
      const scrolledTo = held.get() ? scrolled.get() : scrollTop.get();
      return {
        height: block.hours.height,
        left: dayLeft + block.hours.left,
        top:
          gridTop -
          rowTop +
          (startMinutes * hourHeight) / 60 +
          BLOCK_GAP_PT / 2 -
          scrolledTo,
        width: block.hours.width,
      };
    };
    /** On the way to `place` from the shape it had in the other area. */
    const reshaping = (place: Frame): Frame => {
      "worklet";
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

    /**
     * Over the open tray, or the closed tray's button. A handle is no
     * carry: it scrolls the grid there, as anywhere at the bottom.
     */
    const isOverTrayWith = (block: Held) => {
      "worklet";
      const { x, y } = finger.get();
      if (sidebarRight && block.part === "body") {
        const right = sidebarRight.get();
        if (right > 0) {
          return x < right;
        }
        // Hidden, the sidebar is brought out by a task over the hours'
        // labels, as the closed tray's button takes one.
        return (
          block.toTray === true &&
          x < bounds.get().gridLeft + TIME_GUTTER_WIDTH_PT
        );
      }
      const isOpen = trayHeight.get() > 0;
      return (
        block.part === "body" &&
        isOverTray({
          buttonRight: trayButtonRight,
          gridBottom: bounds.get().gridBottom,
          isOpen,
          x,
          y,
        })
      );
    };

    const holdsGridStill = (block: Held) => {
      "worklet";
      if (isOverTrayWith(block)) {
        return true;
      }
      const { x, y } = finger.get();
      return (
        block.part === "body" &&
        trayHeight.get() === 0 &&
        !sidebarRight &&
        isOverTrayButtonCorner({
          bottom: bounds.get().gridBottom,
          left: bounds.get().gridLeft + TIME_GUTTER_WIDTH_PT,
          x,
          y,
        })
      );
    };

    /**
     * `speed` is in points a second. A handle turns no page, and nothing
     * in the all-day row scrolls the grid. Travel up or down counts from
     * the furthest the finger has been (`reach`), so a bar carried down
     * out of the row past the grid's top doesn't scroll at once.
     */
    const edgePull = (block: Held) => {
      "worklet";
      const reached = reach.get();
      if (!reached || holdsGridStill(block)) {
        return { direction: 0, speed: 0 };
      }
      const { x, y } = finger.get();
      const { gridBottom, gridLeft, gridRight, hoursTop } = bounds.get();
      const toward = change.get().allDay
        ? 0
        : edgeScrollSpeed({ bottom: gridBottom, top: hoursTop, y });
      const side =
        block.part === "body"
          ? edgePageDirection({
              left: gridLeft + TIME_GUTTER_WIDTH_PT,
              right: gridRight,
              x,
            })
          : 0;
      const { bottom, top } = reached;
      return {
        direction: isHeadedTo(side, x - block.fingerX) ? side : 0,
        speed: isHeadedTo(toward, y - (toward < 0 ? bottom : top)) ? toward : 0,
      };
    };

    /**
     * What `block` moves (its top, or the edge it drags) stays on screen
     * however far past the grid's edge the finger is. Taken out of view, it
     * isn't pulled in: above the grid it goes with the finger, and at the
     * bottom no lower.
     */
    const travelMinutes = (block: Held, fingerY: number) => {
      "worklet";
      const { gridBottom, gridTop, hoursTop } = bounds.get();
      const covered = hoursTop - gridTop;
      const edgePt =
        ((block.part === "end" ? block.endMinutes : block.startMinutes) *
          hourHeight) /
        60;
      const room =
        gridBottom - gridTop - (block.part === "end" ? 0 : KEPT_IN_VIEW_PT);
      const takenAt = edgePt - block.scrollTop;
      const at = takenAt + fingerY - block.fingerY;
      const onScreen = Math.min(
        // A page turned to can have taller rows.
        takenAt < block.rowsHeight ? at : Math.max(at, covered),
        Math.max(room, takenAt)
      );
      const travelPt = onScreen + scrolled.get() - edgePt;
      return (travelPt * 60) / hourHeight;
    };

    const changeUnder = (block: Held, last: BlockChange): BlockChange => {
      "worklet";
      if (isOverTrayWith(block)) {
        // The open tray says why it doesn't take an event or a block. Over
        // the closed one's button, nothing would show where it is.
        return block.toTray || sidebarRight || trayHeight.get() > 0
          ? INTO_TRAY
          : unmoved(block);
      }
      const { x, y } = finger.get();
      if (block.part !== "body") {
        return snapBlockResize({
          edge: block.part,
          endMinutes: block.endMinutes,
          startMinutes: block.startMinutes,
          travelMinutes: travelMinutes(block, y),
        });
      }
      const { gridBottom, gridLeft, gridTop, hoursTop } = bounds.get();
      // The day under the finger on the page shown, or the page being turned to.
      const days =
        originDay.get() +
        rest.get() +
        columnUnder(x - gridLeft - TIME_GUTTER_WIDTH_PT, dayWidth, count) -
        block.day;
      if (isOverAllDayRow(y, hoursTop, last.allDay)) {
        return carriedChange(days);
      }
      if (block.fromRow) {
        // A bar's new block keeps its top above the tab bar.
        const top = Math.min(
          Math.max(y, hoursTop),
          gridBottom - KEPT_IN_VIEW_PT
        );
        return carriedChange(days, {
          fingerMinutes: ((top - gridTop + scrolled.get()) * 60) / hourHeight,
        });
      }
      return carriedChange(days, {
        startMinutes: block.startMinutes,
        travelMinutes: travelMinutes(block, y),
      });
    };

    return {
      /**
       * How far above the grid `block` starts at `to`, where its card would
       * cover the all-day row. One that comes out of the row into view isn't.
       */
      above: (block: Held, to: BlockChange) => {
        "worklet";
        if (to.allDay) {
          return 0;
        }
        const { gridTop, rowTop } = bounds.get();
        const place = placeOf(block, to);
        const top = Math.max(place.top, reshaping(place).top);
        return gridTop + rowsHeight.get() - rowTop - top;
      },
      drop: (canceled: boolean) => {
        "worklet";
        scheduleOnRN(onDrop, change.get(), canceled);
      },
      edgePull,
      findBounds,
      follow: () => {
        "worklet";
        const block = held.get();
        if (!(block && reach.get())) {
          return;
        }
        const last = change.get();
        const next = changeUnder(block, last);
        if (isSameChange(next, last)) {
          return;
        }
        if (isOtherArea(next, last)) {
          reshapedFrom.set(reshaping(placeOf(block, last)));
          reshaped.set(0);
          reshaped.set(
            withTiming(1, {
              duration: reducedMotion ? 0 : RESHAPE_MS,
              easing: EASE_OUT,
            })
          );
        }
        change.set(next);
        scheduleOnRN(onStep, next);
      },
      frameOf: (block: Held, to: BlockChange) => {
        "worklet";
        return reshaping(placeOf(block, to));
      },
      /**
       * `at` and `columnLeft` (the left edge of the day it was taken on;
       * without it, the first day in view) are in window points. A handle's
       * touch is on the body too, so only the first grab succeeds.
       */
      grab: (block: Grab, at: Point, columnLeft?: number): boolean => {
        "worklet";
        if (held.get()) {
          return false;
        }
        findBounds();
        const column =
          columnLeft === undefined
            ? 0
            : (columnLeft - bounds.get().gridLeft - TIME_GUTTER_WIDTH_PT) /
              dayWidth;
        scrolled.set(scrollTop.get());
        finger.set(at);
        reach.set(null);
        change.set(unmoved(block));
        reshaped.set(1);
        dropping.set(null);
        turn.set({ direction: 0, heldMs: 0, waitMs: FIRST_PAGE_MS });
        const taking = {
          ...block,
          fingerX: at.x,
          fingerY: at.y,
          rowsHeight: rowsHeight.get(),
          scrollTop: scrollTop.get(),
          day: originDay.get() + Math.round(position.get() + column),
        };
        held.set(taking);
        taken.set(taking);
        return true;
      },
      tagTop: (top: number | undefined, height: number) => {
        "worklet";
        if (top === undefined) {
          return height + 6;
        }
        const { gridBottom, gridTop, hoursTop } = bounds.get();
        const scroll = held.get() ? scrolled.get() : scrollTop.get();
        return timeTagTop(
          top - scroll - (hoursTop - gridTop),
          height,
          gridBottom - hoursTop
        );
      },
      isLanded,
      /** The block's gesture, on the JS thread, hears of this drag. */
      listen: (next: DragListener) => {
        listener.current = next;
      },
      /**
       * The drop is told once the days have stopped turning, so the block
       * lands on a day that is where it shows. An event let go of over the
       * tray is put back.
       */
      release: (part: Grab["part"], canceled: boolean) => {
        "worklet";
        const block = held.get();
        if (block?.part !== part) {
          return;
        }
        const putBack =
          canceled || (!block.toTray && change.get().tray === true);
        held.set(null);
        if (putBack) {
          change.set(unmoved(block));
        }
        if (isLanded()) {
          scheduleOnRN(onDrop, change.get(), putBack);
        } else {
          dropping.set(putBack ? "canceled" : "dropped");
        }
      },
      undo: (then: () => void) => {
        scheduleOnUI(() => {
          "worklet";
          const block = taken.get();
          if (block) {
            change.set(unmoved(block));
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
    originDay,
    held,
    hourHeight,
    layerRef,
    position,
    reach,
    reducedMotion,
    reshaped,
    reshapedFrom,
    rest,
    rowsHeight,
    scrollRef,
    scrollTop,
    scrolled,
    sidebarRight,
    tabBarHeight,
    taken,
    trayButtonRight,
    trayHeight,
    turn,
  ]);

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
    const { direction, speed } = session.edgePull(block);
    const next = Math.min(
      Math.max(scrolled.get() + (speed * elapsedMs) / 1000, -rowsHeight.get()),
      furthestScrollTop(hourHeight, viewportHeight.get(), tabBarHeight)
    );
    if (speed !== 0 && next !== scrolled.get()) {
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

  const style = useAnimatedStyle(() => {
    const block = taken.get();
    const { lengthen, minutes } = change.get();
    return {
      height: resizedHeight(
        block?.height ?? 0,
        block?.minHeight ?? 0,
        lengthen,
        hourHeight
      ),
      transform: [{ translateY: (minutes * hourHeight) / 60 }],
    };
  });

  const carriedStyle = useAnimatedStyle(() => {
    const block = taken.get();
    // Read here too: a style follows only the values it reads itself, and
    // the way into the other area goes on while the finger rests, as does a
    // page's turn to a day with taller rows.
    reshaped.get();
    rowsHeight.get();
    return block ? session.frameOf(block, change.get()) : NO_FRAME;
  });
  /** Follows what `carriedStyle` does, so the two are of the same frame. */
  const carriedAbove = useDerivedValue(() => {
    const block = taken.get();
    reshaped.get();
    rowsHeight.get();
    return block ? session.above(block, change.get()) : 0;
  });
  const tagRoom = useDerivedValue(() => {
    const block = taken.get();
    reshaped.get();
    const { left } = block ? session.frameOf(block, change.get()) : NO_FRAME;
    return count * dayWidth - left;
  });

  return useMemo(
    () => ({
      carriedAbove,
      carriedStyle,
      grab: session.grab,
      /**
       * The gesture `by` unmounts, and lets go of its block if it holds one:
       * Gesture Handler cancels it too, but only after Reanimated has stopped
       * listening. Asked on the UI thread, as a block can go before the JS
       * thread has heard of its hold.
       */
      leave: (by: string) =>
        scheduleOnUI(() => {
          "worklet";
          const block = held.get();
          if (block?.by === by) {
            session.release(block.part, true);
          }
        }),
      listen: session.listen,
      /** The finger that has `part` moved to `at`, in window points. */
      move: (part: Grab["part"], at: Point) => {
        "worklet";
        const block = held.get();
        if (block?.part !== part) {
          return;
        }
        const { fingerX, fingerY } = block;
        const reached = reach.get();
        if (
          !reached &&
          Math.hypot(at.x - fingerX, at.y - fingerY) < RESTING_PT
        ) {
          return;
        }
        const { bottom, top } = reached ?? { bottom: fingerY, top: fingerY };
        finger.set(at);
        reach.set({ bottom: Math.max(bottom, at.y), top: Math.min(top, at.y) });
        session.follow();
      },
      release: session.release,
      style,
      /** From the block's start to the end of the last day in view. */
      tagRoom,
      tagTop: session.tagTop,
      undo: session.undo,
    }),
    [carriedAbove, carriedStyle, finger, held, reach, session, style, tagRoom]
  );
}

export type DragSession = ReturnType<typeof useDragSession>;

export const DragSessionContext = createContext<DragSession | null>(null);

export function useGridDrag(): DragSession {
  const session = use(DragSessionContext);
  if (!session) {
    throw new Error("A calendar block needs the grid's drag session");
  }
  return session;
}
