import { errorMessage } from "@kompose/state/errors";
import { router, useNavigationContainerRef } from "expo-router";
import { atom, useSetAtom } from "jotai";
import { Alert, Keyboard } from "react-native";
import type {
  EventDraft,
  EventEdits,
} from "@/components/calendar/calendar-editor-types";
import type { TagDraft } from "@/components/tags/tag-editor";
import type { TaskDraft, TaskEdits } from "@/hooks/use-task-editor";
import { authClient } from "@/lib/auth-client";

/** A new task, event or tag as it was typed: all its editor opens with. */
type Typed =
  | { draft: TagDraft; kind: "tag" }
  | ({ without: ReadonlySet<string> } & (
      | { edits: EventEdits; initialDraft: EventDraft; kind: "event" }
      | {
          edits: TaskEdits;
          failedId?: string;
          initialDraft: TaskDraft;
          kind: "task";
          parentTaskId: string | null;
        }
    ));

/** What `/failed-add` opens with. */
export const failedAddAtom = atom<Typed | null>(null);

/**
 * Says a task, an event or a tag wasn't added. Its page or composer has closed, so
 * what was typed opens on a page of its own: the composer may hold the next
 * one by now. A task opened since is still on its page, with what's typed there.
 */
export function useAskFailedAdd() {
  const setFailedAdd = useSetAtom(failedAddAtom);
  const navigation = useNavigationContainerRef();
  const sessionId = authClient.$store.atoms.session.get().data?.session.id;
  // The next one can be another account's, which mustn't get this one's words.
  const hasSessionEnded = () =>
    authClient.$store.atoms.session.get().data?.session.id !== sessionId;
  return ({
    error,
    id,
    onRetry,
    title,
    typed,
  }: {
    error: Error;
    id?: string;
    onRetry: () => void;
    title: string;
    typed: Typed;
  }) => {
    if (hasSessionEnded()) {
      return;
    }
    Alert.alert(`Couldn't add “${title}”`, errorMessage(error), [
      {
        onPress: () => {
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
      {
        isPreferred: true,
        onPress: () => {
          if (!hasSessionEnded()) {
            onRetry();
          }
        },
        text: "Try again",
      },
    ]);
  };
}
