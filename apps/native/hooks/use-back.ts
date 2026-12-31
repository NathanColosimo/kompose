import { useFocusEffect } from "expo-router";
import { useCallback } from "react";
import { BackHandler } from "react-native";

/** Android's Back closes what is open on the screen before it leaves it. iOS never sends the event. */
export function useBack(isOpen: boolean, close: () => void) {
  useFocusEffect(
    useCallback(() => {
      if (!isOpen) {
        return;
      }
      const back = BackHandler.addEventListener("hardwareBackPress", () => {
        close();
        return true;
      });
      return () => back.remove();
    }, [close, isOpen])
  );
}
