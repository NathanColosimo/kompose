import { Stack } from "expo-router/stack";
import { Text } from "@/components/ui/text";

/**
 * A tab's title, at the left of its header row. A native title is centred on
 * a bar with no buttons and left-aligned on one with them, so this is a bar
 * item instead.
 */
export function TabTitle({ children }: { children: string }) {
  return (
    <>
      <Stack.Screen options={{ headerTitle: "", title: children }} />
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.View hidesSharedBackground>
          <Text
            accessibilityRole="header"
            className="font-sans-medium text-xl"
            numberOfLines={1}
          >
            {children}
          </Text>
        </Stack.Toolbar.View>
      </Stack.Toolbar>
    </>
  );
}
