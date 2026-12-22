import { errorMessage } from "@kompose/state/errors";
import { router, useNavigationContainerRef } from "expo-router";
import { atom, useSetAtom } from "jotai";
import { Alert, Keyboard } from "react-native";
import type {
  EditEventDraft,
  EventDraft,
  EventEdits,
} from "@/components/calendar/calendar-editor-types";
import type { TaskDraft, TaskEdits } from "@/hooks/use-task-editor";

/** A new task or event as it was typed: all its editor opens with. */
type TypedNew = { without: ReadonlySet<string> } & (
  | { edits: EventEdits; initialDraft: EventDraft; kind: "event" }
  | {
      edits: TaskEdits;
      initialDraft: TaskDraft;
      kind: "task";
      parentTaskId: string | null;
    }
);

/** What was changed in one that exists. */
type TypedEdit =
  | { edits: EventEdits; initialDraft: EditEventDraft; kind: "event edit" }
  | { edits: TaskEdits; id: string; kind: "task edit" };

/** What `/failed-save` opens with. */
export const failedSaveAtom = atom<TypedNew | TypedEdit | null>(null);

/**
 * Says a task or an event wasn't saved. Its page or composer has closed, so
 * what was typed opens on a page of its own: the composer may hold the next
 * one by now, and an open page an edit of its own.
 */
export function useAskFailedSave() {
  const setFailedSave = useSetAtom(failedSaveAtom);
  const navigation = useNavigationContainerRef();
  return ({
    error,
    hasChanged,
    onRetry,
    title,
    typed,
  }: {
    error: Error;
    /** Whether trying again would undo a newer change. It opens then. */
    hasChanged?: () => boolean;
    onRetry: () => void;
    title: string;
    /** Called when it opens: an event's own fields may be newer by then. */
    typed: () => TypedNew | TypedEdit;
  }) => {
    const keepEditing = () => {
      Keyboard.dismiss();
      setFailedSave(typed());
      // The page would open under a sheet, unseen.
      const screen = navigation.getCurrentOptions();
      if (
        screen &&
        "presentation" in screen &&
        screen.presentation === "formSheet"
      ) {
        router.back();
      }
      router.push("/failed-save");
    };
    const verb = typed().kind.endsWith("edit") ? "save" : "add";
    Alert.alert(`Couldn't ${verb} “${title}”`, errorMessage(error), [
      { onPress: keepEditing, style: "cancel", text: "Keep editing" },
      {
        isPreferred: true,
        onPress: () => (hasChanged?.() ? keepEditing() : onRetry()),
        text: "Try again",
      },
    ]);
  };
}
