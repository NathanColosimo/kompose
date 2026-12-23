import { UNSAVED_CHANGES } from "@kompose/state/unsaved-changes";
import type { QueryClient } from "@tanstack/react-query";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useMountEffect } from "@/hooks/use-mount-effect";
import { desktopBridge, isDesktopRuntime } from "@/lib/desktop";

/**
 * Whether this window holds a change that closing it would lose: one the
 * server hasn't confirmed, or one that failed and is still in a notice or an
 * editor (`data-unsaved`). Notices are asked of Sonner, not of the page: the
 * desktop popup draws them only while it's open.
 */
export function hasUnsavedChanges(queryClient: QueryClient) {
  return (
    queryClient.isMutating(UNSAVED_CHANGES) > 0 ||
    toast.getToasts().some((notice) => "jsx" in notice) ||
    document.querySelector("[data-unsaved]") !== null
  );
}

/** Closing, reloading or quitting asks first while something is unsaved. */
export function useAskBeforeLeaving() {
  const queryClient = useQueryClient();
  useMountEffect(() => {
    // The page can be newer than the desktop app. One from before it could ask
    // would just not close.
    if (isDesktopRuntime() && !desktopBridge().asksBeforeLeaving) {
      return;
    }
    const ask = (event: BeforeUnloadEvent) => {
      if (hasUnsavedChanges(queryClient)) {
        event.preventDefault();
      }
    };
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  });
}
