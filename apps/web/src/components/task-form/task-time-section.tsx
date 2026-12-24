"use client";

import type {
  BlockSlot,
  Task,
  TaskBlock,
} from "@kompose/api/routers/task/contract";
import { nowZonedDateTimeAtom } from "@kompose/state/atoms/current-date";
import type {
  useTaskBlocks,
  useTaskTime,
} from "@kompose/state/hooks/use-tasks";
import {
  blockMinutes,
  blockState,
  blockStateLabel,
  blockTotalLabel,
  equalSplit,
  slotWhen,
} from "@kompose/state/task-blocks";
import { formatDuration, formatTimeRange } from "@kompose/state/temporal-utils";
import { useAtomValue } from "jotai";
import {
  CalendarClock,
  ChevronRight,
  CircleCheck,
  CircleDashed,
  Plus,
  Split,
  Trash2,
} from "lucide-react";
import { useState } from "react";
import { Temporal } from "temporal-polyfill";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { DurationPicker } from "@/components/ui/duration-picker";
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Progress } from "@/components/ui/progress";
import { Separator } from "@/components/ui/separator";
import { TimePicker } from "@/components/ui/time-picker";
import {
  formatPlainDate,
  pickerDateToTemporal,
  temporalToPickerDate,
} from "@/lib/temporal-utils";
import { cn } from "@/lib/utils";
import { isNarrowViewportAtom } from "@/state/sidebar";
import type { useBlockFeedback } from "./use-block-feedback";

const LABEL = "text-muted-foreground text-xs font-medium";
const DAY = { day: "numeric", month: "short", weekday: "short" } as const;

/** Each change acts on the task as saved. See documents/task-blocks.md. */
export function TaskTimeSection({
  events,
  task,
  parent,
  time,
}: {
  events: ReturnType<typeof useBlockFeedback>["events"];
  time: ReturnType<typeof useTaskTime>;
  task: Task;
  parent?: Task;
}) {
  const now = useAtomValue(nowZonedDateTimeAtom);
  const isNarrow = useAtomValue(isNarrowViewportAtom);
  const { writes, adding, cancel, open, submit, error } = time;
  const { blocks, durationMinutes, startDate, startTime } = task;
  if (!(startDate && startTime) || task.recurrence || task.seriesMasterId) {
    return null;
  }
  const slot = { durationMinutes, startDate, startTime };
  const narrowSide = blocks.length ? "top" : "bottom";
  const minutes = blockMinutes(task);
  const splits = [2, 3, 4].filter((count) => durationMinutes >= count * 15);

  return (
    <section aria-label="Time" className="space-y-1" {...events}>
      <div className="relative flex items-center gap-1">
        <h3 className={cn(LABEL, "mr-auto flex items-center gap-1.5")}>
          Time
          {blocks.length > 0 ? (
            <span className="text-foreground font-medium tabular-nums">
              {blockTotalLabel(minutes)}
            </span>
          ) : null}
        </h3>
        <Popover
          modal
          onOpenChange={(next) => {
            if (next) {
              open(blocks.at(-1) ?? slot, now.toPlainDate(), parent);
            } else {
              cancel();
            }
          }}
          open={adding !== null}
        >
          <PopoverAnchor className="pointer-events-none absolute inset-0" />
          <PopoverTrigger asChild>
            <Button size="sm" type="button" variant="ghost">
              <Plus />
              Add time
            </Button>
          </PopoverTrigger>
          {adding ? (
            <PopoverContent
              className="p-3 max-md:w-(--radix-popover-trigger-width) max-md:p-4"
              collisionPadding={8}
              side={isNarrow ? narrowSide : "right"}
              sideOffset={isNarrow ? 8 : 24}
            >
              <AddTimeForm
                error={error}
                initial={adding}
                onClose={cancel}
                onSubmit={submit}
              />
            </PopoverContent>
          ) : null}
        </Popover>
        {!blocks.length && splits.length > 0 ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm" type="button" variant="ghost">
                <Split />
                Split
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-max">
              {splits.map((count) => {
                const parts = equalSplit(slot, count);
                const lengths = new Set(
                  parts.map((part) => formatDuration(part.durationMinutes))
                );
                return (
                  <DropdownMenuItem
                    key={count}
                    onSelect={() =>
                      writes.splitTask.mutate({
                        blocks: parts,
                        taskId: task.id,
                      })
                    }
                  >
                    {count} blocks of {[...lengths].reverse().join("–")}, one a
                    day
                  </DropdownMenuItem>
                );
              })}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </div>
      {minutes.worked > 0 ? (
        <Progress
          aria-label="Time worked"
          className="bg-foreground/15 dark:[&>[data-slot=progress-indicator]]:bg-foreground/75"
          value={(100 * minutes.worked) / minutes.total}
        />
      ) : null}
      {blocks.length > 0 ? (
        <ul className="-mx-1 grid grid-cols-[max-content_minmax(0,1fr)_auto_auto] gap-x-2">
          {blocks.map((block) => (
            <BlockRow
              block={block}
              key={block.id}
              now={now}
              taskId={task.id}
              writes={writes}
            />
          ))}
        </ul>
      ) : null}
      {error && !adding ? (
        <p className="text-destructive text-xs" role="alert">
          {error}
        </p>
      ) : null}
    </section>
  );
}

function BlockRow({
  block,
  now,
  taskId,
  writes,
}: {
  writes: ReturnType<typeof useTaskBlocks>;
  block: TaskBlock;
  now: Temporal.ZonedDateTime;
  taskId: string;
}) {
  const { deleteBlock, updateBlock } = writes;
  const [open, setOpen] = useState(false);
  const state = blockState(block, now);
  const { startDate, startTime, durationMinutes, done } = block;
  const start = startDate.toZonedDateTime({
    plainTime: startTime,
    timeZone: now.timeZoneId,
  });
  const { days } = now.toPlainDate().until(startDate);
  const day = ["Today", "Tomorrow"][days] ?? formatPlainDate(startDate, DAY);
  const length = formatDuration(durationMinutes);
  const toggleWorked = () => {
    setOpen(false);
    updateBlock.mutate({
      block: { done: !done },
      blockId: block.id,
      taskId,
    });
  };

  return (
    <li
      className={cn(
        "hover:bg-muted/50 text-muted-foreground relative col-span-full grid min-h-7 grid-cols-subgrid items-center rounded-md px-1 text-xs tabular-nums pointer-coarse:min-h-11",
        open && "bg-accent"
      )}
    >
      <Popover onOpenChange={setOpen} open={open}>
        <PopoverTrigger asChild>
          <button
            className="focus-visible:ring-ring/60 col-span-full row-start-1 grid h-full cursor-pointer grid-cols-subgrid items-center rounded-md text-left focus-visible:ring-2 focus-visible:outline-none"
            type="button"
          >
            <span className="text-foreground pr-1">{day}</span>
            <span>
              {formatTimeRange(start, start.add({ minutes: durationMinutes }))}
            </span>
            <ChevronRight aria-hidden className="col-start-4 size-3.5" />
          </button>
        </PopoverTrigger>
        {open ? (
          <PopoverContent
            align="end"
            className="w-max max-w-64 gap-1 p-1"
            collisionPadding={8}
          >
            <h4 className="px-2 py-1 font-medium tabular-nums">
              {slotWhen(block, now.timeZoneId)}
            </h4>
            <Button
              className="justify-start"
              onClick={toggleWorked}
              size="sm"
              type="button"
              variant="ghost"
            >
              {done ? <CircleDashed /> : <CircleCheck />}
              {done ? "Mark unconfirmed" : "Mark worked"}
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
        ) : null}
      </Popover>
      {state === "needsConfirming" ? (
        <Button
          aria-label={`Confirm ${length} worked`}
          className="text-foreground relative col-start-3 row-start-1 justify-self-end text-xs pointer-coarse:after:absolute pointer-coarse:after:inset-x-0 pointer-coarse:after:-inset-y-3"
          onClick={toggleWorked}
          size="xs"
          type="button"
          variant="outline"
        >
          Confirm {length}
        </Button>
      ) : (
        <span className="pointer-events-none col-start-3 row-start-1 flex items-center justify-end gap-1 whitespace-nowrap">
          {state === "worked" ? (
            <CircleCheck aria-hidden className="size-3.5" data-worked-icon="" />
          ) : null}
          {blockStateLabel(block, state)}
        </span>
      )}
    </li>
  );
}

function AddTimeForm({
  error,
  initial,
  onClose,
  onSubmit,
}: {
  error: string | null;
  initial: BlockSlot;
  onClose: () => void;
  onSubmit: ReturnType<typeof useTaskTime>["submit"];
}) {
  const [block, setBlock] = useState(initial);
  const [pickingDate, setPickingDate] = useState(false);

  return (
    <div className="space-y-3">
      <div className="space-y-1">
        <p className={LABEL}>Next block</p>
        <div className="grid grid-cols-[1.35fr_1fr] gap-2">
          <Popover onOpenChange={setPickingDate} open={pickingDate}>
            <PopoverTrigger asChild>
              <Button
                className="justify-start gap-2 text-xs"
                type="button"
                variant="outline"
              >
                <CalendarClock className="size-4" />
                <span className="truncate">
                  {formatPlainDate(block.startDate, DAY)}
                </span>
              </Button>
            </PopoverTrigger>
            <PopoverContent align="start" className="w-auto p-0">
              <Calendar
                defaultMonth={temporalToPickerDate(block.startDate)}
                mode="single"
                onSelect={(date) => {
                  if (date) {
                    setBlock({
                      ...block,
                      startDate: pickerDateToTemporal(date),
                    });
                  }
                  setPickingDate(false);
                }}
                selected={temporalToPickerDate(block.startDate)}
              />
            </PopoverContent>
          </Popover>
          <TimePicker
            onChange={(time) => {
              if (time) {
                setBlock({
                  ...block,
                  startTime: Temporal.PlainTime.from(time),
                });
              }
            }}
            value={block.startTime.toString({ smallestUnit: "minute" })}
          />
        </div>
        {error ? (
          <p className="text-destructive text-xs" role="alert">
            {error}
          </p>
        ) : null}
      </div>
      <div className="space-y-1">
        <p className={LABEL}>Duration</p>
        <DurationPicker
          className="w-full"
          onChange={(durationMinutes) =>
            setBlock({ ...block, durationMinutes })
          }
          value={block.durationMinutes}
        />
      </div>
      <div className="flex justify-end gap-2">
        <Button onClick={onClose} size="sm" type="button" variant="ghost">
          Cancel
        </Button>
        <Button onClick={() => onSubmit(block)} size="sm" type="button">
          Add time
        </Button>
      </div>
    </div>
  );
}
