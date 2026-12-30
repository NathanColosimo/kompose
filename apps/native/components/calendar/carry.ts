import type { Task } from "@kompose/api/routers/task/contract";
import type { GoogleEventSource, TaskSegment } from "@kompose/state/day-items";
import { atom, useStore } from "jotai";
import { useEffect, useId, useRef, useState } from "react";
import { usePanGesture } from "react-native-gesture-handler";
import { scheduleOnRN } from "react-native-worklets";
import { impactHaptic, selectionHaptic } from "@/lib/haptics";
import type { BlockChange, CarriedFrom } from "./block-drag";
import { isOtherArea, isUnchanged, unmoved } from "./block-drag";
import type { Grab } from "./drag-session";
import { useGridDrag } from "./drag-session";

/** How long a press on a block waits before it picks the block up to drag. */
const DRAG_HOLD_MS = 400;

export interface Carry {
  /** For a bar, from its first day on the page; see `CarriedFrom`. */
  from: CarriedFrom;
  /** A task taken from the tray: the layer draws it only out of the tray. */
  fromTray?: boolean;
  /** Its card's size over the hours, in points. */
  hours: { height: number; minHeight?: number; width: number };
  /** A task's id or an event's key. */
  id: string;
  /** One of a task's blocks (`block`) keeps a day and a time. */
  what:
    | { source: GoogleEventSource }
    | { block?: TaskSegment["block"]; task: Task };
}

export interface Carried extends Carry {
  change: BlockChange;
  /** Dropped somewhere new: drawn there until its save draws it. */
  dropped: boolean;
}

export const carriedAtom = atom<Carried | null>(null);

/**
 * Whether something carried is over the all-day row. After a drop, its id,
 * until its save draws it: the row's bars are over the layer, and would
 * cover it.
 */
export const carriedOverRowAtom = atom((get) => {
  const carried = get(carriedAtom);
  if (!carried?.change.allDay) {
    return false;
  }
  return carried.dropped ? carried.id : true;
});

/**
 * `carried` says the carry layer draws the block, which then hides itself:
 * from the hold until the drop, or after a drop somewhere new until this
 * block goes (its save draws it anew) or is put back.
 */
export function useCarryGesture({
  carry,
  onEnd,
  onHold,
  onMenu,
  take,
}: {
  carry: Carry | undefined;
  /**
   * `change` is null when the drag changed nothing. `putBack` draws it as
   * it was, for a change that isn't saved.
   */
  onEnd: (
    change: BlockChange | null,
    putBack: () => void,
    /** Which of a bar's days the finger took it by, from its first. */
    rowDay: number
  ) => void;
  onHold: () => void;
  /** A sidebar row can still be held for its menu when there is no grid. */
  onMenu?: () => void;
  /** A worklet. `dayLeft` is the left edge, in window points, of the day the finger took it on. */
  take: (finger: { absoluteX: number; x: number }) => {
    block: Omit<Grab, "by" | "part">;
    dayLeft?: number;
  };
}) {
  const session = useGridDrag();
  const store = useStore();
  const by = useId();
  const [carried, setCarried] = useState(false);
  // Whether the layer draws this block, which takes it out when it goes.
  const isMine = useRef(false);
  const rowDay = useRef(0);
  // The drop is told to the latest `onEnd`: a repeating event's series
  // loads while it is carried, and the drop's question needs it.
  const latestOnEnd = useRef(onEnd);
  const latestSession = useRef(session);
  useEffect(() => {
    latestOnEnd.current = onEnd;
    latestSession.current = session;
  });
  useEffect(
    () => () => {
      if (isMine.current) {
        store.set(carriedAtom, null);
      }
      latestSession.current.leave(by);
    },
    [by, store]
  );
  const putDown = () => {
    isMine.current = false;
    setCarried(false);
    store.set(carriedAtom, null);
  };
  const step = (next: BlockChange) => {
    const last = store.get(carriedAtom);
    if (!last) {
      return;
    }
    // Into the all-day row or the tray, or out of one, is a bigger step.
    if (isOtherArea(next, last.change)) {
      impactHaptic("Light");
    } else {
      selectionHaptic();
    }
    store.set(carriedAtom, { ...last, change: next });
  };
  const drop = (next: BlockChange, canceled: boolean) => {
    const last = store.get(carriedAtom);
    if (!last || canceled || isUnchanged(next, last.from, last.fromTray)) {
      putDown();
      latestOnEnd.current(null, putDown, rowDay.current);
      return;
    }
    store.set(carriedAtom, { ...last, change: next, dropped: true });
    latestOnEnd.current(next, () => session.undo(putDown), rowDay.current);
  };
  const hold = (taken: Pick<Grab, "fromRow" | "rowDay">) => {
    if (!carry) {
      return;
    }
    rowDay.current = taken.rowDay;
    impactHaptic("Medium");
    session.listen({ onDrop: drop, onStep: step });
    isMine.current = true;
    setCarried(true);
    store.set(carriedAtom, {
      ...carry,
      change: unmoved({ fromRow: taken.fromRow, fromTray: carry.fromTray }),
      // A bar is carried from the day the finger took it by.
      from:
        "day" in carry.from
          ? { ...carry.from, day: carry.from.day.add({ days: taken.rowDay }) }
          : carry.from,
      dropped: false,
    });
    onHold();
  };
  // The tray takes a task back; an event or a block keeps a time or a day.
  const canCarry = carry !== undefined;
  const toTray = canCarry && "task" in carry.what && !carry.what.block;
  const pan = usePanGesture({
    activateAfterLongPress: DRAG_HOLD_MS,
    enabled: canCarry || onMenu !== undefined,
    // Two fingers are a pinch, which zooms the grid.
    maxPointers: 1,
    // Only the hold picks a block up. The library also starts a pan that moved
    // exactly as far as a hold may.
    minDistance: 10_000,
    onActivate: (event) => {
      "worklet";
      if (!canCarry && onMenu) {
        scheduleOnRN(onMenu);
        return;
      }
      const { block, dayLeft } = take(event);
      const grabbed = session.grab(
        { ...block, by, part: "body", toTray },
        { x: event.absoluteX, y: event.absoluteY },
        dayLeft
      );
      if (grabbed) {
        scheduleOnRN(hold, { fromRow: block.fromRow, rowDay: block.rowDay });
      }
    },
    onDeactivate: (event) => {
      "worklet";
      session.release("body", event.canceled);
    },
    onUpdate: (event) => {
      "worklet";
      session.move("body", { x: event.absoluteX, y: event.absoluteY });
    },
  });
  return { by, carried, pan };
}
