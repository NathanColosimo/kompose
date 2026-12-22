import { retryFailedQueries } from "@kompose/state/failed-queries";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Pressable } from "react-native";
import { Text } from "@/components/ui/text";
import { cn } from "@/lib/utils";

/** In place of a list with nothing to show because it couldn't load. */
export function LoadFailed({
  className,
  what,
}: {
  className?: string;
  /** "tasks" or "events". */
  what: string;
}) {
  const queryClient = useQueryClient();
  const retry = useMutation({
    mutationFn: () => retryFailedQueries(queryClient),
  });
  return (
    <Pressable
      accessibilityRole="button"
      className={cn("items-center px-8 pt-16 active:opacity-60", className)}
      disabled={retry.isPending}
      onPress={() => retry.mutate()}
    >
      <Text className="text-muted-foreground text-center">
        Couldn't load your {what}.
      </Text>
      <Text className="font-sans-medium pt-1">
        {retry.isPending ? "Trying again…" : "Try again"}
      </Text>
    </Pressable>
  );
}
