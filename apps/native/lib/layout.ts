import { atom, useSetAtom } from "jotai";
import {
  createContext,
  use,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Dimensions, useWindowDimensions } from "react-native";
import { useColor } from "@/hooks/use-color";
import { useColorScheme } from "@/lib/color-scheme-context";
import { THEME } from "@/lib/theme";

/**
 * From this window width the app is laid out as a workspace, the task list
 * beside the calendar, as on the web. Narrower windows, every iPhone and an
 * iPad window narrowed by Split View or Stage Manager among them, get the
 * phone's tabs. It goes by the window, never by the device.
 */
export const WORKSPACE_MIN_WIDTH = 700;

export function useIsWorkspace() {
  return useWindowDimensions().width >= WORKSPACE_MIN_WIDTH;
}

/** What a page carries while the window crosses the width. */
const keptAcrossLayouts = new Map<string, unknown>();

/**
 * Carries a page's value across the window crossing the workspace's width.
 * The root stack is a different navigator on each side, so the page is
 * drawn afresh there; `page` names it the same on both sides. `current` is
 * read as the page goes because the window crossed; `restore` is given it
 * as the other side's page is drawn, before it is on screen. Layout
 * effects: the old page's unmount runs before the new one's mount, even
 * when both are in the same commit.
 */
export function useCarriedAcrossLayouts<T>(
  page: string,
  current: () => T,
  restore: (kept: T) => void
) {
  const isWorkspace = useIsWorkspace();
  const drawnInWorkspace = useRef(isWorkspace);
  const latest = useRef({ current, restore });
  latest.current = { current, restore };
  useLayoutEffect(() => {
    const kept = keptAcrossLayouts.get(page);
    if (kept !== undefined) {
      keptAcrossLayouts.delete(page);
      latest.current.restore(kept as T);
    }
    return () => {
      // Gone because the window crossed the width, not because it closed.
      const crossed =
        Dimensions.get("window").width >= WORKSPACE_MIN_WIDTH !==
        drawnInWorkspace.current;
      if (crossed) {
        keptAcrossLayouts.set(page, latest.current.current());
      }
    };
  }, [page]);
}

/** `useState` for a page's changes not yet saved, kept across the width. */
export function useStateAcrossLayouts<T>(page: string, initial: T) {
  const state = useState<T>(initial);
  const [value, setState] = state;
  useCarriedAcrossLayouts(page, () => value, setState);
  return state;
}

interface PaneSize {
  height: number;
  width: number;
}

const PaneSizeContext = createContext<PaneSize | null>(null);

export const PaneSizeProvider = PaneSizeContext.Provider;

/**
 * The size of the column a screen is drawn in: the window on a phone, its
 * pane in the workspace. Layout that divides the width (the calendar's days,
 * a title's room) reads this, not the window.
 */
export function usePaneSize(): PaneSize {
  const window = useWindowDimensions();
  return use(PaneSizeContext) ?? window;
}

/**
 * The width of the inspector, the column at the right of a wide window
 * where a task's or an event's page opens; 0 while none is open.
 */
export const InspectorWidthContext = createContext(0);

export function useInspectorWidth() {
  return use(InspectorWidthContext);
}

/**
 * How an inspector just opened comes in. `held` while it is held where it
 * was, its page drawn and everything in its new place, until that is drawn
 * too; the workspace holds the calendar and the sidebar with it, and all
 * three slide from the same drawing (`sliding`, see `InspectorContent`),
 * until it is in (`slid`). `still` for a page opened again after the window
 * was resized, which is in its place at once, as everything else is.
 */
export const InspectorMotionContext = createContext<
  "held" | "sliding" | "slid" | "still"
>("sliding");

/**
 * Where the open inspector is: in the sidebar's place, beside a calendar as
 * wide as before (`beside`); beside a calendar narrowed for it
 * (`narrows`), which closing widens under it at once, the inspector
 * sliding away once that is drawn (`InspectorColumn`); or drawn over the
 * calendar, where beside it the days would be narrower than beside the
 * sidebar (`over`: upright with the sidebar hidden, an iPad mini).
 */
export const inspectorPlaceAtom = atom<"beside" | "narrows" | "over">("beside");

/**
 * How wide the inspector is where it would be drawn over the calendar:
 * from the line between two days to the window's right, so the days left
 * in view are whole. Elsewhere (null), as wide as the sidebar.
 */
export const inspectorOverWidthAtom = atom<number | null>(null);

/**
 * The height of the calendar's bar in the workspace, the status bar's strip
 * included. An inspector drawn over the calendar starts under it, as iPad's
 * Pages and Keynote open their panels under the toolbar, so the calendar's
 * title and buttons stay in view.
 */
export const calendarBarHeightAtom = atom(0);

/** True for a page drawn in the inspector. */
export const InInspectorContext = createContext(false);

export function useIsInInspector() {
  return use(InInspectorContext);
}

/**
 * The calendar key (see `eventKey`; a task's id; `workout-<id>`) of what
 * the inspector shows, so the calendar can mark its block.
 */
export const inspectedKeyAtom = atom<string | null>(null);

/** Marks `key` as what this page shows, while it is in the inspector. */
export function useInspected(key: string | null) {
  const inInspector = useIsInInspector();
  const setInspected = useSetAtom(inspectedKeyAtom);
  useEffect(() => {
    if (!(inInspector && key)) {
      return;
    }
    setInspected(key);
    return () => setInspected((current) => (current === key ? null : current));
  }, [inInspector, key, setInspected]);
}

export type WorkspaceRole = "card" | "main" | "sidebar";

/** A workspace column's role; null on a phone's tabs. */
export const WorkspaceRoleContext = createContext<WorkspaceRole | null>(null);

/**
 * The column's role alone, for a screen that needs only it: one drawn with
 * `useWorkspacePane` is drawn again as the sidebar shows or hides.
 */
export function useWorkspaceRole() {
  return use(WorkspaceRoleContext);
}

/**
 * In the sidebar the task list is drawn at the web's size, closer to the
 * calendar's beside it, so more of the list is in view.
 */
export function useIsInSidebar() {
  return useWorkspaceRole() === "sidebar";
}

/**
 * For a pressable: under an iPad's pointer the system highlights it, as it
 * does a native control. Nothing changes for a finger.
 */
export const HOVER = { cursor: "pointer" } as const;

/**
 * The colour a screen's page is drawn in: the sidebar's tint in the
 * workspace's sidebar, as on the web, so its column reads apart from the
 * calendar's; the page colour everywhere else.
 */
export function useSurface() {
  const inSidebar = useIsInSidebar();
  const { colorScheme } = useColorScheme();
  const background = useColor("background");
  return {
    className: inSidebar ? "bg-sidebar" : "bg-background",
    color: inSidebar ? THEME[colorScheme].sidebar : background,
  };
}
