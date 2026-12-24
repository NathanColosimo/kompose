import type { SendUpdates } from "@kompose/google-cal/schema";
import { EMAIL_GUESTS_COPY } from "@kompose/state/recurrence-scope-options";
import type { RefObject } from "react";
import { useCallback, useState } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

/** Asks whether Google emails the guests about a save; undefined is Cancel. */
export function useSendInvitations(editor: RefObject<HTMLElement | null>) {
  const [reply, setReply] = useState<
    ((sendUpdates: SendUpdates | undefined) => void) | null
  >(null);
  const ask = useCallback(
    () =>
      new Promise<SendUpdates | undefined>((resolve) => {
        setReply(() => resolve);
      }),
    []
  );
  const question = (
    <AlertDialog
      onOpenChange={() => {
        // After Send or Don't send this does nothing: the first reply counts.
        reply?.(undefined);
        setReply(null);
      }}
      open={reply !== null}
    >
      <AlertDialogContent
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          editor.current?.focus();
        }}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>{EMAIL_GUESTS_COPY.title}</AlertDialogTitle>
          <AlertDialogDescription>
            {EMAIL_GUESTS_COPY.description}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel variant="ghost">Cancel</AlertDialogCancel>
          <AlertDialogAction
            onClick={() => reply?.("externalOnly")}
            variant="outline"
          >
            Don't send
          </AlertDialogAction>
          <AlertDialogAction onClick={() => reply?.("all")}>
            Send
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
  return { ask, asking: reply !== null, question };
}
