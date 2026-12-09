import { Stack } from "expo-router/stack";
import type { ReactElement } from "react";
import type { GestureResponderEvent } from "react-native";
import { Dimensions, Platform, useWindowDimensions } from "react-native";
import { Text } from "@/components/ui/text";
import { useWorkspacePane } from "@/components/workspace/workspace";
import { HOVER, usePaneSize } from "@/lib/layout";

// Room for the bar's margins and each of the buttons after the title (three
// icons on Tasks and Calendar: 200 pt). iOS folds the buttons into a menu
// when a title leaves them less than this.
const BAR_MARGINS_WIDTH = 50;
const BUTTON_WIDTH = 50;
/** And for the workspace's sidebar button, before the calendar's title. */
const SIDEBAR_BUTTON_WIDTH = 60;
/** And for each of `leading` (Today, ‹ and › are about 170 pt). */
const LEADING_ITEM_WIDTH = 57;
/** About a title's width per letter, to tell whether `leading` fits. */
const TITLE_LETTER_WIDTH = 11;
/**
 * And for an iPad window's own controls, at the left of the bar of a window
 * narrower than the screen.
 */
const WINDOW_CONTROLS_WIDTH = 72;
/**
 * How much further the controls reach once they open (a press or a
 * pointer over them), and a bar item's gap: the title starts clear of
 * them, as Apple's Calendar keeps its date. At 52 pt it touched them.
 */
const OPENED_CONTROLS_EXTRA_WIDTH = 62;
const IS_PAD = Platform.OS === "ios" && Platform.isPad;

/**
 * Whether the bar has an iPad window's controls at its left: a phone's
 * layout in a window narrower than the screen. The workspace's sidebar
 * starts where they are, so its bars don't.
 */
export function useHasWindowControls() {
  const windowWidth = useWindowDimensions().width;
  const pane = useWorkspacePane();
  return IS_PAD && !pane && windowWidth < Dimensions.get("screen").width;
}

/**
 * A tab's title, at the left of its header row: the same place and size on
 * Tasks, Calendar and Settings. A native title is centred on a bar with no
 * buttons and left-aligned on one with them, so this is a bar item instead.
 * Every title the app has fits at this size on the narrowest phone; one
 * grown by a large system text size shrinks to fit beside the buttons.
 */
export function TabTitle({
  buttons = 3,
  children,
  leading,
  onPress,
}: {
  /** How many buttons the bar has after the title. */
  buttons?: number;
  children: string;
  /**
   * Bar buttons drawn between the sidebar button and the title, in the
   * workspace's main column only. An array with keys: the bar reads its
   * items one by one, and doesn't look inside a fragment.
   */
  leading?: ReactElement[];
  /** Makes the title a button (the calendar's month picks a date). */
  onPress?: (event: GestureResponderEvent) => void;
}) {
  const { width } = usePaneSize();
  const pane = useWorkspacePane();
  const hasWindowControls = useHasWindowControls();
  // A redrawn workspace's bar waits for its window to settle (see
  // `useButtonsSettled`), its title too: set while the window still grows,
  // iOS folded the title with the buttons into a "•••".
  const settled = pane?.buttonsSettled !== false;
  // In the calendar's header; and in the sidebar's while it is drawn over
  // the calendar, as an iPad app's own sidebar has it.
  const hasSidebarButton =
    settled &&
    (pane?.role === "main" || (pane?.role === "sidebar" && pane.sidebarOver));
  const baseWidth =
    (hasWindowControls ? WINDOW_CONTROLS_WIDTH : 0) +
    BAR_MARGINS_WIDTH +
    buttons * BUTTON_WIDTH +
    (hasSidebarButton ? SIDEBAR_BUTTON_WIDTH : 0);
  const leadingWidth = (leading?.length ?? 0) * LEADING_ITEM_WIDTH;
  // Where they don't fit beside the title, the title and the bar's own
  // buttons come first; iOS would otherwise fold them all into a menu.
  const showsLeading =
    settled &&
    pane?.role === "main" &&
    leading !== undefined &&
    width - baseWidth - leadingWidth >= children.length * TITLE_LETTER_WIDTH;
  const buttonsWidth = baseWidth + (showsLeading ? leadingWidth : 0);
  // A card's and the sidebar's bars have a narrower margin than a
  // screen's: the title is moved in to line up with what is under it.
  let inset = pane && pane.role !== "main" && !hasSidebarButton ? 8 : 0;
  if (hasWindowControls) {
    inset = OPENED_CONTROLS_EXTRA_WIDTH;
  }
  const asButton = onPress
    ? {
        accessibilityHint: "Picks a date",
        accessibilityRole: "button" as const,
        onPress,
        style: HOVER,
      }
    : { accessibilityRole: "header" as const };
  return (
    <>
      <Stack.Screen options={{ headerTitle: "", title: children }} />
      <Stack.Toolbar placement="left">
        {/* A bar has one set of items on each side, so the calendar's
            sidebar button is drawn here, before its title. */}
        {hasSidebarButton ? (
          <Stack.Toolbar.Button
            accessibilityLabel={
              pane.sidebarShown ? "Hide sidebar" : "Show sidebar"
            }
            icon="sidebar.left"
            onPress={pane.toggleSidebar}
          />
        ) : null}
        {showsLeading ? leading : null}
        {settled ? (
          <Stack.Toolbar.View hidesSharedBackground>
            <Text
              {...asButton}
              adjustsFontSizeToFit
              className="font-sans-medium text-xl"
              numberOfLines={1}
              style={[
                { maxWidth: width - buttonsWidth, paddingLeft: inset },
                asButton.style,
              ]}
            >
              {children}
            </Text>
          </Stack.Toolbar.View>
        ) : null}
      </Stack.Toolbar>
    </>
  );
}
