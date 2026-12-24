"use client";

import type { Task } from "@kompose/api/routers/task/contract";
import { keptRowsAtom, tasksByIdAtom } from "@kompose/state/atoms/kept-rows";
import { tasksQueryAtom } from "@kompose/state/atoms/tasks";
import { useTaskMutations } from "@kompose/state/hooks/use-tasks";
import { atom, useSetAtom } from "jotai";
import type { KeyboardEvent } from "react";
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

const listRows = () => [
  ...document.querySelectorAll<HTMLElement>("[data-list-row]"),
];

export const isStill = () =>
  matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Slides every row and heading that `letGo` moves to its new place. */
function closeUp(leaving: ReadonlySet<string>, letGo: () => void) {
  const places = new Map(
    listRows().map((row) => [row.dataset.listRow, row.getBoundingClientRect()])
  );
  const focused = document.activeElement;
  flushSync(letGo);

  // For now a press is still one for the list as it was.
  const aiming = new AbortController();
  // Counted from the first frame that has the rows move.
  requestAnimationFrame(() => setTimeout(() => aiming.abort(), AIM_MS));

  if (focused?.isConnected === false) {
    // Space was for the row that left, not for the one `useListKeys` went to.
    document.querySelector<HTMLElement>(":focus")?.addEventListener(
      "keydown",
      (event) => {
        if (event.key === " ") {
          event.preventDefault();
          event.stopPropagation();
        }
      },
      { signal: aiming.signal }
    );
  }

  // All read before the first one moves, or each would lay out the list again.
  // A ticked row that is now under Done has no old place: it isn't the same.
  const moves = listRows().map((row) => {
    const id = row.dataset.listRow ?? "";
    const from = leaving.has(id) ? undefined : places.get(id);
    return { from, row, to: row.getBoundingClientRect().top };
  });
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

  if (isStill()) {
    return;
  }
  for (const { from, row, to } of moves) {
    if (!from) {
      row.animate({ opacity: [0, 1] }, SLIDE_MS);
    } else if (from.top !== to) {
      row.animate(
        { transform: [`translateY(${from.top - to}px)`, "none"] },
        { duration: SLIDE_MS, easing: "ease-out" }
      );
    }
  }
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
      // What's open or dragged can belong to a row that would leave, and the
      // rows hold still while some are selected. The wait is a full one from
      // when it's closed.
      const isInUse = document.querySelector(
        "[role=dialog], [role=alertdialog], [role=menu], [data-list-row]:active, [data-list-row][data-selected=true]"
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
        closeUp(leaving, () => set(keptRowsAtom, new Map()));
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
 * For both keys events of a button that opens a task: Space runs `tick`. On
 * its own a button's Space is a click, on keyup, and would open the editor.
 */
export const onSpace = (tick: () => void) => (event: KeyboardEvent) => {
  if (event.key !== " ") {
    return;
  }
  event.preventDefault();
  if (event.type === "keydown" && !event.repeat) {
    tick();
  }
};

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
