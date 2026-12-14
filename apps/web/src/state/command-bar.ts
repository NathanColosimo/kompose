import { commandBarTaskOpenRequestAtom } from "@kompose/state/atoms/command-bar";
import { currentDateAtom } from "@kompose/state/atoms/current-date";
import type { CommandBarTaskOpenRequest } from "@kompose/state/task-search-routing";
import { atom } from "jotai";
import { calendarViewAtom } from "./calendar-navigation";
import { sidebarLeftOpenAtom, sidebarLeftViewSelectionAtom } from "./sidebar";

/**
 * Shows the task's day (in the hours grid, whose block opens it) or sidebar
 * view, then asks its edit popover to open.
 */
export const applyCommandBarTaskOpenRequestAtom = atom(
  null,
  (
    _get,
    set,
    request: CommandBarTaskOpenRequest,
    from: "desktop-popup" | { pathname: string },
    push: (path: "/dashboard") => void
  ) => {
    if (
      from === "desktop-popup" ||
      (request.target === "calendar" && from.pathname !== "/dashboard")
    ) {
      push("/dashboard");
    }

    if (request.date) {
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

    set(commandBarTaskOpenRequestAtom, request);
  }
);
