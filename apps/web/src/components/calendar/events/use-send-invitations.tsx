import type { SendUpdates } from "@kompose/google-cal/schema";
import type { RefObject } from "react";
import { useCallback, useRef, useState } from "react";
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
import { ALWAYS_EMAILED } from "./email-guests-box";

/** Asks whether Google emails the guests about a save; undefined is Cancel. */
export function useSendInvitations(editor: RefObject<HTMLElement | null>) {
  const [reply, setReply] = useState<
    ((sendUpdates: SendUpdates | undefined) => void) | null
  >(null);
  const sendRef = useRef<HTMLButtonElement>(null);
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
        onKeyDown={(e) => {
          // Still held from the save, Enter isn't an answer.
          if (e.key === "Enter" && e.repeat) {
            e.preventDefault();
          }
        }}
        onOpenAutoFocus={(e) => {
          // Not on Cancel: a second Enter would throw the save away.
          e.preventDefault();
          sendRef.current?.focus();
        }}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>Email the guests?</AlertDialogTitle>
          <AlertDialogDescription>
            Google Calendar can email the guests about this event.{" "}
            {ALWAYS_EMAILED}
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
          <AlertDialogAction onClick={() => reply?.("all")} ref={sendRef}>
            Send
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
  return { ask, asking: reply !== null, question };
}
