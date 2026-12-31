import { TASK_WRITE_KEY } from "@kompose/state/atoms/tasks";
import { errorMessage } from "@kompose/state/errors";
import type { SubscribeToResume } from "@kompose/state/hooks/use-today-tick";
import { StateProvider } from "@kompose/state/state-provider";
import { webStorage } from "@kompose/state/storage";
import type { QueryClient } from "@tanstack/react-query";
import { QueryClientProvider } from "@tanstack/react-query";
import { useMemo } from "react";
import { toast } from "sonner";
import { DesktopAuth } from "@/components/desktop-auth";
import { useMountEffect } from "@/hooks/use-mount-effect";
import { createAppQueryClient, orpc } from "@/utils/orpc";

/** Web resume subscriber: refreshes today/now atoms on tab visibility and window focus. */
const webSubscribeToResume: SubscribeToResume = (refresh) => {
  const onVisibility = () => {
    if (document.visibilityState === "visible") {
      refresh();
    }
  };

  document.addEventListener("visibilitychange", onVisibility);
  window.addEventListener("focus", refresh);

  return () => {
    document.removeEventListener("visibilitychange", onVisibility);
    window.removeEventListener("focus", refresh);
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

/** Query, app state and desktop sign-in, for the pages behind sign-in. */
export function AppProviders({
  children,
  suppressToasts = false,
}: {
  children: React.ReactNode;
  suppressToasts?: boolean;
}) {
  const queryClient = getQueryClient({ suppressToasts });
  // A change that isn't saved yet is only in this page.
  useMountEffect(() => {
    const ask = (event: BeforeUnloadEvent) => {
      if (queryClient.isMutating({ mutationKey: TASK_WRITE_KEY }) > 0) {
        event.preventDefault();
      }
    };
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  });
  const config = useMemo(
    () => ({
      notify: (message: string, takeBack?: () => void) =>
        toast(message, {
          action: takeBack && {
            label: "Undo",
            onClick(event) {
              // Its own notice takes this one's place.
              event.preventDefault();
              takeBack();
            },
          },
          id: "undo",
        }),
      notifyError: (error: Error, tryAgain?: () => void) => {
        if (!suppressToasts) {
          // What it says was done wasn't.
          toast.dismiss("undo");
          toast.error(
            errorMessage(error),
            tryAgain && {
              action: { label: "Try again", onClick: tryAgain },
              closeButton: true,
              duration: Number.POSITIVE_INFINITY,
            }
          );
        }
      },
      orpc,
    }),
    [suppressToasts]
  );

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
    </QueryClientProvider>
  );
}
