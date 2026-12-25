import type { ReactNode } from "react";
import { useEffect, useRef } from "react";

/**
 * Fields that are read-only during a save: a change typed then wouldn't be
 * saved. Disabling them takes the focus from the one that has it, so that one
 * gets it back when a save that failed leaves the editor open.
 */
export function SavingFields({
  children,
  isSaving,
}: {
  children: ReactNode;
  isSaving: boolean;
}) {
  const focused = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!isSaving && document.activeElement === document.body) {
      focused.current?.focus({ preventScroll: true });
    }
  }, [isSaving]);
  return (
    // biome-ignore lint/a11y/noNoninteractiveElementInteractions: only notes which field has the focus
    <fieldset
      // Grey for half a second is a flicker, and "Saving…" says it. What's
      // disabled by itself stays grey. (So a button that shows on hover hides
      // its icon, not itself.)
      className="min-w-0 [&_:disabled:not([disabled])]:opacity-100"
      disabled={isSaving}
      onFocus={(event) => {
        focused.current = event.target;
      }}
    >
      {children}
    </fieldset>
  );
}
