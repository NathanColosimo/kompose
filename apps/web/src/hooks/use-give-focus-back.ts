import type { FocusEvent } from "react";
import { useRef } from "react";
import { returnFocus } from "@/lib/popover-trigger";

/**
 * For the content of a dialog without a trigger, which Radix would leave with
 * the focus nowhere: what last had it outside gets it back.
 */
export function useGiveFocusBack() {
  const cameFrom = useRef<HTMLElement>(null);
  return {
    /** For `onCloseAutoFocus`. */
    giveBack: (event: Event) => {
      returnFocus(event, cameFrom.current);
      // The next question may open with the focus nowhere.
      cameFrom.current = null;
    },
    /**
     * For `onFocus`, and for `onBlur`: a menu that closes for the dialog hands
     * the focus to its row, and the dialog takes it back.
     */
    remember: ({ currentTarget, relatedTarget }: FocusEvent<HTMLElement>) => {
      if (
        relatedTarget instanceof HTMLElement &&
        !currentTarget.contains(relatedTarget)
      ) {
        cameFrom.current = relatedTarget;
      }
    },
  };
}
