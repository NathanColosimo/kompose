import { MenuView } from "@expo/ui/community/menu";
import type {
  BlockSlot,
  Task,
  TaskBlock,
} from "@kompose/api/routers/task/contract";
import { nowZonedDateTimeAtom } from "@kompose/state/atoms/current-date";
import { useAddTime, useTaskBlocks } from "@kompose/state/hooks/use-tasks";
import {
  addedBlock,
  blockState,
  blockStateLabel,
  blockTotalLabel,
  equalSplit,
  splitCounts,
} from "@kompose/state/task-blocks";
import {
  formatDayLabel,
  formatDuration,
  formatEventWhen,
} from "@kompose/state/temporal-utils";
import { useAtomValue } from "jotai";
import React from "react";
import { View } from "react-native";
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
import { durationOptionsFor, formatPlainTime } from "@/lib/time-format";
import { cn } from "@/lib/utils";

/** Each change acts on the task as saved. See documents/task-blocks.md. */
export function TaskTimeRows({ parent, task }: { parent?: Task; task: Task }) {
  const now = useAtomValue(nowZonedDateTimeAtom);
  const adding = useAddTime(task.id, parent);
  const { splitTask } = useTaskBlocks();
  const { durationMinutes, startDate, startTime } = task;
  // The server refuses blocks on a repeating task.
  if (!(startDate && startTime) || task.recurrence || task.seriesMasterId) {
    return null;
  }
  const slot = { durationMinutes, startDate, startTime };
  const splits = splitCounts(durationMinutes);

  return (
    <FormSection footer={adding.error ?? undefined} footerIsError title="Time">
      {task.blocks.length > 0 ? (
        <FormItem className="px-4 py-3">
          <Text className="text-[15px]">{blockTotalLabel(task)}</Text>
        </FormItem>
      ) : null}
      {task.blocks.map((block) => (
        <BlockRow block={block} key={block.id} now={now} taskId={task.id} />
      ))}
      {adding.block ? (
        <AddTimeRows
          {...adding}
          block={adding.block}
          today={now.toPlainDate()}
        />
      ) : (
        <FormItem className="flex-row gap-2 p-3">
          <FormChip
            onPress={() => {
              animateFormLayout();
              adding.setBlock(
                addedBlock(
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
  taskId,
}: {
  block: TaskBlock;
  now: Temporal.ZonedDateTime;
  taskId: string;
}) {
  const { deleteBlock, updateBlock } = useTaskBlocks();
  const state = blockState(block, now);
  const start = block.startDate.toZonedDateTime({
    plainTime: block.startTime,
    timeZone: now.timeZoneId,
  });
  const when = formatEventWhen(
    start,
    start.add({ minutes: block.durationMinutes })
  );
  const text = blockStateLabel(block, state);

  return (
    <FormItem>
      <MenuView
        actions={[
          {
            id: "toggle",
            title: block.done ? "Mark unconfirmed" : "Mark worked",
          },
          {
            attributes: { destructive: true },
            id: "delete",
            image: "trash",
            title: "Delete block",
          },
        ]}
        onPressAction={({ nativeEvent: { event } }) => {
          if (event === "delete") {
            deleteBlock.mutate({ blockId: block.id, taskId });
            return;
          }
          updateBlock.mutate({
            block: { done: !block.done },
            blockId: block.id,
            taskId,
          });
        }}
      >
        <View
          accessibilityHint="Opens the block's choices"
          accessibilityLabel={`${when}, ${text}`}
          accessibilityRole="button"
          accessible
          className="min-h-[52px] flex-row items-center gap-3 px-4 py-2"
        >
          <Text className="flex-1 text-[15px]" numberOfLines={1}>
            {when}
          </Text>
          <Text
            className={cn(
              "text-[15px]",
              state !== "worked" && "text-muted-foreground"
            )}
          >
            {text}
          </Text>
        </View>
      </MenuView>
    </FormItem>
  );
}

type AddTimePicker = "day" | "length" | "time";

function AddTimeRows({
  block,
  error,
  setBlock,
  submit,
  today,
}: ReturnType<typeof useAddTime> & {
  block: BlockSlot;
  today: Temporal.PlainDate;
}) {
  const [picker, setPicker] = React.useState<AddTimePicker | null>(null);
  function toggle(which: AddTimePicker) {
    animateFormLayout();
    setPicker((open) => (open === which ? null : which));
  }

  return (
    <>
      <FormRow
        label="Next block"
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
            onChange={(startDate) => setBlock({ ...block, startDate })}
            today={today}
            value={block.startDate}
          />
        </FormDrawer>
        <FormDrawer open={picker === "time"}>
          <FormTimePicker
            onChange={(startTime) => setBlock({ ...block, startTime })}
            value={block.startTime}
          />
        </FormDrawer>
      </FormRow>
      <FormRow
        label="Duration"
        trailing={
          <FormChip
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
              setBlock({ ...block, durationMinutes: Number(minutes) })
            }
            options={durationOptionsFor(block.durationMinutes)}
            value={String(block.durationMinutes)}
          />
        </FormDrawer>
      </FormRow>
      <FormItem className="flex-row justify-end gap-2 p-3">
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
          disabled={Boolean(error)}
          onPress={() => {
            animateFormLayout();
            submit(block);
          }}
        >
          Add time
        </FormChip>
      </FormItem>
    </>
  );
}
