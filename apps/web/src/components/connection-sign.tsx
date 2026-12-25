import { lostConnectionTextAtom } from "@kompose/state/atoms/connection";
import { UNSAVED_CHANGES } from "@kompose/state/unsaved-changes";
import { onlineManager, useIsMutating } from "@tanstack/react-query";
import { useAtomValue } from "jotai";
import { useSyncExternalStore } from "react";

const watchOnline = (listener: () => void) => onlineManager.subscribe(listener);

/**
 * While the server can't be reached: how old everything on screen is, and how
 * much waits to be saved. In the header beside its buttons or, where that has
 * no room, along the bottom. Over what's there, so nothing moves when it comes
 * and goes.
 */
export function ConnectionSign() {
  // Changes wait as soon as the browser says it's offline. A lost server it
  // doesn't notice.
  const isOnline = useSyncExternalStore(
    watchOnline,
    () => onlineManager.isOnline(),
    () => true
  );
  const lost =
    useAtomValue(lostConnectionTextAtom) ??
    (isOnline ? null : { asOf: null, problem: "Can't connect" });
  const unsaved = useIsMutating(UNSAVED_CHANGES);
  return (
    <div
      className="text-muted-foreground pointer-events-none absolute inset-x-0 bottom-0 z-30 text-xs xl:fixed xl:inset-auto xl:top-0 xl:right-38"
      role="status"
    >
      {lost ? (
        // Not for a line that's back within a second.
        <div className="bg-background flex flex-wrap justify-center gap-x-3 border-t px-2 py-0.5 transition-[opacity,visibility] delay-1000 duration-200 xl:h-[calc(var(--header-height)-1px)] xl:flex-col xl:items-end xl:border-0 xl:p-0 starting:invisible starting:opacity-0">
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
