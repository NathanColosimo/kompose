import { useNavigation } from "expo-router";
import { useEffect, useEffectEvent } from "react";
import { BackHandler } from "react-native";

/**
 * Android's Back closes what is open on the screen in front before it leaves
 * the screen. The last one opened answers. iOS never sends the event.
 */
export function useBack(isOpen: boolean, close: () => void) {
  const navigation = useNavigation();
  const onBack = useEffectEvent(() => {
    // A page pushed over the screen, or another tab, has Back to itself.
    if (!navigation.isFocused()) {
      return false;
    }
    close();
    return true;
  });
  useEffect(() => {
    if (!isOpen) {
      return;
    }
    const back = BackHandler.addEventListener("hardwareBackPress", onBack);
    return () => back.remove();
  }, [isOpen]);
}
