import { useNavigation } from "expo-router";
import type { NativeStackNavigationProp } from "expo-router/native-stack";
import type { ParamListBase } from "expo-router/react-navigation";
import React from "react";
import { Keyboard } from "react-native";
import { useIsInInspector, useIsWorkspace } from "@/lib/layout";

type Navigation = NativeStackNavigationProp<ParamListBase>;

/** A press that hasn't started a page sliding by then opened none. */
const OPENED_WITHIN_MS = 1000;

/**
 * `hold` in a row's `onPress`; `isHeld` dims the row until its screen starts
 * to show again, as iOS keeps a table row selected through a push.
 */
export function useHeldPress() {
  const navigation = useNavigation<Navigation>();
  const [isHeld, setIsHeld] = React.useState(false);
  // In the workspace a page opens beside the row, which stays in view, so
  // there is nothing to hold it through; in the inspector, over it.
  const isInWorkspace = useIsWorkspace();
  const isInInspector = useIsInInspector();
  const holds = !isInWorkspace || isInInspector;
  React.useEffect(() => {
    if (!isHeld) {
      return;
    }
    const release = () => setIsHeld(false);
    const unopened = setTimeout(release, OPENED_WITHIN_MS);
    // The page may be pushed on this stack or on one the tab sits in, whose
    // screen is an ancestor of this one.
    const unsubscribes: (() => void)[] = [];
    for (
      let screen: Navigation | undefined = navigation;
      screen;
      screen = screen.getParent<Navigation | undefined>()
    ) {
      unsubscribes.push(
        screen.addListener("transitionStart", ({ data }) => {
          clearTimeout(unopened);
          if (!data.closing) {
            release();
          }
        })
      );
    }
    return () => {
      clearTimeout(unopened);
      for (const unsubscribe of unsubscribes) {
        unsubscribe();
      }
    };
  }, [isHeld, navigation]);
  return {
    hold: () => {
      // iOS gives the keyboard back to a field that had it when its column was
      // hidden, and on an iPad the page can hide the task list.
      Keyboard.dismiss();
      setIsHeld(holds);
    },
    isHeld,
  };
}
