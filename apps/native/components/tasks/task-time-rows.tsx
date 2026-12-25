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
          setOpen={(open) => {
            adding.setBlock(null);
            setOpened(
              open
                ? { id: block.id, order: task.blocks.map(({ id }) => id) }
                : null
            );
          }}
          task={task}
        />
      ))}
      {adding.block ? (
        <AddTimeRows
          block={adding.block}
          error={adding.error}
          setBlock={adding.setBlock}
          submit={adding.submit}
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

  function toggle() {
    Keyboard.dismiss();
    animateFormLayout();
    setOpen(!open);
  }

  return (
    // Clipped: the fields are uncovered as the rows below move down. Filled:
    // sorted, the rows pass over each other.
    <View className="bg-card overflow-hidden">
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
      {open ? (
        <OpenBlockRows
          block={block}
          close={toggle}
          parent={parent}
          task={task}
          today={now.toPlainDate()}
        />
      ) : null}
    </View>
  );
}

function OpenBlockRows({
  block,
  close,
  parent,
  task,
  today,
}: {
  block: TaskBlock;
  close: () => void;
  parent?: Task;
  task: Task;
  today: Temporal.PlainDate;
}) {
  const { deleteBlock, updateBlock } = useTaskBlocks();
  const isDeleted = React.useRef(false);
  const [refusal, setRefusal] = React.useState<string | null>(null);
  // Where the open wheel stands: the hour and then the minutes are one save.
  const [turned, setTurned] = React.useState<Partial<BlockSlot>>({});
  // Shown until the block itself has the new value.
  const [drawn, setDrawn] = React.useState(block);
  if (block !== drawn) {
    setDrawn(block);
    setTurned({});
  }

  function save(change: Partial<BlockSlot>) {
    if (JSON.stringify({ ...block, ...change }) === JSON.stringify(block)) {
      return;
    }
    const input = { block: change, blockId: block.id, taskId: task.id };
    const error = blockWriteError(task, input, parent);
    if (error !== refusal) {
      animateFormLayout();
      setRefusal(error);
    }
    if (error) {
      setTurned({});
    } else {
      updateBlock.mutate(input);
    }
  }

  return (
    <>
      <SlotFields
        block={{ ...block, ...turned }}
        error={refusal}
        label="Start"
        onChange={(change, isTurning) =>
          isTurning ? setTurned(change) : save(change)
        }
        onPickerClose={() => {
          if (!isDeleted.current) {
            save(turned);
          }
        }}
        today={today}
      />
      <FormItem className="flex-row flex-wrap justify-end gap-2 p-3">
        <FormChip
          onPress={() => {
            isDeleted.current = true;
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
  label,
  onChange,
  onPickerClose,
  today,
}: {
  block: BlockSlot;
  error?: string | null;
  label: string;
  /** `isTurning`: from an open wheel, each time it stops. A wheel can still be
   * spinning as it closes, and stops after that. */
  onChange: (change: Partial<BlockSlot>, isTurning: boolean) => void;
  onPickerClose?: () => void;
  today: Temporal.PlainDate;
}) {
  const [picker, setPicker] = React.useState<SlotPicker | null>(null);
  function toggle(which: SlotPicker) {
    animateFormLayout();
    setPicker((open) => (open === which ? null : which));
  }
  const pickerClosed = React.useEffectEvent(() => onPickerClose?.());
  React.useEffect(() => {
    if (picker) {
      // In a cleanup: a swipe back closes it too, and calls no handler.
      return () => pickerClosed();
    }
  }, [picker]);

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
        <FormDrawer open={picker === "day"}>
          <DayPicker
            onChange={(startDate) => onChange({ startDate }, false)}
            today={today}
            value={block.startDate}
          />
        </FormDrawer>
        <FormDrawer open={picker === "time"}>
          <FormTimePicker
            onChange={(startTime) => onChange({ startTime }, picker === "time")}
            value={block.startTime}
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
              onChange(
                { durationMinutes: Number(minutes) },
                picker === "length"
              )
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
