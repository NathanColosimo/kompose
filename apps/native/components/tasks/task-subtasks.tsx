import type { TaskSelectDecoded } from "@kompose/api/routers/task/contract";
import { moveSubtaskInsideParent } from "@kompose/api/routers/task/subtasks";
import {
  useTaskMutations,
  useTasksQuery,
} from "@kompose/state/hooks/use-tasks";
import {
  subtasksOf,
  subtaskTotals,
  subtaskWhen,
} from "@kompose/state/subtasks";
import { getSystemTimeZone } from "@kompose/state/temporal-utils";
import type { Href } from "expo-router";
import { Link } from "expo-router";
import { ChevronRight, CornerDownRight, Menu, Plus } from "lucide-react-native";
import { Pressable, View } from "react-native";
import { GestureDetector } from "react-native-gesture-handler";
import Animated from "react-native-reanimated";
import type { Temporal } from "temporal-polyfill";
import { FormItem, FormSection, useFormScroll } from "@/components/form/form";
import { inDragOrder, movedTo } from "@/components/reorder/row-slots";
import { RowCopy, useRowDrag } from "@/components/reorder/use-row-drag";
import { ROW_MOVES } from "@/components/tasks/task-row";
import { Checkbox } from "@/components/ui/checkbox";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { impactHaptic } from "@/lib/haptics";
import { endPagePress, prefetchPage } from "@/lib/page-prefetch";
import { cn } from "@/lib/utils";

/** As a checklist item's: smaller than the task's own, which is 26pt. */
const CIRCLE = 22;
/** How wide the handle at a row's trailing edge is to a finger, as the checklist's. */
const HANDLE = 44;
const HELD_ROW = { opacity: 0 };

/** A row that opens a page, built ahead from the press. */
function PageLink({
  children,
  hint,
  href,
}: {
  children: React.ReactNode;
  hint: string;
  href: Href;
}) {
  return (
    <Link asChild href={href} push>
      <Pressable
        accessibilityHint={hint}
        accessibilityRole="button"
        className="min-h-[44px] flex-1 flex-row items-center gap-2 py-[11px] pr-3 active:opacity-60"
        onPressIn={() => prefetchPage(href)}
        onPressOut={endPagePress}
      >
        {children}
      </Pressable>
    </Link>
  );
}

function SubtaskRow({
  onDone,
  task,
  today,
}: {
  onDone: (done: boolean) => void;
  task: TaskSelectDecoded;
  today: Temporal.PlainDate;
}) {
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
      <PageLink hint="Opens the subtask" href={`/task/${task.id}`}>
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
      </PageLink>
      {/* The card's gesture picks the row up from here. */}
      <View
        accessibilityLabel={`Reorder ${title}`}
        accessible
        className="items-center justify-center self-stretch"
        style={{ width: HANDLE }}
      >
        <Icon as={Menu} className="text-muted-foreground/60" size={18} />
      </View>
    </FormItem>
  );
}

/**
 * A task's subtasks on its page: tick one, open its own page, drag it to
 * another place by its handle, or add one on a new task's page with every
 * field. Each is an ordinary task, saved at once, so none of this waits
 * for ✓.
 */
export function TaskSubtasks({
  parent,
  today,
}: {
  parent: TaskSelectDecoded;
  today: Temporal.PlainDate;
}) {
  const tasksQuery = useTasksQuery();
  const { reorderSubtasks, updateTask } = useTaskMutations();
  const subtasks = subtasksOf(tasksQuery.data ?? [], parent.id);
  const done = subtasks.filter((task) => task.status === "done").length;
  const { containerRef, copy, gesture, heldId, onRowLayout, order } =
    useRowDrag({
      enabled: subtasks.length > 1,
      grip: HANDLE,
      onMove: ({ from, to }) =>
        reorderSubtasks.mutate({
          parentTaskId: parent.id,
          subtaskIds: movedTo(subtasks, from, to).map(({ id }) => id),
        }),
      run: subtasks.map(({ id }) => id),
      scroll: useFormScroll(),
    });
  const drawn = order ? inDragOrder(subtasks, order, ({ id }) => id) : subtasks;
  const held = subtasks.find((task) => task.id === heldId);
  // Today, or the nearest day inside the parent's dates. A subtask can't
  // repeat, so "daily" stays in its title.
  const addHref: Href = {
    params: {
      parentId: parent.id,
      startDate: moveSubtaskInsideParent(
        { dueDate: null, startDate: today },
        parent
      ).startDate?.toString(),
      without: "repeat",
    },
    pathname: "/task/new",
  };

  function row(subtask: TaskSelectDecoded) {
    return (
      <SubtaskRow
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
    );
  }

  return (
    <FormSection
      footer={subtasks.length > 0 ? subtaskTotals(parent, subtasks) : undefined}
      // No heading over "Add subtask" alone, as the checklist has none.
      title={
        subtasks.length > 0
          ? `Subtasks · ${done}/${subtasks.length}`
          : undefined
      }
    >
      <GestureDetector gesture={gesture}>
        <Animated.View ref={containerRef}>
          {drawn.map((subtask) => (
            <Animated.View
              key={subtask.id}
              layout={order ? ROW_MOVES : undefined}
              onLayout={(event) => onRowLayout(subtask.id, event)}
              style={subtask.id === heldId ? HELD_ROW : undefined}
            >
              {row(subtask)}
            </Animated.View>
          ))}
          {held ? (
            <RowCopy className="bg-card" copy={copy}>
              {row(held)}
            </RowCopy>
          ) : null}
        </Animated.View>
      </GestureDetector>
      <FormItem className="flex-row items-center gap-3 pl-4">
        <View
          className="items-center justify-center"
          style={{ height: 44, width: CIRCLE }}
        >
          <Icon as={Plus} className="text-muted-foreground" size={18} />
        </View>
        <PageLink hint="Opens a new subtask" href={addHref}>
          <Text className="text-muted-foreground flex-1 text-[17px]">
            Add subtask
          </Text>
        </PageLink>
      </FormItem>
    </FormSection>
  );
}

/** "In English project 4 ›", over a subtask's dates: opens the parent. */
export function SubtaskParentRow({ parent }: { parent: TaskSelectDecoded }) {
  return (
    <FormItem className="pl-4">
      <PageLink hint="Opens the parent task" href={`/task/${parent.id}`}>
        <Icon
          as={CornerDownRight}
          className="text-muted-foreground"
          size={16}
        />
        <Text className="flex-1 text-[17px]" numberOfLines={1}>
          {`In ${parent.title || "(No title)"}`}
        </Text>
        <Icon
          as={ChevronRight}
          className="text-muted-foreground/60"
          size={16}
        />
      </PageLink>
    </FormItem>
  );
}
