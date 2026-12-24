import { commandBarTaskOpenRequestAtom } from "@kompose/state/atoms/command-bar";
import { currentDateAtom } from "@kompose/state/atoms/current-date";
import type { CommandBarTaskOpenRequest } from "@kompose/state/task-search-routing";
import { atom } from "jotai";
import { calendarViewAtom } from "./calendar-navigation";
import {
  sidebarLeftNarrowOpenAtom,
  sidebarLeftOpenAtom,
  sidebarLeftViewSelectionAtom,
  todayListDateAtom,
} from "./sidebar";

/**
 * Shows the task's day (in the hours grid, whose block opens it) or sidebar
 * view, then asks its edit popover to open.
 */
export const applyCommandBarTaskOpenRequestAtom = atom(
  null,
  (_get, set, request: CommandBarTaskOpenRequest) => {
    if (request.target === "calendar") {
      if (request.date) {
        set(currentDateAtom, request.date);
      }
      set(calendarViewAtom, "days");
      set(sidebarLeftNarrowOpenAtom, false);
    }

    if (request.target === "sidebar" && request.sidebarView) {
      set(sidebarLeftOpenAtom, true);
      set(sidebarLeftViewSelectionAtom, {
        id: request.sidebarView,
        type: "base",
      });
      // Last: opening a list puts it back on today.
      if (request.date) {
        set(todayListDateAtom, request.date);
      }
    }

    set(commandBarTaskOpenRequestAtom, request);
  }
);
