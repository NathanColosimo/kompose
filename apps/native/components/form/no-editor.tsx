import { Stack } from "expo-router";
import { ActivityIndicator, ScrollView } from "react-native";
import { LeaveButton } from "@/components/form/form";
import { useLeaveGuard } from "@/components/form/leave-guard";
import { Text } from "@/components/ui/text";
import { useStoredState } from "@/hooks/use-kept-state";

/**
 * In place of an editor while its task or event is read, or once it can't be
 * (`problem`). With what was typed in it before the system closed the app, to
 * copy, unless the editor is about to open.
 */
export function NoEditor({
  isLate,
  problem,
}: {
  /** The first try to read it failed, and it is tried again. */
  isLate: boolean;
  problem: string | null;
}) {
  const [edits] = useStoredState<{
    description?: string;
    location?: string;
    summary?: string;
    title?: string;
  }>("edits", {});
  const hasChanges = Object.keys(edits).length > 0;
  useLeaveGuard(hasChanges);
  const typed = [
    edits.title ?? edits.summary,
    edits.location,
    edits.description,
  ].filter(Boolean);
  const says =
    problem ?? (isLate ? "Couldn't load this yet. Trying again…" : null);
  return (
    <ScrollView contentContainerClassName="grow justify-center gap-4 p-6">
      <Stack.Screen options={{ gestureEnabled: !hasChanges }} />
      <LeaveButton hasChanges={hasChanges} />
      {says ? (
        <Text className="text-muted-foreground text-center">{says}</Text>
      ) : (
        <ActivityIndicator />
      )}
      {says && typed.length > 0 ? (
        <>
          <Text className="text-muted-foreground text-center">
            You had typed this. Hold it to copy.
          </Text>
          <Text className="text-foreground text-center" selectable>
            {typed.join("\n\n")}
          </Text>
        </>
      ) : null}
    </ScrollView>
  );
}
