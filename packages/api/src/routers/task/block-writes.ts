import { Database } from "@kompose/db";
import type { TaskSelect, TaskUpdate } from "@kompose/db/schema/task";
import { taskTable } from "@kompose/db/schema/task";
import { taskBlockTable } from "@kompose/db/schema/task-block";
import { and, eq, inArray } from "drizzle-orm";
import { Effect } from "effect";
import { Temporal } from "temporal-polyfill";
import { uuidv7 } from "uuidv7";
import { mirroredBlock, openBlock } from "./blocks";
import type { TaskBlockDecoded } from "./contract";
import { taskBlockCodec } from "./contract";
import {
  InvalidTaskError,
  TaskBlockNotFoundError,
  TaskNotFoundError,
} from "./errors";

/** A block's place on the calendar, without its ID or confirmation. */
export type BlockSlot = Pick<
  TaskBlockDecoded,
  "durationMinutes" | "startDate" | "startTime"
>;

type Block = TaskBlockDecoded;

const newBlock = (slot: BlockSlot): Block => ({
  ...slot,
  id: uuidv7(),
  workedMinutes: null,
});

const slotFields = (slot: BlockSlot) => ({
  durationMinutes: slot.durationMinutes,
  startDate: slot.startDate.toString(),
  startTime: slot.startTime.toString(),
});

const sameBlock = (a: Block, b: Block) =>
  a.startDate.equals(b.startDate) &&
  a.startTime.equals(b.startTime) &&
  a.durationMinutes === b.durationMinutes &&
  a.workedMinutes === b.workedMinutes;

const blockColumns = (block: Block) => ({
  ...slotFields(block),
  workedMinutes: block.workedMinutes,
});

/**
 * The rows and task slot a task keeps after a change to its blocks. A lone
 * unconfirmed block folds back into an ordinary task, so only split tasks,
 * or tasks with confirmed work, have rows. No blocks leave it unscheduled.
 */
function settle(blocks: Block[]): {
  rows: Block[];
  slot: Pick<TaskUpdate, "durationMinutes" | "startDate" | "startTime">;
} {
  const mirrored = mirroredBlock(blocks);
  if (!mirrored) {
    return { rows: [], slot: { startDate: null, startTime: null } };
  }
  const folds = blocks.length === 1 && mirrored.workedMinutes === null;
  return { rows: folds ? [] : blocks, slot: slotFields(mirrored) };
}

/**
 * Where a task's blocks may go, checked on the task as the change leaves it.
 * Blocks of a task in a repeating series would have to follow its edits to
 * every occurrence, so such tasks can't be split.
 */
function checkBlocksAllowed(task: TaskSelect) {
  if (task.seriesMasterId || task.recurrence) {
    return Effect.fail(
      new InvalidTaskError({
        message: "A repeating task can't be split into blocks.",
      })
    );
  }
  return Effect.void;
}

export type BlockChange<E = InvalidTaskError> = (
  task: TaskSelect,
  blocks: Block[]
) => Effect.Effect<Block[], E>;

/**
 * Applies `change` to a task's blocks and writes the result with the task's
 * mirrored slot (and any `taskFields`) in one transaction. The task row is
 * locked first, so two changes can't each mirror a stale set of blocks.
 */
export const changeTaskBlocks = Effect.fn("changeTaskBlocks")(function* <E>({
  change,
  taskFields = {},
  taskId,
  userId,
}: {
  change: BlockChange<E>;
  taskFields?: TaskUpdate;
  taskId: string;
  userId: string;
}) {
  const db = yield* Database;
  const ownTask = and(eq(taskTable.id, taskId), eq(taskTable.userId, userId));
  yield* db
    .transaction((tx) =>
      Effect.gen(function* () {
        const [task] = yield* tx
          .select()
          .from(taskTable)
          .where(ownTask)
          .for("update");
        if (!task) {
          return yield* Effect.fail(new TaskNotFoundError({ taskId }));
        }
        const current = (yield* tx
          .select()
          .from(taskBlockTable)
          .where(eq(taskBlockTable.taskId, taskId))).map((row) =>
          taskBlockCodec.parse(row)
        );
        const next = yield* change(task, current);
        yield* checkBlocksAllowed({ ...task, ...taskFields });
        const { rows, slot } = settle(next);

        const before = new Map(current.map((block) => [block.id, block]));
        const kept = new Set(rows.map((block) => block.id));
        const removed = current.filter((block) => !kept.has(block.id));
        if (removed.length > 0) {
          yield* tx.delete(taskBlockTable).where(
            inArray(
              taskBlockTable.id,
              removed.map((block) => block.id)
            )
          );
        }
        const added = rows.filter((block) => !before.has(block.id));
        if (added.length > 0) {
          yield* tx.insert(taskBlockTable).values(
            added.map((block) => ({
              ...blockColumns(block),
              id: block.id,
              taskId,
              userId,
            }))
          );
        }
        for (const block of rows) {
          const previous = before.get(block.id);
          if (previous && !sameBlock(previous, block)) {
            yield* tx
              .update(taskBlockTable)
              .set(blockColumns(block))
              .where(eq(taskBlockTable.id, block.id));
          }
        }
        yield* tx
          .update(taskTable)
          .set({ ...taskFields, ...slot })
          .where(ownTask);
      })
    )
    // A failed query, or the transaction failing to begin or commit.
    .pipe(
      Effect.catchTag("EffectDrizzleQueryError", Effect.die),
      Effect.catchTag("SqlError", Effect.die)
    );
});

/** The task a block belongs to, for a change addressed by block ID. */
export const blockTaskId = Effect.fn("blockTaskId")(function* (
  userId: string,
  blockId: string
) {
  const db = yield* Database;
  const [block] = yield* db
    .select({ taskId: taskBlockTable.taskId })
    .from(taskBlockTable)
    .where(
      and(eq(taskBlockTable.id, blockId), eq(taskBlockTable.userId, userId))
    )
    .pipe(Effect.orDie);
  if (!block) {
    return yield* Effect.fail(new TaskBlockNotFoundError({ blockId }));
  }
  return block.taskId;
});

// ============================================================================
// Changes
// ============================================================================

/** Replaces the slot of a task not split yet with the given blocks. */
export const splitInto =
  (slots: BlockSlot[]): BlockChange =>
  (_task, blocks) =>
    blocks.length > 0
      ? Effect.fail(
          new InvalidTaskError({
            message: "This task is already split. Add a block instead.",
          })
        )
      : Effect.succeed(slots.map(newBlock));

/**
 * Adds a block. A task not split yet keeps its timed slot as its first
 * block. `confirm` first records the minutes worked in an unconfirmed block
 * (`blockId`), or in the slot of a task not split yet (`blockId: null`):
 * "add time later". A retried request then finds that block confirmed, or
 * the task split, and changes nothing.
 */
export const addBlock =
  (
    slot: BlockSlot,
    confirm: { blockId: string | null; workedMinutes: number } | undefined
  ): BlockChange =>
  (task, blocks) => {
    const existing =
      blocks.length === 0 && task.startDate && task.startTime
        ? [
            newBlock({
              durationMinutes: task.durationMinutes,
              startDate: Temporal.PlainDate.from(task.startDate),
              startTime: Temporal.PlainTime.from(task.startTime),
            }),
          ]
        : blocks;
    const added = [...existing, newBlock(slot)];
    if (!confirm) {
      return Effect.succeed(added);
    }
    const target =
      confirm.blockId === null
        ? blocks.length === 0 && existing[0]
        : blocks.find(
            (block) =>
              block.id === confirm.blockId && block.workedMinutes === null
          );
    if (!target) {
      return Effect.fail(
        new InvalidTaskError({
          message:
            "That block is already confirmed or gone. Refresh the task and try again.",
        })
      );
    }
    return Effect.succeed(
      added.map((block) =>
        block.id === target.id
          ? { ...block, workedMinutes: confirm.workedMinutes }
          : block
      )
    );
  };

export const updateBlock =
  (
    blockId: string,
    patch: Partial<BlockSlot> & { workedMinutes?: number | null }
  ): BlockChange<TaskBlockNotFoundError> =>
  (_task, blocks) => {
    if (!blocks.some((block) => block.id === blockId)) {
      return Effect.fail(new TaskBlockNotFoundError({ blockId }));
    }
    return Effect.succeed(
      blocks.map((block) =>
        block.id === blockId ? { ...block, ...patch } : block
      )
    );
  };

export const deleteBlock =
  (blockId: string): BlockChange<TaskBlockNotFoundError> =>
  (_task, blocks) => {
    if (!blocks.some((block) => block.id === blockId)) {
      return Effect.fail(new TaskBlockNotFoundError({ blockId }));
    }
    return Effect.succeed(blocks.filter((block) => block.id !== blockId));
  };

/**
 * A plain task update's date, time or length, applied to a split task: it
 * moves the open block the task mirrors, never a confirmed one. Values equal
 * to the task's own are no change, since editors send the whole form.
 */
const moveOpenBlock =
  ({
    durationMinutes,
    startDate,
    startTime,
  }: Pick<
    TaskUpdate,
    "durationMinutes" | "startDate" | "startTime"
  >): BlockChange =>
  (_task, blocks) => {
    if (startDate === null || startTime === null) {
      return Effect.fail(
        new InvalidTaskError({
          message:
            "This task is split into blocks. Delete its blocks to unschedule it.",
        })
      );
    }
    const shown = mirroredBlock(blocks);
    if (!shown) {
      return Effect.succeed(blocks);
    }
    const moved: Block = {
      ...shown,
      durationMinutes: durationMinutes ?? shown.durationMinutes,
      startDate: startDate
        ? Temporal.PlainDate.from(startDate)
        : shown.startDate,
      startTime: startTime
        ? Temporal.PlainTime.from(startTime)
        : shown.startTime,
    };
    if (
      moved.durationMinutes === shown.durationMinutes &&
      moved.startDate.equals(shown.startDate) &&
      moved.startTime.equals(shown.startTime)
    ) {
      return Effect.succeed(blocks);
    }
    if (shown !== openBlock(blocks)) {
      return Effect.fail(
        new InvalidTaskError({
          message:
            "Every block of this task is confirmed. Add a block to plan more time.",
        })
      );
    }
    return Effect.succeed(
      blocks.map((block) => (block.id === shown.id ? moved : block))
    );
  };

/**
 * Writes an edit to a split task, whose date, time and length are its open
 * block's (documents/task-blocks.md). False when the task isn't split or the
 * edit leaves its slot and recurrence alone, for the ordinary update to
 * apply.
 */
export const updateSplitTask = Effect.fn("updateSplitTask")(function* (
  userId: string,
  task: TaskSelect,
  input: TaskUpdate
) {
  const { durationMinutes, startDate, startTime, ...taskFields } = input;
  const touchesSlot =
    durationMinutes !== undefined ||
    startDate !== undefined ||
    startTime !== undefined ||
    Boolean(input.recurrence);
  if (task.seriesMasterId || !touchesSlot) {
    return false;
  }
  const db = yield* Database;
  const [block] = yield* db
    .select({ id: taskBlockTable.id })
    .from(taskBlockTable)
    .where(eq(taskBlockTable.taskId, task.id))
    .limit(1)
    .pipe(Effect.orDie);
  if (!block) {
    return false;
  }
  yield* changeTaskBlocks({
    change: moveOpenBlock({ durationMinutes, startDate, startTime }),
    taskFields,
    taskId: task.id,
    userId,
  });
  return true;
});
