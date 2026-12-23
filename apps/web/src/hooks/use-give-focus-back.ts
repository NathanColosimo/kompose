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
      cameFrom.current.push(other);
    }
  };
  return {
    // A menu or an editor that closes for the dialog hands the focus to its
    // row, and the dialog takes it back.
    onBlur: rememberOutside,
    onCloseAutoFocus: (event: Event) => {
      event.preventDefault();
      // An editor the dialog opened as it closed keeps the focus.
      if (!document.activeElement?.closest('[data-slot="popover-content"]')) {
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
      hadRing.current = document.activeElement?.matches(":focus-visible");
    },
  };
}
