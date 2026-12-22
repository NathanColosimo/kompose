import { lostConnectionTextAtom } from "@kompose/state/atoms/connection";
import { UNSAVED_CHANGES } from "@kompose/state/unsaved-changes";
import { useIsMutating } from "@tanstack/react-query";
import { useAtomValue } from "jotai";

/**
 * While the server can't be reached: how old everything on screen is, and how
 * much waits to be saved. In the header's free corner or, where that has none,
 * along the bottom. Over what's there, so nothing moves when it comes and goes.
 */
export function ConnectionSign() {
  const lost = useAtomValue(lostConnectionTextAtom);
  const unsaved = useIsMutating(UNSAVED_CHANGES);
  return (
    <div
      className="text-muted-foreground pointer-events-none absolute inset-x-0 bottom-0 z-30 text-xs lg:fixed lg:inset-auto lg:top-0 lg:left-[calc(var(--window-controls-width)+1rem)]"
      role="status"
    >
      {lost ? (
        <div className="bg-background flex flex-wrap justify-center gap-x-3 border-t px-2 py-0.5 transition-opacity duration-200 lg:h-[calc(var(--header-height)-1px)] lg:flex-col lg:border-0 lg:p-0 starting:opacity-0">
          <p>
            <span className="text-foreground font-medium">{lost.problem}</span>
            {lost.asOf ? ` · ${lost.asOf}` : null}
          </p>
          {unsaved > 0 ? (
            <p>
              {unsaved} {unsaved === 1 ? "change" : "changes"} not saved yet
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
