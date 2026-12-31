import { ReactQueryDevtools } from "@tanstack/react-query-devtools";
import { createFileRoute, Outlet } from "@tanstack/react-router";
import { DismissableLayer } from "radix-ui/internal";
import { AppProviders } from "@/components/app-providers";
import { Toaster } from "@/components/ui/sonner";

/**
 * The signed-in app's pages render only in the browser. Their HTML, made at
 * build time, is the pending text below. `ssr: false` would leave each page's
 * title and code preloads out of it.
 */
export const Route = createFileRoute("/_app")({
  component: AppLayout,
  head: () => ({ meta: [{ content: "noindex", name: "robots" }] }),
  pendingComponent: AppPending,
  ssr: "data-only",
  // The day a calendar link opens. It goes through sign-in and back.
  validateSearch: ({ date }): { date?: string } => ({
    date: typeof date === "string" ? date : undefined,
  }),
});

/** For a slow download of the app: its first page most often comes sooner. */
function AppPending() {
  return (
    <main className="flex min-h-svh items-center justify-center p-6 text-center text-sm">
      <p className="animate-[appears_200ms_1s_backwards]" role="status">
        Loading your workspace…
      </p>
    </main>
  );
}

function AppLayout() {
  return (
    <AppProviders>
      <Outlet />
      <ReactQueryDevtools />
      {/* A press on a notice doesn't close an editor or take its caret. */}
      <DismissableLayer.Branch onMouseDown={(e) => e.preventDefault()}>
        <Toaster />
      </DismissableLayer.Branch>
    </AppProviders>
  );
}
