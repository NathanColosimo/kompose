import type { Task } from "@kompose/api/routers/task/contract";
import { changesForDay } from "@kompose/api/routers/task/presentation";
import type { getTagTaskSections } from "@kompose/state/hooks/use-tag-task-sections";
import { useTaskMutations } from "@kompose/state/hooks/use-tasks";
import { getSystemTimeZone } from "@kompose/state/temporal-utils";
import React from "react";
import type { SwipeableMethods } from "react-native-gesture-handler/ReanimatedSwipeable";
import Animated from "react-native-reanimated";
import type { Temporal } from "temporal-polyfill";
import { useAskDeleteTask } from "@/lib/scope-alert";
import type { TaskRowActions } from "./task-row";
import { ROW_LEAVES, ROW_MOVES, TaskRow } from "./task-row";
import { TaskSectionHeading } from "./task-section-heading";

interface TaskSection {
  data: Task[];
  /** The day the section is for. */
  day?: Temporal.PlainDate;
  title: string;
  tone?: "done" | "overdue";
}

export type TaskListItem =
  | {
      count: number;
      title: string;
      tone?: TaskSection["tone"];
      type: "header";
    }
  | {
      isDayListed?: boolean;
      isUnderDone?: boolean;
      type: "task";
      task: Task;
    };

export function buildSectionItems(sections: TaskSection[]): TaskListItem[] {
  const items: TaskListItem[] = [];
  for (const section of sections) {
    if (section.data.length === 0) {
      continue;
    }
    items.push({
      count: section.data.length,
      title: section.title,
      tone: section.tone,
      type: "header",
    });
    for (const task of section.data) {
      items.push({
        isDayListed: section.day && task.startDate?.equals(section.day),
        isUnderDone: section.tone === "done",
        task,
        type: "task",
      });
    }
  }
  return items;
}

export function tagListItems(tagged: ReturnType<typeof getTagTaskSections>) {
  return buildSectionItems([
    { data: tagged.overdueTasks, title: "Overdue", tone: "overdue" },
    { data: tagged.todoTasks, title: "To do" },
    { data: tagged.doneTasks, title: "Done", tone: "done" },
  ]);
}

export function useRowButtons() {
  const rowShowingButtons = React.useRef<SwipeableMethods | null>(null);
  function showRowButtons(row: SwipeableMethods) {
    if (rowShowingButtons.current !== row) {
      rowShowingButtons.current?.close();
    }
    rowShowingButtons.current = row;
  }

  function closeRowButtons() {
    rowShowingButtons.current?.close();
  }

  return { closeRowButtons, showRowButtons };
}

export function useTaskListActions() {
  const timeZone = getSystemTimeZone();
  const { deleteTask, updateTask, updateTaskOrAsk } = useTaskMutations();
  // A mutation is a new object on every render; its `mutate` is not, and
  // every row is drawn again when what it calls changes.
  const { mutate: update } = updateTask;
  const { mutate: remove } = deleteTask;

  const askDeleteTask = useAskDeleteTask();
  function onDelete(task: Task) {
    askDeleteTask(task, (scope) => remove({ id: task.id, scope }));
  }

  // Outside `actions`: a callback that reaches into `actions` (as `onSchedule`
  // would) has the compiler build it again on every render, and every row too.
  function moveTo(
    task: Task,
    startDate: Temporal.PlainDate | null,
    // A parent's new day can leave subtasks outside it, which asks first.
    send = updateTaskOrAsk
  ) {
    send({
      id: task.id,
      scope: "this",
      task: changesForDay(task, startDate, timeZone),
    });
  }

  return { moveTo, onDelete, remove, update };
}

export interface TaskRowsProps {
  actions: TaskRowActions;
  completing: ReadonlySet<string>;
  hiddenTagId: string | null;
  items: TaskListItem[];
  /** How many of `items` to draw. */
  limit: number;
  onShowButtons: (row: SwipeableMethods) => void;
  search: string;
  selected: ReadonlySet<string> | null;
  today: Temporal.PlainDate;
}

/** Keep a task's key when it moves between sections, for example on a tick. */
export function TaskRows({
  actions,
  animates,
  completing,
  hasButtons,
  hiddenTagId,
  items,
  limit,
  onShowButtons,
  search,
  selected,
  today,
  Wrapper,
}: TaskRowsProps & {
  animates: boolean;
  hasButtons: boolean;
  Wrapper?: React.ComponentType<{ children: React.ReactNode; task: Task }>;
}) {
  const moves = animates ? ROW_MOVES : undefined;
  const leaves = animates ? ROW_LEAVES : undefined;
  const row = ({
    isDayListed,
    isUnderDone,
    task,
  }: Extract<TaskListItem, { type: "task" }>) => (
    <TaskRow
      actions={actions}
      completing={completing.has(task.id)}
      hasButtons={hasButtons}
      hiddenTagId={hiddenTagId}
      isDayListed={isDayListed}
      isUnderDone={isUnderDone}
      onShowButtons={onShowButtons}
      search={search}
      selected={selected ? selected.has(task.id) : null}
      task={task}
      today={today}
    />
  );
  return (
    <>
      {items.slice(0, limit).map((item) =>
        item.type === "header" ? (
          <TaskSectionHeading
            count={item.count}
            exiting={leaves}
            key={`header-${item.title}`}
            layout={moves}
            title={item.title}
            tone={item.tone}
          />
        ) : (
          <Animated.View exiting={leaves} key={item.task.id} layout={moves}>
            {Wrapper ? (
              <Wrapper task={item.task}>{row(item)}</Wrapper>
            ) : (
              row(item)
            )}
          </Animated.View>
        )
      )}
    </>
  );
}
