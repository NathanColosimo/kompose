import { atom } from "jotai";
import { createContext, use } from "react";
import { Platform, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

/**
 * From this window width, never by device, the app is a workspace: the task
 * list beside the calendar. Narrower windows get the phone's tabs, as does
 * every window on Android, where the workspace's SwiftUI can't be drawn.
 */
export const WORKSPACE_MIN_WIDTH = 700;

export function useIsWorkspace() {
  const { width } = useWindowDimensions();
  return Platform.OS !== "android" && width >= WORKSPACE_MIN_WIDTH;
}

interface PaneSize {
  height: number;
  width: number;
}

export const PaneSizeContext = createContext<PaneSize | null>(null);

/**
 * The size of the column a screen is drawn in: the window on a phone, its
 * pane in the workspace. Layout that divides the width (the calendar's days,
 * a title's room) reads this, not the window. An iPhone Duo's strip of
 * buttons down its right edge, which iOS tells as the right inset, isn't in
 * it, and a page ends before it (`useTabStackOptions`).
 */
export function usePaneSize(): PaneSize {
  const { height, width } = useWindowDimensions();
  const { right } = useSafeAreaInsets();
  return use(PaneSizeContext) ?? { height, width: width - right };
}

/**
 * How long the sidebar and the inspector fade in. They go at once: half faded,
 * their words lay over the calendar's. And they never slide: iOS places a bar's
 * buttons by where the bar is as it is laid out, and leaves them there.
 */
export const FADE_MS = 160;

/** True in the workspace while a page is open in the inspector. */
export const InspectorOpenContext = createContext(false);

/**
 * The calendar's bar height in the workspace, status bar included: an
 * inspector drawn over the calendar starts under it, as iPad's Pages opens
 * its panels under the toolbar.
 */
export const calendarBarHeightAtom = atom(0);

/**
 * For a page in the inspector, the key of the inspector's first page, the
 * one with ✕; null for a page anywhere else.
 */
export const InspectorFirstPageContext = createContext<string | null>(null);

export function useIsInInspector() {
  return use(InspectorFirstPageContext) !== null;
}

export type WorkspaceRole = "card" | "main" | "sidebar";

/**
 * A workspace column's role; null on a phone's tabs. Apart from the
 * workspace's pane, whose other fields change as the sidebar shows or
 * hides, so the rows that read it aren't drawn again then.
 */
export const WorkspaceRoleContext = createContext<WorkspaceRole | null>(null);

export function useWorkspaceRole() {
  return use(WorkspaceRoleContext);
}

/**
 * For a pressable: under an iPad's pointer the system highlights it, as it
 * does a native control. Nothing changes for a finger.
 */
export const HOVER = { cursor: "pointer" } as const;

/**
 * The class of the colour a screen's page is drawn in: the sidebar's tint
 * in the workspace's sidebar, as on the web, so its column reads apart from
 * the calendar's; the page colour everywhere else.
 */
export function useSurfaceClass() {
  return useWorkspaceRole() === "sidebar" ? "bg-sidebar" : "bg-background";
}
