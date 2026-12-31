import type {
  BlockSlot,
  Task,
  TaskBlock,
} from "@kompose/api/routers/task/contract";
import {
  nowZonedDateTimeAtom,
  todayPlainDateAtom,
} from "@kompose/state/atoms/current-date";
import type { useAddTime } from "@kompose/state/hooks/use-tasks";
import { useTaskBlocks } from "@kompose/state/hooks/use-tasks";
import {
  blockState,
  blockStateLabel,
  blockTotalLabel,
  equalSplit,
  splitCounts,
  suggestedBlock,
} from "@kompose/state/task-blocks";
import {
  formatDayLabel,
  formatDuration,
  formatTimeRange,
} from "@kompose/state/temporal-utils";
import { useAtomValue } from "jotai";
import {
  CalendarClock,
  ChevronRight,
  CircleCheck,
  CircleDashed,
  Plus,
  Trash2,
} from "lucide-react";
import type { ReactNode } from "react";
import { useRef, useState } from "react";
import { Temporal } from "temporal-polyfill";
import {
  EDITOR_ASIDE,
  EditorFold,
  EditorLine,
  EditorValue,
} from "@/components/editor-line";
import { Button } from "@/components/ui/button";
import { DatePicker } from "@/components/ui/date-picker";
import { DurationPicker } from "@/components/ui/duration-picker";
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Separator } from "@/components/ui/separator";
import { TimePicker } from "@/components/ui/time-picker";
import { cn } from "@/lib/utils";
import { useBlockFeedback } from "./use-block-feedback";

/**
 * When a task is: `when`, or what's left of its blocks under how much of them
 * is worked. Each change to a block acts on the task as saved. See
 * documents/task-blocks.md.
 */
export function TaskTime({
  adding,
  parent,
  task,
  when,
}: {
  adding: ReturnType<typeof useAddTime>;
  parent?: Task;
  /** With the time and repeat shown, saved or not. */
  task: Task;
  /** For a task that has no blocks. */
  when: ReactNode;
}) {
  const now = useAtomValue(nowZonedDateTimeAtom);
  const { blocks } = task;
  // A block marked as worked now stays where it is.
  const [folded] = useState(
    () => new Set(blocks.filter(({ done }) => done).map(({ id }) => id))
  );
  const [showsWorked, setShowsWorked] = useState(false);
  const foldedCount = blocks.filter(
    ({ done, id }) => done && folded.has(id)
  ).length;

  return (
    <section
      aria-label="Time"
      className={cn(
        "relative flex w-full flex-wrap",
        blocks.length > 0 && "pb-2"
      )}
      onClickCapture={useBlockFeedback(blocks)}
    >
      <EditorLine className="flex-1" icon={<CalendarClock />}>
        {blocks.length > 0 ? (
          <span className="min-h-7 content-center">
            {blockTotalLabel(task)}
          </span>
        ) : (
          when
        )}
        {foldedCount > 0 ? (
          <EditorFold
            isOpen={showsWorked}
            onToggle={() => setShowsWorked(!showsWorked)}
            what={`${foldedCount} worked`}
          />
        ) : null}
      </EditorLine>
      {blocks.length > 0 ? (
        <ul className="-mr-2 -ml-10 grid basis-[calc(100%+3rem)] grid-cols-[max-content_minmax(0,1fr)_auto_auto] gap-x-3">
          {blocks
            .filter(({ done, id }) => showsWorked || !(done && folded.has(id)))
            .map((block) => (
              <BlockRow
                block={block}
                key={block.id}
                now={now}
                taskId={task.id}
              />
            ))}
        </ul>
      ) : null}
      <AddTime adding={adding} parent={parent} task={task} />
    </section>
  );
}

/** "Today at 3:45 PM for 15m", each part to press. */
export function WhenPicker({
  canBeEmpty,
  durationMinutes,
  onChange,
  startDate,
  startTime,
}: {
  canBeEmpty?: boolean;
  durationMinutes: number;
  onChange: (changed: {
    durationMinutes?: number;
    startDate?: Temporal.PlainDate | null;
    startTime?: Temporal.PlainTime | null;
  }) => void;
  startDate: Temporal.PlainDate | null;
  startTime: Temporal.PlainTime | null;
}) {
  const today = useAtomValue(todayPlainDateAtom);
  return (
    <>
      <DatePicker
        noneLabel={canBeEmpty && startDate ? "Any day" : undefined}
        onChange={(day) =>
          onChange(
            day ? { startDate: day } : { startDate: null, startTime: null }
          )
        }
        value={startDate}
      >
        <EditorValue
          className={startDate ? undefined : "text-muted-foreground"}
        >
          {startDate ? formatDayLabel(startDate, today) : "Any day"}
        </EditorValue>
      </DatePicker>
      {startDate ? (
        <TimePicker
          noneLabel={canBeEmpty && startTime ? "Any time" : undefined}
          onChange={(time) =>
            onChange({ startTime: time ? Temporal.PlainTime.from(time) : null })
          }
          value={startTime?.toString({ smallestUnit: "minute" }) ?? ""}
        >
          <EditorValue
            className={startTime ? undefined : "text-muted-foreground"}
          >
            at{" "}
            {startTime?.toLocaleString(undefined, {
              hour: "numeric",
              minute: "2-digit",
            }) ?? "any time"}
          </EditorValue>
        </TimePicker>
      ) : null}
      <DurationPicker
        onChange={(minutes) => onChange({ durationMinutes: minutes })}
        value={durationMinutes}
      >
        <EditorValue>for {formatDuration(durationMinutes)}</EditorValue>
      </DurationPicker>
    </>
  );
}

/** The same for a block, which always has all three. */
function BlockWhen({
  block,
  onChange,
}: {
  block: BlockSlot;
  onChange: (block: BlockSlot) => void;
}) {
  return (
    <div className="flex flex-wrap items-center pl-1.5">
      <WhenPicker
        {...block}
        onChange={(changed) =>
          onChange({
            durationMinutes: changed.durationMinutes ?? block.durationMinutes,
            startDate: changed.startDate ?? block.startDate,
            startTime: changed.startTime ?? block.startTime,
          })
        }
      />
    </div>
  );
}

/** "Add time": under the blocks, or at the end of the line that says when. */
function AddTime({
  adding,
  parent,
  task,
}: {
  adding: ReturnType<typeof useAddTime>;
  parent?: Task;
  task: Task;
}) {
  const now = useAtomValue(nowZonedDateTimeAtom);
  const { splitTask } = useTaskBlocks();
  const { block } = adding;
  const { blocks, durationMinutes, startDate, startTime } = task;
  if (task.recurrence || task.seriesMasterId) {
    return null;
  }
  const slot = startDate &&
    startTime && { durationMinutes, startDate, startTime };
  const last = blocks.at(-1) ?? slot;
  const nextHour = now.round({ roundingMode: "ceil", smallestUnit: "hour" });
  // Each goes on the day after the last, and the first on the task's own day.
  const next = last
    ? suggestedBlock(last, now.toPlainDate(), parent)
    : suggestedBlock(
        {
          durationMinutes,
          startDate: startDate ?? nextHour.toPlainDate(),
          startTime: nextHour.toPlainTime(),
        },
        nextHour.toPlainDate(),
        parent,
        0
      );
  // What's split: the time it has, or the first one it's given here.
  const whole = slot ?? block ?? next;
  const splits = blocks.length > 0 ? [] : splitCounts(whole, parent);
  // One side has the room for it: it, its gaps and the editor's 400 px.
  const isBeside = window.innerWidth >= 1104;

  return (
    <EditorLine
      className={cn(blocks.length === 0 && "static w-auto")}
      icon={blocks.length > 0 && <Plus />}
    >
      <Popover
        modal
        onOpenChange={(open) => adding.setBlock(open ? next : null)}
        open={block !== null}
      >
        <PopoverAnchor className="pointer-events-none absolute inset-0" />
        <PopoverTrigger asChild>
          <EditorValue
            className={
              blocks.length > 0 ? "text-muted-foreground" : EDITOR_ASIDE
            }
          >
            Add time
          </EditorValue>
        </PopoverTrigger>
        {block ? (
          <PopoverContent
            className="w-80 p-4 text-sm"
            collisionPadding={8}
            side={isBeside ? "right" : "bottom"}
            sideOffset={isBeside ? 24 : 4}
          >
            <BlockWhen block={block} onChange={adding.setBlock} />
            {adding.error ? (
              <p className="text-destructive text-xs" role="alert">
                {adding.error}
              </p>
            ) : null}
            {splits.length > 0 ? (
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="text-muted-foreground w-full">
                  Or split the {formatDuration(whole.durationMinutes)}, one
                  block a day
                </span>
                {splits.map((count) => {
                  const parts = equalSplit(whole, count);
                  // The first takes the minutes left over.
                  const [first, ...rest] = new Set(
                    parts.map((part) => formatDuration(part.durationMinutes))
                  );
                  return (
                    <Button
                      className="tabular-nums"
                      key={count}
                      onClick={() => {
                        adding.setBlock(null);
                        splitTask.mutate({ blocks: parts, taskId: task.id });
                      }}
                      type="button"
                      variant="outline"
                    >
                      {count} × {[...rest, first].join("–")}
                    </Button>
                  );
                })}
              </div>
            ) : null}
            <div className="flex justify-end gap-2">
              <Button
                onClick={() => adding.setBlock(null)}
                type="button"
                variant="ghost"
              >
                Cancel
              </Button>
              <Button
                disabled={adding.error !== null}
                onClick={adding.submit}
                type="button"
              >
                Add time
              </Button>
            </div>
          </PopoverContent>
        ) : null}
      </Popover>
    </EditorLine>
  );
}

function BlockRow({
  block,
  now,
  taskId,
}: {
  block: TaskBlock;
  now: Temporal.ZonedDateTime;
  taskId: string;
}) {
  const { deleteBlock, updateBlock } = useTaskBlocks();
  const [open, setOpen] = useState(false);
  const rowRef = useRef<HTMLButtonElement>(null);
  const state = blockState(block, now);
  const { startDate, startTime, durationMinutes, done } = block;
  const start = startDate.toZonedDateTime({
    plainTime: startTime,
    timeZone: now.timeZoneId,
  });
  const end = start.add({ minutes: durationMinutes });
  const toggleWorked = () => {
    setOpen(false);
    updateBlock.mutate({ block: { done: !done }, blockId: block.id, taskId });
    // The button that asked goes, and the focus with it.
    rowRef.current?.focus();
  };

  return (
    <li
      className={cn(
        "hover:bg-muted/60 relative col-span-full grid min-h-7 grid-cols-subgrid items-center rounded-md pr-2 pl-10 tabular-nums pointer-coarse:min-h-11",
        open && "bg-muted"
      )}
    >
      <Popover onOpenChange={setOpen} open={open}>
        <PopoverTrigger asChild>
          <button
            className="focus-visible:ring-ring/60 col-span-2 row-start-1 grid cursor-pointer grid-cols-subgrid rounded-md py-1 text-left outline-none after:absolute after:inset-0 focus-visible:ring-2"
            ref={rowRef}
            type="button"
          >
            <span>{formatDayLabel(startDate, now.toPlainDate())}</span>
            <span className="text-muted-foreground">
              {formatTimeRange(start, end)}
            </span>
          </button>
        </PopoverTrigger>
        <PopoverContent
          align="end"
          aria-label="Block"
          className="w-max gap-1 p-1 text-sm"
          collisionPadding={8}
        >
          <BlockWhen
            block={block}
            onChange={(changed) =>
              updateBlock.mutate({ block: changed, blockId: block.id, taskId })
            }
          />
          <Button
            className="justify-start"
            onClick={toggleWorked}
            size="sm"
            type="button"
            variant="ghost"
          >
            {done ? <CircleDashed /> : <CircleCheck />}
            {done ? "Mark not worked" : "Mark worked"}
          </Button>
          <Separator />
          <Button
            className="text-destructive hover:text-destructive justify-start"
            onClick={() => {
              setOpen(false);
              deleteBlock.mutate({ blockId: block.id, taskId });
            }}
            size="sm"
            type="button"
            variant="ghost"
          >
            <Trash2 />
            Delete block
          </Button>
        </PopoverContent>
      </Popover>
      {state === "unmarked" ? (
        <Button
          className="relative z-10 col-start-3 row-start-1 pointer-coarse:after:absolute pointer-coarse:after:inset-x-0 pointer-coarse:after:-inset-y-3"
          onClick={toggleWorked}
          size="sm"
          type="button"
          variant="outline"
        >
          {blockStateLabel(block, state)}
        </Button>
      ) : null}
      {state === "worked" ? (
        <span className="text-muted-foreground pointer-events-none col-start-3 row-start-1 flex items-center gap-1 justify-self-end text-xs">
          <CircleCheck aria-hidden className="size-3.5" data-worked-icon="" />
          {blockStateLabel(block, state)}
        </span>
      ) : null}
      <ChevronRight
        aria-hidden
        className="text-muted-foreground pointer-events-none col-start-4 row-start-1 -mr-1 -ml-2 size-3.5"
      />
    </li>
  );
}
