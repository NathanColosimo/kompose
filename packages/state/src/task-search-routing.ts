import type {
  TaskSearchDestination,
  TaskSearchSidebarView,
} from "@kompose/api/routers/task/presentation";
import { Temporal } from "temporal-polyfill";
import { uuidv7 } from "uuidv7";

export interface CommandBarTaskOpenRequest {
  date?: Temporal.PlainDate;
  requestId: string;
  sidebarView?: TaskSearchSidebarView;
  target: "calendar" | "sidebar";
  taskId: string;
}

export interface SerializedCommandBarTaskOpenRequest {
  date?: string;
  requestId: string;
  sidebarView?: TaskSearchSidebarView;
  target: "calendar" | "sidebar";
  taskId: string;
}

export function createCommandBarTaskOpenRequest(args: {
  destination: Exclude<TaskSearchDestination, { kind: "unmapped" }>;
  taskId: string;
}): CommandBarTaskOpenRequest {
  const { destination, taskId } = args;
  return {
    date: destination.date,
    requestId: uuidv7(),
    ...(destination.kind === "sidebar"
      ? { sidebarView: destination.view }
      : {}),
    target: destination.kind,
    taskId,
  };
}

export function serializeCommandBarTaskOpenRequest(
  request: CommandBarTaskOpenRequest
): SerializedCommandBarTaskOpenRequest {
  return {
    ...request,
    date: request.date?.toString(),
  };
}

export function deserializeCommandBarTaskOpenRequest(
  request: SerializedCommandBarTaskOpenRequest
): CommandBarTaskOpenRequest {
  return {
    ...request,
    date: request.date ? Temporal.PlainDate.from(request.date) : undefined,
  };
}
