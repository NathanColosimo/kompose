import type { TagSelect } from "@kompose/api/routers/tag/contract";
import { useTags } from "@kompose/state/hooks/use-tags";
import { useRouter } from "expo-router";
import { Stack } from "expo-router/stack";
import React from "react";
import { Alert, View } from "react-native";
import {
  DiscardChangesBack,
  FormItem,
  FormScroll,
  FormSection,
  FormTextArea,
} from "@/components/form/form";
import { TagColorPicker } from "./tag-color-picker";
import { TagGlyph } from "./tag-glyph";
import { TagIconPicker } from "./tag-icon-picker";

type TagDraft = Pick<TagSelect, "color" | "icon" | "name">;

/**
 * The page of a tag, pushed on the stack as a task's is, for a new tag
 * (`tag` is null) or an existing one: its name as the heading, its color
 * and icon, and Delete in the ••• menu.
 */
export function TagEditor({ tag }: { tag: TagSelect | null }) {
  const router = useRouter();
  const { createTag, deleteTag, updateTag } = useTags();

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
      <FormScroll
        // The page's heading: the tag's icon and its name, written in place.
        heading={(titleLayout) => (
          <View className="flex-row items-center gap-3 px-1">
            <TagGlyph className="text-muted-foreground" size={24} tag={draft} />
            <View className="flex-1">
              <FormTextArea
                accessibilityLabel="Name"
                // A name of the user's own, which nothing should correct.
                // Without suggestions the keyboard has no strip over it.
                autoCorrect={false}
                className="font-sans-medium text-[26px]"
                focusOnOpen={!tag}
                onChangeText={(next) =>
                  setDraft((current) => ({ ...current, name: next }))
                }
                onLayout={titleLayout}
                onSubmitEditing={save}
                placeholder="Tag name"
                spellCheck={false}
                submitBehavior="blurAndSubmit"
                value={draft.name}
              />
            </View>
          </View>
        )}
        rightButtons={tag ? 2 : 1}
        title={name || (tag ? "Tag" : "New tag")}
      >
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
      </FormScroll>
      <Stack.Screen
        options={{
          // With unsaved changes the swipe back is off; Back asks first.
          gestureEnabled: !hasChanges,
          title: tag ? "Tag" : "New tag",
        }}
      />
      <DiscardChangesBack hasChanges={hasChanges} />
      <Stack.Toolbar placement="right">
        {tag ? (
          <Stack.Toolbar.Menu accessibilityLabel="More" icon="ellipsis">
            <Stack.Toolbar.MenuAction
              destructive
              icon="trash"
              onPress={() => requestDelete(tag)}
            >
              Delete tag
            </Stack.Toolbar.MenuAction>
          </Stack.Toolbar.Menu>
        ) : null}
        <Stack.Toolbar.Button
          accessibilityLabel={tag ? "Save tag" : "Add tag"}
          disabled={!canSave}
          icon="checkmark"
          onPress={save}
          // A disc of its own in both states, so ••• doesn't change shape.
          separateBackground
          // Filled only when it can be pressed, as on a task's page.
          variant={canSave ? "prominent" : "plain"}
        />
      </Stack.Toolbar>
    </>
  );
}
