import {
  commandBarItemOpenRequestAtom,
  commandBarOpenAtom,
} from "@kompose/state/atoms/command-bar";
import { currentDateAtom } from "@kompose/state/atoms/current-date";
import type { CommandBarItemOpenRequest } from "@kompose/state/task-search-routing";
import { atom } from "jotai";
import { calendarViewAtom } from "./calendar-navigation";
import { sidebarLeftOpenAtom, sidebarLeftViewSelectionAtom } from "./sidebar";

const EMPTY_SEARCH = {
  /** The IDs of the tags guessed from the text and taken off. */
  offTags: [] as string[],
  text: "",
  usedAt: 0,
};

/** The bar's text, which outlives the bar when it closes with nothing picked. */
export const commandBarSearchAtom = atom(EMPTY_SEARCH);

/** Closes the bar after a pick, so that it opens empty the next time. */
export const finishCommandBarAtom = atom(null, (_get, set) => {
  set(commandBarSearchAtom, EMPTY_SEARCH);
  set(commandBarOpenAtom, false);
});

/**
 * Shows the task's or event's day (in the hours grid, whose block opens it)
 * or the task's sidebar view, then asks its edit popover to open, which the
 * dashboard's own command bar would cover.
 */
export const applyCommandBarItemOpenRequestAtom = atom(
  null,
  (_get, set, request: CommandBarItemOpenRequest) => {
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
    set(commandBarItemOpenRequestAtom, request);
  }
);
