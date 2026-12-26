import { lostConnectionTextAtom } from "@kompose/state/atoms/connection";
import { Stack } from "expo-router/stack";
import { useAtomValue } from "jotai";
import type { ReactElement } from "react";
import { Platform, View } from "react-native";
import Animated, { FadeIn, FadeOut } from "react-native-reanimated";
import { Text } from "@/components/ui/text";
import {
  useSidebarButton,
  useWorkspacePane,
} from "@/components/workspace/workspace";
import { usePaneSize } from "@/lib/layout";

// Room for the bar's margins and each button after the title. iOS folds the
// buttons into a menu when a title leaves them less.
const BAR_MARGINS_WIDTH = 50;
const BUTTON_WIDTH = 50;
/** And for the workspace's sidebar button, before the title. */
const SIDEBAR_BUTTON_WIDTH = 60;
/** And for each of `leading` (Today, ‹ and › are about 200 pt). */
const LEADING_ITEM_WIDTH = 67;
/** About a title's width per letter, to tell whether `leading` fits. */
const TITLE_LETTER_WIDTH = 11;

/**
 * Whether a bar has room for `leadingCount` items before its title, and
 * how wide the title may be. Where they don't fit, the title and the bar's
 * own buttons come first; iOS would otherwise fold them all into a menu.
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
  const sidebarButton = useSidebarButton();
  const baseWidth =
    BAR_MARGINS_WIDTH +
    buttons * BUTTON_WIDTH +
    (sidebarButton ? SIDEBAR_BUTTON_WIDTH : 0);
  const leadingWidth = leadingCount * LEADING_ITEM_WIDTH;
  const showsLeading =
    leadingCount > 0 &&
    width - baseWidth - leadingWidth >= title.length * TITLE_LETTER_WIDTH;
  return {
    showsLeading,
    titleWidth: width - baseWidth - (showsLeading ? leadingWidth : 0),
  };
}

/**
 * Says that what's shown may be old. Hangs under the title, so on an iPhone
 * the title keeps its place when this comes and goes; a bar with none has it
 * in the title's place.
 */
function LostConnection({
  hasTitle,
  width,
}: {
  hasTitle: boolean;
  width: number;
}) {
  const lostConnection = useAtomValue(lostConnectionTextAtom);
  return lostConnection ? (
    <Animated.View
      className={`absolute ${hasTitle ? "android:-mt-2 top-full" : "top-1.5"}`}
      entering={FadeIn.duration(200)}
      exiting={FadeOut.duration(150)}
      style={{ width }}
    >
      <Text
        // Not `maxFontSizeMultiplier`: Android scales the line's height past it.
        allowFontScaling={false}
        className="text-muted-foreground text-xs"
        numberOfLines={1}
      >
        <Text className="font-sans-medium text-foreground text-xs">
          {lostConnection.problem}
        </Text>
        {lostConnection.asOf ? ` · ${lostConnection.asOf}` : null}
      </Text>
    </Animated.View>
  ) : null;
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
  const sidebarButton = useSidebarButton();
  const { showsLeading, titleWidth } = useTitleFit({
    buttons,
    leadingCount: leading?.length ?? 0,
    title: children,
  });
  // A redrawn workspace's bar waits for its window to settle (see
  // `useButtonsSettled`), its title too: set while the window still grows,
  // iOS folded the title with the buttons into a "•••".
  const settled = pane?.buttonsSettled !== false;
  // In the workspace, once: over the calendar.
  const saysLost = !pane || pane.role === "main";
  const lostConnection = useAtomValue(lostConnectionTextAtom);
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
        {settled ? (
          <Stack.Toolbar.View hidesSharedBackground>
            {/* The bar stretches its item, so a view of the title's own
                height is what the line hangs from. */}
            <View>
              <View style={{ maxWidth: titleWidth, paddingLeft: inset }}>
                <Animated.View
                  // Not a class: a transition only sees what is in `style`.
                  style={{
                    transform: [
                      {
                        // Android's bar has no room under a title in its
                        // middle.
                        translateY:
                          Platform.OS === "android" &&
                          saysLost &&
                          lostConnection
                            ? -8
                            : 0,
                      },
                    ],
                    transitionDuration: 200,
                    transitionProperty: "transform",
                  }}
                >
                  <Text
                    accessibilityRole="header"
                    adjustsFontSizeToFit
                    className="font-sans-medium text-xl"
                    // The bar keeps its height, and the line hangs under this.
                    maxFontSizeMultiplier={1.35}
                    numberOfLines={1}
                  >
                    {children}
                  </Text>
                </Animated.View>
                {saysLost ? (
                  <LostConnection
                    hasTitle={children !== ""}
                    width={titleWidth}
                  />
                ) : null}
              </View>
            </View>
          </Stack.Toolbar.View>
        ) : null}
      </Stack.Toolbar>
    </>
  );
}
