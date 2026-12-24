import type { FocusEvent } from "react";
import { useRef } from "react";

/**
 * Props for the content of a dialog without a trigger, which Radix would
 * leave with the focus nowhere: what last had it outside gets it back.
 */
export function useGiveFocusBack() {
  const cameFrom = useRef<HTMLElement | null>(null);
  const rememberOutside = (event: FocusEvent<HTMLElement>) => {
    const other = event.relatedTarget;
    if (other instanceof HTMLElement && !event.currentTarget.contains(other)) {
      cameFrom.current = other;
    }
  };
  return {
    // A menu or an editor that closes for the dialog hands the focus to its
    // row, and the dialog takes it back.
    onBlur: rememberOutside,
    onCloseAutoFocus: (event: Event) => {
      event.preventDefault();
      cameFrom.current?.focus({ preventScroll: true });
      cameFrom.current = null;
    },
    onFocus: rememberOutside,
  };
}
