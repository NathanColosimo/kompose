import {
  useNavigation,
  usePreventRemove,
  useRoute,
  useRouter,
} from "expo-router";
import { StackActions } from "expo-router/react-navigation";
import { Alert, Platform } from "react-native";
import { useIsInInspector } from "@/lib/layout";

let isAsking = false;

/** One question at a time: after a resize the router can report a press twice. */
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
 * returns the way out once they are saved or deleted. So are they on
 * Android, whose Back is the system's. An iPhone keeps iOS's own Back, which
 * the guard would take over, and asks from its own Back (`LeaveButton`).
 */
export function useLeaveGuard(hasChanges: boolean) {
  const router = useRouter();
  const navigation = useNavigation();
  const { name, params } = useRoute();
  const isInInspector = useIsInInspector();
  const allow = usePreventRemove(
    (isInInspector || Platform.OS === "android") && hasChanges,
    ({ repeat }) => {
      // Asked about a page under another: the one over it has nothing to lose
      // or was just let go, and goes first, so the question is about the page
      // in view.
      if (!navigation.isFocused()) {
        navigation.dispatch({
          ...StackActions.popTo(name, params),
          // From this page down: a subtask over its parent has the same name.
          target: navigation.getState()?.key,
        });
      }
      askDiscard(() => {
        allow();
        repeat();
      });
    }
  );
  return () => {
    allow();
    router.back();
  };
}
