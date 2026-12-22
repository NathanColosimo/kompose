import { errorMessage } from "@kompose/state/errors";
import type { QueryClient, QueryKey } from "@tanstack/react-query";
import { router, useNavigationContainerRef } from "expo-router";
import { atom, useSetAtom } from "jotai";
import { Alert, Keyboard } from "react-native";
import type {
  EditEventDraft,
  EventDraft,
  EventEdits,
} from "@/components/calendar/calendar-editor-types";
import type { TaskDraft, TaskEdits } from "@/hooks/use-task-editor";
import { authClient } from "@/lib/auth-client";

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

/** Reads a list again, for a change made while the connection was gone. */
export async function readAgain(queryClient: QueryClient, queryKey: QueryKey) {
  await queryClient.refetchQueries({ queryKey });
  // The live connection, just back, ends this read to start its own.
  if (queryClient.isFetching({ queryKey })) {
    await readAgain(queryClient, queryKey);
  }
}

/** How long Try again looks for a newer change, on a connection gone silent. */
const LOOK_MS = 3000;

/**
 * Says a task or an event wasn't saved. Its page or composer has closed, so
 * what was typed opens on a page of its own: the composer may hold the next
 * one by now, and an open page an edit of its own. A new one whose page is
 * open is still there, with what's typed there.
 */
export function useAskFailedSave() {
  const setFailedSave = useSetAtom(failedSaveAtom);
  const navigation = useNavigationContainerRef();
  return ({
    error,
    hasChanged,
    id,
    onRetry,
    title,
    typed,
  }: {
    error: Error;
    /** Whether trying again would undo a newer change. It opens then. */
    hasChanged?: () => Promise<boolean>;
    /** Its page's, for one that was never added. */
    id?: string;
    onRetry: () => void;
    title: string;
    /** Called when it opens: an event's own fields may be newer by then. */
    typed: () => TypedNew | TypedEdit;
  }) => {
    // Signed out since: there is no page to open it on.
    if (!authClient.$store.atoms.session.get().data) {
      return;
    }
    const keepEditing = () => {
      const page = navigation.getCurrentRoute() as
        | { params?: { id?: string } }
        | undefined;
      if (id && page?.params?.id === id) {
        return;
      }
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
        onPress: async () => {
          // With no answer in time it opens too: that undoes nothing.
          const opens = await Promise.race([
            hasChanged?.(),
            new Promise<boolean>((resolve) => {
              setTimeout(resolve, LOOK_MS, true);
            }),
          ]);
          (opens ? keepEditing : onRetry)();
        },
        text: "Try again",
      },
    ]);
  };
}
