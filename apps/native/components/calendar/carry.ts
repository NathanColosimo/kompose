import type { TaskSelectDecoded } from "@kompose/api/routers/task/contract";
import * as Haptics from "expo-haptics";
import { atom, useStore } from "jotai";
import { useEffect, useRef, useState } from "react";
import { usePanGesture } from "react-native-gesture-handler";
import { scheduleOnRN } from "react-native-worklets";
import type { BlockChange, CarriedFrom } from "./block-drag";
import { isUnchanged } from "./block-drag";
import type { GoogleEventSource } from "./day-items";
import type { Grab } from "./drag-session";
import { useGridDrag } from "./drag-session";

/** How long a press on a block waits before it picks the block up to drag. */
const DRAG_HOLD_MS = 400;

/** What a finger carries by its body: a block of the hours or a bar of the all-day row. */
export interface Carry {
  /** For a bar, from its first day on the page; see `CarriedFrom`. */
  from: CarriedFrom;
  /** Its card's size over the hours, in points. */
  hours: { height: number; width: number };
  /** A task's id or an event's key. */
  id: string;
  /**
   * A task's block let go on the workspace's sidebar: takes the task off
   * the calendar, then calls `settled` once that is saved or failed.
   * Without it, it can't be let go there.
   */
  onUnschedule?: (settled: () => void) => void;
  what: { source: GoogleEventSource } | { task: TaskSelectDecoded };
}

/** What the carry layer draws, and where the drag has it. */
export interface Carried extends Carry {
  change: BlockChange;
  /** Dropped somewhere new: drawn there until its save draws it. */
  dropped: boolean;
  /** Let go on the sidebar, until the task is off the calendar. */
  leaving: boolean;
  /** How far the grid was scrolled at its last step, in points. */
  scrollTop: number;
}

/** The block or bar the carry layer draws; null while none is carried. */
export const carriedAtom = atom<Carried | null>(null);

/** Whether something carried is held over the all-day row, which fades its other bars. */
export const carriedOverRowAtom = atom((get) => {
  const carried = get(carriedAtom);
  return carried !== null && !carried.dropped && carried.change.allDay;
});

/**
 * The hold that picks a block or an all-day bar up by its body, and the
 * drag that then carries it: to another time or day, or between the hours
 * and the all-day row. The calendar's drag session (`drag-session.ts`)
 * follows the finger on the UI thread, and the carry layer draws what is
 * carried, from the hold until the drop, or after a drop somewhere new
 * until this block goes (its save draws it anew) or is put back. `take` is
 * a worklet that says what the finger took and the left edge, in window
 * points, of the day it took it on. Returns the gesture for the block's
 * `GestureDetector`, and whether the layer draws it, when the block itself
 * isn't drawn.
 */
export function useCarryGesture({
  carry,
  onEnd,
  onHold,
  take,
}: {
  /** What a hold picks up; without it, nothing. */
  carry: Carry | undefined;
  /**
   * The finger let go: what the drag changed, or null for nothing.
   * `putBack` draws it as it was, for a change that isn't saved after all.
   */
  onEnd: (
    change: BlockChange | null,
    putBack: () => void,
    /** Which of a bar's days the finger took it by, from its first. */
    rowDay: number
  ) => void;
  onHold: () => void;
  take: (finger: { absoluteX: number; x: number }) => {
    block: Omit<Grab, "part">;
    dayLeft: number;
  };
}) {
  const session = useGridDrag();
  const store = useStore();
  const [carried, setCarried] = useState(false);
  // Whether the layer draws this block, which takes it out when it goes.
  const isMine = useRef(false);
  const rowDay = useRef(0);
  // The drop is told to the latest `onEnd`: a repeating event's series
  // loads while it is carried, and the drop's question needs it.
  const latestOnEnd = useRef(onEnd);
  useEffect(() => {
    latestOnEnd.current = onEnd;
  });
  useEffect(
    () => () => {
      if (isMine.current) {
        store.set(carriedAtom, null);
      }
    },
    [store]
  );
  const putDown = () => {
    isMine.current = false;
    setCarried(false);
    store.set(carriedAtom, null);
  };
  const step = (next: BlockChange, scrollTop: number) => {
    const last = store.get(carriedAtom);
    if (!last) {
      return;
    }
    // Into the all-day row or out of it is a bigger step.
    if (next.allDay === last.change.allDay) {
      Haptics.selectionAsync().catch(() => undefined);
    } else {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(
        () => undefined
      );
    }
    store.set(carriedAtom, { ...last, change: next, scrollTop });
  };
  const drop = (next: BlockChange, canceled: boolean, onSidebar: boolean) => {
    const last = store.get(carriedAtom);
    if (last?.onUnschedule && onSidebar) {
      // It stays where it was let go, veiled, until it is gone.
      store.set(carriedAtom, { ...last, leaving: true });
      last.onUnschedule(() => session.undo(putDown));
      return;
    }
    if (!last || canceled || isUnchanged(next, "day" in last.from)) {
      putDown();
      latestOnEnd.current(null, putDown, rowDay.current);
      return;
    }
    store.set(carriedAtom, { ...last, change: next, dropped: true });
    latestOnEnd.current(next, () => session.undo(putDown), rowDay.current);
  };
  const hold = (taken: Pick<Grab, "fromRow" | "rowDay">, scrollTop: number) => {
    if (!carry) {
      return;
    }
    rowDay.current = taken.rowDay;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(
      () => undefined
    );
    session.listen({ onDrop: drop, onStep: step });
    isMine.current = true;
    setCarried(true);
    store.set(carriedAtom, {
      ...carry,
      change: { allDay: taken.fromRow, days: 0, lengthen: 0, minutes: 0 },
      // A bar is carried from the day the finger took it by.
      from:
        "day" in carry.from
          ? { ...carry.from, day: carry.from.day.add({ days: taken.rowDay }) }
          : carry.from,
      dropped: false,
      leaving: false,
      scrollTop,
    });
    onHold();
  };
  const pan = usePanGesture({
    activateAfterLongPress: DRAG_HOLD_MS,
    enabled: carry !== undefined,
    // Two fingers are a pinch, which zooms the grid.
    maxPointers: 1,
    onActivate: (event) => {
      "worklet";
      const { block, dayLeft } = take(event);
      const scrollTop = session.grab(
        { ...block, part: "body" },
        { x: event.absoluteX, y: event.absoluteY },
        dayLeft
      );
      if (scrollTop !== null) {
        scheduleOnRN(
          hold,
          { fromRow: block.fromRow, rowDay: block.rowDay },
          scrollTop
        );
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
  return { carried, pan };
}
