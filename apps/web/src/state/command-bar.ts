import { commandBarTaskOpenRequestAtom } from "@kompose/state/atoms/command-bar";
import type { CommandBarTaskOpenRequest } from "@kompose/state/task-search-routing";
import { atom } from "jotai";
import { selectedDateAtom, showGridAtom } from "./calendar-navigation";
import { sidebarLeftOpenAtom, sidebarLeftViewSelectionAtom } from "./sidebar";

/** Shows the task's day or sidebar view, then asks its edit popover to open. */
export const applyCommandBarTaskOpenRequestAtom = atom(
  null,
  (_get, set, request: CommandBarTaskOpenRequest) => {
    if (request.target === "calendar") {
      set(showGridAtom, request.date);
    } else if (request.date) {
      set(selectedDateAtom, request.date);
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
