import { commandBarOpenAtom } from "@kompose/state/atoms/command-bar";
import { useSetAtom } from "jotai";
import { useEffect, useEffectEvent, useRef, useState } from "react";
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

interface Exit {
  discard: () => void;
  hasChanges: () => boolean | undefined;
}

const openEditor = () =>
  document.querySelector<HTMLElement>('[data-editor][data-state="open"]');

/**
 * "Discard changes?", in the iPhone app's words (`askDiscard`), before a way
 * out of an editor (`data-editor`) that doesn't say it drops them. `close`
 * leaves the whole editor, as a click outside does. Put `question` inside
 * the editor: Radix then doesn't take a click in it for one outside.
 */
export function useDiscardQuestion(close: Exit) {
  const [asked, setAsked] = useState<Exit | null>(null);
  const setCommandBarOpen = useSetAtom(commandBarOpenAtom);
  const fieldRef = useRef<HTMLElement | null>(null);

  const leave = (exit = close) => {
    if (!exit.hasChanges()) {
      exit.discard();
      return;
    }
    // Cmd+K leaves by opening the command bar; the question comes first.
    setCommandBarOpen(false);
    setAsked(exit);
  };

  return {
    isAsking: asked !== null,
    leave,
    /** For Radix's `onEscapeKeyDown` and `onInteractOutside`. */
    onLeave(e: Event) {
      e.preventDefault();
      // The first Escape on an open list of places closes only the list.
      const isListOpen =
        document.activeElement?.hasAttribute("data-popup-open");
      if (!(e instanceof KeyboardEvent && isListOpen)) {
        leave();
      }
    },
    question: (
      <>
        <EditorGuard close={close} fieldRef={fieldRef} leave={leave} />
        <AlertDialog onOpenChange={() => setAsked(null)} open={asked !== null}>
          <AlertDialogContent
            // Radix would leave focus on the page, where the next letter
            // typed is a calendar shortcut.
            onCloseAutoFocus={(e) => {
              e.preventDefault();
              const field = fieldRef.current;
              (field?.isConnected ? field : openEditor())?.focus();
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
      </>
    ),
  };
}

/**
 * While an editor is open: stops a click on the page behind it from dropping
 * its changes. Radix reports a click outside only once the page has acted on
 * it, and another list or week takes the editor away with it. Also keeps the
 * field last in use, which the click takes focus from.
 */
function EditorGuard({
  close,
  fieldRef,
  leave,
}: {
  close: Exit;
  fieldRef: React.RefObject<HTMLElement | null>;
  leave: () => void;
}) {
  const handleClick = useEffectEvent((e: Event) => {
    if (openEditor() && close.hasChanges()) {
      e.preventDefault();
      e.stopPropagation();
      leave();
    }
  });
  const handleFocus = useEffectEvent(({ target }: FocusEvent) => {
    if (target instanceof HTMLElement && target.closest("[data-editor]")) {
      fieldRef.current = target;
    }
  });
  useEffect(() => {
    // Menus and the question itself are portals, outside this element. Not
    // on the document: there it would run before dnd-kit, which stops the
    // click that ends a drag.
    const dashboard = document.querySelector("[data-dashboard-layout]");
    const onClick = (e: Event) => handleClick(e);
    const onFocus = (e: FocusEvent) => handleFocus(e);
    dashboard?.addEventListener("click", onClick, true);
    document.addEventListener("focusin", onFocus);
    return () => {
      dashboard?.removeEventListener("click", onClick, true);
      document.removeEventListener("focusin", onFocus);
    };
  }, []);
  return null;
}
