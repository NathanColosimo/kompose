import type { TagSelect } from "@kompose/api/routers/tag/contract";
import { useTagTaskSections } from "@kompose/state/hooks/use-tag-task-sections";
import { useTags } from "@kompose/state/hooks/use-tags";
import { useRouter } from "expo-router";
import { ChevronRight } from "lucide-react-native";
import { Alert, Pressable, View } from "react-native";
import {
  EditorBar,
  FormItem,
  FormScroll,
  FormSection,
  FormTextArea,
} from "@/components/form/form";
import { useLeaveGuard } from "@/components/form/leave-guard";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { useHoldsWords, useStoredState } from "@/hooks/use-kept-state";
import { endPagePress, prefetchPage } from "@/lib/page-prefetch";
import { TagColorPicker } from "./tag-color-picker";
import { TagGlyph } from "./tag-glyph";
import { TagIconPicker } from "./tag-icon-picker";

type TagDraft = Pick<TagSelect, "color" | "icon" | "name">;

function TagTasksRow({ tagId }: { tagId: string }) {
  const router = useRouter();
  const { overdueTasks, todoTasks } = useTagTaskSections(tagId);
  const toDo = overdueTasks.length + todoTasks.length;
  const count = toDo === 0 ? "None to do" : `${toDo} to do`;
  const overdue =
    overdueTasks.length > 0 ? `${overdueTasks.length} overdue` : null;
  return (
    <FormSection>
      <FormItem>
        <Pressable
          accessibilityHint="Shows the tag's tasks"
          accessibilityLabel={["Tasks", count, overdue]
            .filter(Boolean)
            .join(", ")}
          accessibilityRole="button"
          className="active:bg-muted/50 min-h-[52px] flex-row items-center gap-3 py-2 pr-3 pl-4"
          onPress={() => router.push(`/tag/${tagId}/tasks`)}
          onPressIn={() => prefetchPage(`/tag/${tagId}/tasks`)}
          onPressOut={endPagePress}
        >
          <Text className="flex-1 text-[17px]">Tasks</Text>
          <Text className="text-muted-foreground text-[15px]">
            {count}
            {overdue ? ", " : null}
            {overdue ? (
              <Text className="text-destructive text-[15px]">{overdue}</Text>
            ) : null}
          </Text>
          <Icon
            as={ChevronRight}
            className="text-muted-foreground/60"
            size={20}
          />
        </Pressable>
      </FormItem>
    </FormSection>
  );
}

export function TagEditor({ tag }: { tag: TagSelect | null }) {
  const { createTag, deleteTag, updateTag } = useTags();

  // Only what was edited here, as it can be written to the device.
  const [edits, setEdits] = useStoredState<Partial<TagDraft>>("draft", {});
  const draft: TagDraft = {
    ...(tag ?? { color: null, icon: "Tag", name: "" }),
    ...edits,
  };
  const name = draft.name.trim();
  const hasChanges = tag
    ? name !== tag.name || draft.icon !== tag.icon || draft.color !== tag.color
    : name !== "" || draft.icon !== "Tag" || draft.color !== null;
  const canSave = name !== "" && hasChanges;
  const leave = useLeaveGuard(hasChanges);
  // Not a tag that exists: its page is empty until the tags have loaded.
  useHoldsWords("form", hasChanges && !tag);

  function save() {
    if (!canSave) {
      return;
    }
    if (tag) {
      updateTag.mutate({ ...draft, id: tag.id, name });
    } else {
      createTag.mutate({ ...draft, name });
    }
    leave();
  }

  function requestDelete(target: TagSelect) {
    Alert.alert("Delete tag?", "This removes the tag from all tasks.", [
      { style: "cancel", text: "Cancel" },
      {
        onPress: () => {
          deleteTag.mutate(target.id);
          leave();
        },
        style: "destructive",
        text: "Delete",
      },
    ]);
  }

  return (
    <>
      <FormScroll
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
                name="name"
                onChangeText={(next) =>
                  setEdits((current) => ({ ...current, name: next }))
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
        {tag ? <TagTasksRow tagId={tag.id} /> : null}

        <FormSection title="Color">
          <FormItem className="p-3">
            <TagColorPicker
              onChange={(color) =>
                setEdits((current) => ({ ...current, color }))
              }
              value={draft.color}
            />
          </FormItem>
        </FormSection>

        <FormSection title="Icon">
          <FormItem className="p-3">
            <TagIconPicker
              onChange={(icon) => setEdits((current) => ({ ...current, icon }))}
              value={draft.icon}
            />
          </FormItem>
        </FormSection>
      </FormScroll>
      <EditorBar
        canSave={canSave}
        hasChanges={hasChanges}
        name="Tag"
        onDelete={tag ? () => requestDelete(tag) : undefined}
        onSave={save}
      />
    </>
  );
}
