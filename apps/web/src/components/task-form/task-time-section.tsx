"use client";

import type { BlockSlot } from "@kompose/api/routers/task/blocks";
import { taskBlockTotals } from "@kompose/api/routers/task/blocks";
import type {
  TaskBlockDecoded,
  TaskSelectDecoded,
} from "@kompose/api/routers/task/contract";
import {
  nowZonedDateTimeAtom,
  timezoneAtom,
} from "@kompose/state/atoms/current-date";
import { useTaskBlocks } from "@kompose/state/hooks/use-tasks";
import type { AddTimeDraft, BlockState } from "@kompose/state/task-blocks";
import {
  addTimeDraft,
  blockState,
  canScheduleBlocks,
  equalSplit,
  workedLabel,
} from "@kompose/state/task-blocks";
import { formatDuration, formatEventWhen } from "@kompose/state/temporal-utils";
import { useAtomValue } from "jotai";
import {
  CalendarClock,
  CircleCheck,
  CircleDashed,
  Plus,
  Split,
  Trash2,
} from "lucide-react";
import { useState } from "react";
import { Temporal } from "temporal-polyfill";
import { Button } from "@/components/ui/button";
import { ButtonGroup } from "@/components/ui/button-group";
import { Calendar } from "@/components/ui/calendar";
import { DurationPicker } from "@/components/ui/duration-picker";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Separator } from "@/components/ui/separator";
import { TimePicker } from "@/components/ui/time-picker";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  formatPlainDate,
  pickerDateToTemporal,
  temporalToPickerDate,
} from "@/lib/temporal-utils";
import { cn } from "@/lib/utils";

/** Up to this many blocks from Split; more can be added with Add time. */
const SPLIT_COUNTS = [2, 3, 4] as const;
/** The shortest block Split makes. */
const MIN_SPLIT_MINUTES = 15;

const LABEL = "text-muted-foreground text-xs font-medium";

interface Clock {
  now: Temporal.ZonedDateTime;
  timeZone: string;
}

/**
 * A task's scheduled blocks and the ways to add them: "Add time" (confirm
 * the work done and plan more) and "Split" (several sessions up front).
 * Both close the editor, saving any unsaved edits first (`commitThen`).
 * See documents/task-blocks.md.
 */
export function TaskTimeSection({
  commitThen,
  task,
}: {
  /** Saves the editor's edits, closes it, then runs `write`. */
  commitThen: (write: () => void) => void;
  task: TaskSelectDecoded;
}) {
  const now = useAtomValue(nowZonedDateTimeAtom);
  const timeZone = useAtomValue(timezoneAtom);
  const clock = { now, timeZone };
  const [form, setForm] = useState<"addTime" | "split" | null>(null);
  const isTimed = task.startDate !== null && task.startTime !== null;
  if (!isTimed) {
    return null;
  }
  const isSplit = task.blocks.length > 0;

  return (
    <>
      <Separator />
      <section aria-label="Time" className="space-y-2">
        <div className="flex items-center gap-1">
          <h3 className={cn(LABEL, "mr-auto")}>Time</h3>
          {form === null ? (
            <TimeActions
              onAddTime={() => setForm("addTime")}
              onSplit={() => setForm("split")}
              task={task}
            />
          ) : null}
        </div>
        {isSplit ? <BlockTotals clock={clock} task={task} /> : null}
        {isSplit && form === null ? (
          <ul className="-mx-1 space-y-px">
            {task.blocks.map((block) => (
              <BlockRow
                block={block}
                key={block.id}
                state={blockState(block, clock)}
                timeZone={timeZone}
              />
            ))}
          </ul>
        ) : null}
        {form === "addTime" ? (
          <AddTimeForm
            clock={clock}
            onAdd={commitThen}
            onCancel={() => setForm(null)}
            task={task}
          />
        ) : null}
        {form === "split" ? (
          <SplitForm
            onCancel={() => setForm(null)}
            onSplit={commitThen}
            task={task}
            timeZone={timeZone}
          />
        ) : null}
      </section>
    </>
  );
}

/** Add time and Split, or why a repeating task has neither. */
function TimeActions({
  onAddTime,
  onSplit,
  task,
}: {
  onAddTime: () => void;
  onSplit: () => void;
  task: TaskSelectDecoded;
}) {
  const allowed = canScheduleBlocks(task);
  const canSplit =
    allowed &&
    task.blocks.length === 0 &&
    task.durationMinutes >= 2 * MIN_SPLIT_MINUTES;
  const actions = (
    <>
      <Button
        disabled={!allowed}
        onClick={onAddTime}
        size="sm"
        type="button"
        variant="ghost"
      >
        <Plus />
        Add time
      </Button>
      {task.blocks.length === 0 ? (
        <Button
          disabled={!canSplit}
          onClick={onSplit}
          size="sm"
          type="button"
          variant="ghost"
        >
          <Split />
          Split
        </Button>
      ) : null}
    </>
  );
  if (allowed) {
    return actions;
  }
  return (
    <Tooltip>
      {/* A disabled button gets no pointer events, so the tooltip is on its wrapper. */}
      <TooltipTrigger asChild>
        {/* biome-ignore lint/a11y/noNoninteractiveTabindex: the reason must be reachable by keyboard while the buttons are disabled. */}
        <span className="flex gap-1" tabIndex={0}>
          {actions}
        </span>
      </TooltipTrigger>
      <TooltipContent>
        A repeating task can't be split or given more time.
      </TooltipContent>
    </Tooltip>
  );
}

/** "Worked 2h · Planned 2h · Needs confirming 1h". */
function BlockTotals({
  clock,
  task,
}: {
  clock: Clock;
  task: TaskSelectDecoded;
}) {
  const totals = taskBlockTotals(task.blocks, clock);
  const parts = [
    `Worked ${formatDuration(totals.workedMinutes)}`,
    totals.plannedAheadMinutes > 0
      ? `Planned ${formatDuration(totals.plannedAheadMinutes)}`
      : null,
  ].filter((part) => part !== null);
  return (
    <p className="text-xs tabular-nums">
      {parts.join(" · ")}
      {totals.needsConfirmingMinutes > 0 ? (
        <span className="text-muted-foreground">
          {" · "}Needs confirming{" "}
          {formatDuration(totals.needsConfirmingMinutes)}
        </span>
      ) : null}
    </p>
  );
}

const STATE_ICON = {
  needsConfirming: CircleDashed,
  planned: CalendarClock,
  worked: CircleCheck,
} satisfies Record<BlockState, unknown>;

function stateText(block: TaskBlockDecoded, state: BlockState) {
  switch (state) {
    case "worked":
      return workedLabel(block.workedMinutes ?? 0);
    case "needsConfirming":
      return "Needs confirming";
    case "planned":
      return "Planned";
    default:
      return state satisfies never;
  }
}

/** A block's day, time and worked state, which opens its choices. */
function BlockRow({
  block,
  state,
  timeZone,
}: {
  block: TaskBlockDecoded;
  state: BlockState;
  timeZone: string;
}) {
  const { deleteBlock, updateBlock } = useTaskBlocks();
  const [open, setOpen] = useState(false);
  const when = slotWhen(block, timeZone);
  const Icon = STATE_ICON[state];
  const setWorked = (workedMinutes: number | null) => {
    updateBlock.mutate({ block: { workedMinutes }, blockId: block.id });
    setOpen(false);
  };

  return (
    <li>
      <Popover onOpenChange={setOpen} open={open}>
        <PopoverTrigger asChild>
          <button
            aria-label={`${when}, ${stateText(block, state)}`}
            className="hover:bg-accent focus-visible:ring-ring/60 flex w-full items-center gap-2 rounded-md px-1 py-1 text-left text-xs transition-colors focus-visible:ring-2 focus-visible:outline-none"
            type="button"
          >
            <span className="min-w-0 flex-1 truncate tabular-nums">{when}</span>
            <span
              className={cn(
                "flex shrink-0 items-center gap-1",
                state === "planned" && "text-muted-foreground",
                state === "needsConfirming" &&
                  "text-muted-foreground underline decoration-dashed underline-offset-2"
              )}
            >
              <Icon aria-hidden className="size-3" />
              {stateText(block, state)}
            </span>
          </button>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-60 gap-2 p-2">
          <p className={cn(LABEL, "px-1")}>Worked in this block</p>
          <div className="grid grid-cols-2 gap-1">
            <Button
              onClick={() => setWorked(block.durationMinutes)}
              size="sm"
              type="button"
              variant={
                block.workedMinutes === block.durationMinutes
                  ? "secondary"
                  : "outline"
              }
            >
              All {formatDuration(block.durationMinutes)}
            </Button>
            <Button
              onClick={() => setWorked(0)}
              size="sm"
              type="button"
              variant={block.workedMinutes === 0 ? "secondary" : "outline"}
            >
              Didn't work
            </Button>
          </div>
          <DurationPicker
            className="w-full"
            onChange={(minutes) => setWorked(minutes)}
            value={block.workedMinutes ?? undefined}
          />
          {block.workedMinutes === null ? null : (
            <Button
              className="w-full justify-start"
              onClick={() => setWorked(null)}
              size="sm"
              type="button"
              variant="ghost"
            >
              <CircleDashed />
              Mark unconfirmed
            </Button>
          )}
          <Separator />
          <Button
            className="text-destructive hover:text-destructive w-full justify-start"
            onClick={() => {
              setOpen(false);
              deleteBlock.mutate({ blockId: block.id });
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
    </li>
  );
}

type WorkedChoice = "notYet" | "none" | "worked";

/**
 * Worked [the block, up to the time passed], Still to do [the task's
 * length], When [the next day, same time]: one `tasks.addBlock`.
 */
function AddTimeForm({
  clock,
  onAdd,
  onCancel,
  task,
}: {
  clock: Clock;
  onAdd: (write: () => void) => void;
  onCancel: () => void;
  task: TaskSelectDecoded;
}) {
  const { addBlock } = useTaskBlocks();
  // The suggestion as the form opened; the clock moving doesn't change it.
  const [draft] = useState(() => addTimeDraft(task, clock));
  // Once the block has started, the user picks; elapsed time is only the
  // suggested amount for "Worked", never a default.
  const [worked, setWorked] = useState<WorkedChoice | null>(
    draft?.workedMinutes ? null : "notYet"
  );
  const [workedMinutes, setWorkedMinutes] = useState(
    draft?.workedMinutes ?? draft?.next.durationMinutes ?? 0
  );
  const [next, setNext] = useState(draft?.next);
  if (!(draft && next)) {
    return null;
  }

  const submit = () => {
    if (worked === null) {
      return;
    }
    const confirmBlock = confirmedWork(draft, worked, workedMinutes);
    onAdd(() =>
      addBlock.mutate({ block: next, confirmBlock, taskId: task.id })
    );
  };

  return (
    <div className="space-y-2.5">
      {draft.confirmBlockId === undefined ? null : (
        <div className="space-y-1">
          <p className={LABEL}>
            Did you work on it?
            <span className="font-normal">
              {" "}
              · {slotWhen(draft.current, clock.timeZone)}
            </span>
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <ButtonGroup aria-label="Worked">
              {(
                [
                  ["worked", "Worked"],
                  ["none", "Didn't work"],
                  ["notYet", "Not yet"],
                ] as const
              ).map(([choice, label]) => (
                <Button
                  aria-pressed={worked === choice}
                  key={choice}
                  onClick={() => setWorked(choice)}
                  size="sm"
                  type="button"
                  variant={worked === choice ? "secondary" : "outline"}
                >
                  {label}
                </Button>
              ))}
            </ButtonGroup>
            {worked === "worked" ? (
              <DurationPicker
                className="h-6 w-24"
                onChange={setWorkedMinutes}
                value={workedMinutes}
              />
            ) : null}
          </div>
        </div>
      )}
      <div className="grid grid-cols-[1fr_auto] items-end gap-2">
        <div className="space-y-1">
          <p className={LABEL}>When</p>
          <div className="grid grid-cols-[1fr_1fr] gap-1">
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  className="justify-start text-xs"
                  type="button"
                  variant="outline"
                >
                  {formatPlainDate(next.startDate, {
                    day: "numeric",
                    month: "short",
                    weekday: "short",
                  })}
                </Button>
              </PopoverTrigger>
              <PopoverContent align="start" className="w-auto p-0">
                <Calendar
                  mode="single"
                  onSelect={(date) => {
                    if (date) {
                      setNext({
                        ...next,
                        startDate: pickerDateToTemporal(date),
                      });
                    }
                  }}
                  selected={temporalToPickerDate(next.startDate)}
                />
              </PopoverContent>
            </Popover>
            <TimePicker
              onChange={(time) => {
                if (time) {
                  setNext({
                    ...next,
                    startTime: Temporal.PlainTime.from(time),
                  });
                }
              }}
              value={next.startTime.toString({ smallestUnit: "minute" })}
            />
          </div>
        </div>
        <div className="space-y-1">
          <p className={LABEL}>Still to do</p>
          <DurationPicker
            className="w-24"
            onChange={(durationMinutes) =>
              setNext({ ...next, durationMinutes })
            }
            value={next.durationMinutes}
          />
        </div>
      </div>
      <div className="flex justify-end gap-2">
        <Button onClick={onCancel} size="sm" type="button" variant="ghost">
          Cancel
        </Button>
        <Button
          disabled={worked === null}
          onClick={submit}
          size="sm"
          type="button"
        >
          Add time
        </Button>
      </div>
    </div>
  );
}

/** What Add time confirms, if anything; "Not yet" leaves the block unconfirmed. */
function confirmedWork(
  draft: AddTimeDraft,
  worked: WorkedChoice,
  workedMinutes: number
) {
  if (draft.confirmBlockId === undefined || worked === "notYet") {
    return;
  }
  return {
    blockId: draft.confirmBlockId,
    workedMinutes: worked === "worked" ? workedMinutes : 0,
  };
}

/** "9 – 11 AM", or with its day when it isn't today's. */
function slotWhen(slot: BlockSlot, timeZone: string) {
  const start = slot.startDate.toZonedDateTime({
    plainTime: slot.startTime,
    timeZone,
  });
  return formatEventWhen(start, start.add({ minutes: slot.durationMinutes }));
}

/** N equal blocks on consecutive days, to move where they belong after. */
function SplitForm({
  onCancel,
  onSplit,
  task,
  timeZone,
}: {
  onCancel: () => void;
  onSplit: (write: () => void) => void;
  task: TaskSelectDecoded;
  timeZone: string;
}) {
  const { splitTask } = useTaskBlocks();
  const counts = SPLIT_COUNTS.filter(
    (option) => task.durationMinutes >= option * MIN_SPLIT_MINUTES
  );
  const [count, setCount] = useState<number>(2);
  const slots = equalSplit(task, count);

  return (
    <div className="space-y-2.5">
      <div className="flex items-center gap-2">
        <p className={LABEL}>Split into</p>
        <ButtonGroup aria-label="Number of blocks">
          {counts.map((option) => (
            <Button
              aria-pressed={count === option}
              key={option}
              onClick={() => setCount(option)}
              size="sm"
              type="button"
              variant={count === option ? "secondary" : "outline"}
            >
              {option}
            </Button>
          ))}
        </ButtonGroup>
        <p className="text-muted-foreground text-xs">blocks</p>
      </div>
      <ul className="space-y-0.5 text-xs tabular-nums">
        {slots.map((slot) => (
          <li className="flex gap-2" key={slot.startDate.toString()}>
            <span className="min-w-0 flex-1 truncate">
              {slotWhen(slot, timeZone)}
            </span>
            <span className="text-muted-foreground">
              {formatDuration(slot.durationMinutes)}
            </span>
          </li>
        ))}
      </ul>
      <p className="text-muted-foreground text-xs">
        Drag each block where it belongs on the calendar.
      </p>
      <div className="flex justify-end gap-2">
        <Button onClick={onCancel} size="sm" type="button" variant="ghost">
          Cancel
        </Button>
        <Button
          // The editor's length can change under the form, leaving the
          // chosen count too many for it.
          disabled={!counts.some((option) => option === count)}
          onClick={() =>
            onSplit(() => splitTask.mutate({ blocks: slots, taskId: task.id }))
          }
          size="sm"
          type="button"
        >
          Split
        </Button>
      </div>
    </div>
  );
}
