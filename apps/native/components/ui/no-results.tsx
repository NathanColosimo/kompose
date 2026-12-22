import { useHeaderHeight } from "expo-router/react-navigation";
import { Search } from "lucide-react-native";
import { useWindowDimensions } from "react-native";
import Animated from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { useKeyboardHeight } from "@/hooks/use-keyboard-height";
import { usePaneSize, useWorkspaceRole } from "@/lib/layout";

// A measurement inside the list still includes the last results' scroll offset.
export function NoResults({
  message,
  pinned = 0,
}: {
  message: string;
  pinned?: number;
}) {
  const window = useWindowDimensions();
  const { height } = usePaneSize();
  const isInSidebar = useWorkspaceRole() === "sidebar";
  const top = useHeaderHeight() + pinned;
  const insets = useSafeAreaInsets();
  // The keyboard covers the account row under the sidebar's list first.
  const keyboardHeight =
    useKeyboardHeight() - (isInSidebar ? window.height - height : 0);
  return (
    <Animated.View
      className="items-center justify-center px-8"
      style={{
        height: height - top - Math.max(insets.bottom, keyboardHeight),
        transitionDuration: 250,
        transitionProperty: "height",
      }}
    >
      <Icon as={Search} className="text-muted-foreground" size={44} />
      <Text className="font-sans-medium pt-3 text-[20px]">No results</Text>
      <Text className="text-muted-foreground pt-1 text-center text-[15px]">
        {message}
      </Text>
    </Animated.View>
  );
}
