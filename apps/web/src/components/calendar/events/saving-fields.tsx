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
    if (
      !isSaving &&
      document.activeElement === document.body &&
      // Saved, it's closing: an iPhone's keyboard would come up again.
      !focused.current?.closest('[data-state="closed"]')
    ) {
      focused.current?.focus({ preventScroll: true });
    }
  }, [isSaving]);
  return (
    // biome-ignore lint/a11y/noNoninteractiveElementInteractions: only notes which field has the focus
    <fieldset
      className="min-w-0"
      disabled={isSaving}
      onFocus={(event) => {
        focused.current = event.target;
      }}
    >
      {children}
    </fieldset>
  );
}
