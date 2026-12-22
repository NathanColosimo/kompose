import { Stack } from "expo-router/stack";
import { type ComponentProps, useState } from "react";
import { useAnimatedReaction } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import type * as Ios from "./scrolled-title";

/** Nothing the page draws shows over Android's bar, so the title is the bar's. */
export function ScrolledTitle({
  offset,
  title,
  titleBottom,
}: ComponentProps<typeof Ios.ScrolledTitle>) {
  const [isShown, setShown] = useState(false);
  useAnimatedReaction(
    () => offset.get() >= titleBottom,
    (isPast, wasPast) => {
      if (isPast !== wasPast) {
        scheduleOnRN(setShown, isPast);
      }
    }
  );
  return <Stack.Screen options={{ headerTitle: isShown ? title : "" }} />;
}
