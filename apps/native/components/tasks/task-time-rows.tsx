import { MenuView } from "@expo/ui/community/menu";
import type { BlockSlot } from "@kompose/api/routers/task/blocks";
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
  taskBlockTotals,
  workedLabel,
} from "@kompose/state/task-blocks";
import {
  formatDayLabel,
  formatDuration,
  formatEventWhen,
} from "@kompose/state/temporal-utils";
import { useAtomValue } from "jotai";
import { CalendarClock, CircleCheck, CircleDashed } from "lucide-react-native";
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
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { durationOptionsFor, formatPlainTime } from "@/lib/time-format";
import { cn } from "@/lib/utils";

/** Up to this many blocks from Split; more can be added with Add time. */
const SPLIT_COUNTS = [2, 3, 4] as const;
/** The shortest block Split makes. */
const MIN_SPLIT_MINUTES = 15;

interface Clock {
  now: Temporal.ZonedDateTime;
  timeZone: string;
}

/**
 * A timed task's scheduled blocks and the ways to add them, as the web's
 * editor has them: "Add time" (confirm the work done and plan more) and
 * "Split" (several sessions up front). Both close the page, saving its
 * edits first (`commitThen`). See documents/task-blocks.md.
 *
 * `task` has the page's unsaved slot, which both start from.
 */
export function TaskTimeRows({
  canCommit,
  commitThen,
  task,
}: {
  /** The page's edits can be saved, so Add time and Split can close it. */
  canCommit: boolean;
  /** Saves the page's edits, closes it, then runs `write`. */
  commitThen: (write: () => void) => void;
  task: TaskSelectDecoded;
}) {
  const now = useAtomValue(nowZonedDateTimeAtom);
  const timeZone = useAtomValue(timezoneAtom);
  const [form, setForm] = React.useState<"addTime" | "split" | null>(null);
  if (!(task.startDate && task.startTime)) {
    return null;
  }
  const clock = { now, timeZone };
  const allowed = canScheduleBlocks(task);
  // Made repeating above while one was open, its rows go.
  const open = allowed ? form : null;
  const isSplit = task.blocks.length > 0;
  function show(next: typeof form) {
    animateFormLayout();
    setForm(next);
  }

  return (
    <FormSection
      footer={
        allowed
          ? undefined
          : "A repeating task can't be split or given more time."
      }
      title="Time"
    >
      {isSplit ? <BlockTotals clock={clock} task={task} /> : null}
      {isSplit && open === null
        ? task.blocks.map((block) => (
            <BlockRow
              block={block}
              key={block.id}
              state={blockState(block, clock)}
              timeZone={timeZone}
            />
          ))
        : null}
      {open === null ? (
        <FormItem className="flex-row gap-2 p-3">
          <FormChip disabled={!allowed} onPress={() => show("addTime")}>
            Add time
          </FormChip>
          {isSplit ? null : (
            <FormChip
              disabled={
                !allowed || task.durationMinutes < 2 * MIN_SPLIT_MINUTES
              }
              onPress={() => show("split")}
            >
              Split
            </FormChip>
          )}
        </FormItem>
      ) : null}
      {open === "addTime" ? (
        <AddTimeRows
          canCommit={canCommit}
          clock={clock}
          // Drawn afresh when the page's slot changes: what it confirms
          // and suggests comes from that slot.
          key={`${task.startDate} ${task.startTime} ${task.durationMinutes}`}
          onAdd={commitThen}
          onCancel={() => show(null)}
          task={task}
        />
      ) : null}
      {open === "split" ? (
        <SplitRows
          canCommit={canCommit}
          onCancel={() => show(null)}
          onSplit={commitThen}
          task={task}
          timeZone={timeZone}
        />
      ) : null}
    </FormSection>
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
    <FormItem className="px-4 py-3">
      <Text className="text-[15px]">
        {parts.join(" · ")}
        {totals.needsConfirmingMinutes > 0 ? (
          <Text className="text-muted-foreground text-[15px]">
            {` · Needs confirming ${formatDuration(totals.needsConfirmingMinutes)}`}
          </Text>
        ) : null}
      </Text>
    </FormItem>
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

/** 15-minute steps short of the block's length, for "Worked part of it". */
function partsOf(durationMinutes: number) {
  return Array.from(
    { length: Math.ceil(durationMinutes / 15) - 1 },
    (_, index) => (index + 1) * 15
  );
}

/** A block's day, time and worked state; a tap opens its choices. */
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
  const when = slotWhen(block, timeZone);
  const text = stateText(block, state);
  const parts = partsOf(block.durationMinutes);
  const checked = (minutes: number) =>
    block.workedMinutes === minutes ? ("on" as const) : ("off" as const);
  const setWorked = (workedMinutes: number | null) =>
    updateBlock.mutate({ block: { workedMinutes }, blockId: block.id });

  return (
    <FormItem>
      <MenuView
        actions={[
          {
            id: "all",
            state: checked(block.durationMinutes),
            title: `Worked all ${formatDuration(block.durationMinutes)}`,
          },
          ...(parts.length > 0
            ? [
                {
                  id: "part",
                  subactions: parts.map((minutes) => ({
                    id: String(minutes),
                    state: checked(minutes),
                    title: formatDuration(minutes),
                  })),
                  title: "Worked part of it",
                },
              ]
            : []),
          { id: "none", state: checked(0), title: "Didn't work" },
          ...(block.workedMinutes === null
            ? []
            : [{ id: "unconfirmed", title: "Mark unconfirmed" }]),
          {
            attributes: { destructive: true },
            id: "delete",
            image: "trash",
            title: "Delete block",
          },
        ]}
        onPressAction={({ nativeEvent: { event } }) => {
          if (event === "all") {
            setWorked(block.durationMinutes);
          } else if (event === "none") {
            setWorked(0);
          } else if (event === "unconfirmed") {
            setWorked(null);
          } else if (event === "delete") {
            deleteBlock.mutate({ blockId: block.id });
          } else {
            setWorked(Number(event));
          }
        }}
      >
        <View
          accessibilityHint="Opens the block's choices"
          accessibilityLabel={`${when}, ${text}`}
          accessibilityRole="button"
          accessible
          className="min-h-[52px] flex-row items-center gap-3 py-2 pr-4 pl-4"
        >
          <Text className="flex-1 text-[15px]" numberOfLines={1}>
            {when}
          </Text>
          <View className="flex-row items-center gap-1">
            <Icon
              as={STATE_ICON[state]}
              className={
                state === "worked" ? "text-foreground" : "text-muted-foreground"
              }
              size={14}
            />
            <Text
              className={cn(
                "text-[15px]",
                state !== "worked" && "text-muted-foreground"
              )}
            >
              {text}
            </Text>
          </View>
        </View>
      </MenuView>
    </FormItem>
  );
}

type WorkedChoice = "none" | "notYet" | "worked";

const WORKED_CHOICES = [
  { label: "Worked", value: "worked" },
  { label: "Didn't work", value: "none" },
  { label: "Not yet", value: "notYet" },
] as const;

type AddTimePicker = "day" | "length" | "time" | "worked";

/**
 * Worked [the block, up to the time passed], When [the next day, same
 * time], Still to do [the task's length]: one `tasks.addBlock`.
 */
function AddTimeRows({
  canCommit,
  clock,
  onAdd,
  onCancel,
  task,
}: {
  canCommit: boolean;
  clock: Clock;
  onAdd: (write: () => void) => void;
  onCancel: () => void;
  task: TaskSelectDecoded;
}) {
  const { addBlock } = useTaskBlocks();
  // The suggestion as the rows opened; the clock moving doesn't change it.
  const [draft] = React.useState(() => addTimeDraft(task, clock));
  // Once the block has started, the user picks; elapsed time is only the
  // suggested amount for "Worked", never a default.
  const [worked, setWorked] = React.useState<WorkedChoice | null>(
    draft?.workedMinutes ? null : "notYet"
  );
  const [workedMinutes, setWorkedMinutes] = React.useState(
    draft?.workedMinutes ?? draft?.next.durationMinutes ?? 0
  );
  const [next, setNext] = React.useState(draft?.next);
  const [picker, setPicker] = React.useState<AddTimePicker | null>(null);
  if (!(draft && next)) {
    return null;
  }
  const today = clock.now.toPlainDate();
  function toggle(which: AddTimePicker) {
    animateFormLayout();
    setPicker((open) => (open === which ? null : which));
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
    <>
      {draft.confirmBlockId === undefined ? null : (
        <FormRow
          label="Worked on it?"
          trailing={
            <FormMenu
              accessibilityLabel="Did you work on it?"
              label={worked === null ? "Choose" : undefined}
              onChange={(choice) => {
                animateFormLayout();
                setWorked(choice);
              }}
              options={WORKED_CHOICES}
              value={worked}
            />
          }
        >
          {/* The session it confirms: the block rows are hidden meanwhile. */}
          <Text className="text-muted-foreground -mt-1 px-4 pb-3 text-[13px]">
            {slotWhen(draft.current, clock.timeZone)}
          </Text>
        </FormRow>
      )}
      {worked === "worked" ? (
        <FormRow
          label="Worked"
          trailing={
            <FormChip
              active={picker === "worked"}
              onPress={() => toggle("worked")}
            >
              {formatDuration(workedMinutes)}
            </FormChip>
          }
        >
          <FormDrawer open={picker === "worked"}>
            <FormWheel
              onChange={(minutes) => setWorkedMinutes(Number(minutes))}
              options={durationOptionsFor(workedMinutes)}
              value={String(workedMinutes)}
            />
          </FormDrawer>
        </FormRow>
      ) : null}
      <FormRow
        label="When"
        trailing={
          <>
            <FormChip active={picker === "day"} onPress={() => toggle("day")}>
              {formatDayLabel(next.startDate, today)}
            </FormChip>
            <FormChip active={picker === "time"} onPress={() => toggle("time")}>
              {formatPlainTime(next.startTime)}
            </FormChip>
          </>
        }
      >
        <FormDrawer open={picker === "day"}>
          <DayPicker
            onChange={(startDate) => setNext({ ...next, startDate })}
            today={today}
            value={next.startDate}
          />
        </FormDrawer>
        <FormDrawer open={picker === "time"}>
          <FormTimePicker
            onChange={(startTime) => setNext({ ...next, startTime })}
            value={next.startTime}
          />
        </FormDrawer>
      </FormRow>
      <FormRow
        label="Still to do"
        trailing={
          <FormChip
            active={picker === "length"}
            onPress={() => toggle("length")}
          >
            {formatDuration(next.durationMinutes)}
          </FormChip>
        }
      >
        <FormDrawer open={picker === "length"}>
          <FormWheel
            onChange={(minutes) =>
              setNext({ ...next, durationMinutes: Number(minutes) })
            }
            options={durationOptionsFor(next.durationMinutes)}
            value={String(next.durationMinutes)}
          />
        </FormDrawer>
      </FormRow>
      <FormItem className="flex-row justify-end gap-2 p-3">
        <FormChip muted onPress={onCancel}>
          Cancel
        </FormChip>
        <FormChip
          active
          disabled={worked === null || !canCommit}
          onPress={submit}
        >
          Add time
        </FormChip>
      </FormItem>
    </>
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

/** "Mon, Dec 14 · 9 – 11 AM". */
function slotWhen(slot: BlockSlot, timeZone: string) {
  const start = slot.startDate.toZonedDateTime({
    plainTime: slot.startTime,
    timeZone,
  });
  return formatEventWhen(start, start.add({ minutes: slot.durationMinutes }));
}

/** N equal blocks on consecutive days, to move where they belong after. */
function SplitRows({
  canCommit,
  onCancel,
  onSplit,
  task,
  timeZone,
}: {
  canCommit: boolean;
  onCancel: () => void;
  onSplit: (write: () => void) => void;
  task: TaskSelectDecoded;
  timeZone: string;
}) {
  const { splitTask } = useTaskBlocks();
  const counts = SPLIT_COUNTS.filter(
    (option) => task.durationMinutes >= option * MIN_SPLIT_MINUTES
  );
  const [count, setCount] = React.useState<number>(2);
  const slots = equalSplit(task, count);

  return (
    <>
      <FormRow
        label="Split into"
        trailing={
          <FormMenu
            accessibilityLabel="Number of blocks"
            label={`${count} blocks`}
            onChange={(option) => setCount(Number(option))}
            options={counts.map((option) => ({
              label: `${option} blocks`,
              value: String(option),
            }))}
            value={String(count)}
          />
        }
      />
      <FormItem className="gap-1 px-4 py-3">
        {slots.map((slot) => (
          <View className="flex-row gap-2" key={slot.startDate.toString()}>
            <Text className="flex-1 text-[15px]" numberOfLines={1}>
              {slotWhen(slot, timeZone)}
            </Text>
            <Text className="text-muted-foreground text-[15px]">
              {formatDuration(slot.durationMinutes)}
            </Text>
          </View>
        ))}
        <Text className="text-muted-foreground pt-1 text-[13px]">
          Drag each block where it belongs on the calendar.
        </Text>
      </FormItem>
      <FormItem className="flex-row justify-end gap-2 p-3">
        <FormChip muted onPress={onCancel}>
          Cancel
        </FormChip>
        <FormChip
          active
          // The page's length can change under the rows, leaving the
          // chosen count too many for it.
          disabled={!(canCommit && counts.some((option) => option === count))}
          onPress={() =>
            onSplit(() => splitTask.mutate({ blocks: slots, taskId: task.id }))
          }
        >
          Split
        </FormChip>
      </FormItem>
    </>
  );
}
