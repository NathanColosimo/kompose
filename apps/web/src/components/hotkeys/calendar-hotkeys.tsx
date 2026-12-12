"use client";

import { commandBarOpenAtom } from "@kompose/state/atoms/command-bar";
import { visibleDaysCountAtom } from "@kompose/state/atoms/current-date";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { useHotkeys } from "react-hotkeys-hook";
import { useRequestCreateEvent } from "@/hooks/use-request-create-event";
import { goToTodayAtom, moveCalendarAtom } from "@/state/calendar-navigation";
import {
  sidebarLeftOpenAtom,
  sidebarLeftViewSelectionAtom,
  sidebarRightViewAtom,
  toggleSidebarRightAtom,
} from "@/state/sidebar";

/**
 * Calendar shortcuts are for the calendar itself. A key another control
 * already handled (arrows on a popover's tabs, which Radix marks handled)
 * or typed inside a dialog or popover (the command bar, an editor) isn't
 * one: "c" in a search would open the create popover, and an arrow would
 * move the calendar under the editor.
 */
function isForAnotherControl(e: KeyboardEvent): boolean {
  return (
    e.defaultPrevented ||
    (e.target instanceof Element &&
      e.target.closest('[role="dialog"], [role="menu"]') !== null)
  );
}

const hotkeyOptions = {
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
  const move = useSetAtom(moveCalendarAtom);
  const setVisibleDaysCount = useSetAtom(visibleDaysCountAtom);

  const setSidebarLeftViewSelection = useSetAtom(sidebarLeftViewSelectionAtom);
  const setCommandBarOpen = useSetAtom(commandBarOpenAtom);
  const goToToday = useSetAtom(goToTodayAtom);
  const requestCreateEvent = useRequestCreateEvent();

  useHotkeys(
    "meta+k",
    (e) => {
      e.preventDefault(); // Prevent browser's default cmd+k behavior
      setCommandBarOpen(true);
    },
    { enableOnFormTags: true },
    [setCommandBarOpen]
  );

  useHotkeys("c", requestCreateEvent, hotkeyOptions, [requestCreateEvent]);

  useHotkeys("1", () => setVisibleDaysCount(1), hotkeyOptions, []);
  useHotkeys("2", () => setVisibleDaysCount(2), hotkeyOptions, []);
  useHotkeys("3", () => setVisibleDaysCount(3), hotkeyOptions, []);
  useHotkeys("4", () => setVisibleDaysCount(4), hotkeyOptions, []);
  useHotkeys("5", () => setVisibleDaysCount(5), hotkeyOptions, []);
  useHotkeys("6", () => setVisibleDaysCount(6), hotkeyOptions, []);
  useHotkeys("7", () => setVisibleDaysCount(7), hotkeyOptions, []);

  useHotkeys("w", () => setVisibleDaysCount(7), hotkeyOptions, []);

  useHotkeys(
    "t",
    () => {
      goToToday();
      setSidebarLeftViewSelection({ id: "today", type: "base" });
    },
    hotkeyOptions,
    [goToToday, setSidebarLeftViewSelection]
  );

  useHotkeys(
    "i",
    () => setSidebarLeftViewSelection({ id: "inbox", type: "base" }),
    hotkeyOptions,
    [setSidebarLeftViewSelection]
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

  useHotkeys("ArrowLeft", () => move(-1), hotkeyOptions, [move]);
  useHotkeys("ArrowRight", () => move(1), hotkeyOptions, [move]);
  useHotkeys("shift+ArrowLeft", () => move(-1, true), hotkeyOptions, [move]);
  useHotkeys("shift+ArrowRight", () => move(1, true), hotkeyOptions, [move]);

  return null;
}
