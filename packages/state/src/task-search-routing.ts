import type {
  TaskSearchDestination,
  TaskSearchSidebarView,
} from "@kompose/api/routers/task/presentation";
import { Temporal } from "temporal-polyfill";
import { uuidv7 } from "uuidv7";

export interface CommandBarItemOpenRequest {
  date?: Temporal.PlainDate;
  /** A task's ID, or on the calendar also an event's `eventKey`. */
  itemKey: string;
  requestId: string;
  sidebarView?: TaskSearchSidebarView;
  target: "calendar" | "sidebar";
}

export interface SerializedCommandBarItemOpenRequest {
  date?: string;
  requestId: string;
  sidebarView?: TaskSearchSidebarView;
  target: "calendar" | "sidebar";
  /** The item's key, by the desktop bridge's name for it. */
  taskId: string;
}

export function createCommandBarItemOpenRequest(args: {
  destination: Exclude<TaskSearchDestination, { kind: "unmapped" }>;
  itemKey: string;
}): CommandBarItemOpenRequest {
  if (args.destination.kind === "calendar") {
    return {
      date: args.destination.date,
      itemKey: args.itemKey,
      requestId: uuidv7(),
      target: "calendar",
    };
  }

  return {
    date: args.destination.date,
    itemKey: args.itemKey,
    requestId: uuidv7(),
    sidebarView: args.destination.view,
    target: "sidebar",
  };
}

export function serializeCommandBarItemOpenRequest({
  date,
  itemKey,
  ...request
}: CommandBarItemOpenRequest): SerializedCommandBarItemOpenRequest {
  return { ...request, date: date?.toString(), taskId: itemKey };
}

export function deserializeCommandBarItemOpenRequest({
  date,
  taskId,
  ...request
}: SerializedCommandBarItemOpenRequest): CommandBarItemOpenRequest {
  return {
    ...request,
    date: date ? Temporal.PlainDate.from(date) : undefined,
    itemKey: taskId,
  };
}
