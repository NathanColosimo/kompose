import { commandBarOpenAtom } from "@kompose/state/atoms/command-bar";
import {
  EVENT_CREATE_FAILURE_MESSAGE,
  SAVE_FAILURE_MESSAGE,
} from "@kompose/state/held-save";
import { atom, useSetAtom, useStore } from "jotai";
import type { RefObject } from "react";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { toast } from "sonner";
import { dropSlotAtom } from "@/components/calendar/dnd/day-column-slots";
import { movingItemKeyAtom } from "@/components/calendar/dnd/moving-item";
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

/** What a failed save says of the changes. */
const STILL_HERE = new Set<unknown>([
  EVENT_CREATE_FAILURE_MESSAGE,
  SAVE_FAILURE_MESSAGE,
]);

/** The open task or event editor, or form that creates one. */
export const openEditor = () =>
  document.querySelector<HTMLElement>('[data-editor][data-state="open"]');

/** An event opened from the command bar's results, beside its row. */
export const isEventOpenInCommandBar = () =>
  document.querySelector('[cmdk-item][aria-expanded="true"]') !== null;

const openEditorAtom = atom<{
  leaveFor: (then: () => void) => void;
} | null>(null);

/**
 * Closes the open editor, if there is one, and runs `then`. It asks first if
 * it has changes, and Keep editing drops `then`.
 */
export const leaveEditorAtom = atom(null, (get, _set, then: () => void) => {
  const editor = get(openEditorAtom);
  if (editor) {
    editor.leaveFor(then);
  } else {
    // "Delete event?" and "Delete task?" have no editor under them.
    document
      .querySelector<HTMLElement>('[data-slot="alert-dialog-cancel"]')
      ?.click();
    then();
  }
});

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
  const store = useStore();

  const leave = (exit = close) => {
    // In the middle of a move, or of a stretched edge, Escape only puts the
    // block back.
    if (store.get(movingItemKeyAtom) || store.get(dropSlotAtom)) {
      return;
    }
    if (!exit.hasChanges()) {
      exit.discard();
      return;
    }
    // Cmd+K leaves by opening the command bar; the question comes first. An
    // editor in the bar would go with it, edits and all.
    if (!isEventOpenInCommandBar()) {
      setCommandBarOpen(false);
    }
    setAsked(exit);
  };

  return {
    isAsking: asked !== null,
    leave,
    /** For Radix's `onEscapeKeyDown` and `onInteractOutside`. */
    onLeave(e: Event) {
      // The first Escape on an open list of places closes only the list.
      const isListOpen =
        e instanceof KeyboardEvent &&
        document.activeElement?.hasAttribute("data-popup-open");
      // Prevented when nothing is asked, Radix would take focus back from
      // what a click or Cmd+K has just given it to.
      if (isListOpen || close.hasChanges()) {
        e.preventDefault();
      }
      if (!isListOpen) {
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
              // Another item's editor, if that's what this one was left for.
              const editor = openEditor();
              const field = fieldRef.current;
              // Not one that Discard is closing: an iPhone's keyboard would
              // come up again.
              const next = editor?.contains(field)
                ? field
                : // The command bar's, if the editor was opened from there. It
                  // can be over Create Task, which is an open editor, too.
                  (document.querySelector<HTMLElement>("[cmdk-input]") ??
                  editor);
              next?.focus();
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
              <AlertDialogAction
                onClick={() => {
                  asked?.discard();
                  for (const notice of toast.getToasts()) {
                    if ("title" in notice && STILL_HERE.has(notice.title)) {
                      toast.dismiss(notice.id);
                    }
                  }
                }}
                variant="destructive"
              >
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
 * While an editor with changes is open, a click on the page behind it, or in
 * the command bar it was opened from, asks and does nothing else. Radix
 * reports a click outside only once the page has acted on it, and another
 * list, week or result takes the editor away with it. Without changes, only a
 * click on an empty hour does nothing but close it.
 * `fieldRef` is the field last in use, which a way out can take focus from.
 */
function EditorGuard({
  close,
  fieldRef,
  leave,
}: {
  close: Exit;
  fieldRef: RefObject<HTMLElement | null>;
  leave: (exit?: Exit) => void;
}) {
  const setOpenEditor = useSetAtom(openEditorAtom);
  const leaveFor = useEffectEvent((then: () => void) =>
    leave({
      discard: () => {
        close.discard();
        then();
      },
      hasChanges: close.hasChanges,
    })
  );
  const stop = useEffectEvent((e: Event) => {
    const target = e.target as Element;
    // The second click of a double click on what opened the editor would close
    // it again, and its press would take the focus from it.
    if (
      e instanceof MouseEvent &&
      e.detail > 1 &&
      target.closest('[aria-haspopup="dialog"][aria-expanded="true"]')
    ) {
      e.preventDefault();
      if (e.type === "click") {
        e.stopPropagation();
      }
      return;
    }
    if (!(openEditor() && close.hasChanges())) {
      // Canceled, it sends no "mousedown", which would start an event. The
      // new event's own form moves to that hour instead.
      if (
        e.type === "pointerdown" &&
        target.closest("[data-calendar-slot]") &&
        openEditor()?.dataset.editor !== "new-event"
      ) {
        e.preventDefault();
      }
      return;
    }
    // A press opens a menu. On anything else it can start a drag, which
    // leaves the editor open.
    if (e.type === "pointerdown" && !target.closest('[aria-haspopup="menu"]')) {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    if (e.type === "click") {
      leave();
    }
  });
  useEffect(() => {
    // Menus and the question itself are portals, outside this element. Not
    // on the document: there it would run before dnd-kit, which stops the
    // click that ends a drag.
    const behind = document.querySelectorAll(
      "[data-dashboard-layout], [cmdk-root]"
    );
    const onPress = (e: Event) => stop(e);
    const onFocus = ({ target }: FocusEvent) => {
      // A list can open another item's editor as this one asks.
      if (target instanceof HTMLElement && openEditor()?.contains(target)) {
        fieldRef.current = target;
      }
    };
    document.addEventListener("focusin", onFocus);
    const editor = { leaveFor: (then: () => void) => leaveFor(then) };
    setOpenEditor(editor);
    // The calendar's empty slots act on "mousedown".
    const presses = ["pointerdown", "mousedown", "click"];
    for (const type of presses) {
      for (const element of behind) {
        element.addEventListener(type, onPress, true);
      }
    }
    return () => {
      document.removeEventListener("focusin", onFocus);
      for (const type of presses) {
        for (const element of behind) {
          element.removeEventListener(type, onPress, true);
        }
      }
      // The next one may be open by now.
      setOpenEditor((current) => (current === editor ? null : current));
    };
  }, [fieldRef, setOpenEditor]);
  return null;
}
