import type {
  BlockSlot,
  Task,
  TaskBlock,
} from "@kompose/api/routers/task/contract";
import { nowZonedDateTimeAtom } from "@kompose/state/atoms/current-date";
import {
  blockWriteError,
  useAddTime,
  useTaskBlocks,
} from "@kompose/state/hooks/use-tasks";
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
  formatEventWhen,
} from "@kompose/state/temporal-utils";
import { useAtomValue } from "jotai";
import React from "react";
import type { HostInstance } from "react-native";
import { Keyboard, Pressable, View } from "react-native";
import type { Temporal } from "temporal-polyfill";
import { DayPicker } from "@/components/form/day-picker";
import {
  animateFormLayout,
  FormChip,
  FormDrawer,
  FormItem,
  FormMenu,
  FormRow,
  FormSection,
  FormTimePicker,
  FormWheel,
  RevealContext,
} from "@/components/form/form";
import { Text } from "@/components/ui/text";
import {
  durationOptionsFor,
  formatPlainTime,
  spokenDuration,
} from "@/lib/time-format";
import { cn } from "@/lib/utils";

/** Each change acts on the task as saved. See documents/task-blocks.md. */
export function TaskTimeRows({ parent, task }: { parent?: Task; task: Task }) {
  const now = useAtomValue(nowZonedDateTimeAtom);
  const adding = useAddTime(task, parent);
  const { splitTask } = useTaskBlocks();
  // The open block, and all of them in the order they had: with a new day its
  // row would move from under the finger.
  const [opened, setOpened] = React.useState<{
    id: string;
    order: string[];
  } | null>(null);
  const { durationMinutes, startDate, startTime } = task;
  // The server refuses blocks on a repeating task.
  if (!(startDate && startTime) || task.recurrence || task.seriesMasterId) {
    return null;
  }
  const slot = { durationMinutes, startDate, startTime };
  const splits = splitCounts(durationMinutes);
  const rows = opened
    ? [...task.blocks].sort(
        (a, b) => opened.order.indexOf(a.id) - opened.order.indexOf(b.id)
      )
    : task.blocks;

  return (
    <FormSection footer={adding.error ?? undefined} footerIsError title="Time">
      {task.blocks.length > 0 ? (
        <FormItem className="px-4 py-3">
          <Text className="text-[15px]">{blockTotalLabel(task)}</Text>
        </FormItem>
      ) : null}
      {rows.map((block) => (
        <BlockRow
          block={block}
          key={block.id}
          now={now}
          open={block.id === opened?.id}
          parent={parent}
          setOpen={(open) =>
            setOpened(
              open
                ? { id: block.id, order: task.blocks.map(({ id }) => id) }
                : null
            )
          }
          task={task}
        />
      ))}
      {adding.block ? (
        <AddTimeRows
          block={adding.block}
          error={adding.error}
          setBlock={adding.setBlock}
          submit={() => {
            setOpened(null);
            adding.submit();
          }}
          today={now.toPlainDate()}
        />
      ) : (
        <FormItem className="flex-row flex-wrap gap-2 p-3">
          <FormChip
            onPress={() => {
              animateFormLayout();
              setOpened(null);
              adding.setBlock(
                suggestedBlock(
                  task.blocks.at(-1) ?? slot,
                  now.toPlainDate(),
                  parent
                )
              );
            }}
          >
            Add time
          </FormChip>
          {task.blocks.length === 0 && splits.length > 0 ? (
            <FormMenu
              accessibilityLabel="Split into blocks"
              label="Split"
              onChange={(count) =>
                splitTask.mutate({
                  blocks: equalSplit(slot, Number(count)),
                  taskId: task.id,
                })
              }
              options={splits.map((count) => ({
                label: `${count} blocks, one a day`,
                value: String(count),
              }))}
              value=""
            />
          ) : null}
        </FormItem>
      )}
    </FormSection>
  );
}

function BlockRow({
  block,
  now,
  open,
  parent,
  setOpen,
  task,
}: {
  block: TaskBlock;
  now: Temporal.ZonedDateTime;
  open: boolean;
  parent?: Task;
  setOpen: (open: boolean) => void;
  task: Task;
}) {
  const row = React.useRef<HostInstance>(null);
  const reveal = React.useContext(RevealContext);
  const state = blockState(block, now);
  const start = block.startDate.toZonedDateTime({
    plainTime: block.startTime,
    timeZone: now.timeZoneId,
  });
  const when = formatEventWhen(
    start,
    start.add({ minutes: block.durationMinutes })
  );
  const statusLabel = blockStateLabel(block, state);
  // Kept once opened: a wheel can still spin as its row closes, and is saved
  // where it stops.
  const [wasOpened, setWasOpened] = React.useState(open);
  if (open && !wasOpened) {
    setWasOpened(true);
  }

  function toggle() {
    Keyboard.dismiss();
    animateFormLayout();
    setOpen(!open);
    if (!open) {
      // Laid out by then. Not in `onLayout`: a picker in it scrolls for itself.
      setTimeout(() => {
        if (row.current) {
          reveal(row.current);
        }
      });
    }
  }

  return (
    // Filled: sorted, the rows pass over each other. Clipped: else iOS moves
    // each part of a row by itself.
    <View className="bg-card overflow-hidden" ref={row}>
      <FormItem>
        <Pressable
          accessibilityLabel={`${when}, ${statusLabel}`}
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          className="min-h-[52px] flex-row flex-wrap content-center items-center gap-x-3 px-4 py-1.5 active:opacity-60"
          onPress={toggle}
        >
          <Text className="grow text-[15px]">{when}</Text>
          <Text
            className={cn(
              "text-[15px]",
              state !== "worked" && "text-muted-foreground"
            )}
          >
            {statusLabel}
          </Text>
        </Pressable>
      </FormItem>
      {wasOpened ? (
        // Closed, it lies below the row's clipped edge, at its full height: a
        // view 0 high squeezes its rows.
        <View
          accessibilityElementsHidden={!open}
          className={open ? undefined : "absolute inset-x-0 top-full"}
          // Else it's made as the row closes, and a wheel still turning that
          // moves into it is never saved.
          collapsable={false}
        >
          <BlockFields
            block={block}
            close={toggle}
            open={open}
            parent={parent}
            task={task}
            today={now.toPlainDate()}
          />
        </View>
      ) : null}
    </View>
  );
}

function BlockFields({
  block,
  close,
  open,
  parent,
  task,
  today,
}: {
  block: TaskBlock;
  close: () => void;
  open: boolean;
  parent?: Task;
  task: Task;
  today: Temporal.PlainDate;
}) {
  const { deleteBlock, updateBlock } = useTaskBlocks();
  const [refusal, setRefusal] = React.useState<string | null>(null);
  if (refusal && !open) {
    setRefusal(null);
  }

  function save(change: Partial<BlockSlot>) {
    const input = { block: change, blockId: block.id, taskId: task.id };
    const isSame =
      JSON.stringify({ ...block, ...change }) === JSON.stringify(block);
    const error = isSame ? null : blockWriteError(task, input, parent);
    if (error !== refusal) {
      animateFormLayout();
      setRefusal(error);
    }
    if (!(isSame || error)) {
      updateBlock.mutate(input);
    }
  }

  return (
    <>
      <SlotFields
        block={block}
        error={refusal}
        isShown={open}
        label="Start"
        onChange={save}
        today={today}
      />
      <FormItem className="flex-row flex-wrap justify-end gap-2 p-3">
        <FormChip
          onPress={() => {
            deleteBlock.mutate({ blockId: block.id, taskId: task.id });
            close();
          }}
        >
          <Text className="text-destructive text-[15px]">Delete block</Text>
        </FormChip>
        <FormChip
          onPress={() => {
            updateBlock.mutate({
              block: { done: !block.done },
              blockId: block.id,
              taskId: task.id,
            });
            close();
          }}
        >
          {block.done ? "Mark not worked" : "Mark worked"}
        </FormChip>
      </FormItem>
    </>
  );
}

type SlotPicker = "day" | "length" | "time";

function SlotFields({
  block,
  error,
  isShown = true,
  label,
  onChange,
  today,
}: {
  block: BlockSlot;
  error?: string | null;
  isShown?: boolean;
  label: string;
  /** Called by a wheel each time it stops. */
  onChange: (change: Partial<BlockSlot>) => void;
  today: Temporal.PlainDate;
}) {
  const [picker, setPicker] = React.useState<SlotPicker | null>(null);
  if (picker && !isShown) {
    setPicker(null);
  }
  function toggle(which: SlotPicker) {
    animateFormLayout();
    setPicker((open) => (open === which ? null : which));
  }

  return (
    <>
      <FormRow
        label={label}
        trailing={
          <>
            <FormChip active={picker === "day"} onPress={() => toggle("day")}>
              {formatDayLabel(block.startDate, today)}
            </FormChip>
            <FormChip active={picker === "time"} onPress={() => toggle("time")}>
              {formatPlainTime(block.startTime)}
            </FormChip>
          </>
        }
      >
        {/* The wheel first: moved by a calendar opening above it, a wheel still
            turning says nothing more. */}
        <FormDrawer open={picker === "time"}>
          <FormTimePicker
            onChange={(startTime) => onChange({ startTime })}
            value={block.startTime}
          />
        </FormDrawer>
        <FormDrawer open={picker === "day"}>
          <DayPicker
            onChange={(startDate) => onChange({ startDate })}
            today={today}
            value={block.startDate}
          />
        </FormDrawer>
        {error ? (
          <Text className="text-destructive px-4 pb-3 text-[13px] leading-snug">
            {error}
          </Text>
        ) : null}
      </FormRow>
      <FormRow
        label="Duration"
        trailing={
          <FormChip
            accessibilityLabel={spokenDuration(block.durationMinutes)}
            active={picker === "length"}
            onPress={() => toggle("length")}
          >
            {formatDuration(block.durationMinutes)}
          </FormChip>
        }
      >
        <FormDrawer open={picker === "length"}>
          <FormWheel
            onChange={(minutes) =>
              onChange({ durationMinutes: Number(minutes) })
            }
            options={durationOptionsFor(block.durationMinutes)}
            value={String(block.durationMinutes)}
          />
        </FormDrawer>
      </FormRow>
    </>
  );
}

function AddTimeRows({
  block,
  error,
  setBlock,
  submit,
  today,
}: {
  block: BlockSlot;
  error: string | null;
  setBlock: (block: BlockSlot | null) => void;
  submit: () => void;
  today: Temporal.PlainDate;
}) {
  return (
    <>
      <SlotFields
        block={block}
        label="Next block"
        onChange={(change) => setBlock({ ...block, ...change })}
        today={today}
      />
      <FormItem className="flex-row flex-wrap justify-end gap-2 p-3">
        <FormChip
          muted
          onPress={() => {
            animateFormLayout();
            setBlock(null);
          }}
        >
          Cancel
        </FormChip>
        <FormChip
          active
          disabled={error !== null}
          onPress={() => {
            animateFormLayout();
            submit();
          }}
        >
          Add time
        </FormChip>
      </FormItem>
    </>
  );
}
