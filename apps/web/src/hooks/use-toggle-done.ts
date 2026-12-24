"use client";

import type { Task } from "@kompose/api/routers/task/contract";
import { keptRowsAtom, tasksByIdAtom } from "@kompose/state/atoms/kept-rows";
import { tasksQueryAtom } from "@kompose/state/atoms/tasks";
import { useTaskMutations } from "@kompose/state/hooks/use-tasks";
import { atom, useSetAtom } from "jotai";
import { useCallback } from "react";
import { flushSync } from "react-dom";

/** Ticked rows stay put until the list has been left alone for this long. */
const STAY_MS = 1000;
const CHECK_MS = 100;
// Then they're gone in about the time a row on the phone takes
// (`ROW_MOVE_MS`), with a frame or two before each part starts.
const FADE_MS = 40;
const SLIDE_MS = 110;
/** People take about this long to see the list move and aim anew. */
const AIM_MS = 300;
/** Longer than an undo takes to change the list, also on a slow phone. */
const UNDO_MS = 500;

const listRows = () => [
  ...document.querySelectorAll<HTMLElement>("[data-list-row]"),
];

const isStill = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

const rowPlaces = () =>
  new Map(listRows().map((row) => [row, row.getBoundingClientRect()]));

/**
 * Slides every row and heading to its new place from where it was. One that's
 * in another section now has no old place, and fades in: it's a new element.
 */
function slideFrom(places: ReadonlyMap<HTMLElement, DOMRect>) {
  // All read before the first one moves, or each would lay out the list again.
  const moves = listRows().map((row) => ({
    from: places.get(row),
    row,
    to: row.getBoundingClientRect().top,
  }));
  if (isStill()) {
    return moves;
  }
  for (const { from, row, to } of moves) {
    if (!from) {
      // Not from the start, when the next row still lies where it goes.
      row.animate({ opacity: [0, 0, 1], offset: [0, 0.4, 1] }, SLIDE_MS);
    } else if (from.top !== to) {
      row.animate(
        { transform: [`translateY(${from.top - to}px)`, "none"] },
        { duration: SLIDE_MS, easing: "ease-out" }
      );
    }
  }
  return moves;
}

/**
 * Runs an undo, and slides the rows to where it puts them. CSS can bring a row
 * in, but in Today the same one also leaves Done.
 */
export function undoInList(undo: () => void) {
  const places = rowPlaces();
  const [row] = places.keys();
  const list = row?.closest("[data-slot=sidebar-content]");
  if (list) {
    // Called once React has changed the list, before that's drawn.
    const changes = new MutationObserver(() => {
      changes.disconnect();
      slideFrom(places);
    });
    changes.observe(list, { childList: true, subtree: true });
    // An undo of something else leaves the list as it is.
    setTimeout(() => changes.disconnect(), UNDO_MS);
  }
  undo();
}

/** Slides the rows to where `letGo` puts them. */
function closeUp(letGo: () => void) {
  const places = rowPlaces();
  const before = [...places.keys()];
  const focused = before.findIndex((row) =>
    row.querySelector(":focus-visible")
  );
  flushSync(letGo);

  // For now a press is still one for the list as it was.
  const aiming = new AbortController();
  // Counted from the first frame that has the rows move.
  requestAnimationFrame(() => setTimeout(() => aiming.abort(), AIM_MS));

  if (before[focused]?.isConnected === false) {
    const isTask = (row: HTMLElement) =>
      row.isConnected && row.querySelector("button") !== null;
    const next =
      before.slice(focused).find(isTask) ??
      before.slice(0, focused).findLast(isTask);
    const button = next?.querySelector("button");
    // The list may have been scrolled since the tick, and stays there.
    button?.focus({ preventScroll: true });
    // Space was for the row that left.
    button?.addEventListener(
      "keydown",
      (event) => event.key === " " && event.preventDefault(),
      { signal: aiming.signal }
    );
  }

  const moves = slideFrom(places);
  // A press goes to the row that was there when it was aimed, wherever that
  // row is. Where a row has left, it goes to the one that took its place, once
  // that's there.
  const movedAt = performance.now();
  const handOver = (event: MouseEvent, pressedAt: number) => {
    const { clientX, clientY, detail } = event;
    // A key's click, not the press's own.
    if (detail === 0) {
      return;
    }
    const aimed = moves.find(
      ({ from }) => from && from.top <= clientY && clientY < from.bottom
    );
    if (aimed || pressedAt < movedAt + SLIDE_MS) {
      event.stopPropagation();
    }
    if (!aimed?.from) {
      return;
    }
    const moved = aimed.row.getBoundingClientRect().top - aimed.from.top;
    const button = document
      .elementFromPoint(clientX, clientY + moved)
      ?.closest("button");
    if (aimed.row.contains(button ?? null)) {
      button?.click();
    }
  };
  const list = moves[0]?.row.closest<HTMLElement>(
    "[data-slot=sidebar-content]"
  );
  list?.addEventListener(
    "pointerdown",
    ({ timeStamp }) => {
      const press = new AbortController();
      const once = { capture: true, once: true, signal: press.signal };
      list.addEventListener(
        "click",
        (event) => handOver(event, timeStamp),
        once
      );
      // One that became a scroll has no click, and mustn't take the next's.
      list.addEventListener("pointerdown", () => press.abort(), once);
    },
    { capture: true, signal: aiming.signal }
  );
}

let leave: ReturnType<typeof setTimeout> | undefined;
let fades: Animation[] = [];
const stopFades = () => {
  for (const fade of fades) {
    fade.cancel();
  }
  fades = [];
};

/**
 * Starts the wait of the kept rows again. A tick does, and so does every
 * event in the list, as someone ticking it down is on the way to the next
 * row. Once they fade, only a press brings them back: a move would make them
 * blink.
 */
export const restartWaitAtom = atom(
  null,
  (get, set, event?: { type: string }) => {
    const isTooLate = fades.length > 0 && event && event.type !== "pointerdown";
    if (get(keptRowsAtom).size === 0 || isTooLate) {
      return;
    }
    const leaveOrWait = (left: number) => {
      // What's open or dragged can belong to a row that would leave. The wait
      // is a full one from when it's closed.
      const isInUse = document.querySelector(
        "[role=dialog], [role=alertdialog], [role=menu], [data-list-row]:active"
      );
      if (isInUse || left > 0) {
        const next = isInUse ? STAY_MS : left - CHECK_MS;
        leave = setTimeout(leaveOrWait, CHECK_MS, next);
        return;
      }
      const leaving = new Set(
        [...get(keptRowsAtom).values()]
          .filter(
            ({ id, status }) => get(tasksByIdAtom).get(id)?.status !== status
          )
          .map(({ id }) => id)
      );
      fades = listRows()
        .filter((row) => leaving.has(row.dataset.listRow ?? ""))
        .map((row) =>
          row.animate(
            { opacity: [1, 0] },
            { duration: isStill() ? 0 : FADE_MS, fill: "forwards" }
          )
        );
      leave = setTimeout(() => {
        closeUp(() => set(keptRowsAtom, new Map()));
        stopFades();
      }, FADE_MS);
    };
    clearTimeout(leave);
    stopFades();
    leave = setTimeout(leaveOrWait, CHECK_MS, STAY_MS - CHECK_MS);
  }
);

/**
 * Keeps the rows of a task and its subtasks, which can be finished with it,
 * where they are until the list is left alone. Then they leave together, so
 * nothing moves while a list is ticked down. Returns the task as
 * it was when its row was first kept.
 */
export const keepRowsAtom = atom(null, (get, set, taskId: string) => {
  const kept = new Map(get(keptRowsAtom));
  for (const task of get(tasksQueryAtom).data ?? []) {
    if (
      (task.id === taskId || task.parentTaskId === taskId) &&
      !kept.has(task.id)
    ) {
      kept.set(task.id, task);
    }
  }
  set(keptRowsAtom, kept);
  set(restartWaitAtom);
  return kept.get(taskId);
});

/** Lets the rows of a task deleted here, and of its subtasks, go at once. */
export const dropRowsAtom = atom(null, (_get, set, taskId: string) =>
  set(
    keptRowsAtom,
    (kept) =>
      new Map(
        [...kept].filter(
          ([id, { parentTaskId }]) => id !== taskId && parentTaskId !== taskId
        )
      )
  )
);

/**
 * Ticks a task, or takes its tick back. It's saved on the press: the phone
 * waits a beat first, but here a tab can be closed right after.
 */
export function useToggleDone() {
  const { updateTaskOrAsk } = useTaskMutations();
  const keepRows = useSetAtom(keepRowsAtom);
  return useCallback(
    ({ id, status }: Pick<Task, "id" | "status">) => {
      const before = keepRows(id);
      updateTaskOrAsk({
        id,
        offersUndo: true,
        scope: "this",
        task:
          before && before.status !== status
            ? // Taken back. With its old time it also keeps its place in the
              // Inbox, which lists the latest updated first.
              { status: before.status, updatedAt: before.updatedAt }
            : { status: status === "done" ? "todo" : "done" },
      });
    },
    [keepRows, updateTaskOrAsk]
  );
}
