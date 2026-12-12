import { Search } from "lucide-react-native";
import { useRef, useState } from "react";
import type { HostInstance } from "react-native";
import { useWindowDimensions, View } from "react-native";
import Animated from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useKeyboardHeight } from "@/components/ui/undo-notice";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";

/**
 * The list puts it right under the header, so its top on screen is where
 * its room starts.
 */
export function NoResults({ message }: { message: string }) {
  const { height: windowHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const keyboardHeight = useKeyboardHeight();
  const [top, setTop] = useState<number | null>(null);
  const view = useRef<HostInstance>(null);
  return (
    <View
      // Empty until measured, so React Native would otherwise flatten it away.
      collapsable={false}
      onLayout={() => view.current?.measureInWindow((_x, y) => setTop(y))}
      ref={view}
    >
      {/* Drawn once its room is known, so its first frame is in place: drawn
        sooner, it showed at the top before dropping to the middle. */}
      {top === null ? null : (
        <Animated.View
          className="items-center justify-center px-8"
          style={{
            height: windowHeight - top - Math.max(insets.bottom, keyboardHeight),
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
      )}
    </View>
  );
}
