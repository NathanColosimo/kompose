import { MenuView } from "@expo/ui/community/menu";
import React from "react";
import { TextInput, View } from "react-native";

/**
 * Makes the first editor sheet of a launch open nearly as fast as the ones
 * after it. The first has more to do before it can slide in: the editors'
 * code runs for the first time, and iOS builds its first text view, text
 * field and SwiftUI control (the menus) several times more slowly than the
 * next. Once the app is idle after launch, this loads that code and mounts
 * one of each control, out of sight. Nothing is prepared in the stack
 * itself, so the first sheet still slides in.
 *
 * The controls stay mounted: iOS finishes building them after they are laid
 * out, and taking them out then lost most of the gain.
 *
 * Not warmed, because each made things worse:
 * - The calendar and the wheels. Their first use got faster, but with them
 *   mounted here every sheet opened more slowly, the first of a launch most.
 * - The keyboard. It only loads for a focused field, and focusing a hidden
 *   one stalls the app while it loads. The first keyboard of a launch starts
 *   up 145 to 230 ms after its sheet does; a later one takes 70 ms. A hidden
 *   field focused with its keyboard switched off (`showSoftInputOnFocus`)
 *   shows nothing and brought that to 105 to 190 ms, but stalled the app
 *   for 55 to 100 ms when it ran, a few seconds into the launch: 45 ms won
 *   on one sheet for a stall that can land in a scroll.
 */
export function EditorWarmUp() {
  const [isIdle, setIsIdle] = React.useState(false);
  React.useEffect(() => {
    const handle = requestIdleCallback(
      () => {
        import("@/components/tasks/task-editor");
        import("@/components/calendar/event-editor");
        setIsIdle(true);
      },
      { timeout: 2000 }
    );
    return () => cancelIdleCallback(handle);
  }, []);
  if (!isIdle) {
    return null;
  }
  return (
    <View
      accessibilityElementsHidden
      className="absolute opacity-0"
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
    >
      <TextInput multiline />
      <TextInput />
      <MenuView actions={[]}>
        <View />
      </MenuView>
    </View>
  );
}
