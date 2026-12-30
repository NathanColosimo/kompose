import { useHeaderHeight } from "expo-router/react-navigation";
import Search from "lucide-react-native/icons/search";
import { useWindowDimensions } from "react-native";
import Animated from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useKeyboardHeight } from "@/components/ui/undo-notice";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";

// A measurement inside the list still includes the last results' scroll offset.
export function NoResults({
  message,
  pinned = 0,
}: {
  message: string;
  pinned?: number;
}) {
  const { height: windowHeight } = useWindowDimensions();
  const top = useHeaderHeight() + pinned;
  const insets = useSafeAreaInsets();
  const keyboardHeight = useKeyboardHeight();
  return (
    <Animated.View
      className="items-center justify-center px-8"
      // A list under it still scrolls.
      pointerEvents="none"
      style={{
        // At the largest text sizes the message is taller than this room.
        minHeight:
          windowHeight - top - Math.max(insets.bottom, keyboardHeight),
        transitionDuration: 250,
        transitionProperty: "minHeight",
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
