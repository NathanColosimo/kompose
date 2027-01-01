import { useDraggable } from "@dnd-kit/core";
import { mirroredBlock } from "@kompose/api/routers/task/blocks";
import type { Task, TaskBlock } from "@kompose/api/routers/task/contract";
import {
  nowZonedDateTimeAtom,
  todayPlainDateAtom,
} from "@kompose/state/atoms/current-date";
import { subtaskFactsAtomFamily } from "@kompose/state/atoms/tasks";
import {
  useTaskBlocks,
  useTaskMutations,
} from "@kompose/state/hooks/use-tasks";
import { blockState } from "@kompose/state/task-blocks";
import { taskRowDuration } from "@kompose/state/task-row";
import { formatPlan } from "@kompose/state/temporal-utils";
import { useAtomValue } from "jotai";
import { Repeat } from "lucide-react";
import type { ContextType, MouseEvent, RefObject } from "react";
import { memo, useContext, useId, useRef } from "react";
import { Temporal } from "temporal-polyfill";
import { ownPresses } from "@/components/calendar/dnd/helpers";
import type { DragData } from "@/components/calendar/dnd/types";
import { GridEditContext } from "@/components/calendar/time-grid/grid-edit";
import { formatPlainDate } from "@/lib/temporal-utils";
import { cn } from "@/lib/utils";
import { TagGlyph } from "../tags/tag-glyph";
import { TaskActionMenu } from "../task-form/task-action-menu";
import { DueFact, FactsLine, StepsFact } from "../task-form/task-facts";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import { PopoverTrigger } from "../ui/popover";

/**
 * Keeps a row where it is until the pointer or focus is outside its list, so
 * that no other row moves under them.
 */
function pinUntilOutside(
  pinRow: ContextType<typeof GridEditContext>,
  control: HTMLElement
) {
  const unpinRow = pinRow?.();
  const list = control.closest("[data-slot=sidebar-group-content]");
  const pinned = new AbortController();
  const unpinOutside = ({ target }: Event) => {
    if (!(target instanceof Node && list?.contains(target))) {
      pinned.abort();
      unpinRow?.();
    }
  };
  document.addEventListener("pointerover", unpinOutside, {
    signal: pinned.signal,
  });
  document.addEventListener("focusin", unpinOutside, {
    signal: pinned.signal,
  });
}

interface TaskItemProps {
  /** A tag not to show, because the list is already that tag's. */
  hiddenTagId?: string;
  /** The list says the day it's planned for. */
  isDayListed?: boolean;
  /** Under "Done", where a planned day would read as the day it was finished. */
  isUnderDone?: boolean;
  task: Task;
}

export const TaskItem = memo(function TaskItemInner({
  hiddenTagId,
  isDayListed = false,
  isUnderDone = false,
  task,
}: TaskItemProps) {
  // A task with blocks is moved by them, on the calendar.
  const canDrag = task.blocks.length === 0;
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    data: {
      block: null,
      itemId: task.id,
      minutes: task.durationMinutes,
      task,
      type: "task",
    } satisfies DragData,
    disabled: !canDrag,
    id: `task-${task.id}`,
  });

  const { updateTaskOrAsk } = useTaskMutations();
  const editorButtonRef = useRef<HTMLButtonElement>(null);
  const pinRow = useContext(GridEditContext);

  function handleStatusToggle({ currentTarget }: MouseEvent<HTMLElement>) {
    pinUntilOutside(pinRow, currentTarget);
    const newStatus = task.status === "done" ? "todo" : "done";
    updateTaskOrAsk({
      id: task.id,
      scope: "this",
      task: { status: newStatus },
    });
  }

  const isDone = task.status === "done";
  const factsId = useId();
  // Keep below the hooks: React Compiler can't cache this array across one, and
  // a new array redraws the whole row and its closed menus during a drag.
  const tags = task.tags.filter((tag) => tag.id !== hiddenTagId);

  // The row drags (pointer only). Its checkbox, the button that opens the
  // editor and "Worked today?" sit side by side, so no control holds another.
  // The button's ::after stretches over the row, so a click anywhere opens it,
  // and the button reaches the row's right edge, where the editor opens.
  return (
    <TaskActionMenu
      editorButtonRef={editorButtonRef}
      surface="sidebar"
      task={task}
    >
      <div
        className={cn(
          "group/task relative flex cursor-grab items-start gap-2.5 rounded-md py-2 pl-2 transition-colors",
          "hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
          isDragging ? "opacity-0" : ""
        )}
        ref={setNodeRef}
        {...ownPresses(listeners)}
      >
        <Checkbox
          aria-label={`Done: ${task.title}`}
          checked={isDone}
          className="border-muted-foreground group-hover/task:border-foreground z-10 mt-0.5 size-4 shrink-0 cursor-pointer rounded-full transition-colors"
          id={`sidebar-task-${task.id}`}
          onClick={handleStatusToggle}
        />

        <div className="min-w-0 flex-1">
          <PopoverTrigger asChild>
            <button
              // With dnd-kit's drag instructions (set on DndContext).
              aria-describedby={`${factsId} ${canDrag ? attributes["aria-describedby"] : ""}`}
              className={cn(
                "focus-visible:after:ring-ring/60 block w-full pr-2 text-left text-sm leading-5 wrap-anywhere after:absolute after:inset-0 after:rounded-md focus-visible:outline-none focus-visible:after:ring-2",
                canDrag ? "cursor-grab" : "cursor-pointer",
                isDone && "text-muted-foreground line-through"
              )}
              ref={editorButtonRef}
              // The row shows tags as icons; this names them under the pointer.
              title={tags.map(({ name }) => name).join(", ")}
              type="button"
            >
              {task.title}
            </button>
          </PopoverTrigger>
          <div
            className="text-muted-foreground flex items-center gap-2 pr-1"
            id={factsId}
          >
            <TaskFacts
              editorButtonRef={editorButtonRef}
              isDayListed={isDayListed}
              isUnderDone={isUnderDone}
              tags={tags}
              task={task}
            />
          </div>
        </div>
      </div>
    </TaskActionMenu>
  );
});

/** Its own component, so the clock redraws this and not the whole row. */
function TaskFacts({
  editorButtonRef,
  isDayListed,
  isUnderDone,
  tags,
  task,
}: {
  editorButtonRef: RefObject<HTMLButtonElement | null>;
  isDayListed: boolean;
  isUnderDone: boolean;
  tags: Task["tags"];
  task: Task;
}) {
  const now = useAtomValue(nowZonedDateTimeAtom);
  const subtaskFacts = useAtomValue(subtaskFactsAtomFamily(task.id));
  // Not now.toPlainDate(): a new object each minute would format every label again.
  const today = useAtomValue(todayPlainDateAtom);
  const { dueDate, startDate, startTime } = task;
  const block = task.status === "done" ? undefined : mirroredBlock(task.blocks);
  const isAsking = block && blockState(block, now) === "unmarked";

  const plan =
    startDate &&
    !isUnderDone &&
    formatPlan({ dueDate, startDate, startTime }, today, isDayListed);
  const duration = isAsking ? null : taskRowDuration(task);

  return (
    <>
      {isAsking ? (
        <WorkedQuestion
          block={block}
          editorButtonRef={editorButtonRef}
          taskId={task.id}
          today={today}
        />
      ) : null}
      <FactsLine>
        {plan && !isAsking ? (
          <span
            className={cn(
              task.status !== "done" &&
                Temporal.PlainDate.compare(startDate, today) < 0 &&
                "text-destructive"
            )}
          >
            {plan}
          </span>
        ) : null}
        <DueFact task={task} />
        {duration ? <span>{duration}</span> : null}
        <StepsFact task={task} />
        {task.seriesMasterId ? (
          <span>
            <Repeat aria-hidden className="size-3" />
            <span className="sr-only">Repeats</span>
          </span>
        ) : null}
        {tags.map((tag) => (
          <span className="[&+&]:-ml-1" key={tag.id}>
            <TagGlyph className="size-3.5" tag={tag} />
            <span className="sr-only">{tag.name}</span>
          </span>
        ))}
        {subtaskFacts?.parentTitle === undefined ? null : (
          <span className="min-w-24 flex-1 truncate">
            in {subtaskFacts.parentTitle || "(No title)"}
          </span>
        )}
      </FactsLine>
    </>
  );
}

function WorkedQuestion({
  block,
  editorButtonRef,
  taskId,
  today,
}: {
  block: TaskBlock;
  editorButtonRef: RefObject<HTMLButtonElement | null>;
  taskId: string;
  today: Temporal.PlainDate;
}) {
  const pinRow = useContext(GridEditContext);
  const { updateBlock } = useTaskBlocks();
  return (
    <Button
      className="text-foreground border-foreground/20 dark:border-foreground/30 relative z-10 px-1 text-xs pointer-coarse:after:absolute pointer-coarse:after:-inset-2"
      onClick={({ currentTarget }) => {
        // The task's next block can be on another day, which takes its row
        // elsewhere.
        pinUntilOutside(pinRow, currentTarget);
        // The button goes with the question.
        editorButtonRef.current?.focus({ preventScroll: true });
        updateBlock.mutate({
          block: { done: true },
          blockId: block.id,
          taskId,
        });
      }}
      size="xs"
      type="button"
      variant="outline"
    >
      Worked{" "}
      {block.startDate.equals(today)
        ? "today"
        : formatPlainDate(block.startDate, { day: "numeric", month: "short" })}
      ?
    </Button>
  );
}
