import { isOfflineAtom } from "@kompose/state/connection";
import { Stack } from "expo-router/stack";
import { useAtomValue } from "jotai";
import type { ReactElement } from "react";
import { useWindowDimensions } from "react-native";
import { MAX_TITLE_TEXT_SCALE } from "@/components/form/form";
import { Text } from "@/components/ui/text";
import {
  hasSidebarButton,
  useSidebarButton,
  useWorkspacePane,
} from "@/components/workspace/workspace";
import { usePaneSize } from "@/lib/layout";
import { MAX_BAR_TEXT_SCALE, useWindowButtonsWidth } from "@/lib/stack-options";

// Room for the bar's margins and each button after the title. iOS folds the
// buttons into a menu when a title leaves them less.
const BAR_MARGINS_WIDTH = 50;
const BUTTON_WIDTH = 50;
// The buttons grow a little with the text size, to a limit. Both measured with
// Bold Text on: a few points less, and a long title folded them.
const LARGE_TEXT_BUTTON_WIDTH = 58;
const LARGE_TEXT_PANE_BUTTON_WIDTH = 55;
/** And for the workspace's sidebar button, before the title. */
const SIDEBAR_BUTTON_WIDTH = 60;
/** Of a small iPad window's own buttons: the sidebar's rail is under the rest. */
const WINDOW_BUTTONS_PAST_RAIL_WIDTH = 16;
/** And for each of `leading` (Today, ‹ and › are about 200 pt). */
const LEADING_ITEM_WIDTH = 67;
/** About a title's width per letter, to tell whether `leading` fits. */
const TITLE_LETTER_WIDTH = 11;
/** A list's name shrinks to about this per letter (14 pt), and is then cut. */
const MIN_LETTER_WIDTH = 8;
/** In less, "Upcoming" would be under about 12 pt, a tag's long name far less. */
const MIN_TITLE_WIDTH = 60;

/**
 * Whether a bar has room for `leadingCount` items before its title, and
 * how wide the title may be. Where they don't fit, the title and the bar's
 * own buttons come first; iOS would otherwise fold them all into a menu.
 * Without `showsTitle` the title has no room either: see `ListTitle`.
 */
export function useTitleFit({
  buttons = 3,
  leadingCount,
  title,
}: {
  /** How many buttons the bar has after the title. */
  buttons?: number;
  leadingCount: number;
  title: string;
}) {
  const { width } = usePaneSize();
  const { fontScale } = useWindowDimensions();
  const allWindowButtonsWidth = useWindowButtonsWidth();
  const pane = useWorkspacePane();
  const windowButtonsWidth =
    pane?.role === "sidebar" && !pane.sidebarOver
      ? Math.min(allWindowButtonsWidth, WINDOW_BUTTONS_PAST_RAIL_WIDTH)
      : allWindowButtonsWidth;
  const isAtWindowButtons =
    !pane ||
    pane.role === "sidebar" ||
    (pane.role === "main" && (pane.sidebarOver || !pane.sidebarShown));
  const largeButtonWidth = pane
    ? LARGE_TEXT_PANE_BUTTON_WIDTH
    : LARGE_TEXT_BUTTON_WIDTH;
  const baseWidth =
    BAR_MARGINS_WIDTH +
    buttons * (fontScale > 1 ? largeButtonWidth : BUTTON_WIDTH) +
    (pane && hasSidebarButton(pane) ? SIDEBAR_BUTTON_WIDTH : 0) +
    (isAtWindowButtons ? windowButtonsWidth : 0);
  const leadingWidth = leadingCount * LEADING_ITEM_WIDTH;
  const showsLeading =
    leadingCount > 0 &&
    width - baseWidth - leadingWidth >= title.length * TITLE_LETTER_WIDTH;
  return {
    showsLeading,
    showsTitle: width - baseWidth >= MIN_TITLE_WIDTH,
    titleWidth: width - baseWidth - (showsLeading ? leadingWidth : 0),
  };
}

/**
 * A bar item, not the native title: iOS centres that on a bar with no
 * buttons and left-aligns it on one with them.
 */
export function TabTitle({
  buttons,
  children,
  leading,
}: {
  /** How many buttons the bar has after the title. */
  buttons?: number;
  children: string;
  /**
   * Bar buttons drawn between the sidebar button and the title. An array
   * with keys: the bar reads its items one by one, and doesn't look inside
   * a fragment.
   */
  leading?: ReactElement[];
}) {
  const pane = useWorkspacePane();
  const isOffline = useAtomValue(isOfflineAtom);
  const sidebarButton = useSidebarButton();
  const { showsLeading, showsTitle, titleWidth } = useTitleFit({
    buttons,
    leadingCount: leading?.length ?? 0,
    title: children,
  });
  // A redrawn workspace's bar waits for its window to settle (see
  // `useButtonsSettled`), its title too: set while the window still grows,
  // iOS folded the title with the buttons into a "•••".
  const settled = pane?.buttonsSettled !== false;
  // A card's and the sidebar's bars have a narrower margin than a screen's:
  // the title is moved in to line up with what is under it.
  const inset = pane && pane.role !== "main" && !sidebarButton ? 8 : 0;
  return (
    <>
      <Stack.Screen options={{ headerTitle: "", title: children }} />
      <Stack.Toolbar placement="left">
        {/* A bar has one set of items on each side, so the sidebar's
            button is drawn here, before the title. */}
        {sidebarButton}
        {settled && showsLeading ? leading : null}
        {settled && showsTitle ? (
          <Stack.Toolbar.View hidesSharedBackground>
            <Text
              accessibilityRole="header"
              // The calendar's month shrinks to stay whole. The sidebar's title
              // is a list's name: a long one, shrunk, was too small to read,
              // and iOS ignores `minimumFontScale`.
              adjustsFontSizeToFit={
                pane?.role !== "sidebar" ||
                children.length * MIN_LETTER_WIDTH <= titleWidth
              }
              // No `text-xl`: it keeps its line height as the title shrinks,
              // which set the title lower than the buttons.
              className="font-sans-medium text-[20px]"
              maxFontSizeMultiplier={MAX_BAR_TEXT_SCALE}
              numberOfLines={1}
              style={{ maxWidth: titleWidth, paddingLeft: inset }}
            >
              {children}
              {/* In the workspace, once: over the calendar. */}
              {isOffline && (!pane || pane.role === "main") ? (
                <Text className="text-muted-foreground text-xs"> Offline</Text>
              ) : null}
            </Text>
          </Stack.Toolbar.View>
        ) : null}
      </Stack.Toolbar>
    </>
  );
}

/**
 * The first line of a list whose `TabTitle` its bar has no room for, as in
 * the upright iPad's sidebar at larger text sizes.
 */
export function ListTitle({ children }: { children: string }) {
  const { showsTitle } = useTitleFit({ leadingCount: 0, title: children });
  if (showsTitle) {
    return null;
  }
  return (
    <Text
      accessibilityRole="header"
      className="font-sans-medium px-4 pt-3 pb-1 text-xl"
      maxFontSizeMultiplier={MAX_TITLE_TEXT_SCALE}
    >
      {children}
    </Text>
  );
}
