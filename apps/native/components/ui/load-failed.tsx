import { googleNeedsReconnectAtom } from "@kompose/state/atoms/google-data";
import { retryFailedQueries } from "@kompose/state/failed-queries";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useAtomValue } from "jotai";
import { Pressable } from "react-native";
import { Text } from "@/components/ui/text";
import { cn } from "@/lib/utils";

/** In place of a list with nothing to show because it couldn't load. */
export function LoadFailed({
  className,
  events = false,
  maxTextScale,
  tasks = false,
}: {
  className?: string;
  /** The events are among what couldn't load. */
  events?: boolean;
  maxTextScale?: number;
  /** The tasks are. */
  tasks?: boolean;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const retry = useMutation({
    mutationFn: () => retryFailedQueries(queryClient),
  });
  // Trying again can bring back tasks, but not the events of such an account.
  const needsReconnect = useAtomValue(googleNeedsReconnectAtom);
  const reconnects = needsReconnect && !tasks;
  let action = retry.isPending ? "Trying again…" : "Try again";
  if (reconnects) {
    action = "Open Settings";
  }
  return (
    <Pressable
      accessibilityRole="button"
      className={cn("items-center px-8 pt-16 active:opacity-60", className)}
      disabled={retry.isPending}
      onPress={() =>
        reconnects ? router.navigate("/settings") : retry.mutate()
      }
    >
      <Text
        className="text-muted-foreground text-center"
        maxFontSizeMultiplier={maxTextScale}
      >
        {reconnects
          ? "Reconnect Google in Settings."
          : `Couldn't load your ${[events && "events", tasks && "tasks"].filter(Boolean).join(" and ")}.`}
      </Text>
      <Text
        className="font-sans-medium pt-1"
        maxFontSizeMultiplier={maxTextScale}
      >
        {action}
      </Text>
    </Pressable>
  );
}
