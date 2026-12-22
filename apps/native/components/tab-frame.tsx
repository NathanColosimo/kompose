import type { ReactNode } from "react";

/** A tab's screen on iOS is the window: it runs on under the tab bar. */
export function TabFrame({ children }: { children: ReactNode }) {
  return children;
}
