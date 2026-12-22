import type { ReactNode } from "react";
import { useEffect, useRef } from "react";

/**
 * Fields that are read-only during a save: a change typed then wouldn't be
 * saved. Disabling them takes the focus from the one that has it, so that one
 * gets it back when a save that failed leaves the editor open.
 */
export function SavingFields({
  children,
  className,
  isSaving,
}: {
  children: ReactNode;
  className: string;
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
      className={className}
      disabled={isSaving}
      onFocus={(event) => {
        focused.current = event.target;
      }}
    >
      {children}
    </fieldset>
  );
}
