import { atom } from "jotai";
import { atomWithStorage } from "jotai/utils";

export type SidebarLeftBaseViewId = "inbox" | "today" | "upcoming";

/**
 * Persisted selection for the left sidebar.
 * Tag selections store only the tag id and rehydrate against live tag data.
 */
export type SidebarLeftViewSelection =
  { type: "base"; id: SidebarLeftBaseViewId } | { type: "tag"; tagId: string };

/** Also used when a persisted tag selection no longer exists. */
export const defaultSidebarLeftViewSelection: SidebarLeftViewSelection = {
  id: "inbox",
  type: "base",
};

/** The CSS width and the calendar's pixel budget derive from the same limits. */
const SIDEBAR_LEFT = { maxRem: 22, minRem: 18, vw: 22 };
const REM_PX = 16;

export const SIDEBAR_LEFT_WIDTH = `clamp(${SIDEBAR_LEFT.minRem}rem, ${SIDEBAR_LEFT.vw}vw, ${SIDEBAR_LEFT.maxRem}rem)`;

/**
 * Width-budget constants used for responsive layout calculations.
 * Keep these in px so breakpoints are deterministic.
 */
const SIDEBAR_LEFT_ICON_WIDTH_PX = 48; // 3rem
const CALENDAR_TIME_GUTTER_WIDTH_PX = 64; // w-16
/**
 * A full week fits the desktop app's first window (1280px, or 1264px inside a
 * Windows frame) with the list open. A task then has about 79px for its text,
 * just over where block-content.tsx cuts it short (4.875rem).
 */
const CALENDAR_DAY_MIN_WIDTH_PX = 130;

function getInitialDashboardViewportWidth() {
  // Start from a deterministic SSR-safe width and measure after mount.
  return 0;
}

/** Measured by the dashboard layout after mount. */
export const dashboardViewportWidthAtom = atom(
  getInitialDashboardViewportWidth()
);

/** The saved choice, from wide windows only. */
const sidebarLeftPreferenceAtom = atomWithStorage<boolean>(
  "sidebar-left-open",
  true,
  undefined,
  // All persisted sidebar atoms hydrate after mount to match SSR on the first render.
  { getOnInit: false }
);

/** Below this width the task panel folds to its icon strip (Tailwind's md). */
const NARROW_VIEWPORT_PX = 768;

export const isNarrowViewportAtom = atom((get) => {
  const width = get(dashboardViewportWidthAtom);
  return width > 0 && width < NARROW_VIEWPORT_PX;
});

/**
 * Whether the panel is open while the window is narrow. It isn't saved, and
 * resets to folded each time the window narrows (see the dashboard layout).
 */
export const sidebarLeftNarrowOpenAtom = atom(false);

/**
 * The task panel's open state. In a narrow window it folds without touching
 * the saved choice, so widening again (or another tab) keeps that choice.
 */
export const sidebarLeftOpenAtom = atom(
  (get) =>
    get(isNarrowViewportAtom)
      ? get(sidebarLeftNarrowOpenAtom)
      : get(sidebarLeftPreferenceAtom),
  (get, set, update: boolean | ((open: boolean) => boolean)) => {
    const target = get(isNarrowViewportAtom)
      ? sidebarLeftNarrowOpenAtom
      : sidebarLeftPreferenceAtom;
    set(target, typeof update === "function" ? update(get(target)) : update);
  }
);

export const sidebarLeftViewSelectionAtom =
  atomWithStorage<SidebarLeftViewSelection>(
    "sidebar-left-view-selection",
    defaultSidebarLeftViewSelection,
    undefined,
    { getOnInit: false }
  );

/** How many days fit beside the task panel, at least one. */
export const maxVisibleDaysAtom = atom((get) => {
  const viewportWidth = get(dashboardViewportWidthAtom);
  const sidebarWidth = get(sidebarLeftOpenAtom)
    ? Math.min(
        SIDEBAR_LEFT.maxRem * REM_PX,
        Math.max(
          SIDEBAR_LEFT.minRem * REM_PX,
          (viewportWidth * SIDEBAR_LEFT.vw) / 100
        )
      )
    : SIDEBAR_LEFT_ICON_WIDTH_PX;
  return Math.max(
    1,
    Math.floor(
      (viewportWidth - sidebarWidth - CALENDAR_TIME_GUTTER_WIDTH_PX) /
        CALENDAR_DAY_MIN_WIDTH_PX
    )
  );
});
