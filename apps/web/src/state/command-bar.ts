import type { CommandBarTaskOpenRequest } from "@kompose/state/atoms/command-bar";
import { commandBarTaskOpenRequestAtom } from "@kompose/state/atoms/command-bar";
import {
  currentDateAtom,
  timezoneAtom,
} from "@kompose/state/atoms/current-date";
import { atom } from "jotai";
import type { ComponentProps } from "react";
import { Temporal } from "temporal-polyfill";
import type { EventEditPopover } from "@/components/calendar/events/event-edit-popover";
import { showDayAtom } from "./calendar-navigation";
import {
  sidebarLeftNarrowOpenAtom,
  sidebarLeftOpenAtom,
  sidebarLeftViewSelectionAtom,
} from "./sidebar";

/** What an event's editor opens with. */
export type PickedEvent = Omit<
  ComponentProps<typeof EventEditPopover>,
  "children"
>;

/**
 * What a pick in a command bar opens. The desktop app passes it on from the
 * popup to the main window unread, so it's plain data.
 */
export type CommandBarPick =
  | CommandBarTaskOpenRequest
  | { event: PickedEvent }
  | { newEvent: true };

/** What was typed, for the next time the bar opens. */
export const commandBarTextAtom = atom("");

/** The picked event, while its editor is open on the calendar. */
export const pickedEventAtom = atom<
  (PickedEvent & { requestId: string }) | null
>(null);

/** More than one while an editor fades out and the next one is open. */
const openEventEditors = new Set<() => void>();

/**
 * The bar opens over an event's editor, and a pick takes its place. Left open,
 * it would keep its own days shown. Returns what an effect cleans up with.
 */
export function leaveOnPick(leave: () => void) {
  openEventEditors.add(leave);
  return () => {
    openEventEditors.delete(leave);
  };
}

/** Shows the day or the list that a pick is in, and opens its editor there. */
export const openPickAtom = atom(null, (get, set, pick: CommandBarPick) => {
  for (const leave of openEventEditors) {
    leave();
  }
  // Left in, an event's editor comes back whenever its day does.
  set(
    pickedEventAtom,
    "event" in pick ? { ...pick.event, requestId: crypto.randomUUID() } : null
  );
  if ("newEvent" in pick) {
    return;
  }
  if ("taskId" in pick) {
    const date = pick.date && Temporal.PlainDate.from(pick.date);
    set(commandBarTaskOpenRequestAtom, pick);
    if (pick.target === "sidebar") {
      if (date) {
        set(currentDateAtom, date);
      }
      if (pick.sidebarView) {
        set(sidebarLeftOpenAtom, true);
        set(sidebarLeftViewSelectionAtom, {
          id: pick.sidebarView,
          type: "base",
        });
      }
      return;
    }
    if (date) {
      set(showDayAtom, date);
    }
  } else {
    set(
      showDayAtom,
      Temporal.Instant.fromEpochMilliseconds(pick.event.start.getTime())
        .toZonedDateTimeISO(get(timezoneAtom))
        .toPlainDate()
    );
  }
  // In a narrow window the open list covers the calendar.
  set(sidebarLeftNarrowOpenAtom, false);
});
