import { MenuView } from "@expo/ui/community/menu";
import type {
  BlockSlot,
  Task,
  TaskBlock,
} from "@kompose/api/routers/task/contract";
import { nowZonedDateTimeAtom } from "@kompose/state/atoms/current-date";
import type { useTaskBlocks } from "@kompose/state/hooks/use-tasks";
import { useTaskTime } from "@kompose/state/hooks/use-tasks";
import {
  blockMinutes,
  blockState,
  blockStateLabel,
  blockTotalLabel,
  equalSplit,
  slotWhen,
} from "@kompose/state/task-blocks";
import { formatDayLabel, formatDuration } from "@kompose/state/temporal-utils";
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

/**
 * A timed task's scheduled blocks, the time worked in them, and the ways to
 * add them, as the web's editor has them: "Add time" (more work later) and
 * "Split" (several sessions up front). Each acts on the task as saved. See
 * documents/task-blocks.md.
 */
export function TaskTimeRows({ parent, task }: { parent?: Task; task: Task }) {
  const now = useAtomValue(nowZonedDateTimeAtom);
  const { writes, adding, cancel, open, submit, error } = useTaskTime(task.id);
  const { durationMinutes, startDate, startTime } = task;
  // The server refuses blocks on a repeating task.
  if (!(startDate && startTime) || task.recurrence || task.seriesMasterId) {
    return null;
  }
  const slot = { durationMinutes, startDate, startTime };

  return (
    <FormSection footer={error ?? undefined} footerIsError title="Time">
      {task.blocks.length > 0 ? (
        <FormItem className="px-4 py-3">
          <Text className="text-[15px]">
            {blockTotalLabel(blockMinutes(task))}
          </Text>
        </FormItem>
      ) : null}
      {task.blocks.map((block) => (
        <BlockRow
          block={block}
          key={block.id}
          now={now}
          taskId={task.id}
          writes={writes}
        />
      ))}
      {adding ? (
        <AddTimeRows
          initial={adding}
          onClose={() => {
            animateFormLayout();
            cancel();
          }}
          onSubmit={submit}
          today={now.toPlainDate()}
        />
      ) : (
        <FormItem className="flex-row gap-2 p-3">
          <FormChip
            onPress={() => {
              animateFormLayout();
              open(task.blocks.at(-1) ?? slot, now.toPlainDate(), parent);
            }}
          >
            Add time
          </FormChip>
          {task.blocks.length === 0 ? (
            <FormMenu
              accessibilityLabel="Split into blocks"
              label="Split"
              onChange={(count) =>
                writes.splitTask.mutate({
                  blocks: equalSplit(slot, Number(count)),
                  taskId: task.id,
                })
              }
              options={["2", "3", "4"].map((count) => ({
                label: `${count} blocks, one a day`,
                value: count,
              }))}
              value=""
            />
          ) : null}
        </FormItem>
      )}
    </FormSection>
  );
}

/** A block's day, time and worked state; a tap opens its choices. */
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
  const state = blockState(block, now);
  const when = slotWhen(block, now.timeZoneId);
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
  initial,
  today,
  onClose,
  onSubmit,
}: {
  initial: BlockSlot;
  today: Temporal.PlainDate;
  onClose: () => void;
  onSubmit: ReturnType<typeof useTaskTime>["submit"];
}) {
  const [block, setBlock] = React.useState(initial);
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
        <FormChip muted onPress={onClose}>
          Cancel
        </FormChip>
        <FormChip
          active
          onPress={() => {
            animateFormLayout();
            onSubmit(block);
          }}
        >
          Add time
        </FormChip>
      </FormItem>
    </>
  );
}
