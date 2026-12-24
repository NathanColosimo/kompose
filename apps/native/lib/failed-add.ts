import { errorMessage } from "@kompose/state/errors";
import { router, useNavigationContainerRef } from "expo-router";
import { atom, useSetAtom } from "jotai";
import { Alert, Keyboard } from "react-native";
import type {
  EventDraft,
  EventEdits,
} from "@/components/calendar/calendar-editor-types";
import type { TaskDraft, TaskEdits } from "@/hooks/use-task-editor";

/** A new task or event as it was typed: all its editor opens with. */
type Typed = { without: ReadonlySet<string> } & (
  | { edits: EventEdits; initialDraft: EventDraft; kind: "event" }
  | {
      edits: TaskEdits;
      initialDraft: TaskDraft;
      kind: "task";
      parentTaskId: string | null;
    }
);

/** What `/failed-add` opens with. */
export const failedAddAtom = atom<Typed | null>(null);

/**
 * Says a task or an event wasn't added. Its page or composer has closed, so
 * what was typed opens on a page of its own: the composer may hold the next
 * one by now.
 */
export function useAskFailedAdd() {
  const setFailedAdd = useSetAtom(failedAddAtom);
  const navigation = useNavigationContainerRef();
  return ({
    error,
    onRetry,
    title,
    typed,
  }: {
    error: Error;
    onRetry: () => void;
    title: string;
    typed: Typed;
  }) =>
    Alert.alert(`Couldn't add “${title}”`, errorMessage(error), [
      {
        onPress: () => {
          Keyboard.dismiss();
          setFailedAdd(typed);
          // The page would open under a sheet, unseen.
          const screen = navigation.getCurrentOptions();
          if (
            screen &&
            "presentation" in screen &&
            screen.presentation === "formSheet"
          ) {
            router.back();
          }
          router.push("/failed-add");
        },
        style: "cancel",
        text: "Keep editing",
      },
      { isPreferred: true, onPress: onRetry, text: "Try again" },
    ]);
}
