import { Search } from "lucide-react-native";
import { useRef, useState } from "react";
import type { HostInstance } from "react-native";
import { useWindowDimensions } from "react-native";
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
    <Animated.View
      className="items-center justify-center px-8"
      onLayout={() => view.current?.measureInWindow((_x, y) => setTop(y))}
      ref={view}
      style={{
        height:
          top === null
            ? undefined
            : windowHeight - top - Math.max(insets.bottom, keyboardHeight),
        opacity: top === null ? 0 : 1,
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
