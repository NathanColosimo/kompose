import type { TaskSelectDecoded } from "@kompose/api/routers/task/contract";
import { todayPlainDateAtom } from "@kompose/state/atoms/current-date";
import { useTasks } from "@kompose/state/hooks/use-tasks";
import { taskTagSwatch } from "@kompose/state/tag-colors";
import { formatDuration } from "@kompose/state/temporal-utils";
import * as Haptics from "expo-haptics";
import { router } from "expo-router";
import { useAtomValue } from "jotai";
import type { ReactElement, ReactNode, RefObject } from "react";
import {
  createContext,
  use,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { StyleSheet, View } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import type { DerivedValue, SharedValue } from "react-native-reanimated";
import Animated, {
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { Temporal } from "temporal-polyfill";
import { useEventSurface } from "@/components/calendar/calendar-blocks";
import type { TaskRowActions } from "@/components/tasks/task-row";
import { Text } from "@/components/ui/text";
import type { BlockMenuHandle, BlockMenuItem } from "@/modules/key-commands";
import { BlockMenu } from "@/modules/key-commands";

/**
 * A hold this long on a task's row picks it up. In the workspace the hold
 * drags, as on the web; put down where it was, the row shows its menu, and
 * the row's own menu is a right click away. It is shorter than the
 * system's hold for that menu, which would otherwise take the touch.
 */
const PICK_UP_MS = 250;
/** A row whose task is being carried to the calendar. */
const CARRIED_ROW_OPACITY = 0.35;
/** A dropped task snaps to this many minutes. */
const SLOT_MINUTES = 15;

/** Where the calendar's time grid is, in the window, and how it is drawn. */
export interface DropGrid {
  dayCount: number;
  dayWidth: number;
  /** The first day in view, YYYY-MM-DD. */
  firstDay: string;
  /** The grid's part on screen, in window points, past the hour labels. */
  frame: { height: number; width: number; x: number; y: number };
  hourHeight: number;
  scrollTop: number;
}

/** The slot a dragged task would land in. */
export interface DropSlot {
  /** Days from the first in view. */
  day: number;
  /** Minutes from midnight. */
  minutes: number;
}

/** The parts of a drag that stay the same, so a row doesn't redraw for one. */
interface TaskDrag {
  end: (slot: DropSlot | null) => void;
  finger: SharedValue<{ x: number; y: number }>;
  /** The calendar keeps this up to date while a task is dragged. */
  grid: SharedValue<DropGrid | null>;
  /** The finger has moved to another slot, or off the grid (null). */
  hover: (slot: DropSlot | null) => void;
  /**
   * The calendar hands over how to measure its grid when a drag starts.
   * A function, not a ref: the gesture's worklets capture this object, and
   * a worklet freezes what it captures.
   */
  setMeasureGrid: (measure: (() => void) | null) => void;
  /** Where the dragged task would land, or null off the grid. */
  slot: SharedValue<DropSlot | null>;
  start: (task: TaskSelectDecoded) => void;
}

/** The task in hand, and whether it has been let go over the calendar. */
interface DraggedTask {
  /** Let go over the calendar, and drawn there until it is saved. */
  dropped: boolean;
  task: TaskSelectDecoded;
}

/** The dragged task at the time it would land at, or was let go at. */
export interface PlacedTask {
  date: Temporal.PlainDate;
  task: TaskSelectDecoded;
  time: Temporal.PlainTime;
}

/**
 * A task's block dragged off the calendar and let go on the sidebar, which
 * takes it off the calendar, as on the web.
 */
export interface SidebarDrop {
  /**
   * The task whose block is held on the calendar, drawn as a card under the
   * finger while it is over the sidebar; null once let go.
   */
  carry: (task: TaskSelectDecoded | null) => void;
  /**
   * Puts the task in the list the sidebar shows, without a time, and calls
   * `settled` once that is saved or failed.
   */
  drop: (task: TaskSelectDecoded, settled?: () => void) => void;
  /** The sidebar's right edge in the window; 0 while it isn't beside the calendar. */
  edge: SharedValue<number>;
  /** Where the finger is, in window points, while a block is held. */
  finger: SharedValue<{ x: number; y: number }>;
  /** Whether a task's block that can be dropped here is held. */
  held: boolean;
  /** Whether a task's block is being dragged over the sidebar. */
  over: SharedValue<boolean>;
}

const TaskDragContext = createContext<TaskDrag | null>(null);
const SidebarDropContext = createContext<SidebarDrop | null>(null);
const DraggedTaskContext = createContext<DraggedTask | null>(null);
// Apart from the task in hand: it changes with every slot, and only the
// calendar draws it.
const PlacedTaskContext = createContext<PlacedTask | null>(null);

/** The workspace's drag of a task onto the calendar; null on a phone. */
function useTaskDrag() {
  return use(TaskDragContext);
}

/** The sidebar as a place to drop a task's block; null on a phone. */
export function useSidebarDrop() {
  return use(SidebarDropContext);
}

/**
 * Whether a task can be carried between the sidebar and the calendar. A
 * done task and a repeating one's occurrence keep their place, as in the
 * rest of the app.
 */
export function canCarry(task: TaskSelectDecoded) {
  return task.status !== "done" && task.seriesMasterId === null;
}

/** The task being dragged, from the hold until it is drawn where it landed. */
export function useDraggedTask() {
  return use(DraggedTaskContext);
}

/**
 * Where the dragged task is over the calendar's grid. The calendar draws
 * it there as if it were already scheduled, over the day until it is let
 * go, then laid out beside what it overlaps.
 */
export function usePlacedTask() {
  return use(PlacedTaskContext);
}

/** The slot under a finger at window point (`x`, `y`), or null off the grid. */
function slotAt(
  grid: DropGrid,
  x: number,
  y: number,
  durationMinutes: number
): DropSlot | null {
  "worklet";
  const { frame } = grid;
  if (
    x < frame.x ||
    x > frame.x + frame.width ||
    y < frame.y ||
    y > frame.y + frame.height
  ) {
    return null;
  }
  const day = Math.floor((x - frame.x) / grid.dayWidth);
  if (day < 0 || day >= grid.dayCount) {
    return null;
  }
  // The finger holds the block near its top, as a card is held.
  const top =
    y -
    frame.y +
    grid.scrollTop -
    (grid.hourHeight * 0.25 * Math.min(durationMinutes, 60)) / 60;
  const minutes =
    Math.round((top / grid.hourHeight) * (60 / SLOT_MINUTES)) * SLOT_MINUTES;
  return {
    day,
    minutes: Math.max(0, Math.min(24 * 60 - SLOT_MINUTES, minutes)),
  };
}

/**
 * A task drawn as the calendar draws it: a tint of its tag's colour with
 * the colour as a bar, or the card colour when it has no tag.
 */
function TaskFace({
  children,
  className,
  task,
}: {
  children: ReactNode;
  className: string;
  task: TaskSelectDecoded;
}) {
  const color = taskTagSwatch(task.tags);
  const surface = useEventSurface(color);
  return (
    <View
      className={`${className} border ${color ? "" : "border-foreground/20 bg-card"}`}
      style={
        color
          ? {
              backgroundColor: surface.fill,
              borderColor: surface.border,
              borderLeftColor: surface.bar,
              borderLeftWidth: 3,
            }
          : undefined
      }
    >
      {children}
    </View>
  );
}

/**
 * The card that follows the finger while a task is off the calendar: from
 * the sidebar until it is over the grid, or from the grid while it is over
 * the sidebar.
 */
function FloatingCard({
  finger,
  shown,
  task,
}: {
  finger: SharedValue<{ x: number; y: number }>;
  shown: DerivedValue<boolean>;
  task: TaskSelectDecoded;
}) {
  const style = useAnimatedStyle(() => ({
    opacity: withTiming(shown.get() ? 1 : 0, { duration: 120 }),
    transform: [
      { translateX: finger.get().x - 24 },
      { translateY: finger.get().y - 22 },
      { scale: withTiming(shown.get() ? 1 : 0.9, { duration: 120 }) },
    ],
  }));
  return (
    <Animated.View
      className="absolute top-0 left-0 rounded-lg"
      pointerEvents="none"
      style={[style, { boxShadow: "0 8px 24px rgba(0,0,0,0.18)" }]}
    >
      <TaskFace className="max-w-[280px] rounded-lg px-3 py-2" task={task}>
        <Text className="font-sans-medium text-[15px]" numberOfLines={1}>
          {task.title}
        </Text>
        <Text className="text-muted-foreground text-[12px]">
          {formatDuration(task.durationMinutes)}
        </Text>
      </TaskFace>
    </Animated.View>
  );
}

/**
 * Lets a task in the sidebar be held and dragged onto the calendar beside
 * it, as on the web. The card follows the finger above both columns; over
 * the time grid the calendar draws the block where it would land instead,
 * and keeps it there after the drop until the task itself is drawn there.
 */
export function TaskDragProvider({
  children,
  list,
  onHolding,
  sidebarEdge,
}: {
  children: ReactNode;
  /** The sidebar's list: a task dropped on it is put in it. */
  list: string;
  /** Told when a task is picked up (true) and let go (false). */
  onHolding?: (holding: boolean) => void;
  /** The sidebar's right edge in the window; 0 while it isn't beside the calendar. */
  sidebarEdge: number;
}) {
  const save = useTasks().updateTask.mutate;
  const onHoldingRef = useRef(onHolding);
  onHoldingRef.current = onHolding;
  const [inHand, setInHand] = useState<DraggedTask | null>(null);
  const [carriedBack, setCarriedBack] = useState<TaskSelectDecoded | null>(
    null
  );
  const [placed, setPlaced] = useState<PlacedTask | null>(null);
  const inHandRef = useRef<TaskSelectDecoded | null>(null);
  const grid = useSharedValue<DropGrid | null>(null);
  const slot = useSharedValue<DropSlot | null>(null);
  const finger = useSharedValue({ x: 0, y: 0 });
  const measureGridRef = useRef<(() => void) | null>(null);
  const edge = useSharedValue(sidebarEdge);
  const over = useSharedValue(false);
  useEffect(() => {
    edge.set(sidebarEdge);
  }, [edge, sidebarEdge]);
  const listRef = useRef(list);
  listRef.current = list;
  const today = useAtomValue(todayPlainDateAtom);
  const todayRef = useRef(today);
  todayRef.current = today;
  const rowCardShown = useDerivedValue(() => slot.get() === null);
  const backCardShown = useDerivedValue(() => over.get());
  const sidebarDrop = useMemo<SidebarDrop>(
    () => ({
      carry: setCarriedBack,
      drop: (task, settled) => {
        // Today keeps the task on its day; any other list leaves it undated,
        // as dropping it on that list does on the web.
        const startDate = listRef.current === "today" ? todayRef.current : null;
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(
          () => undefined
        );
        save(
          { id: task.id, scope: "this", task: { startDate, startTime: null } },
          { onSettled: settled }
        );
      },
      edge,
      finger,
      held: carriedBack !== null,
      over,
    }),
    [carriedBack, edge, finger, over, save]
  );

  const drag = useMemo<TaskDrag>(() => {
    /** The task in hand at `at`, or null off the grid. */
    const placedAt = (at: DropSlot | null): PlacedTask | null => {
      const task = inHandRef.current;
      const shown = grid.get();
      if (!(task && at && shown)) {
        return null;
      }
      return {
        date: Temporal.PlainDate.from(shown.firstDay).add({ days: at.day }),
        task,
        time: Temporal.PlainTime.from({
          hour: Math.floor(at.minutes / 60),
          minute: at.minutes % 60,
        }),
      };
    };
    return {
      end: (dropped) => {
        const at = placedAt(dropped);
        inHandRef.current = null;
        onHoldingRef.current?.(false);
        setPlaced(at);
        if (!at) {
          setInHand(null);
          slot.set(null);
          return;
        }
        setInHand({ dropped: true, task: at.task });
        save(
          {
            id: at.task.id,
            scope: "this",
            task: { startDate: at.date, startTime: at.time },
          },
          // By the time the save is answered the calendar has drawn the
          // task (or, if it failed, put it back), so the drag is over.
          {
            onSettled: () => {
              setInHand(null);
              setPlaced(null);
            },
          }
        );
      },
      finger,
      grid,
      hover: (at) => {
        if (at) {
          Haptics.selectionAsync().catch(() => undefined);
        }
        setPlaced(placedAt(at));
      },
      setMeasureGrid: (measure) => {
        measureGridRef.current = measure;
      },
      slot,
      start: (task) => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(
          () => undefined
        );
        measureGridRef.current?.();
        slot.set(null);
        inHandRef.current = task;
        setInHand({ dropped: false, task });
        setPlaced(null);
        onHoldingRef.current?.(true);
      },
    };
  }, [finger, grid, save, slot]);

  return (
    <TaskDragContext value={drag}>
      <SidebarDropContext value={sidebarDrop}>
        <DraggedTaskContext value={inHand}>
          <PlacedTaskContext value={placed}>
            {children}
            {inHand && !inHand.dropped ? (
              <View pointerEvents="none" style={StyleSheet.absoluteFill}>
                <FloatingCard
                  finger={finger}
                  shown={rowCardShown}
                  task={inHand.task}
                />
              </View>
            ) : null}
            {carriedBack ? (
              <View pointerEvents="none" style={StyleSheet.absoluteFill}>
                <FloatingCard
                  finger={finger}
                  shown={backCardShown}
                  task={carriedBack}
                />
              </View>
            ) : null}
          </PlacedTaskContext>
        </DraggedTaskContext>
      </SidebarDropContext>
    </TaskDragContext>
  );
}

/**
 * A row of the task list that can be held and dragged onto the calendar,
 * in the workspace. A phone's rows are left as they are.
 */
export function DragToCalendar({
  actions,
  children,
  enabled,
  task,
}: {
  /** What the row's menu does, the menu a row put down where it was shows. */
  actions: TaskRowActions;
  children: ReactElement;
  /** Off while the list's rows are being selected or one is being done. */
  enabled: boolean;
  task: TaskSelectDecoded;
}) {
  const drag = useTaskDrag();
  if (!drag) {
    return children;
  }
  return (
    <DraggableRow
      actions={actions}
      drag={drag}
      enabled={enabled && canCarry(task)}
      task={task}
    >
      {children}
    </DraggableRow>
  );
}

/** How far a held row may move and still be put down where it was. */
const PUT_DOWN_SLOP_PT = 10;

type RowMenuItem = BlockMenuItem & { run: () => void };

/** A task's menu's first items, a row's and a block's: Open, Mark as Done. */
export function taskMenuHead(
  task: TaskSelectDecoded,
  { open, toggleDone }: { open: () => void; toggleDone: () => void }
): RowMenuItem[] {
  const isDone = task.status === "done";
  return [
    {
      icon: "arrow.up.forward.square",
      id: "open",
      run: open,
      title: "Open",
    },
    {
      icon: isDone ? "arrow.uturn.backward.circle" : "checkmark.circle",
      id: "done",
      run: toggleDone,
      title: isDone ? "Mark as Not Done" : "Mark as Done",
    },
  ];
}

/**
 * The menu of a row held and put down where it was, as a block's: the
 * phone's long-press menu for the row (which the hold to drag takes in the
 * workspace), with Open first.
 */
function rowMenuItems(
  task: TaskSelectDecoded,
  actions: TaskRowActions,
  today: Temporal.PlainDate
): RowMenuItem[] {
  // A repeating task's day moves from its page, where it can be scoped.
  const canMove = canCarry(task);
  const tomorrow = today.add({ days: 1 });
  const moves: [string, string, string, Temporal.PlainDate | null][] = [];
  if (canMove && !task.startDate?.equals(today)) {
    moves.push(["today", "Do Today", "sun.max", today]);
  }
  if (canMove && !task.startDate?.equals(tomorrow)) {
    moves.push(["tomorrow", "Do Tomorrow", "sunrise", tomorrow]);
  }
  if (canMove && task.startDate !== null) {
    moves.push(["inbox", "Move to Inbox", "tray", null]);
  }
  return [
    ...taskMenuHead(task, {
      open: () => router.push(`/task/${task.id}`),
      toggleDone: () => actions.onToggleDone(task),
    }),
    ...moves.map(([id, title, icon, day]) => ({
      icon,
      id,
      run: () => actions.onMoveTo(task, day),
      title,
    })),
    {
      icon: "checklist",
      id: "select",
      run: () => actions.onSelect(task),
      title: "Select",
    },
    {
      destructive: true,
      icon: "trash",
      id: "delete",
      run: () => actions.onDelete(task),
      title: "Delete",
    },
  ];
}

/**
 * The row with its menu, shown by a secondary click on it and each time
 * it is put down where it was held (`shows` counts those).
 */
function RowMenu({
  actions,
  children,
  shows,
  task,
}: {
  actions: TaskRowActions;
  children: ReactNode;
  shows: number;
  task: TaskSelectDecoded;
}) {
  const today = useAtomValue(todayPlainDateAtom);
  const ref = useRef<BlockMenuHandle>(null);
  // While its menu is open the row is tinted, as iOS marks what a menu is
  // for, so the menu beside it reads as the row's. Over the row: it draws
  // its own background.
  const [isOpen, setIsOpen] = useState(false);
  useEffect(() => {
    if (shows > 0) {
      setIsOpen(true);
      ref.current?.present().catch(() => setIsOpen(false));
    }
  }, [shows]);
  const items = rowMenuItems(task, actions, today);
  return (
    <BlockMenu
      items={items}
      onDismiss={() => setIsOpen(false)}
      onSelect={(id) => {
        setIsOpen(false);
        items.find((item) => item.id === id)?.run();
      }}
      ref={ref}
      title={task.title}
    >
      <View>
        {children}
        {isOpen ? (
          <View
            className="bg-foreground/10 rounded-lg"
            pointerEvents="none"
            style={StyleSheet.absoluteFill}
          />
        ) : null}
      </View>
    </BlockMenu>
  );
}

/**
 * A hold on the row, then a drag, carries its task to the calendar. Put
 * down where it was, it shows the row's menu.
 */
function DraggableRow({
  actions,
  children,
  drag,
  enabled,
  task,
}: {
  actions: TaskRowActions;
  children: ReactElement;
  drag: TaskDrag;
  enabled: boolean;
  task: TaskSelectDecoded;
}) {
  const { end, finger, grid, hover, slot } = drag;
  const [menuShows, setMenuShows] = useState(0);
  const showMenu = () => setMenuShows((shows) => shows + 1);
  const lastSlot = useSharedValue<DropSlot | null>(null);
  const duration = task.durationMinutes;
  // Called from the UI thread, so the worklet doesn't capture (and freeze)
  // the task, which belongs to the query cache.
  const pickUp = () => drag.start(task);
  const gesture = usePanGesture({
    activateAfterLongPress: PICK_UP_MS,
    enabled,
    maxPointers: 1,
    onActivate: (event) => {
      "worklet";
      finger.set({ x: event.absoluteX, y: event.absoluteY });
      lastSlot.set(null);
      scheduleOnRN(pickUp);
    },
    onDeactivate: (event) => {
      "worklet";
      const at = grid.get();
      const dropped =
        event.canceled || !at
          ? null
          : slotAt(at, event.absoluteX, event.absoluteY, duration);
      scheduleOnRN(end, dropped);
      const moved = Math.hypot(event.translationX, event.translationY);
      if (!event.canceled && moved < PUT_DOWN_SLOP_PT) {
        scheduleOnRN(showMenu);
      }
    },
    onUpdate: (event) => {
      "worklet";
      finger.set({ x: event.absoluteX, y: event.absoluteY });
      const at = grid.get();
      const next = at
        ? slotAt(at, event.absoluteX, event.absoluteY, duration)
        : null;
      const last = lastSlot.get();
      if (next?.day !== last?.day || next?.minutes !== last?.minutes) {
        lastSlot.set(next);
        slot.set(next);
        scheduleOnRN(hover, next);
      }
    },
  });
  // While its task is carried, and once let go on the calendar until it is
  // saved, the row is dimmed as a carried block is, so the task doesn't
  // show twice. Brightened on the drop, it flashed back for a few frames
  // before the Inbox let it go.
  const inHand = useDraggedTask();
  const carried = inHand?.task.id === task.id;
  return (
    <GestureDetector gesture={gesture}>
      <View style={carried ? { opacity: CARRIED_ROW_OPACITY } : undefined}>
        <RowMenu actions={actions} shows={menuShows} task={task}>
          {children}
        </RowMenu>
      </View>
    </GestureDetector>
  );
}

/**
 * Tells a drag where the calendar's grid is. Returns the ref for the view
 * around the grid; it is measured when a task is picked up, as the grid
 * stays still while one is dragged.
 */
export function useDropGrid({
  dayCount,
  dayWidth,
  firstDay,
  hourHeight,
  leftInset,
  scrollTopRef,
}: {
  dayCount: number;
  dayWidth: number;
  firstDay: Temporal.PlainDate;
  hourHeight: number;
  leftInset: number;
  scrollTopRef: RefObject<number>;
}) {
  const drag = useTaskDrag();
  const gridRef = useRef<React.ComponentRef<typeof View>>(null);
  const first = firstDay.toString();
  useEffect(() => {
    if (!drag) {
      return;
    }
    drag.setMeasureGrid(() =>
      gridRef.current?.measureInWindow((x, y, width, height) =>
        drag.grid.set({
          dayCount,
          dayWidth,
          firstDay: first,
          frame: {
            height,
            width: width - leftInset,
            x: x + leftInset,
            y,
          },
          hourHeight,
          scrollTop: scrollTopRef.current,
        })
      )
    );
    return () => {
      drag.setMeasureGrid(null);
      drag.grid.set(null);
    };
  }, [dayCount, dayWidth, drag, first, hourHeight, leftInset, scrollTopRef]);
  return gridRef;
}
