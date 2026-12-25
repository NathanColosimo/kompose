"use client";

import { commandBarOpenAtom } from "@kompose/state/atoms/command-bar";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { usePathname } from "next/navigation";
import { useHotkeys } from "react-hotkeys-hook";
import { useRequestCreateEvent } from "@/hooks/use-request-create-event";
import {
  chooseDayCountAtom,
  goToTodayAtom,
  moveDayAtom,
  showAgendaAtom,
  showMonthAtom,
  turnPageAtom,
  WEEK_DAYS,
} from "@/state/calendar-navigation";
import {
  sidebarLeftOpenAtom,
  sidebarLeftViewSelectionAtom,
  sidebarRightViewAtom,
  toggleSidebarRightAtom,
} from "@/state/sidebar";
import { SHORTCUTS } from "./shortcuts";
import { shortcutsOpenAtom } from "./shortcuts-dialog";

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

export const hotkeyOptions = {
  enableOnFormTags: false,
  ignoreEventWhen: isForAnotherControl,
} as const;

/** Calendar shortcuts; Cmd+K also works in form fields. */
export function CalendarHotkeys() {
  const [sidebarLeftOpen, setSidebarLeftOpen] = useAtom(sidebarLeftOpenAtom);
  const sidebarRightView = useAtomValue(sidebarRightViewAtom);
  const toggleSidebarRight = useSetAtom(toggleSidebarRightAtom);
  const chooseDayCount = useSetAtom(chooseDayCountAtom);
  const showMonth = useSetAtom(showMonthAtom);
  const showAgenda = useSetAtom(showAgendaAtom);
  const turnPage = useSetAtom(turnPageAtom);
  const moveDay = useSetAtom(moveDayAtom);
  const setSidebarLeftViewSelection = useSetAtom(sidebarLeftViewSelectionAtom);
  const setCommandBarOpen = useSetAtom(commandBarOpenAtom);
  const goToToday = useSetAtom(goToTodayAtom);
  const requestCreateEvent = useRequestCreateEvent();
  const setShortcutsOpen = useSetAtom(shortcutsOpenAtom);
  // Settings hides the calendar: you'd come back to another week.
  const calendarOptions = {
    ...hotkeyOptions,
    enabled: usePathname() === "/dashboard",
  };

  useHotkeys(
    SHORTCUTS.General.commandBar.keys,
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
    SHORTCUTS.General.createEvent.keys,
    requestCreateEvent,
    { ...hotkeyOptions, preventDefault: true },
    [requestCreateEvent]
  );

  // By the character typed: "?" is on another key in most layouts.
  useHotkeys(
    SHORTCUTS.General.help.keys,
    () => setShortcutsOpen(true),
    { ...hotkeyOptions, ignoreModifiers: true, useKey: true },
    [setShortcutsOpen]
  );

  useHotkeys(
    SHORTCUTS.Calendar.dayCount.keys,
    (_event, { hotkey }) => chooseDayCount(Number(hotkey)),
    calendarOptions,
    [chooseDayCount]
  );
  useHotkeys(
    SHORTCUTS.Calendar.week.keys,
    () => chooseDayCount(WEEK_DAYS),
    calendarOptions,
    [chooseDayCount]
  );
  useHotkeys(SHORTCUTS.Calendar.month.keys, showMonth, calendarOptions, [
    showMonth,
  ]);
  useHotkeys(SHORTCUTS.Calendar.agenda.keys, showAgenda, calendarOptions, [
    showAgenda,
  ]);

  useHotkeys(
    SHORTCUTS.Calendar.today.keys,
    () => {
      goToToday();
      setSidebarLeftViewSelection({ id: "today", type: "base" });
    },
    calendarOptions,
    [goToToday, setSidebarLeftViewSelection]
  );

  useHotkeys(
    SHORTCUTS.Tasks.inbox.keys,
    () => setSidebarLeftViewSelection({ id: "inbox", type: "base" }),
    hotkeyOptions,
    [setSidebarLeftViewSelection]
  );

  useHotkeys(
    SHORTCUTS.Tasks.upcoming.keys,
    () => setSidebarLeftViewSelection({ id: "upcoming", type: "base" }),
    hotkeyOptions,
    [setSidebarLeftViewSelection]
  );

  useHotkeys(
    SHORTCUTS.Sidebars.left.keys,
    () => setSidebarLeftOpen((prev) => !prev),
    hotkeyOptions,
    [setSidebarLeftOpen]
  );

  useHotkeys(
    SHORTCUTS.Sidebars.right.keys,
    () => toggleSidebarRight(),
    hotkeyOptions,
    [toggleSidebarRight]
  );

  // Close both only when both are open; otherwise open both.
  useHotkeys(
    SHORTCUTS.Sidebars.both.keys,
    () => {
      const newState = !(sidebarLeftOpen && sidebarRightView !== "closed");
      setSidebarLeftOpen(newState);
      toggleSidebarRight(newState);
    },
    hotkeyOptions,
    [setSidebarLeftOpen, toggleSidebarRight, sidebarLeftOpen, sidebarRightView]
  );

  useHotkeys(
    SHORTCUTS.Calendar.back.keys,
    () => turnPage(-1),
    calendarOptions,
    [turnPage]
  );
  useHotkeys(
    SHORTCUTS.Calendar.forward.keys,
    () => turnPage(1),
    calendarOptions,
    [turnPage]
  );

  useHotkeys(
    SHORTCUTS.Calendar.backOneDay.keys,
    () => moveDay(-1),
    calendarOptions,
    [moveDay]
  );
  useHotkeys(
    SHORTCUTS.Calendar.forwardOneDay.keys,
    () => moveDay(1),
    calendarOptions,
    [moveDay]
  );

  return null;
}
