import { UNSAVED_CHANGES } from "@kompose/state/unsaved-changes";
import type { QueryClient } from "@tanstack/react-query";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useMountEffect } from "@/hooks/use-mount-effect";
import { desktopBridge, isDesktopRuntime } from "@/lib/desktop";

/** On this channel the desktop popup answers whether it holds a change. */
export const POPUP_HOLDS_UNSAVED = "popup-holds-unsaved";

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

/**
 * For what can't be stopped halfway, like signing out: whether this window or
 * the desktop popup holds an unsaved change. Then it also says so.
 */
export async function refusesToLeave(queryClient: QueryClient) {
  if (hasUnsavedChanges(queryClient)) {
    toast.error(
      "Some changes aren't saved yet. Try again once they're saved or discarded."
    );
    return true;
  }
  if (!isDesktopRuntime()) {
    return false;
  }
  const { promise, resolve } = Promise.withResolvers<boolean>();
  const channel = new BroadcastChannel(POPUP_HOLDS_UNSAVED);
  channel.addEventListener("message", ({ data }) => resolve(data));
  channel.postMessage("any?");
  // One that couldn't load doesn't answer, and holds nothing.
  setTimeout(resolve, 1000, false);
  const isUnsaved = await promise;
  channel.close();
  if (isUnsaved) {
    toast.error(
      "Something from the command bar isn't saved yet. Open it to save or discard it, then try again."
    );
  }
  return isUnsaved;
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
