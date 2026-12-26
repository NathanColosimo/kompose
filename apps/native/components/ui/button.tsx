import * as Haptics from "expo-haptics";
import { ActivityIndicator, Pressable } from "react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from "react-native-reanimated";
import { Text } from "@/components/ui/text";
import { useColor } from "@/hooks/use-color";
import { BORDER_RADIUS, FONT_SIZE, HEIGHT } from "@/theme/globals";

interface ButtonProps {
  children: string;
  disabled?: boolean;
  loading?: boolean;
  onPress: () => void;
  variant?: "default" | "outline";
}

const brightnessSpring = { damping: 20, stiffness: 300 };

export function Button({
  children,
  onPress,
  variant = "default",
  disabled = false,
  loading = false,
}: ButtonProps) {
  const primaryColor = useColor("primary");
  const borderColor = useColor("border");
  const outline = variant === "outline";
  const labelColor = useColor(outline ? "primary" : "primaryForeground");
  const blocked = disabled || loading;
  const scale = useSharedValue(1);
  const brightness = useSharedValue(1);

  const handlePressIn = () => {
    if (
      !blocked &&
      process.env.EXPO_OS === "ios" &&
      typeof Haptics.impactAsync === "function"
    ) {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(
        (error: unknown) => {
          console.warn("[Button] Haptics unavailable", error);
        }
      );
    }

    scale.value = withSpring(1.05, {
      damping: 15,
      stiffness: 400,
      mass: 0.5,
    });

    brightness.value = withSpring(1.1, brightnessSpring);
  };

  const handlePressOut = () => {
    scale.value = withSpring(1, {
      damping: 20,
      stiffness: 400,
      mass: 0.8,
      overshootClamping: false,
    });

    brightness.value = withSpring(1, brightnessSpring);
  };

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
    opacity: brightness.value * (disabled ? 0.5 : 1),
  }));

  return (
    <Pressable
      accessibilityRole="button"
      disabled={blocked}
      onPress={blocked ? undefined : onPress}
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
    >
      <Animated.View
        style={[
          animatedStyle,
          {
            borderRadius: BORDER_RADIUS,
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "center",
            minHeight: HEIGHT,
            paddingHorizontal: 32,
            paddingVertical: 6,
          },
          outline
            ? { backgroundColor: "transparent", borderWidth: 1, borderColor }
            : { backgroundColor: primaryColor },
        ]}
      >
        {/* Kept while loading, so a button with large text keeps its height. */}
        <Text
          className="font-sans-medium text-center"
          style={{
            fontSize: FONT_SIZE,
            color: loading ? "transparent" : labelColor,
          }}
        >
          {children}
        </Text>
        {loading ? (
          <ActivityIndicator
            color={labelColor}
            size={24}
            style={{ position: "absolute" }}
          />
        ) : null}
      </Animated.View>
    </Pressable>
  );
}
