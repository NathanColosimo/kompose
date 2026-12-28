import { usePreventRemove, useRouter } from "expo-router";
import { Alert } from "react-native";
import { useIsInInspector } from "@/lib/layout";

/** Cancel unfinished validation and return how to resume editing. */
export type OnDiscardPrompt = () => () => void;

export function askDiscard(discard: () => void, onPrompt?: OnDiscardPrompt) {
  const keepEditing = onPrompt?.();
  Alert.alert("Discard changes?", undefined, [
    { onPress: keepEditing, style: "cancel", text: "Keep editing" },
    { onPress: discard, style: "destructive", text: "Discard" },
  ]);
}

/**
 * In the inspector a page is also left by Esc, ⌘W, or another page opened
 * in its place, so its unsaved changes are guarded wherever it goes; it
 * returns the way out once they are saved or deleted. A phone keeps iOS's
 * own Back, which the guard would take over, and asks from its own Back
 * (`DiscardChangesBack`).
 */
export function useLeaveGuard(
  hasChanges: boolean,
  onDiscardPrompt?: OnDiscardPrompt
) {
  const router = useRouter();
  const allow = usePreventRemove(
    useIsInInspector() && hasChanges,
    ({ repeat }) =>
      askDiscard(() => {
        allow();
        repeat();
      }, onDiscardPrompt)
  );
  return () => {
    allow();
    router.back();
  };
}
