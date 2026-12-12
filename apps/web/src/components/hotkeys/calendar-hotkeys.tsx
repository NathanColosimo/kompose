"use client";

import { commandBarOpenAtom } from "@kompose/state/atoms/command-bar";
import {
  currentDateAtom,
  visibleDaysCountAtom,
} from "@kompose/state/atoms/current-date";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { useHotkeys } from "react-hotkeys-hook";
import { useRequestCreateEvent } from "@/hooks/use-request-create-event";
import { goToTodayAtom } from "@/state/calendar-navigation";
import {
  effectiveVisibleDaysCountAtom,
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
 * today in a menu would also go to today.
 */
function isForAnotherControl(e: KeyboardEvent): boolean {
  return (
    e.defaultPrevented ||
    (e.target instanceof Element &&
      e.target.closest(
        '[role="dialog"], [role="alertdialog"], [role="menu"]'
      ) !== null)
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
  const setCurrentDate = useSetAtom(currentDateAtom);
  const setVisibleDaysCount = useSetAtom(visibleDaysCountAtom);
  const navigationStep = useAtomValue(effectiveVisibleDaysCountAtom);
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

  // The popover focuses its title during this keydown; without this, the
  // key's own "c" is typed into it.
  useHotkeys(
    "c",
    requestCreateEvent,
    { ...hotkeyOptions, preventDefault: true },
    [requestCreateEvent]
  );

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

  useHotkeys(
    "u",
    () => setSidebarLeftViewSelection({ id: "upcoming", type: "base" }),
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

  useHotkeys(
    "ArrowLeft",
    () => setCurrentDate((date) => date.subtract({ days: navigationStep })),
    hotkeyOptions,
    [navigationStep, setCurrentDate]
  );

  useHotkeys(
    "ArrowRight",
    () => setCurrentDate((date) => date.add({ days: navigationStep })),
    hotkeyOptions,
    [navigationStep, setCurrentDate]
  );

  useHotkeys(
    "shift+ArrowLeft",
    () => setCurrentDate((date) => date.subtract({ days: 1 })),
    hotkeyOptions,
    [setCurrentDate]
  );

  useHotkeys(
    "shift+ArrowRight",
    () => setCurrentDate((date) => date.add({ days: 1 })),
    hotkeyOptions,
    [setCurrentDate]
  );

  return null;
}
