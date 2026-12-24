import { atomWithStorage } from "jotai/utils";
import { isDesktopRuntime } from "@/lib/desktop";

/** Whether this browser tells of tasks and events. A person turns it on, and the browser asks them then. */
export const areAlertsOnAtom = atomWithStorage("alerts", false);

/** Null where Kompose can't show a notification. */
export function alertPermission(): NotificationPermission | null {
  if (isDesktopRuntime()) {
    return null;
  }
  // Android's browsers show only a service worker's, and an iPhone's tab none.
  return "Notification" in window && !navigator.userAgent.includes("Android")
    ? Notification.permission
    : null;
}

const TOLD_UP_TO_KEY = "alerts-told-up-to";

/** Until when alerts have been told, in every tab and across reloads. */
export const toldUpTo = {
  read: () => Number(localStorage.getItem(TOLD_UP_TO_KEY) ?? Date.now()),
  save: (time: number) => localStorage.setItem(TOLD_UP_TO_KEY, String(time)),
};
