import { atomWithStorage } from "jotai/utils";
import { desktopBridge, isDesktopRuntime } from "@/lib/desktop";

/** In a browser a person turns alerts on, and the browser asks them then. */
const ARE_ON_FROM_THE_START = isDesktopRuntime();

/** Whether this device tells of tasks and events. */
export const areAlertsOnAtom = atomWithStorage("alerts", ARE_ON_FROM_THE_START);

/** Null where Kompose can't show a notification. */
export function alertPermission(): NotificationPermission | null {
  if (isDesktopRuntime()) {
    // The page can be newer than the app around it. macOS asks by itself.
    return "showAlert" in desktopBridge() ? "granted" : null;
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
