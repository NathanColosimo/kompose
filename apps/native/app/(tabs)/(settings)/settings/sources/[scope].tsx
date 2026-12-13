import {
  useSourceEditor,
  useSourcePriorities,
} from "@kompose/state/hooks/use-source-priorities";
import type { SourceScope } from "@kompose/state/source-priorities";
import { router, useLocalSearchParams } from "expo-router";
import { Stack } from "expo-router/stack";
import { ArrowDown, ArrowUp } from "lucide-react-native";
import { Pressable, View } from "react-native";
import { FormSection } from "@/components/form/form";
import { SettingsPage, SettingsRow } from "@/components/settings/settings-list";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";

function MoveButton({
  direction,
  move,
  name,
}: {
  direction: "up" | "down";
  move?: () => void;
  name: string;
}) {
  return (
    <Pressable
      accessibilityLabel={`Move ${name} ${direction}`}
      accessibilityRole="button"
      accessibilityState={{ disabled: !move }}
      className="active:bg-muted size-11 items-center justify-center rounded-full disabled:opacity-30"
      disabled={!move}
      onPress={move}
    >
      <Icon as={direction === "up" ? ArrowUp : ArrowDown} size={20} />
    </Pressable>
  );
}

function SourceEditor({ scope }: { scope: SourceScope }) {
  const editor = useSourceEditor(scope, () => router.back());
  return (
    <>
      <Stack.Screen options={{ title: scope.title }} />
      <FormSection footer="The calendar tries sources in order until one has data for that day.">
        <SettingsRow
          detail={
            scope.current
              ? undefined
              : "Priorities differ. Start from the default order."
          }
          title={scope.description}
        />
        {editor.rows.map(({ id, name, coverage, up, down }, index) => (
          <SettingsRow
            action={
              <View className="flex-row">
                <MoveButton
                  direction="up"
                  move={editor.pending ? undefined : up}
                  name={name}
                />
                <MoveButton
                  direction="down"
                  move={editor.pending ? undefined : down}
                  name={name}
                />
              </View>
            }
            detail={coverage}
            key={id}
            title={`${index + 1}. ${name}`}
          />
        ))}
      </FormSection>
      <FormSection>
        <SettingsRow
          detail={editor.defaultLabel}
          disabled={editor.isDefault || editor.pending}
          onPress={editor.reset}
          title="Use default"
        />
        <SettingsRow
          disabled={!editor.canApply}
          onPress={editor.apply}
          title={editor.pending ? "Saving…" : editor.applyLabel}
        />
      </FormSection>
      {editor.error ? (
        <Text accessibilityRole="alert" className="text-destructive" selectable>
          {editor.error}
        </Text>
      ) : null}
    </>
  );
}

export default function SourceScreen() {
  const { scope: id } = useLocalSearchParams<{ scope: string }>();
  const query = useSourcePriorities();
  const scope = query.data?.find((choice) => choice.id === id);
  return (
    <SettingsPage>
      {query.isPending ? (
        <SettingsRow title="Loading sources…" tone="muted" />
      ) : null}
      {query.isError ? (
        <SettingsRow
          onPress={() => query.refetch()}
          title="Couldn't load sources. Tap to retry."
        />
      ) : null}
      {query.data && !scope ? (
        <SettingsRow
          title="These metrics no longer have multiple sources."
          tone="muted"
        />
      ) : null}
      {scope ? <SourceEditor key={scope.editorKey} scope={scope} /> : null}
    </SettingsPage>
  );
}
