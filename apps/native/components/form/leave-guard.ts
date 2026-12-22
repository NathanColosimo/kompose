import { usePreventRemove, useRouter } from "expo-router";
import { Alert } from "react-native";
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
 * In the inspector a page is also left by Esc, ⌘W, or another page opened
 * in its place, so its unsaved changes are guarded wherever it goes; it
 * returns the way out once they are saved or deleted. A phone keeps iOS's
 * own Back, which the guard would take over, and asks from its own Back
 * (`DiscardChangesBack`).
 */
export function useLeaveGuard(hasChanges: boolean) {
  const router = useRouter();
  const allow = usePreventRemove(
    useIsInInspector() && hasChanges,
    ({ repeat }) =>
      askDiscard(() => {
        allow();
        repeat();
      })
  );
  return () => {
    allow();
    router.back();
  };
}
