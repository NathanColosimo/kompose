import { googleNeedsReconnectAtom } from "@kompose/state/atoms/google-data";
import { retryFailedQueries } from "@kompose/state/failed-queries";
import { SAVES_NOTHING } from "@kompose/state/unsaved-changes";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAtomValue } from "jotai";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** In place of what has nothing to show because it couldn't load. */
export function LoadFailed({
  className,
  events = null,
  tasks = false,
}: {
  className?: string;
  /** What of the events couldn't load, in words. */
  events?: string | null;
  /** The tasks couldn't. */
  tasks?: boolean;
}) {
  const queryClient = useQueryClient();
  const retry = useMutation({
    meta: SAVES_NOTHING,
    mutationFn: () => retryFailedQueries(queryClient),
    networkMode: "always",
  });
  // Trying again can bring back tasks, but not the events of such an account.
  const reconnects = useAtomValue(googleNeedsReconnectAtom) && !tasks;
  return (
    <div
      className={cn("flex items-center gap-3 text-sm", className)}
      role="alert"
    >
      <p className="wrap-anywhere">
        {reconnects
          ? "Reconnect Google in Settings."
          : `Couldn't load ${[events, tasks && "your tasks"].filter(Boolean).join(" and ")}.`}
      </p>
      {reconnects ? (
        <Button asChild size="lg" variant="outline">
          <Link href="/dashboard/settings">Open Settings</Link>
        </Button>
      ) : (
        <Button
          disabled={retry.isPending}
          onClick={() => retry.mutate()}
          size="lg"
          variant="outline"
        >
          {retry.isPending ? "Trying again…" : "Try again"}
        </Button>
      )}
    </div>
  );
}
