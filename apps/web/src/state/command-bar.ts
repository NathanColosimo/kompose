import {
  commandBarOpenAtom,
  commandBarTaskOpenRequestAtom,
} from "@kompose/state/atoms/command-bar";
import { currentDateAtom } from "@kompose/state/atoms/current-date";
import type { CommandBarTaskOpenRequest } from "@kompose/state/task-search-routing";
import { atom } from "jotai";
import { calendarViewAtom } from "./calendar-navigation";
import { sidebarLeftOpenAtom, sidebarLeftViewSelectionAtom } from "./sidebar";

/**
 * Shows the task's or event's day (in the hours grid, whose block opens it)
 * or the task's sidebar view, then asks its edit popover to open, which the
 * dashboard's own command bar would cover.
 */
export const applyCommandBarTaskOpenRequestAtom = atom(
  null,
  (_get, set, request: CommandBarTaskOpenRequest) => {
    if (
      (request.target === "calendar" || request.target === "sidebar") &&
      request.date
    ) {
      set(currentDateAtom, request.date);
    }

    if (request.target === "calendar") {
      set(calendarViewAtom, "days");
    }

    if (request.target === "sidebar" && request.sidebarView) {
      set(sidebarLeftOpenAtom, true);
      set(sidebarLeftViewSelectionAtom, {
        id: request.sidebarView,
        type: "base",
      });
    }

    set(commandBarOpenAtom, false);
    set(commandBarTaskOpenRequestAtom, request);
  }
);
