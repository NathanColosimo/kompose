import type { TaskSelectDecoded } from "@kompose/api/routers/task/contract";
import { oneLine } from "@kompose/state/checklist";
import { useTasks } from "@kompose/state/hooks/use-tasks";
import { subtasksOf } from "@kompose/state/subtasks";
import { getSystemTimeZone } from "@kompose/state/temporal-utils";
import { Link, router, useNavigation } from "expo-router";
import { ChevronRight, CornerDownRight, Plus } from "lucide-react-native";
import React from "react";
import { Keyboard, Pressable, View } from "react-native";
import type { Temporal } from "temporal-polyfill";
import { FormItem, FormSection, FormTextArea } from "@/components/form/form";
import { askDiscard } from "@/components/form/leave-guard";
import { subtaskWhen } from "@/components/tasks/subtasks";
import { Checkbox } from "@/components/ui/checkbox";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { impactHaptic } from "@/lib/haptics";
import { useIsInInspector } from "@/lib/layout";
import { endPagePress, prefetchPage } from "@/lib/page-prefetch";
import { cn } from "@/lib/utils";

/** As a checklist item's: smaller than the task's own, which is 26pt. */
const CIRCLE = 22;

function SubtaskRow({
  onDone,
  task,
  today,
}: {
  onDone: (done: boolean) => void;
  task: TaskSelectDecoded;
  today: Temporal.PlainDate;
}) {
  // `over` stacks it over the parent's page in the iPad's inspector
  // (`opensOver`), so Back and the parent's row return to the parent.
  const href = `/task/${task.id}?over=${task.parentTaskId}` as const;
  const isDone = task.status === "done";
  const title = task.title || "(No title)";
  const when = subtaskWhen(task, today, getSystemTimeZone());
  return (
    <FormItem className="flex-row items-center gap-3 pl-4">
      <Checkbox
        accessibilityLabel={`Done: ${title}`}
        checked={isDone}
        // With the row's height, a 44pt target around the 22pt circle.
        hitSlop={{ bottom: 11, left: 16, right: 6, top: 11 }}
        onCheckedChange={(done) => {
          impactHaptic("Light");
          onDone(done);
        }}
        size={CIRCLE}
      />
      <Link asChild href={href} push>
        <Pressable
          accessibilityHint="Opens the subtask"
          accessibilityRole="button"
          className="min-h-[44px] flex-1 flex-row items-center gap-2 py-[11px] pr-3 active:opacity-60"
          onPressIn={() => prefetchPage(href)}
          onPressOut={endPagePress}
        >
          <Text
            className={cn(
              "flex-1 text-[17px]",
              isDone && "text-muted-foreground line-through"
            )}
            numberOfLines={2}
          >
            {title}
          </Text>
          {when ? (
            <Text className="text-muted-foreground text-[13px]">{when}</Text>
          ) : null}
          <Icon
            as={ChevronRight}
            className="text-muted-foreground/60"
            size={16}
          />
        </Pressable>
      </Link>
    </FormItem>
  );
}

/**
 * A task's subtasks on its page: tick one, open its own page, or type a
 * title and press return to add one. Each is an ordinary task, saved at
 * once, so none of this waits for ✓.
 */
export function TaskSubtasks({
  parent,
  today,
}: {
  parent: TaskSelectDecoded;
  today: Temporal.PlainDate;
}) {
  const { createTask, tasksQuery, updateTask } = useTasks();
  const [adding, setAdding] = React.useState("");
  const subtasks = subtasksOf(tasksQuery.data ?? [], parent.id);
  const done = subtasks.filter((task) => task.status === "done").length;

  return (
    <FormSection
      // No heading over "Add subtask" alone, as the checklist has none.
      title={
        subtasks.length > 0
          ? `Subtasks · ${done}/${subtasks.length}`
          : undefined
      }
    >
      {subtasks.map((subtask) => (
        <SubtaskRow
          key={subtask.id}
          onDone={(isDone) =>
            updateTask.mutate({
              id: subtask.id,
              scope: "this",
              task: { status: isDone ? "done" : "todo" },
            })
          }
          task={subtask}
          today={today}
        />
      ))}
      <FormItem className="flex-row items-start gap-3 px-4" revealWhenFocused>
        <View
          className="items-center justify-center pt-2"
          style={{ height: 44, width: CIRCLE }}
        >
          <Icon as={Plus} className="text-muted-foreground" size={18} />
        </View>
        <View className="flex-1 py-[11px]">
          <FormTextArea
            accessibilityLabel="Add subtask"
            className="font-sans text-[17px]"
            onChangeText={(text) => setAdding(oneLine(text))}
            // Only return adds one: each is a task saved at once, so leaving
            // the field doesn't make one by accident.
            onSubmitEditing={() => {
              const title = adding.trim();
              if (!title) {
                Keyboard.dismiss();
                return;
              }
              setAdding("");
              createTask.mutate({ parentTaskId: parent.id, title });
            }}
            placeholder="Add subtask"
            returnKeyType="next"
            submitBehavior="submit"
            value={adding}
          />
        </View>
      </FormItem>
    </FormSection>
  );
}

/**
 * "In English project 4 ›", over a subtask's dates, which stay inside the
 * parent's: back to the parent's page when it opened this one, or to a new
 * page of it. Back asks before dropping unsaved changes, as the page's own
 * Back does on a phone; the inspector's guard asks there.
 */
export function SubtaskParentRow({
  hasChanges,
  parent,
}: {
  hasChanges: boolean;
  parent: TaskSelectDecoded;
}) {
  const navigation = useNavigation();
  const isInInspector = useIsInInspector();
  const title = parent.title || "(No title)";
  function open() {
    const state = navigation.getState();
    const below = state?.routes[state.index - 1];
    const belowId: unknown = below?.params && Reflect.get(below.params, "id");
    if (below?.name !== "task/[id]" || belowId !== parent.id) {
      router.push(`/task/${parent.id}`);
      return;
    }
    const back = () => navigation.goBack();
    if (hasChanges && !isInInspector) {
      askDiscard(back);
    } else {
      back();
    }
  }
  return (
    <FormItem>
      <Pressable
        accessibilityHint="Opens the parent task"
        accessibilityRole="link"
        className="min-h-[52px] flex-row items-center gap-2 py-2 pr-3 pl-4 active:opacity-60"
        onPress={open}
      >
        <Icon
          as={CornerDownRight}
          className="text-muted-foreground"
          size={16}
        />
        <Text className="flex-1 text-[17px]" numberOfLines={1}>
          {`In ${title}`}
        </Text>
        <Icon
          as={ChevronRight}
          className="text-muted-foreground/60"
          size={16}
        />
      </Pressable>
    </FormItem>
  );
}
