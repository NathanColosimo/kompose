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

/** A task not split yet as its blocks: its timed slot, or none. */
function slotAsBlocks(task: TaskSelect): Block[] {
  if (!(task.startDate && task.startTime)) {
    return [];
  }
  return [
    newBlock({
      durationMinutes: task.durationMinutes,
      startDate: Temporal.PlainDate.from(task.startDate),
      startTime: Temporal.PlainTime.from(task.startTime),
    }),
  ];
}

const slotFields = (slot: BlockSlot) => ({
  durationMinutes: slot.durationMinutes,
  startDate: slot.startDate.toString(),
  startTime: slot.startTime.toString(),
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

const sameBlock = (a: Block, b: Block) =>
  a.startDate.equals(b.startDate) &&
  a.startTime.equals(b.startTime) &&
  a.durationMinutes === b.durationMinutes &&
  a.workedMinutes === b.workedMinutes;

const blockColumns = (block: Block) => ({
  ...slotFields(block),
  workedMinutes: block.workedMinutes,
});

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

export const hasBlocks = Effect.fn("hasBlocks")(function* (taskId: string) {
  const db = yield* Database;
  const rows = yield* db
    .select({ id: taskBlockTable.id })
    .from(taskBlockTable)
    .where(eq(taskBlockTable.taskId, taskId))
    .limit(1)
    .pipe(Effect.orDie);
  return rows.length > 0;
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
 * block. `confirm` first records the minutes worked in the open block, which
 * must still start where the user saw it, so a retried request can't
 * confirm the next block: "add time later".
 */
export const addBlock =
  (
    slot: BlockSlot,
    confirm:
      | (Pick<BlockSlot, "startDate" | "startTime"> & { workedMinutes: number })
      | undefined
  ): BlockChange =>
  (task, blocks) => {
    const existing = blocks.length > 0 ? blocks : slotAsBlocks(task);
    const added = [...existing, newBlock(slot)];
    if (!confirm) {
      return Effect.succeed(added);
    }
    const open = openBlock(existing);
    if (!open) {
      return Effect.fail(
        new InvalidTaskError({
          message: "This task has no scheduled block to confirm.",
        })
      );
    }
    if (
      !(
        open.startDate.equals(confirm.startDate) &&
        open.startTime.equals(confirm.startTime)
      )
    ) {
      return Effect.fail(
        new InvalidTaskError({
          message:
            "This task's current block has changed. Refresh it and try again.",
        })
      );
    }
    return Effect.succeed(
      added.map((block) =>
        block.id === open.id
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
 * A plain task update's new date, time or length, applied to a split task:
 * it moves the open block the task mirrors, never a confirmed one.
 */
export const moveOpenBlock =
  (
    slot: Pick<TaskUpdate, "durationMinutes" | "startDate" | "startTime">
  ): BlockChange =>
  (_task, blocks) => {
    if (Object.keys(slot).length === 0) {
      return Effect.succeed(blocks);
    }
    if (slot.startDate === null || slot.startTime === null) {
      return Effect.fail(
        new InvalidTaskError({
          message:
            "This task is split into blocks. Delete its blocks to unschedule it.",
        })
      );
    }
    const open = openBlock(blocks);
    if (!open) {
      return Effect.fail(
        new InvalidTaskError({
          message:
            "Every block of this task is confirmed. Add a block to plan more time.",
        })
      );
    }
    const moved: Block = {
      ...open,
      durationMinutes: slot.durationMinutes ?? open.durationMinutes,
      startDate: slot.startDate
        ? Temporal.PlainDate.from(slot.startDate)
        : open.startDate,
      startTime: slot.startTime
        ? Temporal.PlainTime.from(slot.startTime)
        : open.startTime,
    };
    return Effect.succeed(
      blocks.map((block) => (block.id === open.id ? moved : block))
    );
  };
