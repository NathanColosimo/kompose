import { usePreventRemove, useRouter } from "expo-router";
import { Platform } from "react-native";
import { Alert } from "@/lib/alert";
import { useIsInInspector } from "@/lib/layout";

export function askDiscard(discard: () => void) {
  Alert.alert("Discard changes?", undefined, [
    { style: "cancel", text: "Keep editing" },
    { onPress: discard, style: "destructive", text: "Discard" },
  ]);
}

/**
 * Whether leaving a page asks about its unsaved changes however it is left.
 * In the inspector that is also by Esc, ⌘W, or another page opened in its
 * place; on Android by the system's Back. An iPhone keeps iOS's own Back,
 * which the guard would take over, and asks from its own (`LeaveButton`).
 */
export function useIsGuarded() {
  return useIsInInspector() || Platform.OS === "android";
}

/** Returns the way out once the changes are saved or deleted. */
export function useLeaveGuard(hasChanges: boolean) {
  const router = useRouter();
  const allow = usePreventRemove(useIsGuarded() && hasChanges, ({ repeat }) =>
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
