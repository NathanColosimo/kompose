import {
  useFocusEffect,
  useNavigation,
  usePreventRemove,
  useRoute,
  useRouter,
} from "expo-router";
import { StackActions } from "expo-router/react-navigation";
import { useCallback } from "react";
import { Alert } from "react-native";
import { useKeptState } from "@/hooks/use-kept-state";
import { useIsInInspector } from "@/lib/layout";

let isAsking = false;

/**
 * One question at a time: when React replays an update, the router reports the
 * same way out twice, each time with a new action.
 */
export function askDiscard(discard: () => void) {
  if (isAsking) {
    return;
  }
  isAsking = true;
  const answer = (then?: () => void) => () => {
    isAsking = false;
    then?.();
  };
  Alert.alert("Discard changes?", undefined, [
    { onPress: answer(), style: "cancel", text: "Keep editing" },
    { onPress: answer(discard), style: "destructive", text: "Discard" },
  ]);
}

/**
 * Whether an answer already let the page go. Kept, as turning the phone under
 * a question builds the page again, with a guard that would ask once more.
 */
export function useIsLeaving() {
  return useKeptState("leaving", false);
}

/**
 * In the inspector a page is also left by Esc, ⌘W, or another page opened
 * in its place, so its unsaved changes are guarded wherever it goes; it
 * returns the way out once they are saved or deleted. A phone keeps iOS's
 * own Back, which the guard would take over, and asks from its own Back
 * (`LeaveButton`).
 */
export function useLeaveGuard(hasChanges: boolean) {
  const router = useRouter();
  const navigation = useNavigation();
  const { name, params } = useRoute();
  const [isLeaving, setIsLeaving] = useIsLeaving();
  // An answer can put another page over this one instead (the window got
  // narrow under the question). Back in view, it asks again.
  useFocusEffect(useCallback(() => setIsLeaving(false), [setIsLeaving]));
  const allow = usePreventRemove(
    useIsInInspector() && hasChanges,
    ({ repeat }) => {
      if (isLeaving) {
        repeat();
        return;
      }
      // Asked about a page under another: the one over it has nothing to lose
      // or was just let go, and goes first. Left open, it was no longer
      // guarded, and "Keep editing" seemed to be about it.
      if (!(isAsking || navigation.isFocused())) {
        navigation.dispatch({
          ...StackActions.popTo(name, params),
          // This very page: without it the router goes to the top one of this
          // name, and a subtask over its parent has the same name.
          target: navigation.getState()?.key,
        });
      }
      askDiscard(() => {
        setIsLeaving(true);
        repeat();
      });
    }
  );
  return () => {
    setIsLeaving(true);
    allow();
    router.back();
  };
}
