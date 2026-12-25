import type { FocusEvent } from "react";
import { useRef } from "react";

/**
 * Props for the content of a dialog without a trigger, which Radix would
 * leave with the focus nowhere: what last had it outside gets it back.
 */
export function useGiveFocusBack() {
  // All of them: an editor opened in the dialog is outside it too, and gone
  // by the time the dialog closes.
  const cameFrom = useRef<HTMLElement[]>([]);
  const hadRing = useRef<boolean | undefined>(undefined);
  const rememberOutside = (event: FocusEvent<HTMLElement>) => {
    const other = event.relatedTarget;
    if (other instanceof HTMLElement && !event.currentTarget.contains(other)) {
      // A list or an editor that closes for the dialog leaves only the button
      // that opened it.
      const box = other.closest('[data-slot="popover-content"]');
      const button =
        box &&
        document.querySelector<HTMLElement>(`[aria-controls="${box.id}"]`);
      if (button) {
        cameFrom.current.push(button);
      }
      cameFrom.current.push(other);
    }
  };
  return {
    // A menu or an editor that closes for the dialog hands the focus to its
    // row, and the dialog takes it back.
    onBlur: rememberOutside,
    onCloseAutoFocus: (event: Event) => {
      event.preventDefault();
      // An editor the dialog opened as it closed, or a click, keeps the focus.
      if (document.activeElement === document.body) {
        cameFrom.current
          .findLast((element) => element.isConnected)
          ?.focus({
            // As it was. After a text field the browser draws a ring, also
            // around a button that was tapped or clicked.
            focusVisible: hadRing.current,
            preventScroll: true,
          });
      }
      cameFrom.current = [];
    },
    onFocus: rememberOutside,
    onOpenAutoFocus: () => {
      // Not a ring from a key pressed earlier, when a click or a tap opened it.
      hadRing.current = document.activeElement?.matches(
        ":root:not([data-last-input=pointer]) :focus-visible"
      );
    },
  };
}
