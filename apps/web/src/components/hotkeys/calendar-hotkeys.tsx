"use client";

import { commandBarOpenAtom } from "@kompose/state/atoms/command-bar";
import { undoLastAtom } from "@kompose/state/atoms/undo";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { flushSync } from "react-dom";
import { useHotkeys } from "react-hotkeys-hook";
import { openEditor } from "@/hooks/use-discard-question";
import { focusTaskList } from "@/hooks/use-list-keys";
import { useRequestCreateEvent } from "@/hooks/use-request-create-event";
import {
  chooseDayCountAtom,
  goToTodayAtom,
  moveDayAtom,
  turnPageAtom,
  WEEK_DAYS,
} from "@/state/calendar-navigation";
import type { SidebarLeftBaseViewId } from "@/state/sidebar";
import {
  sidebarLeftOpenAtom,
  sidebarLeftViewSelectionAtom,
  sidebarRightViewAtom,
  toggleSidebarRightAtom,
} from "@/state/sidebar";

/**
 * Calendar shortcuts are for the calendar itself. A key another control
 * already handled (arrows on a popover's tabs, which Radix marks handled)
 * or typed inside a dialog, popover or menu (the command bar, an editor, a
 * task's menu) isn't one: "c" in a search would open the create popover,
 * an arrow would move the calendar under the editor, and "t" picking Do
 * today in a menu would also go to today. Nor is any key while an editor is
 * open: a button it removes leaves focus on the page.
 */
function isForAnotherControl(e: KeyboardEvent): boolean {
  return (
    e.defaultPrevented ||
    openEditor() !== null ||
    (e.target instanceof Element &&
      e.target.closest(
        '[role="dialog"], [role="alertdialog"], [role="menu"]'
      ) !== null)
  );
}

export const hotkeyOptions = {
  enableOnFormTags: false,
  ignoreEventWhen: isForAnotherControl,
} as const;

/**
 * Calendar shortcuts; Cmd+K also works in form fields.
 * See documents/hotkeys.md for the full bindings.
 */
export function CalendarHotkeys() {
  const [sidebarLeftOpen, setSidebarLeftOpen] = useAtom(sidebarLeftOpenAtom);
  const sidebarRightView = useAtomValue(sidebarRightViewAtom);
  const toggleSidebarRight = useSetAtom(toggleSidebarRightAtom);
  const chooseDayCount = useSetAtom(chooseDayCountAtom);
  const turnPage = useSetAtom(turnPageAtom);
  const moveDay = useSetAtom(moveDayAtom);
  const setSidebarLeftViewSelection = useSetAtom(sidebarLeftViewSelectionAtom);
  const setCommandBarOpen = useSetAtom(commandBarOpenAtom);
  const goToToday = useSetAtom(goToTodayAtom);
  const requestCreateEvent = useRequestCreateEvent();
  const undoLast = useSetAtom(undoLastAtom);

  useHotkeys(
    "mod+z",
    (event) => {
      // There's no redo, so holding the key takes back one.
      if (!event.repeat) {
        undoLast();
      }
    },
    {
      ...hotkeyOptions,
      // The browser's own would change the last field typed in.
      preventDefault: true,
      // By its letter: a German keyboard has Z where a US one has Y.
      useKey: true,
    },
    [undoLast]
  );

  const showList = (id: SidebarLeftBaseViewId) => {
    // Drawn at once, so the list is there to take the focus.
    flushSync(() => setSidebarLeftViewSelection({ id, type: "base" }));
    focusTaskList();
  };

  useHotkeys(
    "meta+k",
    (e) => {
      e.preventDefault(); // Prevent browser's default cmd+k behavior
      // Over a question it would take the focus, and close again.
      if (!document.querySelector('[role="alertdialog"]')) {
        setCommandBarOpen(true);
      }
    },
    { enableOnFormTags: true },
    [setCommandBarOpen]
  );

  // The popover focuses its title during this keydown; without this, the
  // key's own "c" is typed into it.
  useHotkeys(
    "c",
    requestCreateEvent,
    { ...hotkeyOptions, preventDefault: true },
    [requestCreateEvent]
  );

  useHotkeys(
    ["1", "2", "3", "4", "5", "6"],
    (_event, { hotkey }) => chooseDayCount(Number(hotkey)),
    hotkeyOptions,
    [chooseDayCount]
  );
  useHotkeys(["7", "w"], () => chooseDayCount(WEEK_DAYS), hotkeyOptions, [
    chooseDayCount,
  ]);

  useHotkeys(
    "t",
    () => {
      goToToday();
      showList("today");
    },
    hotkeyOptions,
    [goToToday, showList]
  );

  useHotkeys(
    "i",
    () => {
      setSidebarLeftOpen(true);
      showList("inbox");
    },
    hotkeyOptions,
    [setSidebarLeftOpen, showList]
  );

  useHotkeys(
    "u",
    () => {
      setSidebarLeftOpen(true);
      showList("upcoming");
    },
    hotkeyOptions,
    [setSidebarLeftOpen, showList]
  );

  useHotkeys("l", () => setSidebarLeftOpen((prev) => !prev), hotkeyOptions, [
    setSidebarLeftOpen,
  ]);

  useHotkeys("r", () => toggleSidebarRight(), hotkeyOptions, [
    toggleSidebarRight,
  ]);

  // Close both only when both are open; otherwise open both.
  useHotkeys(
    "s",
    () => {
      const newState = !(sidebarLeftOpen && sidebarRightView !== "closed");
      setSidebarLeftOpen(newState);
      toggleSidebarRight(newState);
    },
    hotkeyOptions,
    [setSidebarLeftOpen, toggleSidebarRight, sidebarLeftOpen, sidebarRightView]
  );

  useHotkeys("ArrowLeft", () => turnPage(-1), hotkeyOptions, [turnPage]);
  useHotkeys("ArrowRight", () => turnPage(1), hotkeyOptions, [turnPage]);

  useHotkeys("shift+ArrowLeft", () => moveDay(-1), hotkeyOptions, [moveDay]);
  useHotkeys("shift+ArrowRight", () => moveDay(1), hotkeyOptions, [moveDay]);

  return null;
}
