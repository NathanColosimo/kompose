import type { TaskSelectDecoded } from "@kompose/api/routers/task/contract";
import { UNSAVED_USER_ID, useTasks } from "@kompose/state/hooks/use-tasks";
import {
  newSubtaskStartDate,
  subtasksOf,
  subtaskTotals,
  subtaskWhen,
} from "@kompose/state/subtasks";
import { getSystemTimeZone } from "@kompose/state/temporal-utils";
import type { Href } from "expo-router";
import { Link, router, useNavigation } from "expo-router";
import { ChevronRight, CornerDownRight, Menu, Plus } from "lucide-react-native";
import { Pressable, View } from "react-native";
import { GestureDetector } from "react-native-gesture-handler";
import Animated from "react-native-reanimated";
import type { Temporal } from "temporal-polyfill";
import { FormItem, FormSection, useFormScroll } from "@/components/form/form";
import { askDiscard } from "@/components/form/leave-guard";
import { inDragOrder, movedTo } from "@/components/reorder/row-slots";
import { RowCopy, useRowDrag } from "@/components/reorder/use-row-drag";
import { ROW_MOVES } from "@/components/tasks/task-row";
import { Checkbox } from "@/components/ui/checkbox";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { impactHaptic } from "@/lib/haptics";
import { useIsInInspector } from "@/lib/layout";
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
  disabled = false,
  hint,
  href,
}: {
  children: React.ReactNode;
  disabled?: boolean;
  hint: string;
  href: Href;
}) {
  return (
    <Link asChild href={href} push>
      <Pressable
        accessibilityHint={hint}
        accessibilityRole="button"
        className="min-h-[44px] flex-1 flex-row items-center gap-2 py-[11px] pr-3 active:opacity-60"
        disabled={disabled}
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
  // Until the server has made it, it has no ID a tick or its page could use.
  const unsaved = task.userId === UNSAVED_USER_ID;
  return (
    <FormItem className="flex-row items-center gap-3 pl-4">
      <Checkbox
        accessibilityLabel={`Done: ${title}`}
        checked={isDone}
        disabled={unsaved}
        // With the row's height, a 44pt target around the 22pt circle.
        hitSlop={{ bottom: 11, left: 16, right: 6, top: 11 }}
        onCheckedChange={(done) => {
          impactHaptic("Light");
          onDone(done);
        }}
        size={CIRCLE}
      />
      {/* `over` stacks it over the parent's page in the iPad's inspector
          (`opensOver`), so Back and the parent's row return to the parent. */}
      <PageLink
        disabled={unsaved}
        hint="Opens the subtask"
        href={`/task/${task.id}?over=${task.parentTaskId}`}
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
  const { reorderSubtasks, tasksQuery, updateTask } = useTasks();
  const subtasks = subtasksOf(tasksQuery.data ?? [], parent.id);
  const done = subtasks.filter((task) => task.status === "done").length;
  // Until a new subtask has its ID from the server, an order with it in
  // would name a task the server doesn't know.
  const adding = subtasks.some((task) => task.userId === UNSAVED_USER_ID);
  const { containerRef, copy, gesture, heldId, onRowLayout, order } =
    useRowDrag({
      enabled: subtasks.length > 1 && !adding,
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
  const addHref: Href = {
    params: {
      over: parent.id,
      parentId: parent.id,
      startDate: newSubtaskStartDate(parent, today)?.toString(),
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
