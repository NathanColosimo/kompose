import { commandBarOpenAtom } from "@kompose/state/atoms/command-bar";
import { useSetAtom } from "jotai";
import { useRef, useState } from "react";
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

/**
 * "Discard changes?", in the iPhone app's words (`askDiscard`), before a way
 * out that doesn't say it drops them. Put `question` inside the popover or
 * dialog it guards: Radix then doesn't take a click in it for one outside.
 */
export function useDiscardQuestion() {
  const [asked, setAsked] = useState<{ discard: () => void } | null>(null);
  const setCommandBarOpen = useSetAtom(commandBarOpenAtom);
  const focusedRef = useRef<Element | null>(null);
  return {
    isAsking: asked !== null,
    leave(hasChanges: boolean | undefined, discard: () => void) {
      if (!hasChanges) {
        discard();
        return;
      }
      focusedRef.current = document.activeElement;
      // Cmd+K leaves by opening the command bar; the question comes first.
      setCommandBarOpen(false);
      setAsked({ discard });
    },
    question: (
      <AlertDialog onOpenChange={() => setAsked(null)} open={asked !== null}>
        <AlertDialogContent
          // Radix would leave focus on the page, where the next letter typed
          // is a calendar shortcut. After Cmd+K the field isn't known.
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            const field = focusedRef.current?.isConnected
              ? focusedRef.current
              : document.querySelector("[data-editor]");
            (field as HTMLElement | null)?.focus();
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>Discard changes?</AlertDialogTitle>
            <AlertDialogDescription>
              They haven't been saved.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep editing</AlertDialogCancel>
            <AlertDialogAction onClick={asked?.discard} variant="destructive">
              Discard
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    ),
  };
}
