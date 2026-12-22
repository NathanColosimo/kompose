"use client";

import { useSetAtom } from "jotai";
import type { FocusEvent, KeyboardEvent } from "react";
import { useLayoutEffect, useRef } from "react";
import { restartWaitAtom } from "./use-toggle-done";

/** A row's button that opens its task. Space on it ticks the task. */
const ROW = '[data-list-row] > button:not([role="checkbox"])';

/** To the row last used in the task list, or to the heading of an empty one. */
export function focusTaskList(options?: FocusOptions) {
  const target =
    document.querySelector<HTMLElement>(`${ROW}[tabindex="0"]`) ??
    document.querySelector<HTMLElement>("#task-list-heading");
  target?.focus(options);
}

/**
 * The arrow keys, Home and End for the scroller of the sidebar's task list.
 * Tab stops at one row, the last used. Which one is only on the page, not in
 * React: a held arrow key then draws no row again.
 */
export function useListKeys() {
  const restartWait = useSetAtom(restartWaitAtom);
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

  // On every draw: a row that leaves with the focus sends no event, and the
  // focus would be on the page.
  useLayoutEffect(() => {
    const before = rowsRef.current;
    const rows = [
      ...(listRef.current?.querySelectorAll<HTMLElement>(ROW) ?? []),
    ];
    rowsRef.current = rows;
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
      const at = rows.findIndex((row) => row.tabIndex === 0);
      const to = {
        ArrowDown: at + 1,
        ArrowUp: at - 1,
        End: rows.length - 1,
        Home: 0,
      }[event.key];
      if (
        to === undefined ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        !event.currentTarget.contains(event.target as Node)
      ) {
        return;
      }
      event.preventDefault();
      rows[to]?.focus({ preventScroll: true });
      rows[to]?.scrollIntoView({ block: "nearest" });
    },
    ref: listRef,
  };
}
