import type { TagSelect } from "@kompose/api/routers/tag/contract";
import { useTags } from "@kompose/state/hooks/use-tags";
import { useRouter } from "expo-router";
import { Stack } from "expo-router/stack";
import React from "react";
import { Alert, ScrollView, TextInput } from "react-native";
import {
  FormDestructiveButton,
  FormItem,
  FormSection,
} from "@/components/form/form";
import { useColor } from "@/hooks/use-color";
import { useShortSheetScrollProps } from "@/lib/stack-options";
import { TagColorPicker } from "./tag-color-picker";
import { TagGlyph } from "./tag-glyph";
import { TagIconPicker } from "./tag-icon-picker";

type TagDraft = Pick<TagSelect, "color" | "icon" | "name">;

/**
 * The whole content of the tag sheet, for a new tag (`tag` is null) or an
 * existing one: its name, color and icon, and Delete.
 */
export function TagEditor({ tag }: { tag: TagSelect | null }) {
  const router = useRouter();
  const { createTag, deleteTag, updateTag } = useTags();
  const placeholderColor = useColor("textMuted");
  const textColor = useColor("text");

  const [draft, setDraft] = React.useState<TagDraft>(
    tag ?? { color: null, icon: "Tag", name: "" }
  );
  const name = draft.name.trim();
  const hasChanges = tag
    ? name !== tag.name || draft.icon !== tag.icon || draft.color !== tag.color
    : name !== "" || draft.icon !== "Tag" || draft.color !== null;
  const canSave = name !== "" && hasChanges;

  function save() {
    if (!canSave) {
      return;
    }
    if (tag) {
      updateTag.mutate({ ...draft, id: tag.id, name });
    } else {
      createTag.mutate({ ...draft, name });
    }
    router.back();
  }

  function cancel() {
    if (!hasChanges) {
      router.back();
      return;
    }
    Alert.alert("Discard changes?", undefined, [
      { style: "cancel", text: "Keep editing" },
      { onPress: () => router.back(), style: "destructive", text: "Discard" },
    ]);
  }

  function requestDelete(target: TagSelect) {
    Alert.alert("Delete tag?", "This removes the tag from all tasks.", [
      { style: "cancel", text: "Cancel" },
      {
        onPress: () => {
          deleteTag.mutate(target.id);
          router.back();
        },
        style: "destructive",
        text: "Delete",
      },
    ]);
  }

  return (
    <>
      <ScrollView
        contentContainerClassName="gap-5 px-4"
        // The keyboard covers the end of a tall sheet; a drag puts it away.
        keyboardDismissMode="interactive"
        keyboardShouldPersistTaps="handled"
        {...useShortSheetScrollProps()}
      >
        <FormSection>
          <FormItem className="flex-row items-center gap-3 px-4">
            <TagGlyph className="text-muted-foreground" size={20} tag={draft} />
            <TextInput
              accessibilityLabel="Name"
              autoFocus={!tag}
              className="font-sans-medium flex-1 py-3.5 text-[19px]"
              onChangeText={(next) =>
                setDraft((current) => ({ ...current, name: next }))
              }
              onSubmitEditing={save}
              placeholder="Name"
              placeholderTextColor={placeholderColor}
              style={{ color: textColor }}
              value={draft.name}
            />
          </FormItem>
        </FormSection>

        <FormSection title="Color">
          <FormItem className="p-3">
            <TagColorPicker
              onChange={(color) =>
                setDraft((current) => ({ ...current, color }))
              }
              value={draft.color}
            />
          </FormItem>
        </FormSection>

        <FormSection title="Icon">
          <FormItem className="p-3">
            <TagIconPicker
              onChange={(icon) => setDraft((current) => ({ ...current, icon }))}
              value={draft.icon}
            />
          </FormItem>
        </FormSection>

        {tag ? (
          <FormDestructiveButton
            label="Delete tag"
            onPress={() => requestDelete(tag)}
          />
        ) : null}
      </ScrollView>
      <Stack.Screen
        options={{
          // With unsaved changes a swipe down doesn't close the sheet;
          // Cancel asks first.
          gestureEnabled: !hasChanges,
          title: tag ? "Edit tag" : "New tag",
        }}
      />
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button
          accessibilityLabel="Cancel"
          icon="xmark"
          onPress={cancel}
        />
      </Stack.Toolbar>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button
          accessibilityLabel="Save tag"
          disabled={!canSave}
          icon="checkmark"
          onPress={save}
          // Filled only when it can be pressed, as on a task's page.
          variant={canSave ? "prominent" : "plain"}
        />
      </Stack.Toolbar>
    </>
  );
}
