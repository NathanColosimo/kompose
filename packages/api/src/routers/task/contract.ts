import { linkMetaSchema } from "@kompose/db/schema/link";
import {
  taskInsertSchema,
  taskSelectSchema,
  taskStatusEnum,
  taskUpdateSchema,
} from "@kompose/db/schema/task";
import { taskBlockSelectSchema } from "@kompose/db/schema/task-block";
import {
  instantSchema,
  plainDateSchema,
  plainTimeSchema,
} from "@kompose/db/schema/temporal";
import { oc } from "@orpc/contract";
import type { Temporal } from "temporal-polyfill";
import { uuidv7 } from "uuidv7";
import z from "zod";
import { tagSelectSchemaWithIcon } from "../tag/contract";

// Re-export types for frontend use (native app lacks @kompose/db dependency)
export type { LinkMeta } from "@kompose/db/schema/link";
export type { TaskRecurrence } from "@kompose/db/schema/task";

// ============================================================================
// SCOPE ENUMS (for recurring task operations)
// ============================================================================

/** Scope for updating recurring tasks */
export const updateScopeSchema = z.enum(["this", "following"]);
export type UpdateScope = z.infer<typeof updateScopeSchema>;

/** Scope for deleting recurring tasks */
export const deleteScopeSchema = z.enum(["this", "following"]);
export type DeleteScope = z.infer<typeof deleteScopeSchema>;

const tagIdsSchema = z.array(z.uuidv7());
const tagsSchema = z.array(tagSelectSchemaWithIcon);

export const taskSelectSchemaWithTags = taskSelectSchema.extend({
  blocks: z
    .array(taskBlockSelectSchema)
    .describe(
      "The task's scheduled blocks, earliest first. While it has any, startDate, startTime and durationMinutes copy its next open block."
    ),
  tags: tagsSchema,
});

export type Task = z.output<typeof taskSelectSchemaWithTags>;
export type TaskBlock = z.output<typeof taskBlockSelectSchema>;

/** The checklist convention of `@kompose/state/checklist`, for agents. */
const NOTES_FORMAT =
  'The task\'s notes. Its checklist is the run of Markdown task lines the notes start with, one per item: "- [ ] Oat milk", or "- [x] Oat milk" once done ("*" and "X" are read too). Other notes follow after a blank line. The first blank or non-item line ends the checklist, and task lines after it are part of the notes. To change an existing task\'s checklist, change only those first lines, and keep the rest as it is.';

const taskInsertSchemaWithTagIds = taskInsertSchema.extend({
  description: taskInsertSchema.shape.description.describe(NOTES_FORMAT),
  tagIds: tagIdsSchema.optional(),
});

const taskUpdateSchemaWithTagIds = taskUpdateSchema.extend({
  description: taskUpdateSchema.shape.description.describe(NOTES_FORMAT),
  tagIds: tagIdsSchema.optional(),
});

// Only the server records when a task was done, and `tasks.reorderSubtasks`
// places a subtask.
const clientTaskInsertSchema = taskInsertSchemaWithTagIds.omit({
  completedAt: true,
  createdAt: true,
  subtaskPosition: true,
  updatedAt: true,
  userId: true,
});

export type CreateTaskInput = z.output<typeof clientTaskInsertSchema>;

// A task's ID, owner and creation time never change through an update.
const clientTaskUpdateSchema = taskUpdateSchemaWithTagIds
  .omit({
    completedAt: true,
    createdAt: true,
    id: true,
    subtaskPosition: true,
    userId: true,
  })
  .extend({
    updatedAt: taskUpdateSchema.shape.updatedAt.describe(
      "Leave out, so the task counts as updated now. Undoing a change passes the time the task had before it."
    ),
  });

export type TaskChanges = z.output<typeof clientTaskUpdateSchema>;

type TaskStatus = (typeof taskStatusEnum.enumValues)[number];

/**
 * What a write of `nextStatus` does to the `completedAt` of a task stored
 * with `status`. Only a status change moves it: done stamps `now`, anything
 * else clears it. The server and the apps' optimistic updates both spread
 * this into the task.
 */
export function completedAtChange(
  status: TaskStatus,
  nextStatus: TaskStatus | undefined,
  now: Temporal.Instant
): { completedAt?: Temporal.Instant | null } {
  if (nextStatus === undefined || nextStatus === status) {
    return {};
  }
  return { completedAt: nextStatus === "done" ? now : null };
}

/**
 * The block a task's own startDate, startTime and durationMinutes copy: its
 * earliest unconfirmed block, or its latest once every block is confirmed.
 * `blocks` are earliest first, as the API lists them.
 */
export function mirroredBlock<T extends { workedMinutes: number | null }>(
  blocks: readonly T[]
): T | undefined {
  return blocks.find((block) => block.workedMinutes === null) ?? blocks.at(-1);
}

const taskStatusSchema = z.enum(taskStatusEnum.enumValues);

export const listTasksParamsSchema = z.object({
  completedAtMax: instantSchema
    .describe(
      "Latest completion time to include (inclusive), as an ISO date-time with the user's UTC offset, e.g. 2026-12-13T23:59:59.999999-05:00 for through the end of Dec 13. Only done tasks have one."
    )
    .nullable()
    .optional(),
  completedAtMin: instantSchema
    .describe(
      "Earliest completion time to include (inclusive), as an ISO date-time with the user's UTC offset, e.g. 2026-12-07T00:00:00-05:00 for from the start of Dec 7. Only done tasks have one."
    )
    .nullable()
    .optional(),
  dueDateMax: plainDateSchema
    .describe("Latest due date to include (YYYY-MM-DD).")
    .nullable()
    .optional(),
  dueDateMin: plainDateSchema
    .describe("Earliest due date to include (YYYY-MM-DD).")
    .nullable()
    .optional(),
  parentTaskId: z
    .uuidv7()
    .describe("Only subtasks of this task.")
    .nullable()
    .optional(),
  limit: z
    .int()
    .min(1)
    .max(500)
    .describe("Maximum number of tasks to return, newest created first.")
    .nullable()
    .optional(),
  query: z
    .string()
    .trim()
    .describe("Case-insensitive text to match in the title or description.")
    .nullable()
    .optional(),
  startDateMax: plainDateSchema
    .describe("Latest start date to include (YYYY-MM-DD).")
    .nullable()
    .optional(),
  startDateMin: plainDateSchema
    .describe("Earliest start date to include (YYYY-MM-DD).")
    .nullable()
    .optional(),
  status: z
    .array(taskStatusSchema)
    .describe("Only tasks with one of these statuses.")
    .nullable()
    .optional(),
  tagIds: z
    .array(z.uuidv7())
    .describe("Only tasks that have at least one of these tag IDs.")
    .nullable()
    .optional(),
});

export const listTasksInputSchema = z
  .object({
    params: listTasksParamsSchema.optional(),
  })
  .optional();

const taskNotFound = { NOT_FOUND: { message: "Task not found." } };

export const listTasks = oc
  .input(listTasksInputSchema)
  .output(z.array(taskSelectSchemaWithTags));

export const createTask = oc
  .errors({ BAD_REQUEST: {} })
  .input(clientTaskInsertSchema)
  .output(z.array(taskSelectSchemaWithTags)); // Returns array (single for non-recurring, multiple for recurring)

export const updateTask = oc
  .errors({ BAD_REQUEST: {}, ...taskNotFound })
  .input(
    z.object({
      completeOpenSubtasks: z
        .boolean()
        .describe(
          "When the task ends up done, also mark its unfinished subtasks done. Without it, subtasks keep their status."
        )
        .optional(),
      id: z.uuidv7(),
      moveSubtasksInside: z
        .boolean()
        .describe(
          "When new dates would leave subtasks outside the task's dates, move those subtasks' dates, and their unconfirmed blocks, to the nearest day inside instead of refusing the update."
        )
        .optional(),
      /** Scope for recurring tasks: this (single), following (this + future) */
      scope: updateScopeSchema,
      task: clientTaskUpdateSchema,
    })
  )
  .output(z.array(taskSelectSchemaWithTags)); // Returns array since "following" can update multiple

export const deleteTask = oc
  .input(
    z.object({
      id: z.uuidv7(),
      /** Scope for recurring tasks: this (single), following (this + future) */
      scope: deleteScopeSchema,
    })
  )
  .output(z.null());

export const getTask = oc
  .errors(taskNotFound)
  .input(z.object({ id: z.uuidv7() }))
  .output(taskSelectSchemaWithTags);

export const reorderSubtasks = oc
  .input(
    z.object({
      parentTaskId: z.uuidv7(),
      subtaskIds: z
        .array(z.uuidv7())
        .describe("Every subtask of the parent, in the new order."),
    })
  )
  .output(z.null());

const minutesSchema = z
  .int("Enter a valid whole number of minutes.")
  .max(1440, "Enter no more than 24 hours (1,440 minutes).");

const blockSlotSchema = z.object({
  durationMinutes: minutesSchema
    .min(1, "Each block needs at least one minute.")
    .describe("Length in minutes."),
  startDate: plainDateSchema.describe("Local date, YYYY-MM-DD."),
  startTime: plainTimeSchema.describe("Local start time, HH:mm:ss."),
});

const workedMinutesSchema = minutesSchema
  .min(0)
  .describe("Minutes the user worked in the block; 0 means they didn't.");

const taskBlockErrors = { BAD_REQUEST: {}, ...taskNotFound };

/**
 * In lower case, as stored: the service finds the block among the task's by
 * comparing strings, where Postgres would match either case.
 */
const blockIdSchema = z.uuidv7().toLowerCase();

// The apps allocate IDs before saving so a second edit can target a new block.
const newBlockId = blockIdSchema.optional().transform((id) => id ?? uuidv7());
const newBlockSchema = blockSlotSchema.extend({
  id: newBlockId.describe(
    "Leave out to let the server assign the new block's ID."
  ),
});

export const splitTaskInput = z.object({
  blocks: z.array(newBlockSchema).min(2).max(50),
  taskId: z.uuidv7(),
});

const splitTask = oc
  .errors(taskBlockErrors)
  .input(splitTaskInput)
  .output(taskSelectSchemaWithTags);

export const addTaskBlockInput = z.object({
  // Allocate the original slot's ID first so it wins a tie on start time.
  firstBlockId: newBlockId.describe(
    "Leave out to let the server assign the original slot's ID."
  ),
  block: newBlockSchema,
  taskId: z.uuidv7(),
  workedMinutes: workedMinutesSchema
    .optional()
    .describe(
      "Also confirms the block the task shows now (its earliest unconfirmed one, or its own slot while it has no blocks) with the minutes the user worked in it; 0 means they didn't. Leave out to add the block alone."
    ),
});

const addTaskBlock = oc
  .errors(taskBlockErrors)
  .input(addTaskBlockInput)
  .output(taskSelectSchemaWithTags);

export const updateTaskBlockInput = z.object({
  block: blockSlotSchema
    .extend({
      workedMinutes: workedMinutesSchema
        .nullable()
        .describe(
          "Minutes the user worked in the block; 0 means they didn't, null makes it unconfirmed again."
        ),
    })
    .partial()
    .refine((block) => Object.keys(block).length > 0, {
      error: "Give at least one field to change.",
    }),
  blockId: blockIdSchema,
  taskId: z.uuidv7(),
});

export type UpdateTaskBlockInput = z.output<typeof updateTaskBlockInput>;

const updateTaskBlock = oc
  .errors(taskBlockErrors)
  .input(updateTaskBlockInput)
  .output(taskSelectSchemaWithTags);

export const deleteTaskBlockInput = z.object({
  blockId: blockIdSchema,
  taskId: z.uuidv7(),
});

export type BlockWrite = z.output<
  | typeof splitTaskInput
  | typeof addTaskBlockInput
  | typeof updateTaskBlockInput
  | typeof deleteTaskBlockInput
>;

const deleteTaskBlock = oc
  .errors(taskBlockErrors)
  .input(deleteTaskBlockInput)
  .output(taskSelectSchemaWithTags);

export const parseLink = oc
  .errors({
    UNPROCESSABLE_CONTENT: { message: "Couldn't load details for this link." },
  })
  .input(z.object({ url: z.string().url() }))
  .output(linkMetaSchema);

export const taskContract = {
  addBlock: addTaskBlock,
  create: createTask,
  delete: deleteTask,
  deleteBlock: deleteTaskBlock,
  get: getTask,
  list: listTasks,
  parseLink,
  reorderSubtasks,
  split: splitTask,
  update: updateTask,
  updateBlock: updateTaskBlock,
};

export type TaskListParams = z.infer<typeof listTasksParamsSchema>;
