import { Stack } from "expo-router/stack";
import { useWindowDimensions } from "react-native";
import { Text } from "@/components/ui/text";

// Room for the widest set of buttons a tab has beside its title (the
// calendar's), with the bar's margins. iOS folds the buttons into a menu
// when a title leaves them less than this.
const BUTTONS_WIDTH = 240;

/**
 * A tab's title, at the left of its header row: the same place and size on
 * Tasks, Calendar and Settings. A native title is centred on a bar with no
 * buttons and left-aligned on one with them, so this is a bar item instead.
 * A long title shrinks to fit beside the buttons.
 */
export function TabTitle({ children }: { children: string }) {
  const { width } = useWindowDimensions();
  return (
    <>
      <Stack.Screen options={{ headerTitle: "", title: children }} />
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.View hidesSharedBackground>
          <Text
            accessibilityRole="header"
            adjustsFontSizeToFit
            className="font-sans-medium text-xl"
            numberOfLines={1}
            style={{ maxWidth: width - BUTTONS_WIDTH }}
          >
            {children}
          </Text>
        </Stack.Toolbar.View>
      </Stack.Toolbar>
    </>
  );
}
