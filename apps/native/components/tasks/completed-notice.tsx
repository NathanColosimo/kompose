import { Pressable } from "react-native";
import Animated, {
  Easing,
  FadeInDown,
  FadeOutDown,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Text } from "@/components/ui/text";

const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);
const ENTER = FadeInDown.duration(250).easing(EASE_OUT);
const EXIT = FadeOutDown.duration(200).easing(EASE_OUT);

/** The notice's height: its Undo button's. */
export const COMPLETED_NOTICE_HEIGHT = 48;

/**
 * Says a task was completed and offers to undo it, just above the tab bar.
 * Each tab's safe area ends at the top of the tab bar, so the bottom inset
 * is the bar's height.
 */
export function CompletedNotice({
  onUndo,
  title,
}: {
  onUndo: () => void;
  title: string;
}) {
  const insets = useSafeAreaInsets();
  return (
    <Animated.View
      className="bg-foreground absolute right-4 left-4 flex-row items-center rounded-2xl pl-4 shadow-md shadow-black/20"
      entering={ENTER}
      exiting={EXIT}
      style={{ bottom: insets.bottom + 8 }}
    >
      <Text className="text-background flex-1 text-[15px]" numberOfLines={1}>
        {`Completed “${title}”`}
      </Text>
      <Pressable
        accessibilityRole="button"
        className="justify-center px-4 active:opacity-60"
        onPress={onUndo}
        style={{ height: COMPLETED_NOTICE_HEIGHT }}
      >
        <Text className="font-sans-medium text-background text-[15px]">
          Undo
        </Text>
      </Pressable>
    </Animated.View>
  );
}
