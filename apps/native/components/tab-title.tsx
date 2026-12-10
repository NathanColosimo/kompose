import { Stack } from "expo-router/stack";
import { useWindowDimensions } from "react-native";
import { Text } from "@/components/ui/text";

const BUTTONS_WIDTH = 240;

/**
 * A bar item, not the native title: iOS centres that on a bar with no
 * buttons and left-aligns it on one with them.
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
