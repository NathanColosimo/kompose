import { errorMessage } from "@kompose/state/errors";
import type { SubscribeToResume } from "@kompose/state/hooks/use-today-tick";
import { StateProvider } from "@kompose/state/state-provider";
import { webStorage } from "@kompose/state/storage";
import type { QueryClient } from "@tanstack/react-query";
import { QueryClientProvider } from "@tanstack/react-query";
import { ReactQueryDevtools } from "@tanstack/react-query-devtools";
import { createFileRoute, Outlet, useLocation } from "@tanstack/react-router";
import { useMemo } from "react";
import { toast } from "sonner";
import { DesktopAuth } from "@/components/desktop-auth";
import { Toaster } from "@/components/ui/sonner";
import { createAppQueryClient, orpc } from "@/utils/orpc";

/**
 * The signed-in app's pages render only in the browser. Their HTML, made at
 * build time, is the pending text below.
 */
export const Route = createFileRoute("/_app")({
  component: AppProviders,
  pendingComponent: AppPending,
  ssr: "data-only",
});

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

let browserQueryClient: QueryClient | undefined;

/**
 * One QueryClient per window. Navigating to a public page and back remounts
 * these providers, and StateProvider gives Jotai's global store only the
 * first client it sees, so a new client would split the atoms from the hooks.
 */
function getQueryClient(options: Parameters<typeof createAppQueryClient>[0]) {
  browserQueryClient ??= createAppQueryClient(options);
  return browserQueryClient;
}

function useIsCommandBarRoute() {
  return useLocation({
    select: ({ pathname }) => pathname === "/desktop/command-bar",
  });
}

/** What the session check shows, so nothing changes as the app starts. */
function AppPending() {
  // The command bar's window is transparent until its surface shows.
  return useIsCommandBarRoute() ? null : (
    <main className="flex min-h-svh items-center justify-center p-6 text-center text-sm">
      <p role="status">Loading your workspace…</p>
    </main>
  );
}

/** Query, app state, toasts and desktop sign-in for the signed-in app routes. */
function AppProviders() {
  // The desktop command bar window never renders or emits toasts.
  const isCommandBarRoute = useIsCommandBarRoute();
  const queryClient = getQueryClient({ suppressToasts: isCommandBarRoute });
  const config = useMemo(
    () => ({
      notifyError: (error: Error) => {
        if (isCommandBarRoute) {
          return;
        }

        toast.error(errorMessage(error));
      },
      orpc,
    }),
    [isCommandBarRoute]
  );

  return (
    <QueryClientProvider client={queryClient}>
      <StateProvider
        config={config}
        storage={webStorage}
        subscribeToResume={webSubscribeToResume}
      >
        <DesktopAuth />
        <Outlet />
      </StateProvider>
      {isCommandBarRoute ? null : <ReactQueryDevtools />}
      {isCommandBarRoute ? null : <Toaster />}
    </QueryClientProvider>
  );
}
