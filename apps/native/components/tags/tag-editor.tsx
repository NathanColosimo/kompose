import type { TagSelect } from "@kompose/api/routers/tag/contract";
import { hasFailedToLoad } from "@kompose/state/failed-queries";
import { useTagTaskSectionsFromTasks } from "@kompose/state/hooks/use-tag-task-sections";
import { useTags } from "@kompose/state/hooks/use-tags";
import { useTasksQuery } from "@kompose/state/hooks/use-tasks";
import { useRouter } from "expo-router";
import ChevronRight from "lucide-react-native/icons/chevron-right";
import { Alert, Pressable, View } from "react-native";
import {
  EditorBar,
  FormItem,
  FormRow,
  FormScroll,
  FormSection,
  FormTextArea,
  MAX_TITLE_TEXT_SCALE,
} from "@/components/form/form";
import { useLeaveGuard } from "@/components/form/leave-guard";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { useKeptState } from "@/hooks/use-kept-state";
import { endPagePress, prefetchPage } from "@/lib/page-prefetch";
import { TagColorPicker } from "./tag-color-picker";
import { TagGlyph } from "./tag-glyph";
import { TagIconPicker } from "./tag-icon-picker";

type TagDraft = Pick<TagSelect, "color" | "icon" | "name">;

function TagTasksRow({ tagId }: { tagId: string }) {
  const router = useRouter();
  const tasksQuery = useTasksQuery();
  const { overdueTasks, todoTasks } = useTagTaskSectionsFromTasks(
    tagId,
    tasksQuery.data
  );
  const toDo = overdueTasks.length + todoTasks.length;
  const hasFailed = hasFailedToLoad(tasksQuery);
  const none = hasFailed ? "Not loaded" : "None to do";
  const count = toDo === 0 ? none : `${toDo} to do`;
  const overdue =
    overdueTasks.length > 0 ? `${overdueTasks.length} overdue` : null;
  return (
    <FormSection>
      <Pressable
        accessibilityHint="Shows the tag's tasks"
        accessibilityLabel={["Tasks", count, overdue]
          .filter(Boolean)
          .join(", ")}
        accessibilityRole="button"
        className="active:bg-muted/50"
        onPress={() => router.push(`/tag/${tagId}/tasks`)}
        onPressIn={() => prefetchPage(`/tag/${tagId}/tasks`)}
        onPressOut={endPagePress}
      >
        <FormRow
          label="Tasks"
          trailing={
            <>
              <Text className="text-muted-foreground shrink text-[15px]">
                {count}
                {overdue ? ", " : null}
                {overdue ? (
                  <Text className="text-destructive text-[15px]">
                    {overdue}
                  </Text>
                ) : null}
              </Text>
              <Icon
                as={ChevronRight}
                className="text-muted-foreground/60 ml-1"
                size={20}
              />
            </>
          }
        />
      </Pressable>
    </FormSection>
  );
}

export function TagEditor({ tag }: { tag: TagSelect | null }) {
  const { createTag, deleteTag, updateTag } = useTags();

  const [draft, setDraft] = useKeptState<TagDraft>(
    "draft",
    tag ?? { color: null, icon: "Tag", name: "" }
  );
  const name = draft.name.trim();
  const hasChanges = tag
    ? name !== tag.name || draft.icon !== tag.icon || draft.color !== tag.color
    : name !== "" || draft.icon !== "Tag" || draft.color !== null;
  const canSave = name !== "" && hasChanges;
  const leave = useLeaveGuard(hasChanges);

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
            <TagGlyph size={24} tag={draft} />
            <View className="flex-1">
              <FormTextArea
                accessibilityLabel="Name"
                // A name of the user's own, which nothing should correct.
                // Without suggestions the keyboard has no strip over it.
                autoCorrect={false}
                className="font-sans-medium text-[26px]"
                focusOnOpen={!tag}
                maxFontSizeMultiplier={MAX_TITLE_TEXT_SCALE}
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
        {tag ? <TagTasksRow tagId={tag.id} /> : null}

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
