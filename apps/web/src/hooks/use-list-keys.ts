"use client";

import { useSetAtom } from "jotai";
import type {
  FocusEvent,
  KeyboardEvent,
  MouseEvent,
  SyntheticEvent,
} from "react";
import { useLayoutEffect, useRef } from "react";
import {
  extendTaskSelectionAtom,
  keepListedSelectedAtom,
  selectedTaskIdsAtom,
  toggleTaskSelectedAtom,
} from "@/state/task-selection";
import { restartWaitAtom } from "./use-toggle-done";

/** A row's button that opens its task. Space on it ticks the task. */
const ROW = '[data-list-row] > button:not([role="checkbox"])';

const taskIdOf = (row: HTMLElement) => row.parentElement?.dataset.listRow ?? "";

/** The row of an event in the list itself, not in an editor or menu of it. */
function rowOf({ currentTarget, target }: SyntheticEvent<HTMLElement>) {
  return target instanceof Element && currentTarget.contains(target)
    ? target.closest("[data-list-row]")?.querySelector<HTMLElement>(ROW)
    : undefined;
}

export const listedTaskIds = () =>
  [...document.querySelectorAll<HTMLElement>(ROW)].map(taskIdOf);

/** To the row last used in the task list, or to the heading of an empty one. */
export function focusTaskList(options?: FocusOptions) {
  const target =
    document.querySelector<HTMLElement>(`${ROW}[tabindex="0"]`) ??
    document.querySelector<HTMLElement>("#task-list-heading");
  target?.focus(options);
}

/**
 * The arrow keys, Home and End for the scroller of the sidebar's task list,
 * and what selects several of its tasks.
 * Tab stops at one row, the last used. Which one is only on the page, not in
 * React: a held arrow key then draws no row again.
 */
export function useListKeys({ isSelecting }: { isSelecting: boolean }) {
  const restartWait = useSetAtom(restartWaitAtom);
  const setSelected = useSetAtom(selectedTaskIdsAtom);
  const extendSelection = useSetAtom(extendTaskSelectionAtom);
  const keepListedSelected = useSetAtom(keepListedSelectedAtom);
  const toggleSelected = useSetAtom(toggleTaskSelectedAtom);
  const listRef = useRef<HTMLDivElement>(null);
  const rowsRef = useRef<HTMLElement[]>([]);
  const tabStopRef = useRef<HTMLElement | null>(null);
  const isInUseRef = useRef(false);

  const setTabStop = (row: HTMLElement | null) => {
    if (tabStopRef.current) {
      tabStopRef.current.tabIndex = -1;
    }
    if (row) {
      row.tabIndex = 0;
    }
    tabStopRef.current = row;
  };

  const extendTo = (row: HTMLElement) =>
    extendSelection({
      from: tabStopRef.current ? taskIdOf(tabStopRef.current) : "",
      rows: rowsRef.current.map(taskIdOf),
      to: taskIdOf(row),
    });

  // On every draw: a row that leaves with the focus sends no event, and the
  // focus would be on the page.
  useLayoutEffect(() => {
    const before = rowsRef.current;
    const rows = [
      ...(listRef.current?.querySelectorAll<HTMLElement>(ROW) ?? []),
    ];
    rowsRef.current = rows;
    keepListedSelected(rows.map(taskIdOf));
    const tabStop = tabStopRef.current;
    if (tabStop?.isConnected) {
      return;
    }
    const at = tabStop ? before.indexOf(tabStop) : 0;
    setTabStop(
      before.slice(at).find((row) => row.isConnected) ??
        before.slice(0, at).findLast((row) => row.isConnected) ??
        rows[0] ??
        null
    );
    if (tabStop && isInUseRef.current) {
      focusTaskList({ preventScroll: true });
    }
  });

  return {
    onBlur: () => {
      // It's still in use when only the window has lost the focus.
      isInUseRef.current = !document.hasFocus();
    },
    // Before the row's own click, which opens the task or ticks it.
    onClickCapture: (event: MouseEvent<HTMLElement>) => {
      const row = rowOf(event);
      const { ctrlKey, currentTarget, metaKey, nativeEvent, shiftKey, target } =
        event;
      if (!row) {
        // A section's own buttons say what is selected after them.
        if (
          target instanceof Element &&
          currentTarget.contains(target) &&
          !target.closest("button")
        ) {
          setSelected([]);
        }
        return;
      }
      // A finger has no key to hold, so a tap goes on with what was started.
      // A laptop with a touch screen counts as a mouse, but its taps say so.
      const isTap =
        isSelecting &&
        (("pointerType" in nativeEvent &&
          nativeEvent.pointerType === "touch") ||
          matchMedia("(pointer: coarse)").matches);
      if (!(ctrlKey || metaKey || shiftKey || isTap)) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      if (shiftKey) {
        extendTo(row);
        row.focus({ preventScroll: true });
      } else {
        toggleSelected(taskIdOf(row));
      }
    },
    // React brings the focus in a row's editor and menu here too, so the
    // list stays in use. After a click it isn't: a key would then act on a
    // row that nobody sees is focused.
    onFocus: ({ target }: FocusEvent<HTMLElement>) => {
      isInUseRef.current = target.matches(":focus-visible");
      const row = target.closest("[data-list-row]");
      if (row) {
        setTabStop(row.querySelector(ROW));
      }
    },
    onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
      restartWait(event);
      const rows = rowsRef.current;
      const focused = rowOf(event);
      const isMod = event.ctrlKey || event.metaKey;
      if (focused && !event.altKey && !event.shiftKey) {
        const key = event.key.toLowerCase();
        if (key === "a" && isMod) {
          event.preventDefault();
          setSelected(rows.map(taskIdOf));
        } else if (key === "x" && !isMod && !event.repeat) {
          toggleSelected(taskIdOf(focused));
        }
      }
      const at = rows.findIndex(({ tabIndex }) => tabIndex === 0);
      const to = {
        ArrowDown: at + 1,
        ArrowUp: at - 1,
        End: rows.length - 1,
        Home: 0,
      }[event.key];
      if (
        to === undefined ||
        event.altKey ||
        isMod ||
        !event.currentTarget.contains(event.target as Node)
      ) {
        return;
      }
      event.preventDefault();
      const row = rows[to];
      if (!row) {
        return;
      }
      if (event.shiftKey) {
        extendTo(row);
      }
      row.focus({ preventScroll: true });
      row.scrollIntoView({ block: "nearest" });
    },
    onMouseDown: (event: MouseEvent<HTMLElement>) => {
      if (!rowOf(event)) {
        return;
      }
      // A row that has the focus already sends no focus event, and dragged
      // off the list it would leave a ring on the next one.
      isInUseRef.current = false;
      // Shift extends from the row last used, so its press mustn't focus one.
      if (event.shiftKey) {
        event.preventDefault();
      }
    },
    ref: listRef,
  };
}
