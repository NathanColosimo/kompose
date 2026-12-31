import type { TaskSearchSidebarView } from "@kompose/api/routers/task/presentation";
import { atom } from "jotai";

export const commandBarOpenAtom = atom(false);

/** As the desktop popup sends it to the main window. */
export interface CommandBarTaskOpenRequest {
  date?: string;
  requestId: string;
  sidebarView?: TaskSearchSidebarView;
  target: "calendar" | "sidebar";
  taskId: string;
}

/** The matching calendar or sidebar surface consumes this request. */
export const commandBarTaskOpenRequestAtom =
  atom<CommandBarTaskOpenRequest | null>(null);
