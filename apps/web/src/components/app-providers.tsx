"use client";

import { clientEnv } from "@kompose/env/client";
import type { FailedSave } from "@kompose/state/config";
import { errorMessage } from "@kompose/state/errors";
import type { SubscribeToResume } from "@kompose/state/hooks/use-today-tick";
import { StateProvider } from "@kompose/state/state-provider";
import { webStorage } from "@kompose/state/storage";
import type { QueryClient } from "@tanstack/react-query";
import { QueryClientProvider } from "@tanstack/react-query";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { Portal } from "radix-ui";
import { DismissableLayer } from "radix-ui/internal";
import { useMemo } from "react";
import { toast } from "sonner";
import { createAppQueryClient, orpc } from "@/utils/orpc";
import { DesktopAuth } from "./desktop-auth";
import { FailedSaveNotice } from "./failed-save-notice";
import { Toaster } from "./ui/sonner";
import { undoNotice } from "./undo-notice";

/** Web resume subscriber: refreshes today/now atoms on tab visibility and window focus. */
const webSubscribeToResume: SubscribeToResume = (refresh) => {
  const onVisibility = () => {
    if (document.visibilityState === "visible") {
      refresh();
    }
  };
  const onFocus = () => refresh();

  document.addEventListener("visibilitychange", onVisibility);
  window.addEventListener("focus", onFocus);

  return () => {
    document.removeEventListener("visibilitychange", onVisibility);
    window.removeEventListener("focus", onFocus);
  };
};

const ReactQueryDevtools = dynamic(
  () =>
    import("@tanstack/react-query-devtools").then(
      (mod) => mod.ReactQueryDevtools
    ),
  { ssr: false }
);

let browserQueryClient: QueryClient | undefined;

/**
 * One QueryClient per window. Navigating to a public page and back remounts
 * these providers, and StateProvider gives Jotai's global store only the
 * first client it sees, so a new client would split the atoms from the hooks.
 */
function getQueryClient(options: Parameters<typeof createAppQueryClient>[0]) {
  if (typeof window === "undefined") {
    return createAppQueryClient(options);
  }
  browserQueryClient ??= createAppQueryClient(options);
  return browserQueryClient;
}

/** Query, app state, toasts and desktop sign-in for the signed-in app routes. */
export default function AppProviders({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  // The desktop command bar window has no toasts. It shows a failed save
  // under the bar.
  const isCommandBarRoute = pathname === "/desktop/command-bar";
  const queryClient = getQueryClient({ isCommandBarWindow: isCommandBarRoute });
  const config = useMemo(
    () => ({
      notifyError: (error: Error, failed?: FailedSave) => {
        if (failed) {
          const show = (isOpen = false, shownId?: number | string) =>
            toast.custom(
              (id) => (
                <FailedSaveNotice
                  error={error}
                  failed={failed}
                  isWhole={isCommandBarRoute}
                  onClose={() => {
                    toast.dismiss(id);
                    // Elsewhere Sonner hands it back.
                    if (isCommandBarRoute) {
                      document
                        .querySelector<HTMLInputElement>("[cmdk-input]")
                        ?.focus();
                    }
                  }}
                  // Sonner measures a notice only when it's handed one, and
                  // places the others by that.
                  onToggle={(opened) => show(opened, id)}
                />
              ),
              {
                // Not even a swipe drops what was typed. A tick, a move or a
                // delete is soon done another way, so its notice goes, unless
                // it's been opened to be read.
                dismissible: !failed.holdsWords,
                duration:
                  failed.holdsWords || isOpen
                    ? Number.POSITIVE_INFINITY
                    : 10_000,
                id: shownId,
              }
            );
          show();
        } else if (!isCommandBarRoute) {
          toast.error(errorMessage(error));
        }
      },
      orpc,
      undoNotice: isCommandBarRoute ? undefined : undoNotice,
    }),
    [isCommandBarRoute]
  );
  const showReactQueryDevtools =
    clientEnv.NEXT_PUBLIC_DEPLOYMENT_ENV !== "production" && !isCommandBarRoute;

  return (
    <QueryClientProvider client={queryClient}>
      <StateProvider
        config={config}
        storage={webStorage}
        subscribeToResume={webSubscribeToResume}
      >
        <DesktopAuth />
        {children}
      </StateProvider>
      {showReactQueryDevtools ? <ReactQueryDevtools /> : null}
      {isCommandBarRoute ? null : (
        // Radix would take a press on a toast for one outside an open editor
        // and close it, and would ignore one while the command bar is open. Not
        // with the class, which is turned off then.
        <Portal.Root asChild data-notices>
          <DismissableLayer.Branch style={{ pointerEvents: "auto" }}>
            <Toaster />
          </DismissableLayer.Branch>
        </Portal.Root>
      )}
    </QueryClientProvider>
  );
}
