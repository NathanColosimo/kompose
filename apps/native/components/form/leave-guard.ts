import { usePreventRemove, useRouter } from "expo-router";
import { Alert } from "react-native";
import { useIsWorkspace } from "@/lib/layout";

function askDiscard(discard: () => void) {
  Alert.alert("Discard changes?", undefined, [
    { style: "cancel", text: "Keep editing" },
    { onPress: discard, style: "destructive", text: "Discard" },
  ]);
}

/**
 * Leaving a page with changes not yet saved. `leave` asks before it
 * discards them; `back` leaves without asking (once saved or deleted). In
 * the workspace a page is also left by opening another in its place, which
 * asks too: without it, a click on another block lost the edits.
 */
export function useLeaveGuard(hasChanges: boolean) {
  const router = useRouter();
  const isWorkspace = useIsWorkspace();
  const allow = usePreventRemove(isWorkspace && hasChanges, ({ repeat }) =>
    askDiscard(() => {
      allow();
      repeat();
    })
  );
  const back = () => {
    allow();
    router.back();
  };
  const leave = () => (hasChanges ? askDiscard(back) : back());
  return { back, leave };
}
