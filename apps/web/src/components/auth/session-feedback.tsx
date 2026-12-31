import { useCallback } from "react";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";

export function useWorkspaceSession() {
  const { data, error, isPending, isRefetching, refetch } =
    authClient.useSession();
  const user = data?.user;
  // Keep the workspace visible if a refresh fails with a user still loaded.
  const feedback =
    isPending || (!user && error) ? (
      <SessionFeedback
        error={Boolean(error)}
        onRetry={refetch}
        retrying={isRefetching}
      />
    ) : null;
  return { feedback, isPending, user };
}

function SessionFeedback({
  error,
  retrying,
  onRetry,
}: {
  error: boolean;
  retrying: boolean;
  onRetry: () => void;
}) {
  const handleRetry = useCallback(() => onRetry(), [onRetry]);
  if (!error) {
    return (
      <p className="animate-[appears_200ms_1s_backwards]" role="status">
        Loading your workspace…
      </p>
    );
  }

  return (
    <div className="space-y-3" role="alert">
      <p>Unable to load your workspace. Check your connection and try again.</p>
      <Button disabled={retrying} onClick={handleRetry}>
        {retrying ? "Retrying…" : "Retry"}
      </Button>
    </div>
  );
}
