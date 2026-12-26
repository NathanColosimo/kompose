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
  | {
      edits: EventEdits;
      failedId: string;
      initialDraft: EventDraft;
      kind: "event";
    }
  | {
      edits: TaskEdits;
      initialDraft: TaskDraft;
      kind: "task";
      parentTaskId: string | null;
    }
);

/** What was changed in one that exists, or in a new event since it was added. */
type TypedEdit =
  | {
      edits: EventEdits;
      failedId?: string;
      initialDraft: EditEventDraft;
      kind: "event edit";
    }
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

/**
 * Asks whether the session this was drawn in has ended. The next one can be
 * another account's, which mustn't get this one's words.
 */
export function useHasSessionEnded() {
  const sessionId = authClient.$store.atoms.session.get().data?.session.id;
  return () =>
    authClient.$store.atoms.session.get().data?.session.id !== sessionId;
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
  const hasSessionEnded = useHasSessionEnded();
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
    /** The page's that still holds all of it, if that's open. */
    id?: string;
    onRetry: () => void;
    title: string;
    /** Called when it opens: an event's own fields may be newer by then. */
    typed: () => TypedNew | TypedEdit;
  }) => {
    if (hasSessionEnded()) {
      return;
    }
    const keepEditing = () => {
      if (hasSessionEnded()) {
        return;
      }
      // Another page can lie over it. Expo Router's own route holds them.
      // Those after its `index` are only built, for a press.
      const stack = navigation.getRootState().routes[0]?.state as
        | { index: number; routes: { params?: { id?: string } }[] }
        | undefined;
      if (
        id &&
        stack?.routes
          .slice(0, stack.index + 1)
          .some(({ params }) => params?.id === id)
      ) {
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
    const lost = typed();
    const verb =
      lost.kind === "task edit" ||
      (lost.kind === "event edit" && !lost.failedId)
        ? "save"
        : "add";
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
          if (opens) {
            keepEditing();
          } else if (!hasSessionEnded()) {
            onRetry();
          }
        },
        text: "Try again",
      },
    ]);
  };
}
