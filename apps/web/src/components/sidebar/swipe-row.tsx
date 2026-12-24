import type { Task, TaskChanges } from "@kompose/api/routers/task/contract";
import { todayPlainDateAtom } from "@kompose/state/atoms/current-date";
import { useTaskMutations } from "@kompose/state/hooks/use-tasks";
import { useAtomValue } from "jotai";
import type { LucideIcon } from "lucide-react";
import { Check, Sun, Sunrise, Undo2 } from "lucide-react";
import type { PointerEvent, ReactNode } from "react";
import { useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { isPhoneAtom } from "@/state/sidebar";

/** How much of its width a row goes before letting go does what it says. */
const FULL_SWIPE = 0.4;
/** How far a finger goes before it swipes. */
const SLOP_PX = 8;
/** A finger that starts this near a side of the screen goes Back in Safari. */
const EDGE_PX = 20;
/** A finger that rested this long is after the row's menu. */
const HOLD_MS = 400;

interface Swipe {
  change: TaskChanges;
  Icon: LucideIcon;
  /** Whether letting go now makes the change. */
  isFull: boolean;
  label: string;
  toRight: boolean;
}

async function slide(row: HTMLElement, transform: string, delay = 0) {
  row.style.transition = `transform 200ms ease-out ${delay}ms`;
  row.style.transform = transform;
  // Settled, not all: it's cancelled if the row leaves the list.
  await Promise.allSettled(row.getAnimations().map(({ finished }) => finished));
}

/**
 * On a phone, swiping a task's row to the right ticks it and to the left moves
 * it to another day, as in the iPhone app. For a keyboard and a screen reader
 * the same is in the row's menu.
 */
export function SwipeRow({
  children,
  task,
}: {
  children: ReactNode;
  task: Task;
}) {
  const isPhone = useAtomValue(isPhoneAtom);
  const today = useAtomValue(todayPlainDateAtom);
  const { updateTaskOrAsk } = useTaskMutations();
  const rowRef = useRef<HTMLDivElement>(null);
  // With the swipe in it too: the finger can lift before React draws a move.
  const fingerRef = useRef<{
    at: number;
    swipe: Swipe | null;
    x: number;
    y: number;
  } | null>(null);
  const [swipe, setSwipe] = useState<Swipe | null>(null);

  function swipeTo(toRight: boolean): Swipe | null {
    const isDone = task.status === "done";
    if (toRight) {
      return isDone
        ? {
            change: { status: "todo" },
            Icon: Undo2,
            isFull: false,
            label: "Not done",
            toRight,
          }
        : {
            change: { status: "done" },
            Icon: Check,
            isFull: false,
            label: "Done",
            toRight,
          };
    }
    // The menu doesn't move these either.
    if (isDone || task.seriesMasterId !== null) {
      return null;
    }
    return task.startDate?.equals(today)
      ? {
          change: { startDate: today.add({ days: 1 }) },
          Icon: Sunrise,
          isFull: false,
          label: "Tomorrow",
          toRight,
        }
      : {
          change: { startDate: today },
          Icon: Sun,
          isFull: false,
          label: "Today",
          toRight,
        };
  }

  function handleDown(event: PointerEvent<HTMLDivElement>) {
    // Not in the row's editor or menu, which React has inside the row.
    const isOnRow = event.currentTarget.contains(event.target as Node);
    const { clientX: x, clientY: y, pointerType, timeStamp: at } = event;
    const isOnEdge = Math.min(x, window.innerWidth - x) < EDGE_PX;
    if (isPhone && isOnRow && !isOnEdge && pointerType === "touch" && !swipe) {
      fingerRef.current = { at, swipe: null, x, y };
    }
  }

  function handleMove(event: PointerEvent<HTMLDivElement>) {
    const row = rowRef.current;
    const finger = fingerRef.current;
    if (!(row && finger && event.isPrimary)) {
      return;
    }
    const x = event.clientX - finger.x;
    if (finger.swipe) {
      const { isFull: wasFull, toRight } = finger.swipe;
      const moved = toRight ? Math.max(x, 0) : Math.min(x, 0);
      row.style.transform = `translateX(${moved}px)`;
      const isFull = Math.abs(moved) > row.offsetWidth * FULL_SWIPE;
      if (isFull !== wasFull) {
        finger.swipe = { ...finger.swipe, isFull };
        setSwipe(finger.swipe);
      }
      return;
    }
    const y = event.clientY - finger.y;
    if (Math.hypot(x, y) < SLOP_PX) {
      return;
    }
    const isSideways = Math.abs(x) > Math.abs(y);
    const isHeld = event.timeStamp - finger.at > HOLD_MS;
    const next = isSideways && !isHeld ? swipeTo(x > 0) : null;
    // The row sets off from there, so that it doesn't jump.
    fingerRef.current = next && {
      ...finger,
      swipe: next,
      x: finger.x + Math.sign(x) * SLOP_PX,
    };
    setSwipe(next);
  }

  async function letGo({ type }: PointerEvent) {
    const row = rowRef.current;
    const done = fingerRef.current?.swipe;
    fingerRef.current = null;
    if (!(row && done)) {
      return;
    }
    // The browser took a cancelled one over, as for Back.
    if (done.isFull && type === "pointerup") {
      await slide(row, `translateX(${done.toRight ? 100 : -100}%)`);
      updateTaskOrAsk({ id: task.id, scope: "this", task: done.change });
      // For a row that stays in its list. Others are gone before it sets off.
      await slide(row, "none", 100);
    } else {
      await slide(row, "none");
    }
    row.style.transition = "";
    setSwipe(null);
  }

  // Safari scrolls with a finger that isn't quite level, whatever touch-action
  // says, unless its touchmove is prevented. React's own listener is passive.
  function keepSwipe(area: HTMLElement | null) {
    const prevent = (event: TouchEvent) => {
      if (fingerRef.current?.swipe && event.cancelable) {
        event.preventDefault();
      }
    };
    area?.addEventListener("touchmove", prevent, { passive: false });
    return () => area?.removeEventListener("touchmove", prevent);
  }

  return (
    <div
      className={cn(
        "phone:block phone:touch-pan-y phone:touch-pinch-zoom contents",
        swipe && "relative overflow-x-clip"
      )}
      onPointerCancel={letGo}
      onPointerDown={handleDown}
      onPointerMove={handleMove}
      onPointerUp={letGo}
      ref={isPhone ? keepSwipe : undefined}
    >
      {swipe ? (
        <div
          aria-hidden
          className={cn(
            "absolute inset-0 flex items-center gap-2 rounded-md px-3 text-sm transition-colors",
            swipe.toRight ? "" : "flex-row-reverse",
            swipe.isFull
              ? "bg-foreground text-background"
              : "bg-sidebar-accent text-muted-foreground"
          )}
        >
          <swipe.Icon className="size-4" />
          {swipe.label}
        </div>
      ) : null}
      <div
        className={cn(
          "phone:block contents",
          // Over what it uncovers.
          swipe && "bg-sidebar relative"
        )}
        ref={rowRef}
      >
        {children}
      </div>
    </div>
  );
}
